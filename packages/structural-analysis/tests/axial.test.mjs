import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BuildingCenterOfMassService } from '@app-alba/autocad-client/analysis';
import { AxialLoadService } from '../dist/index.js';
import { parapetContributions, addRoofPermanentLoads, axialWallLengths } from '../dist/axial/AxialLoadService.js';
import { exportAxialCsv } from '../dist/results/AxialCsvExporter.js';

const rect = (handle, x, y, width, height) => ({ handle, closed: true, type: 'Polyline',
  points: [{x,y}, {x:x+width,y}, {x:x+width,y:y+height}, {x,y:y+height}] });
function fixture() {
  const wall = { geometry: rect('W',0,0,2,0.2), tag:'M1X', category:'wall-x' };
  const slab = { geometry: rect('S',0,0.2,2,3), tag:null, owner:{handle:'W',tag:'M1X'} };
  const loaded = { geometry:{walls:[wall],lintels:[],slabs:[slab],ownedLintelPlans:new Map()},
    sourceGeometry:{supports:[{geometry:wall.geometry,kind:'wall-x'}],slabs:[slab.geometry]},warnings:[] };
  const tributary = {slabs:[{cells:[{supportHandle:'W',supportTag:'M1X',area:6,polygon:slab.geometry.points}]}],warnings:[]};
  const building = {levels:[2.6,3].map((wallHeight,i)=>({id:`N${i+1}`,wallHeight,sources:{},liveLoadPerArea:i?1:2,
    lintelDepths: {},plasterThickness:0.01,slab:{type:'unidirectional',selfWeightPerArea:5,spanDirection:'x'}})),
    slabThickness:0.2,metering:{type:'seismic',alpha:0.25},specificWeights:{masonry:18,concrete:24,plaster:20},
    includePlaster:false,includeBondBeams:true,
    areaWeights:[{name:'Acabado interior',weightPerArea:2,surfaces:['internal-tributary']}] };
  return {loaded,tributary,building,supports:[{handle:'W',tag:'M1X',length:2,thickness:0.2,category:'Muros X'}]};
}
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,`${a} != ${b}`);
test('service weights count full independent storeys, separate the roof, and accumulate 100% CM+CV at the first wall',async()=>{
  const f=fixture();
  const originalBuilding = JSON.stringify(f.building);
  const r=await AxialLoadService.calculate({},f,f.building,f.supports,{enabled:true,fm:5000});
  assert.deepEqual(r.mass.levels.map(l=>l.id),['N1','N2','Azotea']);
  near(r.totalDead, 0.4*5.6*18 + 6*5*2 + 0.4*0.2*24*2 + 6*2);
  near(r.totalLive,6*2+6*1);
  near(r.checks[0].total,134.16);
  near(r.checks[0].area,0.4);
  near(r.checks[0].stress,134.16/0.4);
  near(r.checks[0].allowable,750);
  assert.equal(r.checks[0].status,'CUMPLE');
  assert.ok(r.mass.levels.every(l=>l.result.liveLoadFactor===1));
  near(r.metering[0].wallWeight,0.4*2.6*18);
  near(r.metering[1].wallWeight,0.4*3*18);
  assert.equal(r.metering[1].tributaryArea,0);
  near(r.metering.reduce((sum,row)=>sum+row.tributaryArea,0),12);
  const roof=r.metering.find(row=>row.levelId==='Azotea');
  assert.equal(roof.wallWeight,0); assert.equal(roof.plasterWeight,0); assert.equal(roof.sillWeight,0);
  assert.equal(roof.additional.get('Acabado interior'),undefined);
  near(roof.liveWeight,6); near(roof.slabWeight,30);
  near(r.metering.reduce((s,row)=>s+row.total,0),r.mass.totalWeight);
  const seismic=await BuildingCenterOfMassService.calculate({},f.building,f);
  assert.ok(r.mass.totalWeight>seismic.totalWeight);
  assert.equal(seismic.levels[0].result.liveLoadFactor,0.25);
  assert.equal(JSON.stringify(f.building), originalBuilding);
});
test('roof-only finishes and physical parapets are assigned once to their wall in service and seismic weights',async()=>{
  const f=fixture();
  const extras=parapetContributions([{name:'P1',wallTag:'M1X',length:1,height:0.5,thickness:0.2,
    plasterThickness:0.01,centroid:{x:0.5,y:0.1}}],f.loaded,f.building.specificWeights);
  near(extras.reduce((s,c)=>s+c.weight,0),2);
  const r=await AxialLoadService.calculate({},f,f.building,f.supports,{enabled:true,fm:5000,
    roofAreaWeights:[{name:'Impermeabilizacion',weightPerArea:1,surfaces:['internal-tributary']}]},extras);
  near(r.checks[0].total,134.16+6+2);
  const roof=r.metering.find(row=>row.levelId===r.roofId);
  near(roof.additional.get('Parapetos'),1.8); near(roof.additional.get('Tarrajeo de parapetos'),0.2);
  near(roof.additional.get('Impermeabilizacion'),6);
  const original=await BuildingCenterOfMassService.calculate({},f.building,f);
  const seismic=addRoofPermanentLoads(original,extras);
  near(seismic.totalWeight-original.totalWeight,2);
  near(seismic.levels[1].result.momentX-original.levels[1].result.momentX,1);
  assert.throws(()=>parapetContributions([{name:'P',wallTag:'INEXISTENTE',length:1,height:1,thickness:0.1}],f.loaded,f.building.specificWeights),/no existe/);
});
test('axial checks never pass without fm and reject overloading or invalid data',async()=>{
  const f=fixture();
  const pending=await AxialLoadService.calculate({},f,f.building,f.supports,{enabled:true,fm:0});
  assert.equal(pending.checks[0].status,'DEFINIR fm'); assert.equal(pending.checks[0].allowable,undefined);
  const fail=await AxialLoadService.calculate({},f,f.building,f.supports,{enabled:true,fm:1000});
  assert.equal(fail.checks[0].status,'NO CUMPLE'); assert.ok(fail.checks[0].utilization>1);
  await assert.rejects(AxialLoadService.calculate({},f,f.building,f.supports,{enabled:true,fm:-1}),/fm/);
});
test('verification length includes end columns without adding their weight or transforming the axial area',async()=>{
  const f=fixture();
  const lengths=axialWallLengths(f.loaded,[rect('C1',-0.3,0,0.3,0.2),rect('C2',2,0,0.3,0.2)],0.02);
  near(lengths.get('W'),2.6);
  const r=await AxialLoadService.calculate({},f,f.building,f.supports,{enabled:true,fm:5000},[],lengths);
  near(r.checks[0].area,2.6*0.2); near(r.checks[0].total,134.16);
  near(r.metering[0].length,2);
});
test('service CSVs use report force/stress units and keep pending capacities blank',async()=>{
  const f=fixture(), directory=await mkdtemp(join(tmpdir(),'alba-axial-'));
  try{
    const r=await AxialLoadService.calculate({},f,f.building,f.supports,{enabled:true,fm:0});
    const files=await exportAxialCsv(r,{id:'P',outputDirectory:directory,reportUnits:{force:'tf',length:'m'}});
    const text=await readFile(files.axialVerification,'utf8');
    assert.ok(text.includes('sigma_axial_tf/m2')); assert.ok(!text.includes('kN'));
    assert.ok(text.includes(String(r.checks[0].total/9.80665)));
    assert.ok(text.includes(',,DEFINIR fm'));
    const detail=await readFile(files.serviceMetering,'utf8');
    assert.ok(detail.includes('carga_viva_100_tf')); assert.ok(detail.includes('Azotea'));
    assert.ok(detail.includes('longitud_dintel_m'));
    assert.ok(!detail.includes('volumen')); assert.ok(!detail.includes('handle'));
  }finally{await rm(directory,{recursive:true,force:true});}
});

test('the last storey slab is the roof: with a roof live load it carries that one alone, not the typical floor live load as well',async()=>{
  const f=fixture();
  const r=await AxialLoadService.calculate({},f,f.building,f.supports,{enabled:true,fm:5000,roofLiveLoadPerArea:0.5});
  near(r.totalLive,6*2+6*0.5);
});

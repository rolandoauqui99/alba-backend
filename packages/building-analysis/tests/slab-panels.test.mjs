import { everyLintel } from './lintel-depths.mjs';
import {resolveSlabReference} from '../dist/SlabReferencePolicy.js';
import {buildingLevelDimensions} from '@app-alba/analysis-core/analysis/mass/BuildingLevelDimensions';
import {SpatialWideColumnModelAssembler} from '@app-alba/structural-core/assembly/SpatialWideColumnModelAssembler';
import assert from 'node:assert/strict';
import test from 'node:test';
import {AutoCadBuildingVerificationService} from '../dist/index.js';
import {ImplicitSlabDetector} from '@app-alba/analysis-core/analysis/tributary/ImplicitSlabDetector';
import {slabPanelId,slabTributaryResolver} from '@app-alba/analysis-core/analysis/tributary/SlabPanelAssignments';

const rect=(handle,x0,y0,x1,y1)=>({handle,type:'Polyline',closed:true,area:(x1-x0)*(y1-y0),length:2*(x1-x0+y1-y0),points:[{x:x0,y:y0,z:0},{x:x1,y:y0,z:0},{x:x1,y:y1,z:0},{x:x0,y:y1,z:0}]});
const layers={X:[rect('B',-.2,-.2,8.4,0),rect('T',-.2,4,8.4,4.2)],Y:[rect('L',-.2,0,0,4),rect('M',4,0,4.2,4),rect('R',8.2,0,8.4,4)],V:[]};
const supports=Object.entries(layers).flatMap(([layer,items])=>items.map(geometry=>({geometry,kind:layer==='X'?'wall-x':'wall-y'})));
const panels=ImplicitSlabDetector.detect(supports,.25).slabs.map(slab=>slab.geometry).sort((a,b)=>a.points[0].x-b.points[0].x);
const base={levels:[{id:'N1',wallHeight:2.6}],typicalFloor:{sources:{wallsX:{type:'layer',values:['X']},wallsY:{type:'layer',values:['Y']},lintels:{type:'layer',values:['V']}},liveLoadPerArea:2,lintelDepths: everyLintel(.2),plasterThickness:0,slab:{type:'unidirectional',spanDirection:'x',selfWeightPerArea:3},closureTolerance:.25},slabThickness:.2,seismicLiveLoadFactor:.25,specificWeights:{masonry:18,concrete:24,plaster:20},masonryUnit:{unitClass:'Ladrillo IV',table9Unit:'clay-king-kong-industrial',material:'clay',geometry:'solid',production:'industrial',grout:'none'},seismicParameters:{edition: '2026', zone:4,soilProfile:'S1',category:'C'}};
const query=(scale=1)=>({getGeometryByLayer:async layer=>(layers[layer]??[]).map(item=>({...item,area:item.area*scale*scale,length:item.length*scale,points:item.points.map(p=>({x:p.x*scale,y:p.y*scale,z:0}))})),getGeometryByTag:async()=>[],getTagsByHandles:async ids=>Object.fromEntries(ids.map(id=>[id,id]))});
const assignments=()=>[{panelId:slabPanelId(panels[0].points),label:'P1',regime:{type:'unidirectional',spanDirection:'y',selfWeightPerArea:2}},{panelId:slabPanelId(panels[1].points),label:'P2',regime:{type:'bidirectional'}}];

test('panel identity survives winding, closing point and detector enumeration; malformed assignments fail',()=>{
 assert.equal(panels.length,2);
 const points=panels[0].points;
 assert.equal(slabPanelId(points),slabPanelId([...points.slice(1),points[0]]));
 assert.equal(slabPanelId(points),slabPanelId([...points].reverse()));
 assert.equal(slabPanelId(points),slabPanelId([...points,points[0]]));
 const reversed=ImplicitSlabDetector.detect([...supports].reverse(),.25).slabs.map(slab=>slabPanelId(slab.geometry.points)).sort();
 assert.deepEqual(reversed,panels.map(panel=>slabPanelId(panel.points)).sort());
 assert.throws(()=>slabTributaryResolver(base.typicalFloor.slab,.2,[assignments()[0],assignments()[0]]),/duplicate/);
 assert.throws(()=>slabTributaryResolver(base.typicalFloor.slab,.2,[{...assignments()[0],regime:{type:'unidirectional',spanDirection:'y',selfWeightPerArea:0}}]),/positive/);
});

test('mixed panels change tributary direction and retain their own weight after wall ownership splitting',async()=>{
 const baseline=await AutoCadBuildingVerificationService.calculate(query(),base);
 const mixed=await AutoCadBuildingVerificationService.calculate(query(),{...base,typicalFloor:{...base.typicalFloor,slabAssignments:assignments()}});
 const left=slabPanelId(panels[0].points),right=slabPanelId(panels[1].points);
 const areaTo=(result,tags)=>result.plan.tributary.filter(cell=>cell.panelId===left&&tags.includes(cell.supportTag)).reduce((sum,cell)=>sum+cell.area,0);
 assert.ok(areaTo(baseline,['L','M'])>areaTo(baseline,['B','T']));
 assert.ok(areaTo(mixed,['B','T'])>areaTo(mixed,['L','M']));
 for(const panel of panels){assert.ok(Math.abs(mixed.plan.tributary.filter(cell=>cell.panelId===slabPanelId(panel.points)).reduce((sum,cell)=>sum+cell.area,0)-panel.area)<1e-8);}
 const slabWeight=result=>result.levels[0].serviceContributions.filter(item=>item.component==='Losa').reduce((sum,item)=>sum+item.weight,0);
 assert.ok(Math.abs(slabWeight(mixed)-(panels[0].area*2+panels[1].area*.2*24))<1e-8);
 assert.ok(Math.abs(slabWeight(baseline)-(panels[0].area+panels[1].area)*3)<1e-8);
 assert.ok(new Set(mixed.plan.tributary.filter(cell=>cell.panelId===right).map(cell=>cell.supportTag)).size>=3);
 const mm=await AutoCadBuildingVerificationService.calculate(query(1000),{...base,drawingLengthUnit:'mm',typicalFloor:{...base.typicalFloor,slabAssignments:assignments()}});
 assert.ok(Math.abs(slabWeight(mm)-slabWeight(mixed))<1e-8);
 assert.deepEqual([...new Set(mm.plan.tributary.map(cell=>cell.panelId))].sort(),[left,right].sort());
});


test('per-panel thickness, physical solera depth and top elevations remain independent of the former global thickness',async()=>{
 const input={...base,levels:[{id:'N1',wallHeight:2.6,elevation:3,bondBeamDepth:.25}],typicalFloor:{...base.typicalFloor,slabAssignments:[{...assignments()[0],regime:{type:'unidirectional',spanDirection:'y',selfWeightPerArea:2,thickness:.12}},{...assignments()[1],regime:{type:'bidirectional',thickness:.30}}]}};
 const current=await AutoCadBuildingVerificationService.calculate(query(),input);
 const changed=await AutoCadBuildingVerificationService.calculate(query(),{...input,slabThickness:.99});
 const service=result=>result.levels[0].serviceContributions;
 const total=(items,name)=>items.filter(item=>item.component===name).reduce((sum,item)=>sum+item.weight,0);
 assert.ok(Math.abs(total(service(current),'Losa')-(panels[0].area*2+panels[1].area*.30*24))<1e-8);
 assert.ok(Math.abs(current.levels[0].seismicWeight-changed.levels[0].seismicWeight)<1e-8);
 assert.ok(Math.abs(current.levels[0].totalServiceWeight-changed.levels[0].totalServiceWeight)<1e-8);
 const soleras=service(current).filter(item=>item.component==='Solera');
 assert.ok(soleras.length>0);assert.ok(soleras.every(item=>item.calculation.factors.some(factor=>factor.name==='altura_solera'&&factor.value===.25)));
 assert.equal(buildingLevelDimensions(input.levels,.99)[0].elevation,3);
 const resolve=slabTributaryResolver(input.typicalFloor.slab,.99,input.typicalFloor.slabAssignments);
 assert.equal(resolve(panels[0]).thickness,.12);
});

test('frame soleras use the explicitly assigned level depths rather than panel thicknesses',()=>{
 const material={elasticModulus:2e7,shearModulus:8e6};
 const a=rect('A',0,0,2,.2).points,b=rect('B',4,0,6,.2).points;
 const model=new SpatialWideColumnModelAssembler().assemble({id:'independent',walls:[{id:'A',direction:'x',sectionPolygon:a,physicalPolygon:a,material},{id:'B',direction:'x',sectionPolygon:b,physicalPolygon:b,material},{id:'C',direction:'y',sectionPolygon:rect('C',0,-3,.2,0).points,material}],levels:[{id:'N1',elevation:3,wallHeight:2.6,centerOfMass:{x:3,y:.1}},{id:'N2',elevation:6.2,wallHeight:2.6,centerOfMass:{x:3,y:.1}}],loadCases:[],slabThickness:.99,solera:{material,depthsByLevel:{N1:.25,N2:.35}},lintels:['N1','N2'].map(levelId=>({id:'V:'+levelId,levelId,wallAId:'A',wallBId:'B',direction:'x',width:.2,depth:.4,material}))});
 assert.ok(model.rigidArms.length>0);
 assert.ok(model.rigidArms.every(arm=>arm.depth===(arm.levelId==='N1'?.25:.35)));
 assert.equal(Math.max(...model.nodes.map(node=>node.z)),6.2);
});


test('independent storey geometry retains a nonzero base datum for legacy and explicit levels',()=>{
 const legacy=buildingLevelDimensions([{id:'N1',wallHeight:2.6}],.2,5)[0];
 assert.ok(Math.abs(legacy.elevation-7.8)<1e-12);assert.ok(Math.abs(legacy.storyHeight-2.8)<1e-12);
 const explicit=buildingLevelDimensions([{id:'N1',wallHeight:2.6,elevation:8,bondBeamDepth:.25}],.99,5)[0];
 assert.equal(explicit.elevation,8);assert.equal(explicit.storyHeight,3);assert.equal(explicit.bondBeamDepth,.25);
});


test('maximum-panel policy applies one common depth and wall-plus-maximum heights at every storey',async()=>{
 const input={...base,slabReferencePolicy:'maximum-panel-thickness',slabThickness:.99,levels:[{id:'N1',wallHeight:2.6,elevation:80,bondBeamDepth:.8},{id:'N2',wallHeight:2.4,elevation:100,bondBeamDepth:.9}],typicalFloor:{...base.typicalFloor,slabAssignments:[{...assignments()[0],regime:{type:'unidirectional',spanDirection:'y',selfWeightPerArea:2,thickness:.12}},{...assignments()[1],regime:{type:'bidirectional',thickness:.30}},{panelId:'orphan',regime:{type:'bidirectional',thickness:4}}]}};
 const ids=new Set(panels.map(panel=>slabPanelId(panel.points)));
 const resolved=resolveSlabReference(input,ids);
 assert.equal(resolved.slabThickness,.30);
 assert.ok(Math.abs(resolved.levels[0].elevation-2.9)<1e-12);
 assert.ok(Math.abs(resolved.levels[1].elevation-5.6)<1e-12);
 assert.ok(resolved.levels.every(level=>level.bondBeamDepth===.30));
 const result=await AutoCadBuildingVerificationService.calculate(query(),input);
 const items=result.levels.flatMap(level=>level.serviceContributions);
 const beams=items.filter(item=>item.component==='Solera');
 assert.ok(beams.length>0);assert.ok(beams.every(item=>item.calculation.factors.some(factor=>factor.name==='altura_solera'&&factor.value===.30)));
 const ownSlabs=items.filter(item=>item.component==='Losa');
 assert.ok(Math.abs(ownSlabs.reduce((sum,item)=>sum+item.weight,0)-2*(panels[0].area*2+panels[1].area*.30*24))<1e-8);
});

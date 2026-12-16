import { everyLintel } from './lintel-depths.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {FloorMassCalculator} from '../dist/index.js';
import {wallFaces,coatingFaceCentroid} from '../dist/analysis/mass/WallFaceGeometry.js';
const points=[{x:0,y:0},{x:4,y:0},{x:4,y:.13},{x:0,y:.13}];
const geometry={walls:[{geometry:{handle:'W',closed:true,points},tag:'M1X',category:'wall-x'}],lintels:[],slabs:[]};
const options={strategy:{kind:'seismic',verticalElementHeight:2.6,liveLoadFactor:0,liveLoadWeight:()=>0},liveLoadPerArea:0,lintelDepths: everyLintel(.2),plasterThickness:0,slab:{type:'bidirectional',thickness:.17},specificWeights:{masonry:18,concrete:24,plaster:20},includePlaster:false,includeBondBeams:false};
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-9,`${a} != ${b}`);
const run=wallCoatings=>FloorMassCalculator.calculate(geometry,{...options,wallCoatings}).contributions.filter(c=>c.kind==='plaster');
const coating=(faces,thickness=.015)=>({name:'Mortero',thickness,specificWeight:20,faces:2,faceSelections:[{handle:'W',faces}]});
test('one-face coatings use the physical outer surface plus half thickness, independent of winding',()=>{
 for(const ring of [points,[...points].reverse(),[...points.slice(2),...points.slice(0,2)]]){
  const faces=wallFaces(ring);const a=coatingFaceCentroid(faces.find(f=>f.id==='positive'),.015),b=coatingFaceCentroid(faces.find(f=>f.id==='negative'),.015);
  near(a.x,2);near(a.y,.1375);near(b.y,-.0075);
 }
 const parts=run([coating(['positive'])]);assert.equal(parts.length,1);near(parts[0].weight,4*2.6*.015*20);near(parts[0].centroid.y,.1375);
});
test('both faces preserve total weight with symmetric centroid; distinct faces retain distinct thickness/material',()=>{
 const parts=run([coating(['positive','negative'])]);near(parts.reduce((s,c)=>s+c.weight,0),2*4*2.6*.015*20);near(parts.reduce((s,c)=>s+c.weight*c.centroid.y,0)/parts.reduce((s,c)=>s+c.weight,0),.065);
 const different=run([coating(['positive']),{...coating(['negative'],.02),specificWeight:24}]);near(different[1].centroid.y,-.01);near(different[1].weight,4*2.6*.02*24);
});
test('face overrides do not duplicate the previous global coating',()=>{
 const legacy={name:'Original',faces:2,thickness:.015,specificWeight:20,faceExclusions:[{handle:'W',faces:['positive']}]};
 const parts=run([legacy,coating(['positive'],.02)]);assert.equal(parts.length,2);near(parts[0].centroid.y,-.0075);near(parts[1].centroid.y,.14);
 near(parts.reduce((s,c)=>s+c.weight,0),4*2.6*(.015+.02)*20);
 assert.throws(()=>run([{...coating(['positive']),faceSelections:[{handle:'missing',faces:['positive']}]}]),/ausente/);
});
test('rotated, translated and scaled walls preserve physical face offsets',()=>{
 for(const scale of [.001,1,1000]){
  const ring=points.map(p=>({x:5*scale-p.y*scale,y:7*scale+p.x*scale}));
  const faces=wallFaces(ring);const centers=faces.map(f=>coatingFaceCentroid(f,.015*scale));
  const xs=centers.map(c=>c.x).sort((a,b)=>a-b);near(xs[0]/scale,5-.1375);near(xs[1]/scale,5+.0075);
 }
});


test('split sills use physical face identity while transferring coating weight to each wall owner',async()=>{
 const {wallOwnedFloorGeometry}=await import('../dist/analysis/mass/WallOwnedFloorGeometry.js');
 const {wallCoatingContributions}=await import('../dist/analysis/mass/WallCoatingCalculator.js');
 const rect=(handle,x,y,w,h)=>({geometry:{handle,closed:true,points:[{x,y},{x:x+w,y},{x:x+w,y:y+h},{x,y:y+h}]},tag:handle,category:'wall-x'});
 const a=rect('A',0,0,1,.13),b=rect('B',3,0,1,.13),sill={...rect('S',1,0,2,.13),category:'lintel',role:'sill'};
 const loaded={geometry:{walls:[a,b],lintels:[sill],slabs:[]},sourceGeometry:{slabs:[],supports:[]},warnings:[]};
 const owned=wallOwnedFloorGeometry(loaded,{slabs:[]},.001).loaded.geometry.lintels;
 assert.equal(owned.length,2);assert.ok(owned.every(e=>e.sourceHandle==='S'));
 const hosts=owned.map(element=>({element,kind:'sill',centroid:{x:0,y:0},planArea:.13,gyrationRadiusSquared:0,faceLength:1,faceHeight:1}));
 const legacy={name:'Original',faces:2,thickness:.015,specificWeight:20,includeSills:true,faceExclusions:[{handle:'S',faces:['positive']}]};
 const override={name:'Nuevo',faces:2,thickness:.02,specificWeight:20,includeSills:true,faceSelections:[{handle:'S',faces:['positive']}]};
 const parts=wallCoatingContributions(hosts,[legacy,override]);
 assert.equal(parts.length,4);near(parts.reduce((s,c)=>s+c.weight,0),2*(.015+.02)*20);
 for(const owner of ['A','B'])near(parts.filter(c=>c.sourceHandle===owner).reduce((s,c)=>s+c.weight,0),(.015+.02)*20);
 const negative=parts.filter(c=>c.coatingFace==='negative');assert.ok(negative.every(c=>Math.abs(c.centroid.y+.0075)<1e-9));
});
test('a wall that does not reach this storey has no coating here; a wall that does not exist at all is still an error',()=>{
 const standing={...geometry,walls:[...geometry.walls,{geometry:{handle:'Z',closed:true,points:points.map(p=>({x:p.x,y:p.y+3}))},tag:'M2X',category:'wall-x'}]};
 const on=(present,wallCoatings)=>FloorMassCalculator.calculate(standing,{...options,present,wallCoatings}).contributions.filter(c=>c.kind==='plaster');
 assert.equal(on(key=>key!=='W',[coating(['positive','negative'])]).length,0);
 assert.equal(on(()=>true,[coating(['positive'])]).length,1);
 assert.throws(()=>run([{...coating(['positive']),faceSelections:[{handle:'NOPE',faces:['positive']}]}]),/ausente o excluido/);
});

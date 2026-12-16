import test from 'node:test';
import assert from 'node:assert/strict';
import ClipperLib from 'clipper-lib';
import { TributaryAreaService, TributaryPartitioner, PanoBoundaryResolver, ringArea } from '../dist/analysis.js';
import { clipToHalfPlane } from '../dist/analysis/tributary/partitioning/HalfPlaneClipper.js';
import { mergeCellsByWall } from '../dist/analysis/tributary/partitioning/CellMerger.js';
import { geometry } from './fixtures/unidirectional-cad.mjs';

const rectangle = (x0,y0,x1,y1) => [{x:x0,y:y0},{x:x1,y:y0},{x:x1,y:y1},{x:x0,y:y1}];
function intersectionArea(a,b) {
 const origin=a[0], scale=1e8;
 const path=r=>r.map(p=>({X:Math.round((p.x-origin.x)*scale),Y:Math.round((p.y-origin.y)*scale)}));
 const clipper=new ClipperLib.Clipper();
 clipper.AddPath(path(a),ClipperLib.PolyType.ptSubject,true);
 clipper.AddPath(path(b),ClipperLib.PolyType.ptClip,true);
 const result=[];
 clipper.Execute(ClipperLib.ClipType.ctIntersection,result,ClipperLib.PolyFillType.pftNonZero,ClipperLib.PolyFillType.pftNonZero);
 return Math.abs(result.reduce((sum,r)=>sum+ClipperLib.Clipper.Area(r),0))/scale**2;
}

test('constant half-plane inequalities reject impossible parallel-line cells',()=>{
 const ring=rectangle(0,0,4,3);
 assert.deepEqual(clipToHalfPlane(ring,0,0,0.000003),[]);
 assert.equal(clipToHalfPlane(ring,0,0,-0.000003).length,1);
 assert.equal(clipToHalfPlane(ring,0,0,0).length,1);
});

for(const direction of ['x','y']) test(`real CAD ${direction}: slabs are covered once despite offset wall/lintel faces`,()=>{
 const result=TributaryAreaService.analyzeGeometry(geometry,{slabBehavior:{type:'unidirectional',spanDirection:direction,thickness:.17},contactTolerance:.02});
 assert.equal(result.slabs.length,3);
 assert.deepEqual(result.warnings,[]);
 for(const slab of result.slabs){
  assert.ok(Math.abs(slab.assignedArea-slab.slabArea)<1e-6,slab.slabHandle);
  for(let i=0;i<slab.cells.length;i++){
   const a=slab.cells[i];
   assert.ok(Math.abs(intersectionArea(a.polygon,slab.slabPolygon)-a.area)<1e-6,'cell must stay inside its slab');
   for(let j=0;j<i;j++)assert.ok(intersectionArea(a.polygon,slab.cells[j].polygon)<1e-6,`overlap ${slab.slabHandle}: ${a.supportHandle}/${slab.cells[j].supportHandle}`);
  }
 }
});

test('accepted faces are trimmed and projected to the exact slab perimeter',()=>{
 const slab=geometry.slabs.find(s=>s.handle==='BF9');
 const edges=PanoBoundaryResolver.resolve(slab,geometry.supports,.02);
 const right=edges.filter(e=>['48C','48E','48D'].includes(e.id));
 assert.equal(right.length,3);
 const x=Math.max(...slab.points.map(p=>p.x));
 for(const e of right){assert.ok(Math.abs(e.p1.x-x)<1e-12);assert.ok(Math.abs(e.p2.x-x)<1e-12);}
});

test('BF2 adjoining triangular remnants dissolve into their owning wall region',()=>{
 const result=TributaryAreaService.analyzeGeometry(geometry,{slabBehavior:{type:'unidirectional',spanDirection:'x',thickness:.17}});
 const slab=result.slabs.find(s=>s.slabHandle==='BF2');
 assert.equal(slab.cells.length,4);
 for(const [handle,area] of [['478',1.96756598],['479',2.26320175]]) {
  const cells=slab.cells.filter(c=>c.supportHandle===handle);
  assert.equal(cells.length,1,`wall ${handle} must have one contour and label`);
  assert.ok(Math.abs(cells[0].area-area)<1e-6);
 }
});

test('merging preserves genuinely separated regions of the same wall',()=>{
 const pieces=[rectangle(0,0,1,1),rectangle(1.000001,0,2.000001,1)];
 const result=mergeCellsByWall(pieces.map(polygon=>({wallId:'wall',polygon})));
 assert.equal(result.length,2);
 assert.ok(Math.abs(result.reduce((s,c)=>s+ringArea(c.polygon),0)-2)<1e-9);
});

test('one-way partition is invariant when X/Y and edge order are exchanged',()=>{
 const ring=rectangle(0,0,10,4);
 const edges=ring.map((p,i)=>({id:String(i),p1:p,p2:ring[(i+1)%4]}));
 const swap=p=>({x:p.y+1000,y:p.x+300});
 const a=TributaryPartitioner.partitionUnidireccional(ring,edges,'x',.25);
 const b=TributaryPartitioner.partitionUnidireccional(ring.map(swap).reverse(),edges.map(e=>({...e,p1:swap(e.p2),p2:swap(e.p1)})).reverse(),'y',.25);
 const areas=cells=>cells.reduce((m,c)=>m.set(c.wallId,(m.get(c.wallId)??0)+ringArea(c.polygon)),new Map());
 const aa=areas(a),bb=areas(b);
 for(const[id,area]of aa)assert.ok(Math.abs(area-bb.get(id))<1e-6);
});

test('merging regions never fills an interior hole owned by another support',()=>{
 const rings=[rectangle(0,0,4,1),rectangle(0,3,4,4),rectangle(0,1,1,3),rectangle(3,1,4,3)];
 const result=mergeCellsByWall(rings.map(polygon=>({wallId:'wall',polygon})));
 assert.equal(result.reduce((s,c)=>s+ringArea(c.polygon),0),12);
 assert.ok(result.every(c=>intersectionArea(c.polygon,rectangle(1,1,3,3))<1e-9));
});

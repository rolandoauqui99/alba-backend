import test from 'node:test';
import assert from 'node:assert/strict';
import {WallFusionService} from '../dist/analysis/WallFusionService.js';
import {composeColumnFlanges} from '../dist/analysis/ColumnFlangeComposition.js';
import {boundingBox,ringArea,rotateRing} from '../dist/analysis/geometryMath.js';
import {PolygonOps} from '../dist/analysis/PolygonOps.js';
const rect=(handle,x0,y0,x1,y1)=>({handle,type:'Polyline',closed:true,area:(x1-x0)*(y1-y0),length:2*(x1-x0+y1-y0),points:[[x0,y0],[x1,y0],[x1,y1],[x0,y1]].map(([x,y])=>({x,y,z:0}))});
const wall=rect('wall',0,0,4,.24),column=rect('column',4,0,4.24,.24);
const up=rect('up',4,.24,4.24,3),down=rect('down',4,-3,4.24,0);
const close=(a,b,tolerance=1e-7)=>assert.ok(Math.abs(a-b)<=tolerance,`${a} != ${b}`);
const area=r=>r.polygons.reduce((sum,ring)=>sum+ringArea(ring),0);
const solve=(transverse,placement,factor=6,columns=[column],limiter=()=>1.5)=>WallFusionService.fuseAllWithEndSections([wall],transverse,columns,new Set(columns.map(c=>c.handle)),limiter,{transformationFactor:factor,placement},.02,.02,true)[0];
const span=r=>{const box=boundingBox(r.polygons.flat());return box.yMax-box.yMin;};
test('both modes replace .24 by 1.44 and preserve two 1.50 masonry flanges',()=>{
 for(const placement of ['adjacent','centered']){
  const result=solve([up,down],placement);
  assert.equal(result.polygons.length,1);close(span(result),4.44);
  close(area(result),4*.24+.24*(1.44+3));
  const col=boundingBox(result.trace.columns[0].polygon);close(col.yMax-col.yMin,1.44);
  assert.deepEqual(result.trace.effectiveContributions.map(p=>p.usedLength),[1.5,1.5]);
  assert.deepEqual(result.trace.finalSection,result.polygons);
 }
});
test('unequal flanges retain equal area and length under either placement; only position changes',()=>{
 const shorter=rect('short',4,.24,4.24,1.22),limiter=(t,available)=>Math.min(1.5,available);
 const adjacent=solve([shorter,down],'adjacent',6,[column],limiter),centered=solve([shorter,down],'centered',6,[column],limiter);
 close(span(adjacent),.98+1.44+1.5);close(span(centered),span(adjacent));close(area(centered),area(adjacent));
 const box=boundingBox(centered.polygons.flat());close((box.yMax+box.yMin)/2,.12);
 assert.ok(Math.abs((boundingBox(adjacent.polygons.flat()).yMax+boundingBox(adjacent.polygons.flat()).yMin)/2-.12)>.1);
 const col=centered.trace.columns[0].polygon;
 const covered=PolygonOps.intersection(col,centered.polygons[0]).reduce((sum,ring)=>sum+ringArea(ring),0);close(covered,ringArea(col));
});
test('one-side flanges, no flanges, no columns and identity transformation remain connected',()=>{
 for(const placement of ['adjacent','centered']){
  const single=solve([up],placement);close(span(single),1.5+1.44);assert.equal(single.polygons.length,1);
  close(area(single),4*.24+.24*(1.44+1.5));
  const noFlange=solve([up,down],placement,6,[column],()=>0);close(span(noFlange),1.44);assert.equal(noFlange.polygons.length,1);
  close(span(solve([up,down],placement,6,[])),3.24);
  close(span(solve([up,down],placement,1)),3.24);
 }
});
test('a single continuous transverse wall occupies both sides, not one side by object count',()=>{
 const continuous=rect('continuous',4,-3,4.24,3);
 const result=solve([continuous],'adjacent');assert.equal(result.trace.columns[0].adjacency,'bothSides');close(span(result),4.44);
});
test('partial column-width overlap translates only affected masonry and conserves its area',()=>{
 const flange=rect('flange',-.3,.12,.3,1.62).points;
 const original={xMin:-.12,xMax:.12,yMin:-.12,yMax:.12},transformed={xMin:-.12,xMax:.12,yMin:-.72,yMax:.72};
 const pieces=composeColumnFlanges([flange],[{original,transformed}]);
 close(pieces.reduce((sum,ring)=>sum+ringArea(ring),0),ringArea(flange));
 const left=pieces.find(ring=>boundingBox(ring).xMax<=-.12+1e-8),middle=pieces.find(ring=>Math.abs(boundingBox(ring).xMin+.12)<1e-8&&Math.abs(boundingBox(ring).xMax-.12)<1e-8);
 close(boundingBox(left).yMax,1.62);close(boundingBox(middle).yMax,2.22);
});
test('rotation, translation and coherent geometric scaling preserve the replacement',()=>{
 for(const scale of [.001,1,1000])for(const angle of [0,Math.PI/2]){
  const transform=g=>({...g,points:rotateRing(g.points.map(p=>({x:p.x*scale,y:p.y*scale})),angle,{x:0,y:0}).map(p=>({x:p.x+10*scale,y:p.y-20*scale,z:0}))});
  const main=transform(wall),col=transform(column);
  for(const placement of ['adjacent','centered']){
   const [result]=WallFusionService.fuseAllWithEndSections([main],[transform(up),transform(down)],[col],new Set(['column']),()=>1.5*scale,{transformationFactor:6,placement},.02*scale,.02*scale);
   const local=result.polygons.flatMap(ring=>rotateRing(ring.map(p=>({x:p.x-10*scale,y:p.y+20*scale})),-angle,{x:0,y:0}));
   close((boundingBox(local).yMax-boundingBox(local).yMin)/scale,4.44);
   close(area(result)/scale**2,2.0256);
  }
 }
});

test('a rectangular column is stretched across the wall in X or Y even when its transverse side is longer', () => {
 for (const angle of [0, Math.PI / 2]) {
  const orient = geometry => ({
   ...geometry,
   points: rotateRing(geometry.points, angle, {x:0,y:0}).map(p => ({...p,z:0})),
  });
  const main = orient(wall);
  const rectangular = orient(rect('column', 4, 0, 4.2, .3));
  for (const placement of ['adjacent', 'centered']) {
   const [result] = WallFusionService.fuseAllWithEndSections(
    [main], [], [rectangular], new Set(['column']), () => 0,
    {transformationFactor:6, placement}, .02, .02, true,
   );
   const [column] = result.trace.columns;
   const local = boundingBox(rotateRing(column.polygon, -angle, {x:0,y:0}));
   close(local.xMax - local.xMin, .2);
   close(local.yMax - local.yMin, 1.8);
   close(column.thickness, .3);
   close(area(result), 4 * .24 + .2 * 1.8);
  }
 }
});
test('a one-side flange shorter than the wall thickness keeps its length beside a column inside the wall',()=>{
 // The transformed column replaces the thickness of the wall it stands in, on either side the flange leaves free.
 const thin=rect('thin',0,0,5,.13),inside=rect('inside',0,0,.13,.13),n=1984313.4833/325000;
 for(const flange of [rect('up',0,0,.13,.25),rect('down',0,-.12,.13,.13)]){
  for(const placement of ['adjacent','centered']){
   const [result]=WallFusionService.fuseAllWithEndSections([thin],[flange],[inside],new Set(['inside']),()=>1.5,{transformationFactor:n,placement},.02,.02,false);
   const box=boundingBox(result.polygons.flat().filter(point=>point.x<=.13+1e-9));
   close(box.yMax-box.yMin,.12+.13*n,1e-3);
  }
 }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {WallFusionService} from '../dist/analysis.js';

const rect=(handle,x0,y0,x1,y1)=>({handle,type:'Polyline',closed:true,length:0,area:0,
 points:[[x0,y0],[x1,y0],[x1,y1],[x0,y1]].map(([x,y])=>({x,y,z:0}))});
const limiter=(t,l)=>Math.min(l/2,Math.max(6*t,l/4));
// X wall 0.13 thick (axis y = 0.065) with a column at its right end, where the transverse walls meet it.
const wall=rect('w',0.25,0,4.75,0.13), column=rect('c',4.75,0,5,0.13);
const cases={
 column:{transverse:[],columns:[column]},
 transverseAndColumn:{transverse:[rect('up',4.75,0,4.88,2)],columns:[column]},
 twoTransverseAndColumn:{transverse:[rect('up',4.75,0,4.88,2),rect('down',4.75,-1,4.88,0.13)],columns:[column]},
 transverseOnly:{transverse:[rect('up',2,0,2.13,2)],columns:[]},
};
const span=({transverse,columns},placement)=>{
 const [result]=WallFusionService.fuseAllWithEndSections([wall],transverse,columns,new Set(columns.map(c=>c.handle)),limiter,
  {transformationFactor:8,...(placement?{placement}:{})});
 const ys=result.polygons.flat().map(p=>p.y);
 return {min:Math.min(...ys),max:Math.max(...ys),rings:result.polygons.length};
};

test('centered placement centres the whole bar (column, flanges and crossed wall) on the wall axis, keeping its length',()=>{
 for(const [name,geometry] of Object.entries(cases)){
  const adjacent=span(geometry),centered=span(geometry,'centered');
  assert.ok(Math.abs((adjacent.min+adjacent.max)/2-0.065)>0.01,`${name}: the adjacent layout is off-centre`);
  assert.ok(Math.abs((centered.min+centered.max)/2-0.065)<1e-6,`${name}: centred on the wall axis`);
  assert.ok(Math.abs((centered.max-centered.min)-(adjacent.max-adjacent.min))<1e-6,`${name}: same total length`);
  assert.equal(centered.rings,1,`${name}: the section stays one piece`);
 }
});

test('the default placement keeps the existing layout',()=>{
 assert.deepEqual(span(cases.transverseAndColumn),span(cases.transverseAndColumn,'adjacent'));
});

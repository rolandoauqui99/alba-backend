import test from 'node:test';
import assert from 'node:assert/strict';
import {PolygonOps} from '../dist/analysis/PolygonOps.js';
const area=r=>Math.abs(r.reduce((a,p,i)=>{const q=r[(i+1)%r.length];return a+p.x*q.y-q.x*p.y;},0))/2;
test('polygon clipping preserves area at microscopic, ordinary, and large scales with translated origins',()=>{for(const scale of [1e-9,1,1e9])for(const offset of [0,1000]){const ring=[{x:0,y:0},{x:4,y:0},{x:4,y:3},{x:0,y:3}].map(p=>({x:(p.x+offset)*scale,y:(p.y+offset)*scale}));const result=PolygonOps.clipToBand(ring,'x',(offset+1)*scale,(offset+3)*scale);const a=result.reduce((s,r)=>s+area(r.map(p=>({x:p.x/scale-offset,y:p.y/scale-offset}))),0);assert.ok(Math.abs(a-6)<1e-7,`${scale}: ${a}`);}});
test('polygon union and intersection retain shared-edge topology independent of drawing units',()=>{for(const s of [1e-6,1,1e6]){const rect=(x0,x1)=>[{x:x0*s,y:0},{x:x1*s,y:0},{x:x1*s,y:2*s},{x:x0*s,y:2*s}];assert.equal(PolygonOps.union(rect(0,2),rect(2,4)).length,1);assert.equal(PolygonOps.intersection(rect(0,2),rect(2,4)).length,0);assert.ok(Math.abs(area(PolygonOps.union(rect(0,2),rect(2,4))[0])/s**2-8)<1e-8);}});

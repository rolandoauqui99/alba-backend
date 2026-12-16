import assert from 'node:assert/strict';
import test from 'node:test';
import {GlobalShearVerification,BuildingShearVerification} from '../dist/index.js';
function fixture(){
 const cases=[['CASE-A','x'],['CASE-B','x'],['CASE-C','y']].map(([caseId,direction])=>({engine:'opensees',caseId,direction}));
 const levels=[{id:'N1',storyShearKN:75},{id:'N2',storyShearKN:25}];
 const rows=cases.flatMap(c=>levels.flatMap(l=>[0,1].map(n=>({engine:c.engine,caseId:c.caseId,levelId:l.id,direction:c.direction,wallId:c.direction+n,capacity:c.direction==='y'?225:c.caseId==='CASE-A'?(n?40:100):(n?100:40),alpha:.5,gravity:100}))));
 return {cases,levels,local:{rows,summary:[]}};
}
test('same-case capacity sums are checked by story and principal direction, never per-wall envelopes',()=>{
 const input=fixture(),before=JSON.stringify(input),result=new GlobalShearVerification().calculate(input);
 assert.equal(result.rows.length,6);assert.equal(result.summary.length,4);
 const first=result.summary.find(r=>r.levelId==='N1'&&r.direction==='x');
 assert.equal(first.capacity,140);assert.equal(first.demand,150);assert.equal(first.result.status,'fail');
 assert.equal(result.summary.find(r=>r.levelId==='N2'&&r.direction==='x').result.status,'pass');
 assert.equal(result.summary.find(r=>r.levelId==='N1'&&r.direction==='y').elastic,true);
 assert.equal(first.walls.reduce((sum,w)=>sum+w.capacity,0),first.capacity);
 assert.equal(JSON.stringify(input),before);
});
test('engines remain separate and missing direction, coverage or repeated walls are rejected',()=>{
 const i=fixture();i.cases.push(...i.cases.map(c=>({...c,engine:'etabs'})));i.local.rows.push(...i.local.rows.map(r=>({...r,engine:'etabs',capacity:r.capacity*2})));
 const r=new GlobalShearVerification().calculate(i);assert.equal(r.summary.length,8);
 assert.equal(r.summary.find(r=>r.engine==='etabs'&&r.levelId==='N1'&&r.direction==='x').result.status,'pass');
 for(const change of [i=>delete i.cases[0].direction,i=>i.cases.pop(),i=>i.local.rows=i.local.rows.filter(r=>r.levelId!=='N2'),i=>i.local.rows.push(i.local.rows[0]),i=>i.levels[0].storyShearKN=NaN]){
  const input=fixture();change(input);assert.throws(()=>new GlobalShearVerification().calculate(input));
 }
});
test('building coordination evaluates wall resistances once and publishes neither half on failure',()=>{
 let calls=0;const i=fixture(),local={calculate:()=>{calls++;return {...i.local,calculationVersion:'local-shear/1',warnings:[]};}};
 const request={analysis:{levels:i.levels,engines:[{engine:'opensees',cases:i.cases}]}};
 const result=new BuildingShearVerification(local).calculate(request);
 assert.equal(calls,1);assert.equal(result.calculationVersion,'building-shear/3');assert.equal(result.global.rows.length,6);
 assert.ok(result.warnings.some(w=>w.includes('Corte global no conforme')));
});

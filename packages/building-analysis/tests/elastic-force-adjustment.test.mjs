import test from 'node:test';
import assert from 'node:assert/strict';
import {adjustedElasticForces} from '../dist/index.js';
const levels=['N1','N2','N3','N4'];
const stack=(direction,values)=>values.map(([shear,moment],i)=>({wallId:'M1',levelId:levels[i],direction,station:'bottom',shear,moment}));
const pairs=actions=>actions.map(a=>[a.shear,a.moment]);
test('unset, the forces are as analysed',()=>{
 const actions=stack('x',[[10,40],[12,20],[5,8],[-1,-0.5]]);
 assert.deepEqual(pairs(adjustedElasticForces(actions,levels,'x')),pairs(actions));
});
test('envelope: storey i+1 takes Ve and Me of storey i when larger, each on its own, cascading up',()=>{
 const actions=stack('x',[[10,40],[12,20],[5,30],[-1,-0.5]]);
 assert.deepEqual(pairs(adjustedElasticForces(actions,levels,'x',{envelope:true})),[[10,40],[10,20],[5,20],[-1,-0.5]]);
});
test('zeros come after the envelope and only along the earthquake',()=>{
 const along=stack('x',[[10,40],[8,20],[-2,6],[-1,-0.5]]);
 assert.deepEqual(pairs(adjustedElasticForces(along,levels,'x',{envelope:true,zeroNegative:true})),[[10,40],[8,20],[0,6],[0,0]]);
 const across=stack('x',[[-3,-9],[-4,2],[1,1],[-0.5,0]]);
 assert.deepEqual(pairs(adjustedElasticForces(across,levels,'y',{zeroNegative:true})),pairs(across),'a wall in X under Sy keeps its negatives');
 assert.deepEqual(pairs(adjustedElasticForces(across,levels,'y',{envelope:true})),[[-3,-9],[-3,2],[1,1],[-0.5,0]],'across, compared by size and keeping the sign');
});
test('order of the input is kept and every wall is its own stack',()=>{
 const actions=[...stack('x',[[3,3],[1,1],[0,0],[0,0]]),...stack('x',[[2,2],[9,9],[0,0],[0,0]]).map(a=>({...a,wallId:'M2'}))].reverse();
 const out=adjustedElasticForces(actions,levels,'x',{envelope:true});
 assert.deepEqual(out.map(a=>a.wallId+a.levelId),actions.map(a=>a.wallId+a.levelId));
 assert.equal(out.find(a=>a.wallId==='M1'&&a.levelId==='N2').shear,1);assert.equal(out.find(a=>a.wallId==='M2'&&a.levelId==='N2').shear,2);
});

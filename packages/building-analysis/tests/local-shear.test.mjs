import test from 'node:test';
import assert from 'node:assert/strict';
import {LocalShearVerification} from '../dist/index.js';
function fixture(){
 const wall=(levelId,dead,live)=>({tag:'M1X',levelId,direction:'x',wallLength:3,effectiveThickness:.15,serviceDeadLoad:dead,serviceLiveLoad:live});
 const actions=(shear,moment)=>['N1','N2'].map(levelId=>({wallId:'M1X',levelId,direction:'x',station:'bottom',shear,moment}));
 return {input:{seismicLiveLoadFactor:.25,masonryUnit:{material:'clay'}},metering:{masonryProperties:{masonryShearStrengthMpa:.5},levels:[{id:'N1',seismicWeight:99999}]},verification:{axialByLevel:[wall('N1',100,20),wall('N2',50,10)]},analysis:{seismic:{level:'moderate'},engines:[{engine:'opensees',cases:[{caseId:'SX+',converged:true,wallActions:actions(30,180)},{caseId:'SX-',converged:true,wallActions:actions(25,300)}]}]}};
}
test('Pg comes from full gravitational weights with reduced live load, not diaphragm masses',()=>{
 const input=fixture(),before=JSON.stringify(input),result=new LocalShearVerification().calculate(input);
 assert.equal(result.rows[0].gravity,105);assert.equal(result.rows[1].gravity,52.5);
 assert.equal(result.rows[0].capacity,80.4);assert.equal(result.rows[0].alpha,.5);
 assert.equal(JSON.stringify(input),before);
});
test('governing rows keep Ve and Me paired from their actual case, per engine and story',()=>{
 const input=fixture();input.analysis.engines.push({...input.analysis.engines[0],engine:'etabs'});
 const result=new LocalShearVerification().calculate(input);
 assert.equal(result.rows.length,8);assert.equal(result.summary.length,4);
 assert.ok(result.summary.every(row=>row.caseId==='SX-'&&row.shear===25&&row.moment===300));
});
test('severe, nonconvergent, duplicate, mismatched and missing actions are rejected without partial publication',()=>{
 for(const change of [i=>i.analysis.seismic.level='severe',i=>i.analysis.engines[0].cases[0].converged=false,i=>i.analysis.engines[0].cases[0].wallActions.pop(),i=>i.analysis.engines[0].cases[0].wallActions.push(i.analysis.engines[0].cases[0].wallActions[0]),i=>i.analysis.engines[0].cases[0].wallActions[0].direction='y']){
  const input=fixture();change(input);assert.throws(()=>new LocalShearVerification().calculate(input));
 }
});
test('the severe earthquake comes from the first storey of the same wall and case: Vm1/Ve1 between 2 and 3',()=>{
 const input=fixture();input.input.levels=[{id:'N2',elevation:5.2},{id:'N1',elevation:2.6}];for(const c of input.analysis.engines[0].cases)c.direction='x';
 const result=new LocalShearVerification().calculate(input);
 const n1=result.rows.find(row=>row.levelId==='N1'&&row.caseId==='SX+'),n2=result.rows.find(row=>row.levelId==='N2'&&row.caseId==='SX+');
 const expected=Math.max(2,Math.min(3,n1.capacity/n1.shear));
 assert.equal(n1.amplification,expected);assert.equal(n2.amplification,expected,'the upper storey takes the factor of the first');
 assert.equal(n2.ultimateShear,n2.shear*expected);assert.equal(n2.ultimateMoment,n2.moment*expected);
 assert.equal(n1.cracked,true,'the first storey is designed cracked');
 assert.equal(n2.cracked,n2.ultimateShear>=n2.capacity);
});

test('a case of the other direction is not amplified, and a wall without first-storey shear in its own is an error',()=>{
 const across=fixture();across.input.levels=[{id:'N1',elevation:2.6},{id:'N2',elevation:5.2}];for(const c of across.analysis.engines[0].cases)c.direction='y';
 const rows=new LocalShearVerification().calculate(across).rows;
 assert.ok(rows.every(row=>row.amplification===undefined&&row.ultimateShear===undefined&&row.cracked===undefined));
 const none=fixture();none.input.levels=[{id:'N1',elevation:2.6},{id:'N2',elevation:5.2}];for(const c of none.analysis.engines[0].cases){c.direction='x';for(const a of c.wallActions)if(a.levelId==='N1')a.shear=0;}
 assert.throws(()=>new LocalShearVerification().calculate(none),/Sin cortante elástico en el primer piso/);
});

test('the engineer may leave the first storey to Vu ≥ Vm like the others',()=>{
 const input=fixture();input.input.levels=[{id:'N1',elevation:2.6},{id:'N2',elevation:5.2}];input.firstStoryCracked=false;for(const c of input.analysis.engines[0].cases)c.direction='x';
 const n1=new LocalShearVerification().calculate(input).rows.find(row=>row.levelId==='N1');
 assert.equal(n1.cracked,n1.ultimateShear>=n1.capacity);
});
test('the engineer\'s treatment of elastic forces is applied before the check, and the severe earthquake follows it',()=>{
 const input=fixture();input.input.levels=[{id:'N1',elevation:2.6},{id:'N2',elevation:5.2}];input.elasticForces={envelope:true};
 for(const c of input.analysis.engines[0].cases){c.direction='x';c.wallActions.find(a=>a.levelId==='N2').shear*=2;}
 const base=Object.fromEntries(input.analysis.engines[0].cases.map(c=>[c.caseId,Math.abs(c.wallActions.find(a=>a.levelId==='N1').shear)]));
 const result=new LocalShearVerification().calculate(input);
 for(const row of result.rows)assert.equal(row.shear,base[row.caseId],'N2 takes the smaller Ve of N1');
 assert.equal(result.calculationVersion,'local-shear/3');
});

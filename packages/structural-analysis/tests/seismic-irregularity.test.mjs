import test from 'node:test';
import assert from 'node:assert/strict';
import { SeismicReductionFactor,StaticSeismicLoadService } from '../dist/index.js';

const options={edition:'2026',level:'moderate',zoneFactor:.45,useFactor:1,soilFactor:1,amplificationFactor:2.5,reductionFactor:6,periodSeconds:.2,caseNames:{x:'SX',y:'SY'}};
const mass={totalWeight:100,levels:[{id:'N1',result:{totalWeight:60}},{id:'N2',result:{totalWeight:40}}]};
const levels=[{id:'N1',elevation:3},{id:'N2',elevation:6}];
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-10,`${a} != ${b}`);

test('irregularities multiply the moderate base factor once and reach both seismic load directions',()=>{
 const regular=StaticSeismicLoadService.calculate(mass,levels,0,options);
 const input={...options,irregularityHeightFactor:.8,irregularityPlanFactor:.85};
 const irregular=StaticSeismicLoadService.calculate(mass,levels,0,input);
 near(irregular.input.reductionFactor,4.08);
 assert.equal(irregular.reduction.baseReductionFactor,6);
 near(irregular.baseShear.baseShearKN,regular.baseShear.baseShearKN/(.8*.85));
 near(irregular.forces.reduce((sum,row)=>sum+row.forceKN,0),irregular.baseShear.baseShearKN);
 near(irregular.loadCases[0].levelLoads.reduce((sum,row)=>sum+row.fx,0),irregular.baseShear.baseShearKN);
 near(irregular.loadCases[1].levelLoads.reduce((sum,row)=>sum+row.fy,0),irregular.baseShear.baseShearKN);
 assert.equal(input.reductionFactor,6);
 near(SeismicReductionFactor.resolve({...options,irregularityPlanFactor:.85}).reductionFactor,5.1);
 near(SeismicReductionFactor.resolve({...options,level:'severe',reductionFactor:3,irregularityPlanFactor:.85}).reductionFactor,2.55);
 assert.equal(regular.input.reductionFactor,6);
});

test('invalid Ia/Ip and a pre-multiplied base R are rejected',()=>{
 for(const field of ['irregularityHeightFactor','irregularityPlanFactor'])for(const value of [0,-.5,1.01,NaN,Infinity]){
  assert.throws(()=>SeismicReductionFactor.resolve({...options,[field]:value}),/Ia|Ip/);
 }
 assert.throws(()=>SeismicReductionFactor.resolve({...options,reductionFactor:5.1,irregularityPlanFactor:.85}),/base factor/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {SpatialWideColumnModelAssembler} from '../dist/index.js';
import {SimplifiedMasonryStrategy} from '@app-alba/structural-core';
import {spatialSampleInput} from './fixture.mjs';

const assembled=()=>new SpatialWideColumnModelAssembler().assemble(spatialSampleInput());

test('the simplified method: cantilever walls on rigid diaphragms, in equilibrium and as OpenSees without lintels',async()=>{
 const result=await new SimplifiedMasonryStrategy().analyze(assembled());
 assert.equal(result.engine,'simplified');
 assert.match(result.diagnostics[0],/no considera el acoplamiento/);
 for(const item of result.cases){
  assert.ok(item.converged);
  assert.ok(item.equilibriumError<1e-9,`${item.caseId} ${item.equilibriumError}`);
  for(const action of item.wallActions)assert.equal(action.axial,0);
 }
 const sx=result.cases.find(item=>item.caseId==='SX');
 // The same top displacement OpenSees gives the model without its lintels: 7.942e-3 m.
 assert.ok(Math.abs(sx.levels.at(-1).ux-7.942e-3)<1e-5,`${sx.levels.at(-1).ux}`);
 // A wall's shear grows down the building, its moment by the heights.
 const wall=sx.wallActions.filter(action=>action.wallId===sx.wallActions[0].wallId);
 for(let k=1;k<wall.length;k++){
  assert.ok(wall[k-1].shear>=wall[k].shear-1e-9);
  assert.ok(wall[k-1].moment>wall[k].moment);
 }
});

test('the simplified method takes neither the modal spectral analysis nor integrated sills',async()=>{
 const model=assembled();
 await assert.rejects(new SimplifiedMasonryStrategy().analyze({...model,modalSpectral:{}}),/estático/);
 await assert.rejects(new SimplifiedMasonryStrategy().analyze({...model,sillFrames:[{}]}),/24\.4/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {AnalysisEngineFactory} from '../dist/engines/AnalysisEngineFactory.js';

test('engine registry constructs only the selected adapter and preserves its lifecycle',async()=>{
  const calls=[];
  const context={project:{id:'test'}};
  const factory=new AnalysisEngineFactory()
    .register('etabs',async received=>{assert.equal(received,context);calls.push('etabs');return {strategy:{engine:'etabs'},close:()=>calls.push('close')};})
    .register('opensees',async()=>{throw new Error('Unselected engine loaded');});
  const handle=await factory.create('etabs',context);
  assert.equal(handle.strategy.engine,'etabs');
  await handle.close();
  assert.deepEqual(calls,['etabs','close']);
  assert.throws(()=>factory.register('etabs',async()=>handle),/ya esta registrado/);
  assert.throws(()=>factory.create('sap2000',context),/no registrado/);
});

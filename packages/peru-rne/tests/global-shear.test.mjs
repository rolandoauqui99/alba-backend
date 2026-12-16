import assert from 'node:assert/strict';
import test from 'node:test';
import {E070GlobalShearMath} from '../dist/e070/edition-2006/GlobalShearMath.js';
test('global strength and elastic threshold use inclusive dimensionally invariant limits',()=>{
 const rule=new E070GlobalShearMath();
 for(const scale of [1e-6,1,1e6]){
  assert.equal(rule.severeFromModerate(50*scale),100*scale);
  assert.equal(rule.evaluate(100*scale,100*scale).status,'pass');
  assert.equal(rule.evaluate(99*scale,100*scale).status,'fail');
  assert.equal(rule.evaluate(300*scale,100*scale).elastic,true);
  assert.equal(rule.evaluate(299*scale,100*scale).elastic,false);
 }
 assert.equal(rule.evaluate(100,0).elastic,true);
 for(const args of [[0,1],[NaN,1],[1,-1],[1,Infinity]])assert.throws(()=>rule.evaluate(...args));
});

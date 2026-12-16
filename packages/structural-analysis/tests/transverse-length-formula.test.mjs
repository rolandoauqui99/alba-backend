import test from 'node:test';
import assert from 'node:assert/strict';
import {transverseLengthFormulaAdapter} from '../dist/adapters/TransverseLengthFormula.js';
test('adapter preserves constant lengths and formulas across coherent input scales',()=>{
 for(const [lengthUnit,expression] of [['m','0.5'],['cm','50'],['mm','500']])assert.equal(transverseLengthFormulaAdapter({lengthUnit,expression})(.13,2,{longitudinalLength:4}),.5);
 for(const lengthUnit of ['m','cm','mm'])assert.ok(Math.abs(transverseLengthFormulaAdapter({lengthUnit,expression:'min(L/2,max(6*t,Lnr/4))'})(.13,2,{longitudinalLength:4})-.78)<1e-12);
});

import {defaultTransverseLengthLimiter} from '../dist/sources/AutoCadSpatialModelSource.js';
test('projects without a configured expression retain their previous limiter',()=>{
 for(const [t,lnr] of [[.13,.4],[.13,2],[.24,8]])assert.equal(defaultTransverseLengthLimiter(t,lnr),Math.min(lnr/2,Math.max(6*t,lnr/4)));
});

test('longitudinal thickness uses the same input scale as the other length variables',()=>{
 for(const lengthUnit of ['m','cm','mm']){
  const evaluate=transverseLengthFormulaAdapter({lengthUnit,expression:'6*tl'});
  assert.ok(Math.abs(evaluate(.24,3,{longitudinalLength:4,longitudinalThickness:.13})-.78)<1e-12);
 }
});

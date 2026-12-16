import test from 'node:test';
import assert from 'node:assert/strict';
import {masonryElasticModuli} from '../dist/numeric/MasonryElasticity.js';
import {e070_2006} from '../dist/index.js';
test('E070 24.7 coefficients are stress-unit independent and match the existing normative adapter',()=>{
 for(const [material,factor] of [['clay',500],['calciumSilicate',600],['concrete',700]]){
  for(const strength of [6.5,6500,6500/9.80665]){
   const result=masonryElasticModuli(material,strength);
   assert.equal(result.elasticModulus,factor*strength);assert.equal(result.shearModulus,.4*result.elasticModulus);
  }
  const legacy=e070_2006.analysis.elasticProperties(material,6.5),numeric=masonryElasticModuli(material,6.5);
  assert.equal(legacy.elasticModulusMpa,numeric.elasticModulus);assert.equal(legacy.shearModulusMpa,numeric.shearModulus);
 }
});

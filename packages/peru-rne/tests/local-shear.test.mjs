import test from 'node:test';
import assert from 'node:assert/strict';
import {E070LocalShearMath} from '../dist/e070/edition-2006/LocalShearMath.js';
const rule=new E070LocalShearMath();
const input={material:'clay',shearStrength:500,length:3,thickness:.15,gravity:100,shear:30,moment:180};
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-9*Math.max(1,Math.abs(b)),`${a} != ${b}`);
test('E070 worked calculation and material coefficients',()=>{
 const r=rule.evaluate(input);near(r.alpha,.5);near(r.capacity,79.25);near(r.allowable,43.5875);assert.equal(r.status,'pass');
 near(rule.evaluate({...input,material:'calciumSilicate'}).capacity,62.375);
 assert.equal(rule.evaluate({...input,shear:300}).status,'fail');
});
test('consistent arbitrary systems preserve the check and dimensionless factors',()=>{
 const r=rule.evaluate(input);
 for(const [f,l] of [[1000,1000],[1/9.80665,1],[7,3]]){const q=rule.evaluate({...input,shearStrength:input.shearStrength*f/l**2,length:input.length*l,thickness:input.thickness*l,gravity:input.gravity*f,shear:input.shear*f,moment:input.moment*f*l});near(q.capacity,r.capacity*f);near(q.alpha,r.alpha);near(q.utilization,r.utilization);assert.equal(q.status,r.status);}
});
test('signs, limiting slenderness, zero moment and invalid tension are explicit',()=>{
 near(rule.evaluate({...input,shear:-30,moment:-180}).capacity,rule.evaluate(input).capacity);
 near(rule.evaluate({...input,moment:1e8}).alpha,1/3);near(rule.evaluate({...input,moment:0}).alpha,1);
 near(rule.evaluate({...input,shear:0,moment:0}).alpha,1/3);
 assert.throws(()=>rule.evaluate({...input,gravity:-1}),/Invalid/);
});

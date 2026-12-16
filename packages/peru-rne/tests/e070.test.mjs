import assert from 'node:assert/strict';
import test from 'node:test';

import { E070_2006, units } from '../dist/index.js';

const e070 = new E070_2006();

test('identifies the legally approved edition', () => {
  assert.equal(e070.source.edition, '2006');
  assert.equal(e070.source.legalInstrument, 'DS 011-2006-VIVIENDA');
});

test('keeps Table 1 classification separate from Table 9 masonry properties', () => {
  assert.deepEqual(e070.materials.unitClassLimits('Ladrillo IV'), {
    variationPercent: [4, 3, 2],
    warpageMm: 4,
    compressiveStrengthMpa: 12.7,
  });
  assert.deepEqual(e070.materials.table9Properties('clay-king-kong-industrial'), {
    id: 'clay-king-kong-industrial',
    rawMaterial: 'clay',
    denomination: 'King Kong Industrial',
    unitCompressiveStrengthMpa: 14.2,
    masonryCompressiveStrengthMpa: 6.4,
    masonryShearStrengthMpa: 0.8,
    reinforcedMasonryOnly: false,
  });
});

test('checks minimum wall thickness by seismic zone', () => {
  const pass = e070.minimumRequirements.checkWallThickness({
    seismicZone: 3,
    clearHeightM: 2.4,
    effectiveThicknessM: 0.13,
  });
  const fail = e070.minimumRequirements.checkWallThickness({
    seismicZone: 3,
    clearHeightM: 2.8,
    effectiveThicknessM: 0.13,
  });
  assert.equal(pass.status, 'pass');
  assert.equal(fail.status, 'fail');
  assert.ok(Math.abs(fail.limit.value - 0.14) < 1e-12);
});

test('accepts explicit units without changing the physical result', () => {
  const metric = e070.minimumRequirements.checkWallThickness({
    seismicZone: 3,
    clearHeightM: units.quantity(240, 'cm'),
    effectiveThicknessM: units.quantity(130, 'mm'),
  });
  assert.equal(metric.status, 'pass');
  assert.ok(Math.abs(metric.demand.value - 0.13) < 1e-12);

  const canonical = e070.analysis.crackingShear({
    material: 'clay', vmMpa: 0.5, wallThicknessM: 0.13, wallLengthM: 3,
    axialDeadLoadKN: 100, elasticShearKN: 30, elasticMomentKNm: 120,
  });
  const converted = e070.analysis.crackingShear({
    material: 'clay',
    vmMpa: units.quantity(units.convert(0.5, 'MPa', 'kgf/cm2'), 'kgf/cm2'),
    wallThicknessM: units.quantity(13, 'cm'),
    wallLengthM: units.quantity(3000, 'mm'),
    axialDeadLoadKN: units.quantity(units.convert(100, 'kN', 'tf'), 'tf'),
    elasticShearKN: units.quantity(units.convert(30, 'kN', 'tf'), 'tf'),
    elasticMomentKNm: units.quantity(units.convert(120, 'kN-m', 'tf-m'), 'tf-m'),
  });
  assert.ok(Math.abs(converted - canonical) < 1e-9);
});

test('computes masonry elastic properties and cracking shear', () => {
  assert.deepEqual(e070.analysis.elasticProperties('clay', 5), {
    elasticModulusMpa: 2500,
    shearModulusMpa: 1000,
  });
  const vm = e070.analysis.crackingShear({
    material: 'clay',
    vmMpa: 0.5,
    wallThicknessM: 0.13,
    wallLengthM: 3,
    axialDeadLoadKN: 100,
    elasticShearKN: 30,
    elasticMomentKNm: 120,
  });
  assert.ok(Math.abs(vm - 96.125) < 1e-9);
});

test('interpolates out-of-plane moment coefficients', () => {
  assert.equal(e070.outOfPlane.momentCoefficient(3, 2), 0.125);
  assert.ok(Math.abs(e070.outOfPlane.momentCoefficient(1, 1.1) - 0.0553) < 1e-10);
});

test('reports failures without hiding manual checks', () => {
  const report = e070.report([
    e070.analysis.checkStoryDrift(0.006),
    e070.construction.inspectionRequired(),
  ]);
  assert.equal(report.compliant, false);
  assert.equal(report.summary.fail, 1);
  assert.equal(report.summary.manual, 1);
});

test('designs a confined column using strength and geometric minima', () => {
  const result = e070.confinedMasonry.designColumn({
    shearKN: 20,
    tensionKN: 10,
    concreteStrengthMpa: 21,
    steelYieldMpa: 420,
    frictionCoefficient: 0.8,
    wallThicknessM: 0.13,
    providedConcreteAreaMm2: 20_000,
    providedSteelAreaMm2: 500,
  });
  assert.equal(result.requiredConcreteAreaMm2, 19_500);
  assert.equal(result.checks[0].status, 'pass');
});

test('a value at the limit is not lost to the rounding of drawing coordinates', () => {
  const check = (effectiveThicknessM) => e070.minimumRequirements.checkWallThickness({ effectiveThicknessM, clearHeightM: 2.6, seismicZone: 4 }).status;
  assert.equal(check(100.13 - 100), 'pass');
  assert.equal(check(5.87 - 5.74), 'pass');
  assert.equal(check(8000000.13 - 8000000), 'pass');
  assert.equal(check(0.1299), 'fail', 'a tenth of a millimetre short is a real shortfall');
});

test('the density and axial limits take the same care', async () => {
  const { E070MinimumRequirementsMath } = await import('../dist/e070/edition-2006/MinimumRequirementsMath.js');
  const math = new E070MinimumRequirementsMath();
  assert.equal(math.meetsMinimum(0.1 + 0.2 - 1e-12, 0.3), true);
  assert.equal(math.meetsMinimum(0.2999, 0.3), false);
  assert.equal(math.withinMaximum(0.3 + 1e-12, 0.3), true);
  assert.equal(math.withinMaximum(0.3001, 0.3), false);
});


test('all normative report entry points share the relative comparison and preserve unrounded numbers',async()=>{
 const {NormRuleEngine,checkMinimum,checkMaximum}=await import('../dist/core/rules.js');
 const engine=new NormRuleEngine({code:'RNE-E.070',edition:'2006',legallyApprovedBy:'test'});
 for(const scale of [1e-3,1,1000]){
  const actual=(100.13-100)*scale,limit=.13*scale;
  for(const report of [checkMinimum('19.1','Espesor',actual,limit,'m'),engine.minimum('19.1','Espesor',actual,limit,'m')]){
   assert.equal(report.status,'pass');assert.equal(report.demand.value,actual);assert.equal(report.limit.value,limit);
  }
  assert.equal(engine.minimum('19.1','Espesor',.12999*scale,limit,'m').status,'fail');
  assert.equal(engine.maximum('x','Máximo',(.13+1e-14)*scale,limit,'m').status,checkMaximum('x','Máximo',(.13+1e-14)*scale,limit,'m').status);
 }
});


test('actual imported M13Y and M15Y residual passes only the geometric precision policy and retains raw dimensions',async()=>{
 const raw=0.12999938105667752;
 const report=e070.minimumRequirements.checkWallThickness({effectiveThicknessM:raw,clearHeightM:2.6,seismicZone:3});
 assert.equal(report.status,'pass');assert.equal(report.demand.value,raw);assert.equal(report.limit.value,.13);
 assert.equal(report.details.withinGeometryTolerance,true);
 assert.equal(report.details.geometryRelativeTolerance,1e-5);
 assert.equal(e070.minimumRequirements.checkWallThickness({effectiveThicknessM:raw,clearHeightM:2.6,seismicZone:3,geometryRelativeTolerance:0}).status,'fail');
 assert.equal(e070.minimumRequirements.checkWallThickness({effectiveThicknessM:.12999,clearHeightM:2.6,seismicZone:3}).status,'fail');
 const {meetsGeometricMinimum,meetsMinimum}=await import('../dist/numeric/limits.js');
 for(const scale of [1e-3,1,1000]){assert.equal(meetsGeometricMinimum(raw*scale,.13*scale),true);assert.equal(meetsGeometricMinimum(.12999*scale,.13*scale),false);assert.equal(meetsMinimum(raw*scale,.13*scale),false,'other checks retain the original precision');}
 assert.throws(()=>meetsGeometricMinimum(raw,.13,-1),RangeError);
});

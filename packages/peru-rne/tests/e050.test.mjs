import assert from 'node:assert/strict';
import test from 'node:test';

import { E050ShallowFoundations2018, E050_2018_DISTORTION_LIMITS, E050_2018_SOURCE } from '../dist/index.js';

const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9 * Math.max(1, Math.abs(expected)), `${actual} ≠ ${expected}`);
// The same rules in kN and m, and in N and mm: no unit is built in.
const metres = new E050ShallowFoundations2018({ force: 'kN', length: 'm' });
const millimetres = new E050ShallowFoundations2018({ force: 'N', length: 'mm' });

test('identifies the edition in force', () => {
  assert.equal(E050_2018_SOURCE.legalInstrument, 'RM 406-2018-VIVIENDA');
  assert.equal(metres.checkDepth(1).code, 'RNE-E.050');
});

test('21 and 22.2: the allowable pressure is the least of capacity over its safety factor and the settlement pressure', () => {
  near(metres.allowablePressure({ ultimateCapacity: 600, loading: 'static' }), 200);
  near(metres.allowablePressure({ ultimateCapacity: 600, loading: 'seismic' }), 240);
  assert.equal(metres.allowablePressure({ ultimateCapacity: 600, settlementPressure: 150, loading: 'static' }), 150);
  assert.throws(() => metres.allowablePressure({ loading: 'static' }), /22\.2/);
});

test('26.2: at least 0,80 m in any units, except on rock', () => {
  assert.equal(metres.minimumDepth, 0.8);
  assert.equal(millimetres.minimumDepth, 800);
  assert.equal(metres.checkDepth(0.8).status, 'pass');
  assert.equal(millimetres.checkDepth(600).status, 'fail');
  assert.equal(metres.checkDepth(0.4, true).status, 'manual');
});

test('28.2: each side shortened by twice its eccentricity; none left when the load falls outside', () => {
  assert.deepEqual(metres.effectiveDimensions(0.6, 4, 100, 0, 50), { width: 0.6, length: 3, area: 0.6 * 3 });
  assert.equal(metres.effectiveDimensions(0.6, 4, 100, 0, 250).area, 0);
  assert.equal(metres.pressure(60, 0), undefined);
});

test('pressure checks as ratios, distortion, and Table 8 in its order', () => {
  assert.equal(metres.checkPressure(60, 0.6, 120, 'static').status, 'pass', '100 kN/m² of 120');
  const over = metres.checkPressure(78, 0.6, 120, 'seismic');
  assert.equal(over.status, 'fail');
  near(over.demand.value, 130 / 120);
  assert.equal(metres.checkPressure(60, 0, 120, 'seismic').status, 'fail', 'outside the footing');
  assert.equal(metres.checkDistortion(1 / 600, 1 / 500).status, 'pass');
  assert.equal(E050_2018_DISTORTION_LIMITS.length, 8);
  assert.equal(E050_2018_DISTORTION_LIMITS.find((row) => row.id === 'no-cracks').limit, 1 / 500);
});

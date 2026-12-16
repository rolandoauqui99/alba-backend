import assert from 'node:assert/strict';
import test from 'node:test';
import { CONSISTENT_DIMENSIONS, ConsistentUnitSystem, ConsistentUnitSystems, convertTemperature, convertTemperatureDifference, units } from '../dist/index.js';

const close = (actual, expected, tolerance = 1e-12) => assert.ok(Math.abs(actual - expected) <= tolerance * Math.max(1, Math.abs(expected)), `${actual} != ${expected}`);
const { N_mm, kN_m, tf_m } = ConsistentUnitSystems;

test('derived units follow F^a·L^b of the selected force and length', () => {
  assert.equal(tf_m.label('force'), 'tf');
  assert.equal(tf_m.label('area'), 'm²');
  assert.equal(tf_m.label('volume'), 'm³');
  assert.equal(tf_m.label('inertia'), 'm⁴');
  assert.equal(tf_m.label('moment'), 'tf·m');
  assert.equal(tf_m.label('lineLoad'), 'tf/m');
  assert.equal(tf_m.label('stress'), 'tf/m²');
  assert.equal(tf_m.label('volumetricWeight'), 'tf/m³');
  assert.equal(tf_m.label('translationalStiffness'), 'tf/m');
  assert.equal(tf_m.label('rotationalStiffness'), 'tf·m/rad');
  assert.equal(tf_m.label('mass'), 'tf·s²/m');
  assert.equal(tf_m.label('massDensity'), 'tf·s²/m⁴');
  assert.equal(tf_m.label('acceleration'), 'm/s²');
  assert.equal(tf_m.label('plateMoment'), 'tf·m/m');
  assert.equal(tf_m.asciiLabel('moment'), 'tf-m');
  assert.equal(tf_m.asciiLabel('stress'), 'tf/m2');
});

test('factors come from the shared registry', () => {
  close(tf_m.factor('force'), units.convert(1, 'tf', 'N'));
  close(tf_m.factor('stress'), units.convert(1, 'tf/m2', 'Pa'));
  close(N_mm.factor('stress'), units.convert(1, 'MPa', 'Pa'));
  close(kN_m.factor('volumetricWeight'), units.convert(1, 'kN/m3', 'N/m3'));
});

test('the same physical quantity is equivalent in N–mm, kN–m and tf–m', () => {
  // A 2.5 MPa stress, a 120 kN·m moment and a 30 kN/m line load.
  const quantities = [['stress', 2.5e6], ['moment', 120e3], ['lineLoad', 30e3], ['inertia', 0.0125], ['rotationalStiffness', 4.2e7], ['mass', 1500]];
  for (const [dimension, si] of quantities) {
    const values = [N_mm, kN_m, tf_m].map((system) => system.fromSI(si, dimension));
    for (const [index, system] of [N_mm, kN_m, tf_m].entries()) close(system.toSI(values[index], dimension), si);
    close(N_mm.convertTo(values[0], dimension, tf_m), values[2]);
    close(tf_m.convertTo(values[2], dimension, kN_m), values[1]);
  }
  close(kN_m.convertTo(1, 'stress', N_mm), 1e-3);
  close(kN_m.convertTo(1, 'moment', N_mm), 1e6);
});

test('mass is F·s²/L so that F = m·a holds in every system', () => {
  for (const system of [N_mm, kN_m, tf_m]) {
    const mass = system.fromSI(1000, 'mass');
    const acceleration = system.fromSI(9.80665, 'acceleration');
    close(system.toSI(mass * acceleration, 'force'), 9806.65);
  }
  close(kN_m.fromSI(1000, 'mass'), 1);
  assert.deepEqual(CONSISTENT_DIMENSIONS.mass, { force: 1, length: -1, time: 2 });
});

test('temperatures convert affinely; differences without offset', () => {
  close(convertTemperature(25, 'C', 'K'), 298.15);
  close(convertTemperature(212, 'F', 'C'), 100);
  close(convertTemperature(0, 'K', 'F'), -459.67);
  close(convertTemperatureDifference(10, 'C', 'F'), 18);
  close(convertTemperatureDifference(18, 'F', 'K'), 10);
  assert.throws(() => convertTemperature(-300, 'C', 'K'), /absolute zero/);
});

test('rejects units that are not force or length', () => {
  assert.throws(() => new ConsistentUnitSystem({ force: 'm', length: 'm' }), /not a/);
});

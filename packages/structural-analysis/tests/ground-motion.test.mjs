import test from 'node:test';
import assert from 'node:assert/strict';
import { parseRecordFile, RECORD_FORMAT, STANDARD_GRAVITY, strongMotionSteps } from '@app-alba/structural-core/seismic/timeHistory/GroundMotion';
import { responseSpectrum } from '@app-alba/structural-core/seismic/timeHistory/ResponseSpectrum';
import { scaleRecords } from '@app-alba/structural-core/seismic/timeHistory/RecordScaling';

/** An independent check: average-acceleration Newmark on the motion resampled 50 times finer. */
function newmarkPeak(accelerations, dt, period, damping, refine = 50) {
  const w = 2 * Math.PI / period, k = w * w, c = 2 * damping * w, h = dt / refine;
  let u = 0, v = 0, acc = 0, peak = 0;
  const ground = (t) => { const i = Math.min(Math.floor(t / dt), accelerations.length - 2), f = t / dt - i; return accelerations[i] * (1 - f) + accelerations[i + 1] * f; };
  acc = -ground(0) - c * v - k * u;
  const keff = k + 2 * c / h + 4 / (h * h);
  for (let n = 1; n <= (accelerations.length - 1) * refine; n++) {
    const p = -ground(n * h), du = (p + (4 / (h * h)) * u + (4 / h) * v + acc + c * ((2 / h) * u + v)) / keff;
    const nv = 2 * (du - u) / h - v, na = 4 * (du - u) / (h * h) - 4 * v / h - acc;
    u = du; v = nv; acc = na; peak = Math.max(peak, Math.abs(u));
  }
  return k * peak;
}

const signal = (n, dt) => Array.from({ length: n }, (_, i) => { const t = i * dt; return 2.5 * Math.sin(2 * Math.PI * 1.7 * t) * Math.exp(-0.15 * t) + 1.2 * Math.sin(2 * Math.PI * 4.3 * t + 0.4) + 0.6 * Math.cos(2 * Math.PI * 0.6 * t); });

test('the response spectrum, exact between samples, matches a fine independent integration', () => {
  const dt = 0.02, motion = { dt, accelerations: signal(600, dt) };
  for (const period of [0.05, 0.2, 0.5, 1, 2.5]) {
    const [exact] = responseSpectrum(motion, [period], 0.05), check = newmarkPeak(motion.accelerations, dt, period, 0.05);
    assert.ok(Math.abs(exact.acceleration - check) <= 2e-3 * check, `T = ${period}: ${exact.acceleration} vs ${check}`);
  }
  assert.equal(responseSpectrum(motion, [0], 0.05)[0].acceleration, Math.max(...motion.accelerations.map(Math.abs)), 'T = 0 is the peak ground acceleration');
  // A push that rises linearly over one step and stays: without damping its peak is the ramp's dynamic load
  // factor, 1 + |sin(π·tr/T)| / (π·tr/T), exactly.
  const step = { dt: 0.01, accelerations: Array.from({ length: 2000 }, (_, i) => (i ? 1 : 0)) }, x = Math.PI * 0.01 / 0.1;
  assert.ok(Math.abs(responseSpectrum(step, [0.1], 0)[0].acceleration - (1 + Math.sin(x) / x)) < 1e-4);
});

const file = (header, rows = ['10 20', '-5 0.5', '1.5E+00 -2']) => [...header, 'x y', ...rows].join('\r\n');
const base = [`formato ${RECORD_FORMAT}`, 'unidad cm/s2', 'dt 0.005'];

test('the APP ALBA record format: a header, then x and y per step, read as it is', () => {
  const pair = parseRecordFile('﻿' + file([...base, 'nombre Pisco 2007, ICA2', 'evento Pisco 2007-08-15 M8.0', 'estacion ICA2'], ['10 20', '', '-5 0.5', '1.5E+00 -2']), 'pisco.csv');
  assert.equal(pair.name, 'Pisco 2007, ICA2', 'a name may hold commas');
  assert.deepEqual([pair.event, pair.station], ['Pisco 2007-08-15 M8.0', 'ICA2']);
  assert.equal(pair.x.dt, 0.005);
  assert.deepEqual(pair.x.accelerations, [0.1, -0.05, 0.015]);
  assert.deepEqual(pair.y.accelerations, [0.2, 0.005, -0.02]);
  const g = parseRecordFile(file([`formato ${RECORD_FORMAT}`, 'unidad g', 'dt 0.01']), 'lima.csv');
  assert.equal(g.name, 'lima', 'no name: that of the file');
  assert.ok(Math.abs(g.x.accelerations[0] - 10 * STANDARD_GRAVITY) < 1e-9);
});

test('anything else is refused, saying what and where', () => {
  assert.throws(() => parseRecordFile(file(['unidad cm/s2', 'dt 0.005']), 'a.csv'), /a\.csv: no es un archivo de registro de APP ALBA/);
  assert.throws(() => parseRecordFile(file([`formato ${RECORD_FORMAT}`, 'unidad gal', 'dt 0.005'])), /"unidad" debe ser g, m\/s2 o cm\/s2/);
  assert.throws(() => parseRecordFile(file([`formato ${RECORD_FORMAT}`, 'unidad g', 'dt 0'])), /"dt" debe ser/);
  assert.throws(() => parseRecordFile(file(base, ['1 2', '3 4 5'])), /línea 6: se esperaban 2 valores \(x y\) y hay 3/);
  assert.throws(() => parseRecordFile(file(base, ['1 2', '3;4'])), /línea 6: se esperaban 2 valores/);
  assert.throws(() => parseRecordFile(file(base, ['1 2', '0,5;3'])), /línea 6/);
  assert.throws(() => parseRecordFile(file(base, ['1 2', 'a 4'])), /línea 6: los valores deben ser números/);
  assert.throws(() => parseRecordFile(base.join('\n')), /falta la línea "x y"/);
  assert.throws(() => parseRecordFile(file([...base, 'estacion X', 'estacion Y'])), /"estacion" aparece dos veces/);
  assert.throws(() => parseRecordFile(file([...base, 'tiempo 1'])), /línea 4: se esperaba una línea "clave valor"/);
  assert.throws(() => parseRecordFile(file(base, ['1 2'])), /al menos dos instantes/);
});

test('E.030 47.5 amplitude scaling: one factor per pair, the mean nowhere below the target from 0.2 T to 1.5 T', () => {
  const dt = 0.01, make = (id, gain) => ({ id, name: id, x: { dt, accelerations: signal(1500, dt).map((value) => gain * value) }, y: { dt, accelerations: signal(1500, dt).map((value, i) => 0.7 * gain * value * Math.cos(i / 50)) } });
  const pairs = [make('R1', 0.5), make('R2', 1), make('R3', 2)], T = 0.3, target = (period) => (period <= 0.6 ? 10 : 6 / period);
  const result = scaleRecords(pairs, T, target, '2026');
  assert.deepEqual(result.range, [0.2 * T, 1.5 * T]);
  assert.ok(result.minimumRatio >= 1 - 1e-12, `mean / target = ${result.minimumRatio}`);
  assert.ok(Math.abs(result.minimumRatio - 1) < 1e-9, 'raised only as much as needed');
  // Pairs of the same shape are fitted inversely to their size.
  assert.ok(Math.abs(result.pairs[0].factor / result.pairs[1].factor - 2) < 1e-9 && Math.abs(result.pairs[1].factor / result.pairs[2].factor - 2) < 1e-9);
  const [sets, mean] = result.checks;
  assert.equal(sets.status, 'fail', 'three sets: 47.1 asks for seven');
  assert.equal(mean.status, 'pass');
  assert.throws(() => scaleRecords([], T, target, '2026'), /al menos un par/);
});

test('the strong part of a record is where 5 % to 95 % of its energy arrives, from both components', () => {
  const quiet = Array.from({ length: 1000 }, () => 0.001), burst = quiet.map((value, i) => i >= 400 && i < 500 ? 1 : value);
  const { first, last } = strongMotionSteps(burst, quiet);
  assert.ok(first >= 400 && first <= 410 && last >= 490 && last < 500, `${first} to ${last}`);
  assert.deepEqual(strongMotionSteps(quiet, burst), { first, last }, 'whichever component carries it');
  assert.deepEqual(strongMotionSteps([0, 0, 0], [0, 0, 0]), { first: 0, last: 2 }, 'no energy: all of it');
});

test('the separator is any whitespace, the header included, and never the comma', () => {
  const header = [`formato\t${RECORD_FORMAT}`, 'nombre   Callao 2026 ACAPU', 'unidad cm/s2', 'dt   0.005', 'x\ty'];
  const pair = parseRecordFile([...header, '10\t20', '-5    0.5', '1.5E+00   -2', ' 3 \t4 '].join('\r\n'), 'acapu.txt');
  assert.equal(pair.name, 'Callao 2026 ACAPU', 'the value is all that follows the first separator');
  assert.deepEqual(pair.x.accelerations, [0.1, -0.05, 0.015, 0.03]);
  assert.deepEqual(pair.y.accelerations, [0.2, 0.005, -0.02, 0.04]);
  assert.throws(() => parseRecordFile([...header, '1 2', '3 4 5'].join('\n')), /línea 7: se esperaban 2 valores/);
  assert.throws(() => parseRecordFile(`formato,${RECORD_FORMAT}`), /línea 1: se esperaba una línea "clave valor"/);
  assert.throws(() => parseRecordFile([...header, '1,2'].join('\n')), /línea 6: se esperaban 2 valores \(x y\) y hay 1/);
  assert.throws(() => parseRecordFile([...header, '0,5 2'].join('\n')), /línea 6: los valores deben ser números/);
});

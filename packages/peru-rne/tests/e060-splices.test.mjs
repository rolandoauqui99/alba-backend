import assert from 'node:assert/strict';
import test from 'node:test';

import { E060TensionSplices2009, tensionSpliceClass } from '../dist/index.js';

const near = (actual, expected) => assert.ok(Math.abs(actual - expected) <= 1e-9 * Math.max(1, Math.abs(expected)), `${actual} ≠ ${expected}`);
const mm = new E060TensionSplices2009({ force: 'N', length: 'mm' });
const m = new E060TensionSplices2009({ force: 'kN', length: 'm' });
// A 5/8" bar, fy 420, f'c 21, well confined (cb/db over 2,5): ld = fy ψs db / (1,1 √f'c 2,5), ψs 0,8.
const bar = { yieldStrength: 420, diameter: 15.9, confinement: 50, topCast: false };
const ld = 420 * 0.8 * 15.9 / (1.1 * Math.sqrt(21) * 2.5);

test('12.15.1: Class A is ld and Class B 1,3 ld, ld of 12.2 for fy', () => {
  near(mm.lap(bar, 21, 'A'), ld);
  near(mm.lap(bar, 21, 'B'), 1.3 * ld);
  near(mm.lap({ ...bar, topCast: true }, 21, 'B'), 1.3 * 1.3 * ld);
});

test('12.15.1: never less than 300 mm', () => {
  near(mm.lap({ ...bar, diameter: 6 }, 21, 'A'), 300);
});

test('the same lap in kN and m', () => {
  near(m.lap({ ...bar, yieldStrength: 420000, diameter: 0.0159, confinement: 0.05 }, 21000, 'B'), 1.3 * ld / 1000);
});

test('12.15.2: Class A only with twice the steel and half of it spliced', () => {
  assert.equal(tensionSpliceClass(2, 0.5), 'A');
  assert.equal(tensionSpliceClass(1.9, 0.5), 'B');
  assert.equal(tensionSpliceClass(2.5, 1), 'B');
});

test('12.14.2.1: no lap splice of bars over 1 3/8"', () => {
  assert.equal(mm.check(25.4).status, 'pass');
  assert.equal(mm.check(43).status, 'fail');
});

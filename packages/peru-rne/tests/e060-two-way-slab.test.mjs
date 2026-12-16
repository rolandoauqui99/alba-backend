import assert from 'node:assert/strict';
import test from 'node:test';

import { E060TwoWaySlab2009, NEGATIVE, POSITIVE_DEAD, POSITIVE_LIVE, coefficients, twoWayCase } from '../dist/index.js';

const near = (actual, expected, tolerance = 1e-9) => assert.ok(Math.abs(actual - expected) <= tolerance * Math.max(1, Math.abs(expected)), `${actual} ≠ ${expected}`);

test('the nine cases by their continuous long and short edges', () => {
  assert.deepEqual([[0, 0], [2, 2], [0, 2], [1, 1], [2, 0], [1, 0], [0, 1], [1, 2], [2, 1]].map(([l, s]) => twoWayCase(l, s)), [1, 2, 3, 4, 5, 6, 7, 8, 9]);
});

test('Tablas 13.1 to 13.3 as printed, and between their ratios', () => {
  assert.deepEqual(coefficients(NEGATIVE, 2, 1), { ca: 0.045, cb: 0.045 });
  assert.deepEqual(coefficients(NEGATIVE, 8, 0.5), { ca: 0.089, cb: 0.01 });
  assert.deepEqual(coefficients(POSITIVE_DEAD, 1, 0.85), { ca: 0.05, cb: 0.026 });
  assert.deepEqual(coefficients(POSITIVE_LIVE, 9, 0.6), { ca: 0.059, cb: 0.007 });
  const half = coefficients(POSITIVE_DEAD, 1, 0.975);
  near(half.ca, 0.038); near(half.cb, 0.0345);
  // A slab symmetrical by rotation: case 3 at m = 1 is case 5 turned.
  for (const table of [POSITIVE_DEAD, POSITIVE_LIVE]) assert.deepEqual([table[0][2][0], table[0][2][1]], [table[0][4][1], table[0][4][0]]);
});

// A 12 cm slab, 4 × 5 m clear on 15 cm walls, continuous on one long and one short edge (case 4).
const slab = new E060TwoWaySlab2009({ force: 'N', length: 'mm' });
const input = {
  clear: { a: 4000, b: 5000 }, span: { a: 4150, b: 5150 }, continuous: { long: [true, false], short: [false, true] },
  height: 120, cover: 20, dead: 0.0049, live: 0.002, adjacent: [{ direction: 'a', span: 4150 }],
  concreteStrength: 21, yieldStrength: 420, bars: [{ diameter: 9.5, area: 71 }, { diameter: 12.7, area: 129 }],
};

test('13.7.3: moments per metre of case 4 at m = 0,80', () => {
  const { design } = slab.design(input);
  assert.equal(design.kase, 4);
  const wd = 1.4 * 0.0049 * 1000, wl = 1.7 * 0.002 * 1000;
  near(design.a.positive.moment, (0.039 * wd + 0.048 * wl) * 4000 ** 2);
  near(design.b.positive.moment, (0.016 * wd + 0.02 * wl) * 5000 ** 2);
  near(design.a.negative[0].moment, 0.071 * (wd + wl) * 4000 ** 2);
  // 13.7.3.5: a third of the positive at the discontinuous long edge.
  near(design.a.negative[1].moment, design.a.positive.moment / 3);
  near(design.b.negative[1].moment, 0.029 * (wd + wl) * 5000 ** 2);
});

test('13.3: the bars below no fewer than 0,0018 b h nor wider apart than 2 h; B over A', () => {
  const { design } = slab.design(input);
  assert.ok(design.a.positive.bars.area >= 0.0018 * 1000 * 120 - 1e-9);
  assert.ok(design.a.positive.bars.spacing <= 240);
  near(design.b.positive.depth, design.a.positive.depth - 9.5);
});

test('(9-17) and (13-10): the least thickness and the shear', () => {
  const { design } = slab.design(input);
  near(design.minimumHeight, Math.max(90, 5000 * (0.8 + 420 / 1400) / (36 + 9 * 5000 / 4000)));
  const wu = (1.4 * 0.0049 + 1.7 * 0.002) * 1000, d = design.a.positive.depth;
  near(design.shear.shear, wu * (2000 - d) * (1 - 0.5 * 0.8) * 1.15);
  // 13.3.6: one outer corner, where the discontinuous long and short edges meet.
  assert.equal(design.corners.count, 1);
});

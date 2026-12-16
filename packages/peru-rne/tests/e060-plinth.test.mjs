import assert from 'node:assert/strict';
import test from 'node:test';

import { E060Plinth2009, checkFoundationAnchorage } from '../dist/index.js';

const near = (actual, expected) => assert.ok(Math.abs(actual - expected) <= 1e-9 * Math.max(1, Math.abs(expected)), `${actual} ≠ ${expected}`);
const mm = new E060Plinth2009({ force: 'N', length: 'mm' });
const m = new E060Plinth2009({ force: 'kN', length: 'm' });
// A sobrecimiento 150 mm wide and 300 mm high under a 130 mm wall, 1 m of it.
const plinth = { width: 150, height: 300, length: 1000, wallThickness: 130 };

test('22.6.5 and 22-12: the empirical plain wall and the bearing of the wall on it, φ = 0,65', () => {
  const { design, checks } = mm.plain(plinth, 100000, 14);
  near(design.capacity, 0.65 * 0.45 * 14 * 150 * 1000 * (1 - (300 / (32 * 150)) ** 2));
  near(design.bearingCapacity, 0.65 * 0.85 * 14 * 130 * 1000);
  assert.deepEqual(checks.map((c) => [c.clause, c.status]), [['22.2', 'pass'], ['22.6.6.3', 'warning'], ['22.6.5 (22-14)', 'pass'], ['22.5 (22-12)', 'pass']]);
  assert.equal(mm.plain({ ...plinth, width: 200 }, 100000, 14).checks[1].status, 'pass', '200 mm is a foundation wall');
});

test('the same sobrecimiento in kN and m', () => {
  near(m.plain({ width: 0.15, height: 0.3, length: 1, wallThickness: 0.13 }, 100, 14000).design.capacity, mm.plain(plinth, 0, 14).design.capacity / 1000);
});

test('a reinforced one: least steel of 10.5.2 and stirrups within its least dimension, 300 mm and 16 db', () => {
  const bars = { yieldStrength: 420, diameter: 9.5, area: 71, count: 4, stirrupDiameter: 6, cover: 40 };
  const { design, checks } = mm.reinforced({ ...plinth, width: 250, height: 400 }, 17.5, bars);
  assert.equal(design.stirrupSpacing, 150, '16 × 9,5 = 152 mm, down to 150');
  near(design.depth, 400 - 40 - 6 - 4.75);
  near(design.minimumArea, 0.22 * Math.sqrt(17.5) * 250 * design.depth / 420);
  assert.equal(checks[0].status, design.providedArea >= design.minimumArea ? 'pass' : 'fail');
});

test('E.070 21.4: the foundation deep enough to anchor the column bars straight', () => {
  const { development, available } = mm.anchorage(300 + 600, 70, { yieldStrength: 420, diameter: 12.7 }, 14);
  assert.equal(available, 830);
  assert.equal(checkFoundationAnchorage(available, development).status, available >= development ? 'pass' : 'fail');
  assert.equal(checkFoundationAnchorage(200, 400).status, 'fail');
  assert.equal(checkFoundationAnchorage(200, 400).code, 'RNE-E.070');
});

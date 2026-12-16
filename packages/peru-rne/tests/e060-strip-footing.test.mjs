import assert from 'node:assert/strict';
import test from 'node:test';

import { E060StripFooting2009, E060_2009_COMBINATIONS } from '../dist/index.js';

const near = (actual, expected) => assert.ok(Math.abs(actual - expected) <= 1e-9 * Math.max(1, Math.abs(expected)), `${actual} ≠ ${expected}`);
const mm = new E060StripFooting2009({ force: 'N', length: 'mm' });
const m = new E060StripFooting2009({ force: 'kN', length: 'm' });
// A footing 600 mm wide and 500 mm thick under a 130 mm masonry wall, 1 m of it, at 0,15 MPa net factored.
const footing = { width: 600, length: 1000, thickness: 500, wallThickness: 130, wall: 'masonry' };
const inMetres = { width: 0.6, length: 1, thickness: 0.5, wallThickness: 0.13, wall: 'masonry' };

test('E.060 9.2: gravity, and gravity with the earthquake either way', () => {
  assert.deepEqual(E060_2009_COMBINATIONS.map((c) => [c.dead, c.live, c.seismic]), [[1.4, 1.7, 0], [1.25, 1.25, 1], [1.25, 1.25, -1], [0.9, 0, 1], [0.9, 0, -1]]);
});

test('chapter 22: 50 mm less against the soil, the moment at a quarter of the wall into it, the shear at h', () => {
  const { design, checks } = mm.plain(footing, 0.15, 14);
  const h = 450, arm = 235 + 32.5;
  assert.equal(design.effectiveThickness, h);
  near(design.flexureArm, arm);
  near(design.moment, 0.15 * 1000 * arm * arm / 2);
  near(design.momentCapacity, 0.65 * 0.42 * Math.sqrt(14) * 1000 * h * h / 6);
  near(design.shear, 0, 'h beyond the overhang: no shear left');
  assert.deepEqual(checks.map((c) => c.status), ['pass', 'pass', 'pass', 'pass']);
  assert.equal(mm.plain({ ...footing, thickness: 250 }, 0.15, 10).checks.filter((c) => c.status === 'fail').length, 2, "f'c under 14 MPa, thinner than 300 mm");
});

test('the same footing in kN and m gives the same design', () => {
  const a = mm.plain(footing, 0.15, 14).design, b = m.plain(inMetres, 150, 14000).design;
  near(b.moment, a.moment / 1e6);
  near(b.momentCapacity, a.momentCapacity / 1e6);
});

test('chapter 15: d over the bars, bars across at least the 9.7 ratio within the 10.5.4 spacing, shear at d', () => {
  const bars = { yieldStrength: 420, diameter: 12, area: 113.1, cover: 70 };
  const { design, checks } = mm.reinforced({ ...footing, width: 1500, thickness: 400, wall: 'concrete', wallThickness: 150 }, 0.2, 21, bars);
  const d = 400 - 70 - 6;
  assert.equal(design.depth, d);
  near(design.flexureArm, (1500 - 150) / 2);
  near(design.minimumArea, 0.0018 * 1000 * 400);
  assert.ok(design.spacing > 0 && design.spacing <= Math.min(3 * 400, 400) && design.spacing % 25 === 0);
  assert.ok(design.providedArea >= Math.max(design.requiredArea, design.minimumArea));
  near(design.shear, 0.2 * 1000 * ((1500 - 150) / 2 - d));
  near(design.shearCapacity, 0.85 * 0.17 * Math.sqrt(21) * 1000 * d);
  assert.equal(checks[0].status, 'pass', 'd ≥ 300 mm');
});

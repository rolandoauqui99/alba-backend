import { everyLintel } from './lintel-depths.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { FloorMassCalculator } from '../dist/index.js';

const close = (actual, expected, tolerance = 1e-9) => assert.ok(Math.abs(actual - expected) <= tolerance * Math.max(1, Math.abs(expected)), `${actual} != ${expected}`);
const rect = (handle, tag, x0, y0, x1, y1, extra = {}) => ({
  geometry: { handle, closed: true, points: [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }] },
  tag, ...extra,
});
const geometry = {
  walls: [rect('A', 'M1', 0, 0, 4, 0.15, { category: 'wall-x' }), rect('B', 'M2', 0, 0, 0.15, 3, { category: 'wall-y' })],
  lintels: [rect('S', 'V1', 4, 0, 5, 0.15, { role: 'sill', category: 'lintel' })],
  slabs: [],
};
const base = {
  strategy: { kind: 'seismic', verticalElementHeight: 2.4, liveLoadFactor: 0, liveLoadWeight: () => 0 },
  liveLoadPerArea: 0, lintelDepths: everyLintel(0.3), sillHeight: 1, plasterThickness: 0,
  slab: { type: 'bidirectional', thickness: 0.2 },
  specificWeights: { masonry: 18, concrete: 24, plaster: 20 },
  includePlaster: false, includeBondBeams: false,
};
const coatingWeight = (options) => FloorMassCalculator.calculate(geometry, { ...base, ...options }).contributions
  .filter((item) => item.kind === 'plaster').reduce((sum, item) => sum + item.weight, 0);

test('a two-face coating reproduces the legacy plaster weight', () => {
  const legacy = coatingWeight({ includePlaster: true, plasterThickness: 0.015 });
  const coating = coatingWeight({ wallCoatings: [{ name: 'Tarrajeo', thickness: 0.015, specificWeight: 20, faces: 2, includeSills: true }] });
  close(coating, legacy);
  // (2 · (4 + 3) · 2.4 + 2 · 1 · 1) · 0.015 · 20
  close(coating, (2 * 7 * 2.4 + 2 * 1 * 1) * 0.015 * 20);
});

test('faces, targets, sills and area adjustments are applied once per wall', () => {
  const item = { name: 'Enlucido', thickness: 0.02, specificWeight: 18, faces: 1 };
  close(coatingWeight({ wallCoatings: [item] }), 7 * 2.4 * 0.02 * 18);
  close(coatingWeight({ wallCoatings: [{ ...item, targets: { categories: ['wall-y'] } }] }), 3 * 2.4 * 0.02 * 18);
  close(coatingWeight({ wallCoatings: [{ ...item, targets: { tags: ['M1'] }, areaAdjustments: [{ tag: 'M1', area: -1.5 }, { tag: 'M1', area: 0.5 }] }] }), (4 * 2.4 - 1) * 0.02 * 18);
  // A tag filter selects the sill only when the sill's tag is listed.
  close(coatingWeight({ wallCoatings: [{ ...item, includeSills: true, targets: { tags: ['M2'] } }] }), 3 * 2.4 * 0.02 * 18);
  close(coatingWeight({ wallCoatings: [{ ...item, includeSills: true, targets: { tags: ['V1'] } }] }), 1 * 1 * 0.02 * 18);
  assert.throws(() => coatingWeight({ wallCoatings: [{ ...item, areaAdjustments: [{ tag: 'M9', area: 1 }] }] }), /unknown or excluded wall M9/);
  assert.throws(() => coatingWeight({ wallCoatings: [{ ...item, areaAdjustments: [{ tag: 'M1', area: -20 }] }] }), /negative/);
});

test('several coatings add up, disabled ones are kept but not applied', () => {
  const plaster = { name: 'Tarrajeo', thickness: 0.015, specificWeight: 20, faces: 2 };
  const render = { name: 'Enchape', thickness: 0.01, specificWeight: 22, faces: 1, targets: { tags: ['M2'] } };
  close(coatingWeight({ wallCoatings: [plaster, render] }), 2 * 7 * 2.4 * 0.015 * 20 + 3 * 2.4 * 0.01 * 22);
  close(coatingWeight({ wallCoatings: [plaster, { ...render, enabled: false }] }), 2 * 7 * 2.4 * 0.015 * 20);
  const names = FloorMassCalculator.calculate(geometry, { ...base, wallCoatings: [plaster, render] }).contributions.filter((item) => item.kind === 'plaster').map((item) => item.itemName);
  assert.deepEqual([...new Set(names)], ['Tarrajeo', 'Enchape']);
});

test('coatings move the center of mass with their walls and enter the floor total', () => {
  const without = FloorMassCalculator.calculate(geometry, base);
  const coated = FloorMassCalculator.calculate(geometry, { ...base, wallCoatings: [{ name: 'Tarrajeo', thickness: 0.015, specificWeight: 20, faces: 2, targets: { tags: ['M1'] } }] });
  close(coated.totalWeight - without.totalWeight, 2 * 4 * 2.4 * 0.015 * 20);
  assert.ok(coated.centerOfMass.x > without.centerOfMass.x);
});

test('invalid coating definitions are rejected', () => {
  for (const item of [{ thickness: 0 }, { specificWeight: -1 }, { faces: 3 }, { name: ' ' }]) {
    assert.throws(() => coatingWeight({ wallCoatings: [{ name: 'X', thickness: 0.01, specificWeight: 20, faces: 2, ...item }] }));
  }
});

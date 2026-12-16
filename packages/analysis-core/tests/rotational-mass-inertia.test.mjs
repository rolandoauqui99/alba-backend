import { everyLintel } from './lintel-depths.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { FloorMassCalculator, RotationalMassInertia } from '../dist/index.js';

const close = (actual, expected, tolerance = 1e-9) => assert.ok(Math.abs(actual - expected) <= tolerance * Math.max(1, Math.abs(expected)), `${actual} != ${expected}`);
const rect = (handle, x0, y0, x1, y1) => ({
  geometry: { handle, closed: true, points: [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }] },
  tag: null,
});
const options = {
  strategy: { kind: 'seismic', liveLoadFactor: 0, liveLoadWeight: () => 0 },
  liveLoadPerArea: 0,
  lintelDepths: everyLintel(0.3),
  plasterThickness: 0,
  slab: { type: 'bidirectional', thickness: 0.2 },
  specificWeights: { masonry: 18, concrete: 24, plaster: 20 },
  includePlaster: false,
  includeBondBeams: false,
};

test('uniform rectangular slab: J = W·(a² + b²)/12 about its center', () => {
  const floor = FloorMassCalculator.calculate({ walls: [], lintels: [], slabs: [rect('S', 0, 0, 6, 4)] }, options);
  close(floor.centerOfMass.x, 3);
  close(floor.centerOfMass.y, 2);
  close(floor.rotationalInertia, floor.totalWeight * (36 + 16) / 12);
});

test('parallel-axis term and point loads without own extent', () => {
  const result = RotationalMassInertia.calculate([
    { kind: 'area-load', sourceHandle: 'A', sourceTag: null, planArea: 0, centroid: { x: 2, y: 0 }, weight: 10 },
    { kind: 'slab', sourceHandle: 'B', sourceTag: null, planArea: 1, centroid: { x: -2, y: 0 }, weight: 10, gyrationRadiusSquared: 0.5 },
  ], { x: 0, y: 0 });
  close(result.rotationalInertia, 10 * 4 + 10 * (4 + 0.5));
  close(result.ownInertia, 5);
  close(result.radiusOfGyration, Math.sqrt(85 / 20));
});

test('inertia of split pieces equals the inertia of the whole', () => {
  const whole = FloorMassCalculator.calculate({ walls: [], lintels: [], slabs: [rect('S', 0, 0, 8, 2)] }, options);
  const split = FloorMassCalculator.calculate({ walls: [], lintels: [], slabs: [rect('S1', 0, 0, 3, 2), rect('S2', 3, 0, 8, 2)] }, options);
  close(split.rotationalInertia, whole.rotationalInertia);
});

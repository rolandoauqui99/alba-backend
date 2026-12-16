import test from 'node:test';
import assert from 'node:assert/strict';
import { areaWeightContributions } from '../dist/analysis/mass/AreaWeightCalculator.js';

const ring = (x0, y0, x1, y1) => [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
const host = (handle, category, points) => ({ tag: handle, category, geometry: { handle, closed: true, points } });
const total = values => values.reduce((s, v) => s + v.weight, 0);
test('one item unions intersecting tributaries and physical projections across hosts; separate layers remain additive', () => {
  const geometry = { walls: [host('M1X', 'wall-x', ring(0, 0, 2, 1))], lintels: [host('D1', 'lintel', ring(1, 0, 3, 1))], slabs: [],
    tributaryAreas: [{ wallHandle: 'M1X', polygon: ring(0, 0, 2, 2) }] };
  const item = { name: 'Capa libre', weightPerArea: 2, surfaces: ['internal-tributary', 'solera-plan', 'lintel-plan'] };
  const contributions = areaWeightContributions(geometry, [item]);
  assert.equal(total(contributions), 10); // Union area = 5, not 4+2+2.
  assert.equal(contributions.reduce((s, c) => s + c.weight * c.centroid.x, 0), 13);
  assert.equal(contributions.reduce((s, c) => s + c.weight * c.centroid.y, 0), 9);
  assert.equal(total(areaWeightContributions(geometry, [item, { ...item, name: 'Otra capa' }])), 20);
});
test('categories and tags intersect; developed areas retain their centroid and lintels have their own weight', () => {
  const geometry = { walls: [host('M1X', 'wall-x', ring(0, 0, 2, 1))], lintels: [host('D1', 'lintel', ring(2, 0, 4, 1))], slabs: [] };
  const item = { name: 'Revestimiento', weightPerArea: 3, surfaces: ['lintel-plan'], targets: { categories: ['lintel'], tags: ['D1'] },
    additionalAreas: [{ tag: 'D1', area: 2, centroid: { x: 10, y: 20 } }] };
  const c = areaWeightContributions(geometry, [item]);
  assert.equal(total(c), 12);
  assert.ok(c.every(v => v.sourceTag === 'D1'));
  assert.deepEqual(c[1].centroid, { x: 10, y: 20 });
  assert.throws(() => areaWeightContributions(geometry, [{ ...item, additionalAreas: [{ tag: 'MISSING', area: 2 }] }]), /selected host/);
  assert.throws(() => areaWeightContributions(geometry, [{ ...item, weightPerArea: -1 }]), /weightPerArea/);
});
test('a hole in the union subtracts area and first moments', () => {
  const rectangles = [ring(0, 0, 4, 1), ring(0, 3, 4, 4), ring(0, 1, 1, 3), ring(3, 1, 4, 3)];
  const geometry = { walls: [host('M1X', 'wall-x', ring(0, 0, 1, 1))], lintels: [], slabs: [],
    tributaryAreas: rectangles.map(polygon => ({ wallHandle: 'M1X', polygon })) };
  const [c] = areaWeightContributions(geometry, [{ name: 'Anillo', weightPerArea: 1, surfaces: ['internal-tributary'] }]);
  assert.equal(c.planArea, 12);
  assert.deepEqual(c.centroid, { x: 2, y: 2 });
});

test('CAD clipping slivers do not contaminate a valid area centroid', () => {
  const sliver = [
    { x: 972.3660225759515, y: 325.478991 },
    { x: 972.3660226823422, y: 325.47899089360936 },
    { x: 972.3660226823422, y: 325.478991 },
  ];
  const geometry = { walls: [host('M4Y', 'wall-y', ring(970, 320, 971, 321))], lintels: [], slabs: [],
    tributaryAreas: [ring(970, 320, 971, 321), sliver].map(polygon => ({ wallHandle: 'M4Y', polygon })) };
  const [c] = areaWeightContributions(geometry, [{ name: 'Cielo raso', weightPerArea: 0.4903325, surfaces: ['internal-tributary'] }]);
  assert.equal(c.planArea, 1);
  assert.deepEqual(c.centroid, { x: 970.5, y: 320.5 });
  assert.equal(c.weight, 0.4903325);
});

test('areas and hole centroids are invariant under a distant CAD translation', () => {
  const x = 1e6, y = 2e6;
  const rectangles = [ring(x, y, x + 4, y + 1), ring(x, y + 3, x + 4, y + 4),
    ring(x, y + 1, x + 1, y + 3), ring(x + 3, y + 1, x + 4, y + 3)];
  const geometry = { walls: [host('M1X', 'wall-x', rectangles[0])], lintels: [], slabs: [],
    tributaryAreas: rectangles.map(polygon => ({ wallHandle: 'M1X', polygon })) };
  const [c] = areaWeightContributions(geometry, [{ name: 'Anillo', weightPerArea: 1, surfaces: ['internal-tributary'] }]);
  assert.equal(c.planArea, 12);
  assert.deepEqual(c.centroid, { x: x + 2, y: y + 2 });
});

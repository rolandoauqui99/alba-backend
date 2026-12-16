import test from 'node:test';
import assert from 'node:assert/strict';
import polygonClipping from 'polygon-clipping';
import { robustIntersection, robustUnion } from '../dist/analysis/RobustPolygonClipping.js';
import { PolygonOps } from '../dist/index.js';

// Edges that nearly coincide, as between walls of a real drawing; polygon-clipping cannot join them.
const nearlyCoincident = [[[[1.31e-8,0.3398124134],[0.7449814878000001,0.3398123979],[0.7449814878000001,0.3788379938],[1.02e-8,0.3788379723],[1.31e-8,0.3398124134]]],[[[0.3306866594,0.3788379777],[0.3697122512,0.3788379859],[0.3697122478,0.5837983059],[0.3306866589,0.5837983092],[0.3306866594,0.3788379777]]],[[[-1.8300000000000002e-8,0.37883796810000003],[0.039025599200000004,0.3788379736],[0.0390255737,0.4429867913],[-5.7000000000000006e-9,0.44298677280000004],[-1.8300000000000002e-8,0.37883796810000003]]]];

const area = (ring) => Math.abs(ring.slice(0, -1).reduce((sum, [x, y], index) => sum + x * ring[index + 1][1] - ring[index + 1][0] * y, 0)) / 2;
const box = (x0, y0, x1, y1) => [[[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]];

test('the case the library cannot close is still joined, with the right area', () => {
  const [first, ...rest] = nearlyCoincident;
  assert.throws(() => polygonClipping.union(first, ...rest), /Unable to complete output ring/, 'this fixture must keep exercising the failure');
  const result = robustUnion(first, ...rest);
  assert.equal(result.length, 1, 'one connected region');
  const outer = result[0][0];
  assert.deepEqual(outer[0], outer[outer.length - 1], 'rings come closed, like those of the library');
  const separate = nearlyCoincident.reduce((sum, polygon) => sum + area(polygon[0]), 0);
  assert.ok(area(outer) >= Math.max(...nearlyCoincident.map((polygon) => area(polygon[0]))) && area(outer) <= separate + 1e-6, `${area(outer)} of ${separate}`);
});

test('what the library can do keeps its exact result', () => {
  const [a, b] = [box(0, 0, 2, 1), box(1, 0, 3, 1)];
  assert.deepEqual(robustUnion(a, b), polygonClipping.union(a, b));
  assert.deepEqual(robustIntersection(a, b), polygonClipping.intersection(a, b));
});

test('other failures are not hidden', () => {
  assert.throws(() => robustUnion([[[Number.NaN, 0], [1, 0], [1, 1], [Number.NaN, 0]]], box(0, 0, 1, 1)));
});

test('the operations walls use go through it', () => {
  const rings = nearlyCoincident.map(([ring]) => ring.slice(0, -1).map(([x, y]) => ({ x, y })));
  assert.ok(PolygonOps.unionAll(rings).length >= 1);
  assert.equal(PolygonOps.intersection(
    [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 1 }, { x: 0, y: 1 }],
    [{ x: 1, y: 0 }, { x: 3, y: 0 }, { x: 3, y: 1 }, { x: 1, y: 1 }],
  ).length, 1);
});

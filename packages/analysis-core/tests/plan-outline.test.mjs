import test from 'node:test';
import assert from 'node:assert/strict';
import { planOutlineArea } from '../dist/index.js';

const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-6, `${actual} != ${expected}`);
const ring = (x0, y0, x1, y1) => [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
const element = (handle, x0, y0, x1, y1) => ({ handle, type: 'Polyline', closed: true, area: 0, length: 0, points: ring(x0, y0, x1, y1).map((point) => ({ ...point, z: 0 })) });

test('the plan area is measured to the outer faces of the walls', () => {
  const walls = [element('a', 0, 0, 6, 0.2), element('b', 0, 4.8, 6, 5), element('c', 0, 0.2, 0.2, 4.8), element('d', 5.8, 0.2, 6, 4.8)];
  close(planOutlineArea(walls, [ring(0.2, 0.2, 5.8, 4.8)]), 30);
});

test('columns standing out from the walls add to it; what the plan surrounds counts', () => {
  const walls = [element('a', 0, 0, 6, 0.2)];
  const column = element('p', 6, 0, 6.5, 0.5);
  close(planOutlineArea([...walls, column], [ring(0, 0.2, 6, 5)]), 30 + 0.25);
  const patio = [ring(0, 0, 6, 1), ring(0, 4, 6, 5), ring(0, 1, 1, 4), ring(5, 1, 6, 4)];
  close(planOutlineArea([], patio), 30);
});

test('separate blocks add up, and overlaps count once', () => {
  close(planOutlineArea([], [ring(0, 0, 2, 2), ring(5, 0, 7, 2)]), 8);
  close(planOutlineArea([element('a', 1, 1, 3, 3)], [ring(0, 0, 2, 2)]), 7);
});

test('without slab panels the area is refused, not taken from the walls', () => {
  assert.throws(() => planOutlineArea([element('a', 0, 0, 6, 0.2)], []), /losas cerradas/);
});

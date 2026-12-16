import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveEndWalls } from '../dist/index.js';

const ring = (x0, x1, y0, y1) => [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
const wall = (id, direction, points) => ({ id, direction, reference: { handle: id, type: 'Polyline', closed: true, points }, sectionPolygon: points });

test('a lintel reaching a corner of two walls takes the wall in its own plane', () => {
  // As M5X and M5Y with D6: an X lintel from M4X ends at x = 4, where M5X starts along X and M5Y runs down along Y.
  const m4x = wall('M4X', 'x', ring(2, 3, 0, 0.13)), m5x = wall('M5X', 'x', ring(4, 6, 0, 0.13)), m5y = wall('M5Y', 'y', ring(4, 4.13, -3, 0.13));
  const [start, end] = resolveEndWalls({ x: 3, y: 0.065 }, { x: 4, y: 0.065 }, [m4x, m5y, m5x], 'x', 0.13, 1e-3);
  assert.equal(start.id, 'M4X');
  assert.equal(end.id, 'M5X');
});

test('a lintel meeting only a wall across it is supported by that wall', () => {
  const m1x = wall('M1X', 'x', ring(0, 2, 0, 0.13)), m2y = wall('M2Y', 'y', ring(2.9, 3.03, -2, 2));
  const [, end] = resolveEndWalls({ x: 2, y: 0.065 }, { x: 2.9, y: 0.065 }, [m1x, m2y], 'x', 0.13, 1e-3);
  assert.equal(end.id, 'M2Y');
});

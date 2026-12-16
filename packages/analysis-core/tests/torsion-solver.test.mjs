import test from 'node:test';
import assert from 'node:assert/strict';
import { PolygonTorsionSolver } from '../dist/analysis/PolygonTorsionSolver.js';
import { sectionMesh } from '../dist/analysis/PolygonMesh.js';

const solver = new PolygonTorsionSolver();
const J = (points) => solver.calculate(points).value;
const rectangle = (a, b) => [{ x: 0, y: 0 }, { x: a, y: 0 }, { x: a, y: b }, { x: 0, y: b }];
const near = (value, exact, tolerance, label) => assert.ok(Math.abs(value / exact - 1) < tolerance, `${label}: ${value} vs ${exact} (${((value / exact - 1) * 100).toFixed(3)} %)`);

/** The exact series for a rectangle, a ≥ b (Timoshenko & Goodier). */
function exactRectangle(a, b) {
  let sum = 0;
  for (let n = 1; n < 200; n += 2) sum += Math.tanh((n * Math.PI * a) / (2 * b)) / n ** 5;
  return (a * b ** 3 * (1 - ((192 / Math.PI ** 5) * b * sum) / a)) / 3;
}

test('rectangles agree with the exact series, from a square to a thin wall', () => {
  for (const [a, b] of [[1, 1], [2, 1], [10, 1], [5.25, 0.13], [3.81, 0.13]]) near(J(rectangle(a, b)), exactRectangle(a, b), 0.001, `${a}×${b}`);
});

test('an equilateral triangle agrees with its closed form', () => {
  near(J([{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 1, y: Math.sqrt(3) }]), (2 ** 4 * Math.sqrt(3)) / 80, 0.001, 'triangle');
});

test('a many-sided polygon tends to the polar inertia of the circle: the one section where they coincide', () => {
  const circle = Array.from({ length: 72 }, (_, i) => ({ x: Math.cos((i * 2 * Math.PI) / 72), y: Math.sin((i * 2 * Math.PI) / 72) }));
  near(J(circle), Math.PI / 2, 0.005, 'circle');
});

test('a thin I section is near the sum of its plates, and far from its polar inertia', () => {
  const t = 0.13, b = 2, h = 5;
  const shape = [[0, 0], [b, 0], [b, t], [b / 2 + t / 2, t], [b / 2 + t / 2, h - t], [b, h - t], [b, h], [0, h], [0, h - t], [b / 2 - t / 2, h - t], [b / 2 - t / 2, t], [0, t]].map(([x, y]) => ({ x, y }));
  const plates = ((2 * b + (h - 2 * t)) * t ** 3) / 3;
  near(J(shape), plates, 0.06, 'I');
});

test('the value does not depend on where the section is, its scale, its rotation or its rounding noise', () => {
  const tee = [[0, 0], [4, 0], [4, 0.2], [2.1, 0.2], [2.1, 3], [1.9, 3], [1.9, 0.2], [0, 0.2]].map(([x, y]) => ({ x, y }));
  const base = J(tee);
  near(J(tee.map(({ x, y }) => ({ x: x + 1000, y: y - 500 }))), base, 0.002, 'translated');
  near(J(tee.map(({ x, y }) => ({ x: x * 100, y: y * 100 }))) / 1e8, base, 0.002, 'scaled');
  const angle = 0.6, turned = tee.map(({ x, y }) => ({ x: x * Math.cos(angle) - y * Math.sin(angle), y: x * Math.sin(angle) + y * Math.cos(angle) }));
  near(J(turned), base, 0.002, 'rotated');
  const noisy = tee.flatMap((p, i) => i === 3 ? [{ x: p.x + 0.5, y: p.y + 1e-7 }, { x: p.x + 0.5, y: p.y }, p] : [p]);
  near(J(noisy), base, 0.002, 'collinear noise');
});

test('the mesh that is drawn lies on the section, in its own coordinates, and covers it', () => {
  const wall = rectangle(5.25, 0.13).map(({ x, y }) => ({ x: x + 100, y: y + 50 }));
  const { points, triangles } = sectionMesh(wall);
  assert.ok(points.every(([x, y]) => x >= 100 - 1e-9 && x <= 105.25 + 1e-9 && y >= 50 - 1e-9 && y <= 50.13 + 1e-9));
  const area = triangles.reduce((sum, [a, b, c]) => sum + Math.abs((points[b][0] - points[a][0]) * (points[c][1] - points[a][1]) - (points[c][0] - points[a][0]) * (points[b][1] - points[a][1])) / 2, 0);
  assert.ok(Math.abs(area - 5.25 * 0.13) < 1e-9, String(area));
});

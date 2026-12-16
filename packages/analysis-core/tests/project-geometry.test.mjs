import test from 'node:test';
import assert from 'node:assert/strict';
import { applyPlanEdits, diffGeometry, ignoredDimensions, lostContacts, measureRectangle, objectEntries, orphanEdits, withCreatedObjects } from '../dist/geometry/ProjectGeometry.js';

const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} != ${expected}`);
const rect = (handle, x0, y0, x1, y1) => ({ handle, type: 'Polyline', closed: true, area: Math.abs((x1 - x0) * (y1 - y0)), length: 2 * (Math.abs(x1 - x0) + Math.abs(y1 - y0)),
  points: [{ x: x0, y: y0, z: 0 }, { x: x1, y: y0, z: 0 }, { x: x1, y: y1, z: 0 }, { x: x0, y: y1, z: 0 }] });
const geometry = (walls, others = []) => ({
  importedAt: 't',
  layers: { MUROS: walls, OTROS: others },
  tags: Object.fromEntries([...walls, ...others].map((item) => [item.handle, item.handle])),
});
const LAYERS = [{ role: 'mains', category: 'wall', layers: ['MUROS'] }, { role: 'posts', category: 'column', layers: ['OTROS'] }];
const plan = (...edits) => ({ edits: edits.map(({ tag, ...rest }) => ({ category: 'wall', key: tag, ...rest })), created: [] });
const edited = (project, edit, scale = 1) => applyPlanEdits(project, plan(edit), LAYERS, scale);
const wall = (project, handle) => measureRectangle(project.layers.MUROS.find((item) => item.handle === handle));

test('measures rectangular walls whatever their vertices; other shapes are not editable', () => {
  const measure = measureRectangle(rect('A', 0, 0, 4, 0.15));
  close(measure.length, 4);
  close(measure.thickness, 0.15);
  const withExtraVertices = { points: [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 0.15 }, { x: 0, y: 0.15 }, { x: 0, y: 0 }] };
  close(measureRectangle(withExtraVertices).length, 4);
  const rotated = measureRectangle({ points: [{ x: 0, y: 0 }, { x: 3, y: 4 }, { x: 2.88, y: 4.09 }, { x: -0.12, y: 0.09 }] });
  close(rotated.length, 5);
  close(rotated.thickness, 0.15);
  assert.equal(measureRectangle({ points: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 2 }, { x: 2, y: 2 }, { x: 2, y: 3 }, { x: 0, y: 3 }] }), undefined);
});

test('dimensions change about the middle and a displacement moves the wall', () => {
  const project = geometry([rect('A', 0, 0, 4, 0.2)]);
  const center = wall(edited(project, { tag: 'A', thickness: 0.3 }), 'A');
  close(center.thickness, 0.3);
  close(center.center.y, 0.1);
  const resized = edited(project, { tag: 'A', length: 5, thickness: 0.3, moveX: 0.5, moveY: 0.05 }).layers.MUROS[0];
  close(Math.min(...resized.points.map((point) => point.x)), 0);
  close(Math.max(...resized.points.map((point) => point.x)), 5);
  close(Math.min(...resized.points.map((point) => point.y)), 0);
  close(Math.max(...resized.points.map((point) => point.y)), 0.3);
  close(resized.area, 5 * 0.3);
  const shaped = { ...rect('L', 0, 0, 4, 2), points: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 2 }, { x: 2, y: 2 }] };
  const moved = edited(geometry([shaped]), { tag: 'L', moveX: 1 }).layers.MUROS[0];
  assert.deepEqual(moved.points.map((point) => point.x), [1, 5, 5, 3]);
});

test('edits are in metres, whatever the drawing unit, and never touch the import', () => {
  const project = geometry([rect('A', 0, 0, 400, 20)]);
  const before = JSON.stringify(project);
  close(wall(edited(project, { tag: 'A', thickness: 0.15 }, 100), 'A').thickness, 15);
  assert.equal(JSON.stringify(project), before);
  assert.deepEqual(edited(project, { tag: 'A', excluded: true }, 100).layers.MUROS, []);
  assert.equal(edited(project, { tag: 'a', length: 5 }, 100).layers.MUROS[0].area, 500 * 20, 'tags match without case');
});

test('dimensions that cannot apply are ignored and reported instead of failing', () => {
  const shaped = { ...rect('L', 0, 0, 4, 2), points: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 2 }, { x: 2, y: 2 }, { x: 2, y: 3 }, { x: 0, y: 3 }] };
  const project = geometry([shaped, rect('A', 0, 0, 4, 0.2)]);
  const moved = edited(project, { tag: 'L', thickness: 0.2, moveX: 1 }).layers.MUROS[0];
  assert.deepEqual(moved.points.map((point) => point.x), [1, 5, 5, 3, 3, 1]);
  assert.deepEqual(ignoredDimensions(project, plan({ tag: 'L', thickness: 0.2 }, { tag: 'A', thickness: 0 }), LAYERS, 1).map((edit) => edit.key), ['L', 'A']);
  assert.deepEqual(ignoredDimensions(project, plan({ tag: 'A', thickness: 0.3 }), LAYERS, 1), []);
});

test('any object can be edited; a tag shared by several identifies none of them', () => {
  const project = { importedAt: 't', tags: { P1: 'C1', P2: 'C1', A: 'C1' }, layers: { MUROS: [rect('A', 0, 0, 4, 0.2)], OTROS: [rect('P1', 0, 0, 1, 1), rect('P2', 5, 0, 6, 1)] } };
  assert.deepEqual(objectEntries(project, LAYERS).map((entry) => [entry.category, entry.key]), [['wall', 'C1'], ['column', 'P1'], ['column', 'P2']]);
  const moved = applyPlanEdits(project, { created: [], edits: [{ category: 'column', key: 'P2', moveX: 1 }] }, LAYERS, 1);
  assert.equal(moved.layers.OTROS[0], project.layers.OTROS[0]);
  assert.equal(moved.layers.OTROS[1].points[0].x, 6);
  assert.equal(moved.layers.MUROS[0], project.layers.MUROS[0], 'the same tag in another category is another object');
});

test('objects drawn in the application reach the calculations and survive a new import', () => {
  const project = geometry([rect('A', 0, 0, 400, 20)]);
  const created = [{ handle: 'app-1', role: 'mains', name: 'M9', points: [{ x: 0, y: 3 }, { x: 4, y: 3 }, { x: 4, y: 3.2 }, { x: 0, y: 3.2 }] }];
  const result = applyPlanEdits(project, { created, edits: [{ category: 'wall', key: 'M9', moveY: 1 }] }, LAYERS, 100);
  const wall = result.layers.MUROS[1];
  assert.equal(result.tags['app-1'], 'M9');
  assert.ok(wall.closed);
  close(wall.area, 400 * 20);
  close(wall.length, 840);
  close(wall.points[0].y, 400);
  assert.deepEqual(orphanEdits({ created, edits: [{ category: 'wall', key: 'M9' }, { category: 'wall', key: 'X' }] }, geometry([]), LAYERS, 100).map((edit) => edit.key), ['X']);
  assert.equal(withCreatedObjects(project, [], LAYERS, 100), project);
  const imported = withCreatedObjects(project, created, LAYERS, 100);
  assert.deepEqual(lostContacts(imported, result, 1e-3), [], 'a drawn object has no original contacts to lose, nor breaks a report');
});

test('a new import is compared by tag', () => {
  const previous = geometry([rect('A', 0, 0, 4, 0.2), rect('B', 0, 3, 4, 3.2), rect('C', 0, 6, 4, 6.2)]);
  const next = geometry([rect('A', 0, 0, 4, 0.2), rect('B', 0, 3, 5, 3.2), rect('D', 0, 9, 4, 9.2)]);
  assert.deepEqual(diffGeometry(previous, next), { added: ['D'], removed: ['C'], changed: ['B'] });
  assert.deepEqual(diffGeometry(previous, previous), { added: [], removed: [], changed: [] });
  const typed = (x) => ({ importedAt: 't', tags: { P1: 'C1', P2: 'C1' }, layers: { OTROS: [rect('P1', 0, 0, 1, 1), rect('P2', x, 0, x + 1, 1)] } });
  assert.deepEqual(diffGeometry(typed(5), typed(6)), { added: [], removed: [], changed: ['P2'] });
});

test('reports contacts an edit broke, and only those', () => {
  // B ends against the upper face of A.
  const project = geometry([rect('A', 0, 0, 4, 0.2), rect('B', 2, 0.2, 2.2, 3), rect('C', 8, 0, 9, 0.2)]);
  const thinner = edited(project, { tag: 'A', thickness: 0.1 });
  assert.deepEqual(lostContacts(project, thinner, 1e-3), [['A', 'B']]);
  const anchored = edited(project, { tag: 'A', thickness: 0.1, moveY: 0.05 });
  assert.deepEqual(lostContacts(project, anchored, 1e-3), []);
  assert.deepEqual(lostContacts(project, project, 1e-3), []);
});

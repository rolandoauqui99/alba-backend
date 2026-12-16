import test from 'node:test';
import assert from 'node:assert/strict';
import { meshWalls } from '@app-alba/structural-core/geometry/WallShellMesh';

const options = { target: 0.5, tolerance: 0.001 };
const N1 = { id: 'N1', bottom: 0, top: 2.6 }, N2 = { id: 'N2', bottom: 2.6, top: 5.2 };
const wall = (id, start, end, levels = ['N1'], stations) => ({ id, start, end, levels, ...(stations ? { stations } : {}) });
const byId = (mesh) => new Map(mesh.nodes.map((node) => [node.id, node]));
const side = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

test('a wall in quadrilaterals no larger than the target, its foot the nodes along its bottom and the panels on them', () => {
  const mesh = meshWalls([wall('M1X', { x: 0, y: 0 }, { x: 3, y: 0 })], [N1], options), nodes = byId(mesh);
  // 3 m in 6, 2.60 m in 6: 7 × 7 nodes, 36 panels.
  assert.equal(mesh.nodes.length, 49); assert.equal(mesh.panels.length, 36);
  for (const panel of mesh.panels) {
    const [a, b, c, d] = panel.nodeIds.map((id) => nodes.get(id));
    for (const [p, q] of [[a, b], [b, c], [c, d], [d, a]]) assert.ok(side(p, q) <= options.target + options.tolerance);
    // Round it: along the wall at its foot, then up and back.
    assert.ok(b.x > a.x && a.z === b.z && c.z > b.z && c.x === b.x && d.x === a.x);
  }
  const [foot] = mesh.feet;
  assert.deepEqual([foot.wallId, foot.levelId, foot.nodeIds.length, foot.panelIds.length], ['M1X', 'N1', 7, 6]);
  assert.ok(foot.nodeIds.every((id) => nodes.get(id).z === 0));
});

test('walls that meet share the line of nodes where they do: a T, an L and a cross', () => {
  const shared = (walls) => {
    const mesh = meshWalls(walls, [N1], options), owners = new Map();
    for (const panel of mesh.panels) for (const id of panel.nodeIds) owners.set(id, new Set([...(owners.get(id) ?? []), panel.wallId]));
    return [...owners.values()].filter((walls) => walls.size > 1).length;
  };
  const rows = 7;
  // The stem ends on the flange where the flange has no break of its own.
  assert.equal(shared([wall('F', { x: 0, y: 0 }, { x: 4.2, y: 0 }), wall('S', { x: 1.7, y: 0 }, { x: 1.7, y: 3 })]), rows, 'T');
  assert.equal(shared([wall('A', { x: 0, y: 0 }, { x: 3, y: 0 }), wall('B', { x: 0, y: 0 }, { x: 0, y: 2 })]), rows, 'L');
  assert.equal(shared([wall('X', { x: 0, y: 1 }, { x: 4, y: 1 }), wall('Y', { x: 1.3, y: 0 }, { x: 1.3, y: 3 })]), rows, 'cross');
  // A wall standing on another's head in the storey above shares the floor's node where it meets it, none hanging.
  const above = meshWalls([wall('F', { x: 0, y: 0 }, { x: 4, y: 0 }), wall('S', { x: 1.7, y: 0 }, { x: 1.7, y: 3 }, ['N2'])], [N1, N2], options);
  const flange = new Set(above.panels.filter((panel) => panel.wallId === 'F').flatMap((panel) => panel.nodeIds));
  assert.equal(above.feet.find((foot) => foot.wallId === 'S').nodeIds.filter((id) => flange.has(id)).length, 1, 'on the floor');
});

test('storeys share the nodes of their floor, and the breaks asked for are lines and rows of nodes', () => {
  const two = meshWalls([wall('M1X', { x: 0, y: 0 }, { x: 3, y: 0 }, ['N1', 'N2'])], [N1, N2], options);
  assert.equal(two.nodes.length, 7 * 13);
  const asked = meshWalls([wall('M1X', { x: 0, y: 0 }, { x: 3, y: 0 }, ['N1'], [1.25, 1.2504])], [{ ...N1, rows: [2.3] }], options), nodes = byId(asked);
  const near = (values, value) => values.filter((item) => Math.abs(item - value) < 1e-3).length;
  const xs = [...new Set(asked.nodes.map((node) => node.x))], zs = [...new Set(asked.nodes.map((node) => node.z))];
  assert.equal(near(xs, 1.2502), 1, 'a station, two closer than the tolerance as one');
  assert.equal(near(zs, 2.3), 1, 'a row');
  assert.ok(asked.panels.every((panel) => panel.nodeIds.every((id) => nodes.has(id))));
});

test('what cannot be meshed is said', () => {
  assert.throws(() => meshWalls([], [N1], { target: 0.001, tolerance: 0.001 }), /tolerancia/);
  assert.throws(() => meshWalls([wall('M', { x: 0, y: 0 }, { x: 3, y: 0 }, ['N9'])], [N1], options), /N9/);
  assert.throws(() => meshWalls([wall('M', { x: 0, y: 0 }, { x: 0, y: 0 })], [N1], options), /longitud/);
});

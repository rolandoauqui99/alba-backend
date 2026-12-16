import test from 'node:test';
import assert from 'node:assert/strict';
import { SpatialShellModelAssembler } from '@app-alba/structural-core/assembly/SpatialShellModelAssembler';
import { SpatialWideColumnModelAssembler } from '@app-alba/structural-core/assembly/SpatialWideColumnModelAssembler';

import { shellBoxColumns as columns, shellBoxInput as input } from './shellBox.mjs';

const model = new SpatialShellModelAssembler().assemble(input, { target: 0.5, columns });
const nodes = new Map(model.nodes.map((node) => [node.id, node]));
const near = (a, b) => Math.abs(a - b) < 1e-6;
const at = (x, y, z) => model.nodes.find((node) => node.role === 'shell' && near(node.x, x) && near(node.y, y) && near(node.z, z));

test('the walls as shells, no piers and no arms: a cut for every wall in every storey, at its foot', () => {
  assert.deepEqual([model.wallPiers.length, model.rigidArms.length], [0, 0]);
  assert.ok(model.shells.panels.length > 0 && model.shells.panels.every((panel) => panel.kind === 'spatial-shell' && near(panel.thickness, 0.15)));
  assert.equal(model.shells.cuts.length, 5 * 2);
  for (const cut of model.shells.cuts) {
    assert.ok(cut.nodeIds.every((id) => near(nodes.get(id).z, cut.centroid.z)), `${cut.wallId} ${cut.levelId} at its foot`);
    assert.equal(cut.centroid.z, cut.levelId === 'N1' ? 0 : 2.6);
  }
  // The same centroid an equivalent pier's actions are taken at.
  const piers = new SpatialWideColumnModelAssembler().assemble(input), pier = piers.nodes.find((node) => node.id === 'NODE:M2X:N1');
  const cut = model.shells.cuts.find((item) => item.wallId === 'M2X' && item.levelId === 'N1');
  assert.ok(near(cut.centroid.x, pier.x) && near(cut.centroid.y, pier.y));
});

test('walls that meet at a corner column share its line, where the column stands on their axes', () => {
  const corner = at(0.075, 0.075, 1.3) ?? at(0.075, 0.075, 1.5);
  const owners = new Set(model.shells.panels.filter((panel) => panel.nodeIds.some((id) => near(nodes.get(id).x, 0.075) && near(nodes.get(id).y, 0.075))).map((panel) => panel.wallId));
  assert.deepEqual([...owners].sort(), ['M1Xa', 'M1Y']);
  assert.ok(corner, 'a node up the corner line');
  const column = model.frames.filter((frame) => frame.frameId === 'C1');
  assert.ok(column.length > 0 && column.every((frame) => near(nodes.get(frame.startNodeId).x, 0.075) && near(nodes.get(frame.startNodeId).y, 0.075)));
  // It stands on the foot of both its walls: in the actions of each.
  const first = column.find((frame) => frame.levelId === 'N1' && near(nodes.get(frame.startNodeId).z, 0));
  for (const wallId of ['M1Xa', 'M1Y']) assert.ok(model.shells.cuts.find((cut) => cut.wallId === wallId && cut.levelId === 'N1').elementIds.includes(first.id), wallId);
});

test('the lintel between the heads of the ends that face each other; the floors held, the base fixed, the loads at the masters', () => {
  const [lintel] = model.lintels;
  const [start, end] = [nodes.get(lintel.startNodeId), nodes.get(lintel.endNodeId)];
  assert.deepEqual([start.role, near(start.x, 1.5), near(end.x, 2.5), near(start.z, 2.6), near(lintel.clearLength, 1)], ['shell', true, true, true, true]);
  for (const floor of model.floorConstraints) {
    const z = floor.levelId === 'N1' ? 2.6 : 5.2;
    assert.deepEqual(new Set(floor.constrainedNodeIds), new Set(model.nodes.filter((node) => node.role === 'shell' && near(node.z, z)).map((node) => node.id)));
  }
  assert.deepEqual(new Set(model.fixedNodeIds), new Set(model.nodes.filter((node) => node.role === 'shell' && near(node.z, 0)).map((node) => node.id)));
  assert.equal(model.loads.reduce((sum, load) => sum + load.fx, 0), 30);
  assert.ok(model.loads.every((load) => nodes.get(load.nodeId).role === 'diaphragm-master'));
});

test('what it does not model yet it says, rather than leave out', () => {
  assert.throws(() => new SpatialShellModelAssembler().assemble({ ...input, sills: [{ id: 'A1' }] }, { target: 0.5 }), /alféizares/);
  assert.throws(() => new SpatialShellModelAssembler().assemble(input, { target: 0.5, columns: [{ ...columns[0], id: 'C9', at: { x: 2, y: 2 } }] }), /C9/);
});

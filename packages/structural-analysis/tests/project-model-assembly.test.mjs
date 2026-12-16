import test from 'node:test';
import assert from 'node:assert/strict';
import { assembleProjectModel } from '../dist/workflows/ProjectModelAssembly.js';
import { shellEdgeColumns } from '../dist/sources/AutoCadSpatialModelSource.js';
import { placeSpatialModel } from '@app-alba/structural-core/geometry/SpatialModelPlacement';
import { CenterOfRigidityService } from '@app-alba/structural-core/seismic/CenterOfRigidityService';
import { concrete, shellBoxInput } from './shellBox.mjs';

const square = (x, y) => [{ x: x - 0.125, y: y - 0.125 }, { x: x + 0.125, y: y - 0.125 }, { x: x + 0.125, y: y + 0.125 }, { x: x - 0.125, y: y + 0.125 }];
const columns = [[0.125, 0.125], [3.875, 0.125], [3.875, 3.875], [0.125, 3.875]].map(([x, y], n) => ({ id: `C${n + 1}`, outline: square(x, y), material: concrete }));

test('a column drawn 25 × 25 cm: where it stands, how large, and the section of its outline', () => {
  const [column] = shellEdgeColumns(columns);
  assert.deepEqual([column.at.x, column.at.y, column.size.x, column.size.y].map((value) => Math.round(value * 1e6) / 1e6), [0.125, 0.125, 0.25, 0.25]);
  const near = (a, b) => assert.ok(Math.abs(a - b) <= 1e-9 * Math.max(1, b), `${a} != ${b}`);
  near(column.section.area, 0.0625); near(column.section.i22, 0.25 ** 4 / 12); near(column.section.i33, 0.25 ** 4 / 12);
  near(column.section.as2, column.section.as3);
  // J of a square, Saint-Venant: 0.1406 a⁴.
  assert.ok(Math.abs(column.section.torsion / 0.25 ** 4 - 0.1406) < 2e-3, `J ${column.section.torsion}`);
});

test('the model the project asks for: piers by default, shells when asked, placed and kept apart from the piers-only services', () => {
  const piers = assembleProjectModel(shellBoxInput, columns, {});
  assert.ok(piers.wallPiers.length > 0 && !piers.shells);
  const shells = assembleProjectModel(shellBoxInput, columns, { wallRepresentation: 'shell', shellMeshSize: 0.5 });
  assert.equal(shells.wallPiers.length, 0);
  assert.equal(shells.shells.cuts.length, 10);
  assert.equal(new Set(shells.frames.map((frame) => frame.frameId)).size, 4);
  // Placed where the model is drawn from: the cuts move with the nodes.
  const { model, translation } = placeSpatialModel(shells, { mode: 'origin', origin: { x: 10, y: 20, z: 0 } });
  const before = shells.shells.cuts[0].centroid, after = model.shells.cuts[0].centroid;
  assert.deepEqual([after.x - before.x, after.y - before.y], [translation.x, translation.y]);
  assert.throws(() => CenterOfRigidityService.calculate(shells, { endCondition: 'cantilever' }), /cargas unitarias/);
});

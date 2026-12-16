import test from 'node:test';
import assert from 'node:assert/strict';
import { placeSpatialModel, SpatialWideColumnModelAssembler, SpatialStabilityValidator, EtabsReferenceGridWriter } from '../dist/index.js';
import { spatialSampleInput } from './fixture.mjs';

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, `${a} != ${b}`);

test('placement moves the source wall-axis minimum to the chosen x/y/z without mutating input', () => {
  const original = new SpatialWideColumnModelAssembler().assemble(spatialSampleInput());
  const before = JSON.stringify(original);
  const result = placeSpatialModel(original, { origin: { x: 5, y: 8, z: 10 } });
  near(result.translation.x, 4.9); near(result.translation.y, 7.9); near(result.translation.z, 10);
  near(Math.min(...result.model.nodes.filter(n => n.role === 'wall-center').map(n => n.x)), 5);
  near(Math.min(...result.model.nodes.filter(n => n.role === 'wall-center').map(n => n.y)), 8);
  near(result.model.baseElevation, 10);
  near(result.model.nodes.find(n => n.levelId === 'N1').z, 13);
  assert.equal(JSON.stringify(original), before);
  new SpatialStabilityValidator().assertStable(result.model, 1e-8);
});

test('section properties, arm lengths, node connectivity and load application are preserved', () => {
  const original = new SpatialWideColumnModelAssembler().assemble(spatialSampleInput());
  const { model } = placeSpatialModel(original, { sourceOrigin: { x: 0, y: 0, z: 0 }, origin: { x: 100, y: -40, z: -3 } });
  for (let i = 0; i < model.wallPiers.length; i++) {
    const a = original.wallPiers[i].section, b = model.wallPiers[i].section;
    for (const key of ['area', 'bendingInertia', 'effectiveShearArea', 'localCentroid', 'negativeArm', 'positiveArm']) near(a[key], b[key]);
    near(b.centroid.x, a.centroid.x + 100); near(b.centroid.y, a.centroid.y - 40);
    near(b.axisMinimum - a.axisMinimum, model.wallPiers[i].direction === 'x' ? 100 : -40);
  }
  for (let i = 0; i < model.rigidArms.length; i++) {
    const a = original.rigidArms[i], b = model.rigidArms[i];
    near(a.length, b.length); near(b.center.x, a.center.x + 100); near(b.face.y, a.face.y - 40);
  }
  assert.deepEqual(model.loads, original.loads);
  assert.deepEqual(model.lintels, original.lintels);
  assert.deepEqual(model.floorConstraints, original.floorConstraints);
});

test('CAD coordinates far from zero can be relocated and grids follow the translated wall axes', async () => {
  const original = new SpatialWideColumnModelAssembler().assemble(spatialSampleInput());
  const far = placeSpatialModel(original, { sourceOrigin: { x: 0, y: 0, z: 0 }, origin: { x: 968, y: 331, z: 0 } }).model;
  const placed = placeSpatialModel(far, { origin: { x: 0, y: 0, z: 0 } });
  const fields = ['Name', 'LineType', 'ID', 'Ordinate', 'BubbleLoc', 'Visible'];
  const client = { databaseTables: { getAllFieldsInTable: async () => ({ fieldKey: fields, isImportable: fields.map(() => true) }) } };
  const grid = await new EtabsReferenceGridWriter(client).prepare(placed.model, { automatic: 'wall-axes' });
  near(grid.x[0], 0); near(grid.y[0], 0);
  near(grid.x[1], 5.8); near(grid.y[1], 3.8);
});

test('placement rejects incomplete or non-finite origins', () => {
  const model = new SpatialWideColumnModelAssembler().assemble(spatialSampleInput());
  assert.throws(() => placeSpatialModel(model, { origin: { x: NaN, y: 0, z: 0 } }), /finite/);
  assert.throws(() => placeSpatialModel(model, { origin: { x: 0, y: 0 } }), /finite/);
});

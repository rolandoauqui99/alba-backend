import test from 'node:test';
import assert from 'node:assert/strict';
import { EtabsClient } from 'csi-ts';
import { SpatialWideColumnModelAssembler, EtabsReferenceGridWriter, Etabs3DStaticStrategy } from '../dist/index.js';
import { spatialSampleInput, material } from './fixture.mjs';
import { prepareEtabsRigidArms } from '../dist/strategies/etabs/EtabsRigidArmPlan.js';

test('offset plan uses full-span connections and rejects eccentric arms or invalid modes', async () => {
  const model = new SpatialWideColumnModelAssembler().assemble(spatialSampleInput());
  assert.equal(prepareEtabsRigidArms(model, 'stiffness'), undefined);
  const plan = prepareEtabsRigidArms(model, 'end-offsets');
  assert.equal(plan.size, model.lintels.length);
  const first = plan.get(model.lintels[0].id);
  assert.equal(first.length1, 1);
  assert.equal(first.length2, 1);
  assert.ok(!first.startNodeId.includes(':FACE'));
  assert.ok(!first.endNodeId.includes(':FACE'));
  assert.throws(() => prepareEtabsRigidArms(model, 'both'), /rigidArmMode/);
  const eccentric = { ...model, nodes: model.nodes.map(node => node.id === model.lintels[0].startNodeId ? { ...node, y: node.y + 0.1 } : node) };
  const calls = [];
  const client = new EtabsClient({ request: async message => { calls.push(message); } });
  await assert.rejects(new Etabs3DStaticStrategy(client, { rigidArmMode: 'end-offsets' }).analyze(eccentric), /non-collinear/);
  assert.deepEqual(calls, []);
});

test('solera properties and stiffness are independent of lintel sections', () => {
  const input = spatialSampleInput();
  input.solera = { width: 0.13, depth: 0.25, material: { ...material, elasticModulus: 4_000_000 }, stiffnessFactor: 7000 };
  const model = new SpatialWideColumnModelAssembler().assemble(input);
  assert.ok(model.rigidArms.every(arm => arm.width === 0.13 && arm.depth === 0.25 && arm.stiffnessFactor === 7000 && arm.material.elasticModulus === 4_000_000));
  assert.ok(model.lintels.every(lintel => lintel.width === 0.2 && lintel.depth === 0.4 && lintel.material.elasticModulus === material.elasticModulus));
  const invalid = { ...input, solera: { ...input.solera, depth: 0 } };
  assert.throws(() => new SpatialWideColumnModelAssembler().assemble(invalid), /Solera/);
  assert.throws(() => new SpatialWideColumnModelAssembler().assemble({ ...input, solera: { ...input.solera, stiffnessFactor: Infinity } }), /finite/);
});

const fields = ['Name', 'LineType', 'ID', 'Ordinate', 'BubbleLoc', 'Visible'];
function gridClient() {
  const calls = [];
  let data;
  let error = false;
  let wrong = false;
  const client = {
    gridSys: {
      setGridSys: async (...args) => { calls.push(['setGridSys', ...args]); },
      getGridSysCartesian: async name => {
        const rows = Array.from({ length: data.length / fields.length }, (_, i) => data.slice(i * fields.length, (i + 1) * fields.length))
          .filter(row => row[0] === name);
        const x = rows.filter(row => row[1] === 'X (Cartesian)');
        const y = rows.filter(row => row[1] === 'Y (Cartesian)');
        return { ordinateX: x.map(row => Number(row[3]) + (wrong ? 1 : 0)), ordinateY: y.map(row => Number(row[3])),
          gridLineIDX: x.map(row => row[2]), gridLineIDY: y.map(row => row[2]) };
      },
    },
    databaseTables: {
      getAllFieldsInTable: async () => ({ fieldKey: fields, isImportable: fields.map(() => true) }),
      getTableForEditingArray: async () => ({ fieldsKeysIncluded: fields, numberRecords: 1, tableVersion: 42,
        tableData: ['G1', 'X (Cartesian)', 'OLD', '99', 'Both', 'Yes'] }),
      setTableForEditingArray: async (...args) => { data = args[4]; calls.push(['setTable', ...args]); },
      applyEditedTables: async () => ({ numFatalErrors: 0, numErrorMsgs: error ? 1 : 0, importLog: 'Import error' }),
    },
  };
  return { client, calls, setError: () => { error = true; }, setWrong: () => { wrong = true; } };
}

test('lines closer than the tolerance are one, the first given with its label; farther ones stay apart', async () => {
  const model = new SpatialWideColumnModelAssembler().assemble(spatialSampleInput());
  const grid = await new EtabsReferenceGridWriter(gridClient().client).prepare(model, { name: 'ALBA', tolerance: 1e-3, x: [2.0003, 2, 5], xLabels: ['B', 'A', 'C'], y: [0, 0.05], yLabels: ['1', '2'] });
  assert.deepEqual(grid.x, [2.0003, 5]);
  assert.deepEqual(grid.xLabels, ['B', 'C'], 'the first axis given keeps its place and name');
  assert.deepEqual(grid.y, [0, 0.05], '5 cm apart: two lines');
});
test('automatic grids follow physical wall axes and merge repeated story coordinates', async () => {
  const model = new SpatialWideColumnModelAssembler().assemble(spatialSampleInput());
  const f = gridClient();
  const writer = new EtabsReferenceGridWriter(f.client);
  const grid = await writer.prepare(model, { name: 'ALBA', automatic: 'wall-axes' });
  assert.deepEqual(grid.x, [0.1, 5.9]);
  assert.deepEqual(grid.y, [0.1, 3.9]);
  assert.deepEqual(grid.xLabels, ['A', 'B']);
  assert.deepEqual(grid.yLabels, ['1', '2']);
  await writer.write(grid);
  assert.deepEqual(f.calls[0], ['setGridSys', 'ALBA', 0, 0, 0]);
  const imported = f.calls.find(call => call[0] === 'setTable');
  assert.equal(imported[2], 42);
  assert.equal(imported[4], 5);
  assert.deepEqual(imported[5].slice(0, 6), ['G1', 'X (Cartesian)', 'OLD', '99', 'Both', 'Yes']);
  assert.equal(model.nodes.length, new SpatialWideColumnModelAssembler().assemble(spatialSampleInput()).nodes.length);
});

test('manual grids sort coordinates with their labels and verify imported values', async () => {
  const model = new SpatialWideColumnModelAssembler().assemble(spatialSampleInput());
  const f = gridClient();
  const writer = new EtabsReferenceGridWriter(f.client);
  const grid = await writer.prepare(model, { x: [8, 0, 3], xLabels: ['C', 'A', 'B'], y: [0, 4] });
  assert.deepEqual(grid.x, [0, 3, 8]);
  assert.deepEqual(grid.xLabels, ['A', 'B', 'C']);
  await writer.write(grid);
  f.setWrong();
  await assert.rejects(writer.write(grid), /verification failed/);
  f.setError();
  await assert.rejects(writer.write(grid), /Import error/);
  assert.deepEqual((await writer.prepare(model, { x: [0, 0], xLabels: ['A', 'B'] })).xLabels, ['A'], 'two axes at one place are one, the first');
});

test('default grid includes an intersection at every wall frame after translation', async () => {
  const original = new SpatialWideColumnModelAssembler().assemble(spatialSampleInput());
  const model = { ...original, nodes: original.nodes.map(n => ({ ...n, x: n.x + 27, y: n.y - 12 })) };
  const grid = await new EtabsReferenceGridWriter(gridClient().client).prepare(model, {});
  for (const wall of model.wallPiers) {
    const node = model.nodes.find(n => n.id === wall.endNodeId);
    assert.ok(grid.x.includes(node.x));
    assert.ok(grid.y.includes(node.y));
  }
});

test('unsupported grid schema aborts ETABS strategy before InitializeNewModel/NewBlank', async () => {
  const calls = [];
  const client = new EtabsClient({ request: async request => {
    calls.push(request);
    if (request.method === 'GetAllFieldsInTable') return { fieldKey: [], isImportable: [] };
  } });
  const model = new SpatialWideColumnModelAssembler().assemble(spatialSampleInput());
  await assert.rejects(new Etabs3DStaticStrategy(client, { grid: { name: 'ALBA' } }).analyze(model), /cannot import grid field/);
  assert.ok(!calls.some(call => call.method === 'InitializeNewModel' || call.method === 'NewBlank'));
});

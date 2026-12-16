import { everyLintel } from './lintel-depths.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { EtabsClient } from 'csi-ts';
import { AutoCadSpatialModelSource, Etabs3DStaticStrategy, SpatialWideColumnModelAssembler } from '../dist/index.js';
import { material, rectangle, spatialSampleInput } from './fixture.mjs';

test('CAD modeling reads each wall selector once and derives stories without load inputs', async () => {
  const reads = { X: 0, Y: 0 };
  const selector = (handle, points) => ({
    resolve: async () => { reads[handle]++; return [{ handle, type: 'Polyline', closed: true, points, area: 0.4, length: 0 }]; },
    resolveLabels: async () => new Map(), describe: () => handle,
  });
  const options = {
    id: 'model-only',
    sources: { wallsX: selector('X', rectangle(10, 12, 20, 20.2)), wallsY: selector('Y', rectangle(15, 15.2, 22, 24)) },
    stories: [{ id: 'N1', height: 3 }, { id: 'N2', height: 2.8 }],
    baseElevation: 1, wallMaterial: material, lintelMaterial: material, lintelDepths: everyLintel(0.3),
  };
  const { input } = await AutoCadSpatialModelSource.loadForModeling({ getTagsByHandles: async () => ({ X: 'MX', Y: 'MY' }) }, options);
  assert.deepEqual(reads, { X: 1, Y: 1 });
  assert.deepEqual(input.levels.map(level => level.elevation), [4, 6.8]);
  assert.deepEqual(input.levels[0].centerOfMass, { x: 12.6, y: 22 });
  assert.deepEqual(input.loadCases, []);
  assert.equal(new SpatialWideColumnModelAssembler().assemble(input).wallPiers.length, 4);
});

test('modeling creates and saves frames without loads, analysis or result requests', async () => {
  const input = { ...spatialSampleInput(), loadCases: [] };
  const model = new SpatialWideColumnModelAssembler().assemble(input);
  assert.deepEqual(model.loadCaseIds, []);
  const calls = [];
  const client = new EtabsClient({ async request(message) {
    calls.push(message);
    if (message.api === 'cPropMaterial' && message.method === 'GetNameList') return { numberNames: 1, myName: ['REBAR_DEFAULT'] };
    if (message.api === 'cPropRebar' && message.method === 'GetNameList') return { numberNames: 2, myName: ['#3', '#4'] };
    if (message.method === 'GetTypeRebar') return { myType: message.parameters.Name.startsWith('SOLERA') ? 2 : 1 };
    if (message.method === 'AddCartesian' || (message.api === 'cFrameObj' && message.method === 'AddByPoint')) return { name: message.parameters.UserName };
  } });
  const strategy = new Etabs3DStaticStrategy(client, { savePath: 'C:\\models\\ALBA.edb' });
  const report = await strategy.createModel(model);
  assert.equal(report.wallCount, model.wallPiers.length);
  assert.equal(report.lintelCount, model.lintels.length);
  assert.equal(report.rigidArmCount, model.rigidArms.length);
  assert.ok(calls.some(call => call.method === 'NewBlank'));
  assert.ok(calls.some(call => call.api === 'cFrameObj' && call.method === 'AddByPoint'));
  assert.equal(calls.filter(call => call.method === 'Save').length, 1);
  assert.ok(!calls.some(call => /cAnalyze|cAnalysisResults|cLoadPatterns|cCaseStatic/.test(call.api)));
  assert.ok(!calls.some(call => /SetLoad|RunAnalysis|GetAutoSeismicCode/.test(call.method)));
  calls.length = 0;
  await assert.rejects(strategy.analyze(model), /use createModel/);
  assert.deepEqual(calls, []);
});

test('preview can retain seismic patterns/cases and loads without running a solver or reading results', async () => {
  const input = spatialSampleInput();
  input.loadCases = input.loadCases.slice(0, 2);
  const model = new SpatialWideColumnModelAssembler().assemble(input);
  const calls = [];
  const client = new EtabsClient({ async request(message) {
    calls.push(message);
    if (message.api === 'cPropMaterial' && message.method === 'GetNameList') return { myName: ['REBAR_DEFAULT'] };
    if (message.api === 'cPropRebar' && message.method === 'GetNameList') return { myName: ['#3', '#4'] };
    if (message.method === 'GetTypeRebar') return { myType: message.parameters.Name.startsWith('SOLERA') ? 2 : 1 };
    if (message.method === 'AddCartesian' || (message.api === 'cFrameObj' && message.method === 'AddByPoint')) return { name: message.parameters.UserName };
    if (message.method === 'ApplyEditedTables') return { numFatalErrors: 0, numErrorMsgs: 0 };
    if (message.method === 'GetAutoSeismicCode') return { codeName: 'User Loads' };
  } });
  await new Etabs3DStaticStrategy(client, { savePath: 'C:\\models\\preview.edb' }).createModel(model, { includeLoads: true });
  assert.deepEqual(calls.filter(call => call.api === 'cLoadPatterns' && call.method === 'Add').map(call => call.parameters.Name), ['SX', 'SY']);
  assert.equal(calls.filter(call => call.method === 'SetTableForEditingArray').length, 1);
  assert.equal(calls.filter(call => call.method === 'Save').length, 1);
  assert.ok(!calls.some(call => /cAnalyze|cAnalysisResults/.test(call.api)));
  calls.length = 0;
  const empty = new SpatialWideColumnModelAssembler().assemble({ ...input, loadCases: [] });
  await assert.rejects(new Etabs3DStaticStrategy(client).createModel(empty, { includeLoads: true }), /includeLoads requires/);
  assert.deepEqual(calls, []);
});


test('CAD reports every invalid section handle and source before reaching fusion', async () => {
  const closed = (handle, points) => ({ handle, type: 'Polyline', closed: true, points });
  const line = handle => ({ handle, type: 'Line', closed: false, points: [{ x: 0, y: 0 }, { x: 1, y: 0 }] });
  const selector = (layer, geometries) => ({ resolve: async () => geometries, describe: () => `layer:${layer}` });
  let tagsRead = false;
  await assert.rejects(AutoCadSpatialModelSource.load({ getTagsByHandles: async () => { tagsRead = true; return {}; } }, {
    id: 'invalid-cad', wallMaterial: material, lintelMaterial: material, lintelDepths: everyLintel(0.3),
    levels: [{ id: 'N1', elevation: 3, centerOfMass: { x: 0, y: 0 } }], loadCases: [],
    sources: {
      wallsX: selector('MURO-X', [closed('MX', rectangle(0, 2)), line('470')]),
      wallsY: selector('MURO-Y', [closed('MY', rectangle(0, 0.2, 0, 2))]),
      columns: selector('COLUMNA', [line('608'), line('609')]),
      lintels: selector('DINTEL', [closed('BAD', [{ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 1, y: 0 }])]),
    },
  }), error => {
    assert.match(error.message, /Geometria de seccion invalida/);
    for (const identifier of ['MURO-X', '470', 'COLUMNA', '608', '609', 'BAD']) assert.ok(error.message.includes(identifier));
    assert.match(error.message, /polilinea cerrada/);
    return true;
  });
  assert.equal(tagsRead, false);
});

test('an object on no storey of the model, as a stair box over the roof, is left out of it, not refused', async () => {
  const selector = (items) => ({ resolve: async () => items.map(([handle, points]) => ({ handle, type: 'Polyline', closed: true, points, area: 0.4, length: 0 })), resolveLabels: async () => new Map(), describe: () => 'walls' });
  const options = {
    id: 'stair-box',
    sources: { wallsX: selector([['X', rectangle(10, 12, 20, 20.2)], ['BOX', rectangle(13, 14, 21, 21.2)]]), wallsY: selector([['Y', rectangle(15, 15.2, 22, 24)]]) },
    stories: [{ id: 'N1', height: 3 }, { id: 'N2', height: 2.8 }], objectLevels: { BOX: ['N3'] },
    baseElevation: 1, wallMaterial: material, lintelMaterial: material, lintelDepths: everyLintel(0.3),
  };
  const { input } = await AutoCadSpatialModelSource.loadForModeling({ getTagsByHandles: async () => ({ X: 'MX', Y: 'MY', BOX: 'MBOX' }) }, options);
  assert.deepEqual(input.walls.map((wall) => wall.id).sort(), ['MX', 'MY']);
  assert.equal(new SpatialWideColumnModelAssembler().assemble(input).wallPiers.length, 4);
});

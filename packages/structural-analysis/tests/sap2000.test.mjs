import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EtabsClient } from 'csi-ts';
import { Sap2000StaticStrategy, Etabs3DStaticStrategy, SpatialWideColumnModelAssembler } from '../dist/index.js';
import { Sap2000ModelAdapter } from '../dist/strategies/sap2000/Sap2000ModelAdapter.js';
import { compareCsiEngines } from '../dist/comparison/CsiEngineComparison.js';
import { spatialSampleInput } from './fixture.mjs';

function fakeClient() {
  const calls = [], rebar = new Map(), constraints = new Map(), userLoads = new Map();
  const transport = { async request(message) {
    calls.push(message); const p = message.parameters ?? {};
    if (message.api === 'cPropMaterial' && message.method === 'GetNameList') return { myName: ['REBAR'] };
    if (message.api === 'cPropRebar' && message.method === 'GetNameList') return { myName: ['#3', '#4'] };
    if (message.method === 'AddCartesian' || message.method === 'AddByPoint') return { name: p.UserName };
    if (message.method === 'SetRebarBeam') rebar.set(p.Name, 2);
    if (message.method === 'SetRebarColumn') rebar.set(p.Name, 1);
    if (message.method === 'GetTypeRebar') return { myType: rebar.get(p.Name) };
    if (message.api === 'cConstraint' && message.method === 'GetDiaphragm') return { axis: 'Z', cSys: 'GLOBAL' };
    if (message.method === 'SetConstraint') constraints.set(p.Name, p.ConstraintName);
    if (message.method === 'GetConstraint') return { constraintName: [constraints.get(p.Name)] };
    if (message.method === 'SetUserLoad') userLoads.set(p.Name, { myType: p.MyType, eccen: p.Eccen, num: 0, diaph: [], fX: [], fY: [], mZ: [], x: [], y: [] });
    if (message.method === 'SetUserLoadValue') {
      const row = userLoads.get(p.Name); row.num++; row.diaph.push(p.Diaph);
      for (const [field, key] of [['fX', 'FX'], ['fY', 'FY'], ['mZ', 'MZ'], ['x', 'X'], ['y', 'Y']]) row[field].push(p[key]);
    }
    if (message.method === 'GetUserLoad') return structuredClone(userLoads.get(p.Name));
    if (message.method === 'GetAutoSeismicCode') return { codeName: 'User Loads' };
  } };
  const client = new EtabsClient(transport);
  client.requestApi = (api, method, parameters = {}) => transport.request({ api, method, parameters });
  return { client, calls };
}

test('SAP2000 receives the same lower sill hinges and upper equivalent masonry sections', async () => {
  const input = spatialSampleInput();
  input.solera = { width: 0.2, depth: 0.2, material: input.lintels[0].material, stiffnessFactor: 1e4 };
  input.slabThickness = 0.2;
  input.sills = input.levels.map(level => ({ id: `A1:${level.id}`, tag: 'A1', levelId: level.id, direction: 'x',
    wallAId: 'MX-S-1', wallBId: 'MX-S-2', startFace: { x: 2, y: 0.1 }, endFace: { x: 4, y: 0.1 },
    width: 0.2, depth: 1, height: 1, material: input.walls[0].material }));
  const model = new SpatialWideColumnModelAssembler().assemble(input);
  const f = fakeClient();
  const report = await new Sap2000StaticStrategy(f.client).createModel(model);
  assert.equal(report.sillCount, 3);
  assert.ok(f.calls.some(call => call.method === 'SetGeneral' && call.parameters.Name.startsWith('ALFEIZAR_')));
  const releases = f.calls.filter(call => call.method === 'SetReleases' && /SILL_.*_LINK_/.test(call.parameters.Name));
  assert.equal(releases.length, 2);
  assert.ok(releases.every(call => call.parameters.II[5] && !call.parameters.JJ[5]));
});

for (const mode of ['stiffness', 'end-offsets']) test(`SAP2000 reuses identical frame geometry/properties/releases in ${mode} mode`, async () => {
  const model = new SpatialWideColumnModelAssembler().assemble(spatialSampleInput());
  const sap = fakeClient(), etabs = fakeClient();
  const options = { rigidArmMode: mode };
  await new Sap2000StaticStrategy(sap.client, options).createModel(model);
  await new Etabs3DStaticStrategy(etabs.client, options).createModel(model);
  const mechanical = calls => calls.filter(c => (['cPropFrame', 'cPropMaterial'].includes(c.api) && !c.method.startsWith('Get')) || (c.api === 'cFrameObj' && !['SetPier', 'SetGroupAssign'].includes(c.method)) || (c.api === 'cPointObj' && ['AddCartesian', 'SetRestraint'].includes(c.method)));
  assert.deepEqual(mechanical(sap.calls), mechanical(etabs.calls));
  assert.ok(!sap.calls.some(c => ['cStory', 'cPierLabel', 'cDiaphragm', 'cDatabaseTables'].includes(c.api)));
  assert.equal(sap.calls.filter(c => c.method === 'SetConstraint').length, model.floorConstraints.reduce((s, f) => s + 1 + f.constrainedNodeIds.length, 0));
});

test('SAP2000 assigns native User Loads at the external CM without duplicate joint forces', async () => {
  const model = new SpatialWideColumnModelAssembler().assemble(spatialSampleInput());
  const f = fakeClient();
  await new Sap2000StaticStrategy(f.client, { savePath: 'C:/models/ALBA.sdb', displayUnits: { force: 'tf', length: 'm' } }).createModel(model, { includeLoads: true });
  const loads = f.calls.filter(c => c.method === 'SetUserLoadValue');
  assert.equal(loads.length, model.loads.length);
  model.loads.forEach((load, i) => {
    assert.equal(loads[i].parameters.Name, load.caseId);
    const node = model.nodes.find(n => n.id === load.nodeId);
    assert.deepEqual(loads[i].parameters, { Name: load.caseId, Diaph: `DIAFRAGMA_${load.levelId}`, FX: load.fx, FY: load.fy, MZ: load.mz, X: node.x, Y: node.y });
  });
  assert.ok(f.calls.filter(c => c.method === 'SetUserLoad').every(c => c.parameters.MyType === 1 && c.parameters.Eccen === 0));
  assert.ok(!f.calls.some(c => ['SetLoadForce', 'SetUserCoefficient'].includes(c.method) || /MassSource/.test(c.api)));
  assert.equal(f.calls.find(c => c.method === 'Save').parameters.FileName, 'C:\\models\\ALBA.sdb');
  assert.ok(f.calls.some(c => c.method === 'SetPresentUnits' && c.parameters.Units === 'Ton_m_C'));
});

test('SAP2000 rejects ETABS native-CM mode only when assigning loads', async () => {
  const f = fakeClient();
  const model = new SpatialWideColumnModelAssembler().assemble(spatialSampleInput());
  await new Sap2000StaticStrategy(f.client, { seismicApplication: { cases: [] } }).createModel(model);
  assert.ok(!f.calls.some(call => /cLoadPatterns|cCaseStatic|cAnalyze|cAnalysisResults/.test(call.api)));
});

test('SAP2000 grid import includes the actual program version, story elevations and verifies returned coordinates', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'alba-sap-grid-'));
  const path = join(folder, 'grid.s2k');
  const model = new SpatialWideColumnModelAssembler().assemble(spatialSampleInput());
  const grid = { name: 'G2', x: [0, 2, 5], y: [0, 3], xLabels: ['A', 'B', 'C'], yLabels: ['1', '2'], tolerance: 1e-6 };
  let wrong = false;
  const client = { sapModel: { getVersion: async () => ({ version: '21.2.0' }) }, file: { openFile: async () => {} },
    requestApi: async () => ({ coordinateX: wrong ? [9] : grid.x, coordinateY: grid.y, coordinateZ: [0, 3, 6, 9] }) };
  try {
    const adapter = new Sap2000ModelAdapter(client, path);
    await adapter.writeGrid(grid, model);
    const text = await readFile(path, 'utf8');
    assert.match(text, /Version=21.2.0/); assert.match(text, /AxisDir=Z.*XRYZCoord=9/);
    wrong = true; await assert.rejects(adapter.writeGrid(grid, model), /did not retain/);
  } finally { await rm(folder, { recursive: true, force: true }); }
});

test('CSI comparison preserves engine identity, signed values and case/wall coverage', () => {
  const first = { engine: 'etabs', modelId: 'M', cases: [{ caseId: 'SX', converged: true, wallActions: [{ wallId: 'M1X', levelId: 'N1', direction: 'x', station: 'bottom', shear: 10, moment: 20, axial: 0 }] }] };
  const second = structuredClone(first); second.engine = 'sap2000';
  assert.equal(compareCsiEngines(first, second).allWithinTolerance, true);
  second.cases[0].wallActions[0].moment = -20;
  assert.equal(compareCsiEngines(first, second).allWithinTolerance, false);
  second.cases[0].wallActions = [];
  assert.throws(() => compareCsiEngines(first, second), /Missing case or walls/);
});

test('SAP2000 initializes fresh instances without reading an uninitialized lock and retries locked models only', async () => {
  const calls = [];
  const fresh = { sapModel: { initializeNewModel: async () => { calls.push('initialize'); }, getModelIsLocked: async () => { throw new Error('No model yet'); } } };
  await new Sap2000ModelAdapter(fresh).initializeModel();
  assert.deepEqual(calls, ['initialize']);
  let first = true;
  const locked = { sapModel: {
    initializeNewModel: async () => { calls.push('initialize'); if (first) { first = false; throw Object.assign(new Error('Locked'), { detail: { api: 'cSapModel', method: 'InitializeNewModel', code: 1 } }); } },
    getModelIsLocked: async () => true,
    setModelIsLocked: async flag => { calls.push(flag); },
  } };
  await new Sap2000ModelAdapter(locked).initializeModel();
  assert.deepEqual(calls, ['initialize', 'initialize', false, 'initialize']);
});

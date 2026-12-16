import assert from 'node:assert/strict';
import test from 'node:test';
import { CompatibleEtabsTransport, EtabsClient, registerEtabsCompatibility } from 'csi-ts';
// Contracts are not part of the public API; load them beside the installed csi-ts entry.
const { ETABS_CONTRACTS } = await import(new URL('./etabs-contracts.generated.js', import.meta.resolve('csi-ts')).href);
import { SpatialWideColumnModelAssembler, Etabs3DStaticStrategy } from '../dist/index.js';
import { EtabsUserSeismicLoadWriter, prepareEtabsSeismicLoads } from '../dist/strategies/etabs/EtabsUserSeismicLoadWriter.js';
import { spatialSampleInput } from './fixture.mjs';

const fields = ['Name', 'NumberSets', 'SetNumber', 'LoadAtCM', 'EccRatio', 'Story', 'Diaphragm', 'Fx', 'Fy', 'Mz', 'X', 'Y'];
function connection(remove = () => false, schema) {
  const caps = {
    schemaVersion: 1, productVersion: '18.1.0', apiAssemblyVersion: '1.0.0.0', apiFileVersion: '1.0.0.0', apiDllPath: 'C:\\ETABS 18\\ETABSv1.dll',
    methods: Object.entries(ETABS_CONTRACTS).map(([key, signature]) => {
      const [api, method] = key.split('.'); return { api, method, ...signature };
    }).filter((item) => !remove(item)),
  };
  const calls = [];
  const transport = new CompatibleEtabsTransport({ request: async (message) => {
    calls.push(message);
    if (message.method === 'GetAllFieldsInTable') return schema;
    if (message.method === 'ApplyEditedTables') return { numFatalErrors: 0, numErrorMsgs: 0, importLog: '' };
    if (message.method === 'GetAutoSeismicCode') return { codeName: 'User Loads' };
  } }, caps);
  const client = new EtabsClient(transport);
  registerEtabsCompatibility(client, transport);
  return { client, calls };
}

test('missing structural capability aborts before any model modification', async () => {
  const { client, calls } = connection((item) => item.api === 'cPropFrame' && item.method === 'SetGeneral');
  const model = new SpatialWideColumnModelAssembler().assemble(spatialSampleInput());
  await assert.rejects(new Etabs3DStaticStrategy(client).analyze(model), /cPropFrame.SetGeneral/);
  assert.deepEqual(calls, []);
});

test('legacy table support uses equivalent nodal forces including torsion', async () => {
  const { client, calls } = connection((item) => item.api === 'cDatabaseTables');
  const plan = await prepareEtabsSeismicLoads(client);
  assert.equal(plan.kind, 'joint');
  const model = new SpatialWideColumnModelAssembler().assemble(spatialSampleInput());
  const points = new Map(model.nodes.map((node) => [node.id, `POINT:${node.id}`]));
  await new EtabsUserSeismicLoadWriter(client, plan).define(model, new Map(), points);
  const loads = calls.filter((call) => call.method === 'SetLoadForce');
  assert.equal(loads.length, model.loads.length);
  model.loads.forEach((load) => {
    const sent = loads.find((call) => call.parameters.Name === points.get(load.nodeId) && call.parameters.LoadPat === load.caseId);
    assert.deepEqual(sent.parameters.Value, [load.fx, load.fy, 0, 0, 0, load.mz]);
    assert.equal(sent.parameters.CSys, 'Global');
    assert.equal(sent.parameters.Replace, false);
  });
  const patterns = calls.filter((call) => call.api === 'cLoadPatterns' && call.method === 'Add');
  assert.ok(patterns.every((call) => call.parameters.SelfWTMultiplier === 0 && call.parameters.AddAnalysisCase === false));
  const cases = calls.filter((call) => call.api === 'cCaseStaticLinear' && call.method === 'SetLoads');
  assert.equal(cases.length, model.loadCaseIds.length);
  assert.ok(cases.every((call) => call.parameters.SF[0] === 1 && call.parameters.LoadType[0] === 'Load'));
  assert.ok(!calls.some((call) => call.api === 'cDatabaseTables'));
});

test('a verified User Loads schema uses the runtime table version', async () => {
  const schema = { tableVersion: 3, fieldKey: fields, isImportable: fields.map(() => true) };
  const { client, calls } = connection(undefined, schema);
  const plan = await prepareEtabsSeismicLoads(client);
  assert.deepEqual(plan, { kind: 'table', tableVersion: 3 });
  const model = new SpatialWideColumnModelAssembler().assemble(spatialSampleInput());
  const diaphragms = new Map(model.floorConstraints.map((floor) => [floor.levelId, `D:${floor.levelId}`]));
  await new EtabsUserSeismicLoadWriter(client, plan).define(model, diaphragms);
  assert.equal(calls.find((call) => call.method === 'SetTableForEditingArray').parameters.TableVersion, 3);
});

test('changed table schema selects the fallback without writing tables', async () => {
  const { client, calls } = connection(undefined, { tableVersion: 4, fieldKey: ['Name'], isImportable: [true] });
  assert.equal((await prepareEtabsSeismicLoads(client)).kind, 'joint');
  assert.deepEqual(calls.map((call) => call.method), ['GetAllFieldsInTable']);
});

test('rejects a version lacking both seismic load paths before modifying a model', async () => {
  const { client, calls } = connection((item) => item.api === 'cDatabaseTables' || (item.api === 'cPointObj' && item.method === 'SetLoadForce'));
  await assert.rejects(prepareEtabsSeismicLoads(client), /SetLoadForce/);
  assert.deepEqual(calls, []);
});

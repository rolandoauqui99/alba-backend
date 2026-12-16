import test from 'node:test';
import assert from 'node:assert/strict';
import { CsiJointForceCutReader, CsiSectionCutReader } from '@app-alba/csi-engine/strategies/csi/CsiWallCuts';

const cut = { wallId: 'M1X', levelId: 'N1', direction: 'x', elementIds: ['P1', 'C1'], nodeIds: ['A', 'B'], centroid: { x: 1, y: 0, z: 0 } };
const model = { nodes: [{ id: 'A', x: 0, y: 0, z: 0 }, { id: 'B', x: 2, y: 0, z: 0 }, { id: 'T', x: 0, y: 0, z: 3 }], shells: { panels: [], cuts: [cut] } };
const elements = new Map([['P1', { name: 'AREA1', kind: 'area' }], ['C1', { name: 'COL1', kind: 'frame' }]]);
const points = new Map([['A', 'PA'], ['B', 'PB'], ['T', 'PT']]);

/** What ETABS was asked, and the section cut it gives back, as the live ETABS 21 run did: −H, +W and −H·h about the centroid. */
function etabs() {
  const calls = [];
  const record = (api) => new Proxy({}, { get: (_, method) => async (...args) => { calls.push({ api, method, args }); return answers[`${api}.${method}`]?.(...args); } });
  const answers = {
    'databaseTables.getAllFieldsInTable': () => ({ tableVersion: 1 }),
    'databaseTables.applyEditedTables': () => ({ numFatalErrors: 0, numErrorMsgs: 0 }),
    'analysisResults.sectionCutAnalysis': () => ({ sCut: ['CORTE_M1X_N1', 'CORTE_M1X_N1'], loadCase: ['SX', 'DX'], stepType: ['', 'Max'],
      f1: [-10, 12], f2: [0, 0], f3: [20, 30], m1: [0, 0], m2: [-30, 40], m3: [0, 0] }),
  };
  const client = { group: record('group'), areaObj: record('areaObj'), frameObj: record('frameObj'), pointObj: record('pointObj'), databaseTables: record('databaseTables'), analysisResults: record('analysisResults') };
  return { client, calls };
}

test('ETABS: a section cut for each wall and storey, by a group of its elements and the nodes on it, at its centroid', async () => {
  const { client, calls } = etabs();
  const reader = await CsiSectionCutReader.define(client, model, elements, points);
  const assigned = calls.filter((call) => call.method === 'setGroupAssign').map((call) => `${call.api}:${call.args[0]}`);
  assert.deepEqual(assigned, ['areaObj:AREA1', 'frameObj:COL1', 'pointObj:PA', 'pointObj:PB']);
  const table = calls.find((call) => call.method === 'setTableForEditingArray');
  assert.deepEqual(table.args.slice(0, 2), ['Section Cut Definitions', 1]);
  assert.deepEqual(table.args[4], ['CORTE_M1X_N1', 'Group', 'CORTE_M1X_N1', 'Analysis', 'User Specified', '1', '0', '0', '0', '0', '0']);
  // Signed in a static case, as the wall's actions are.
  const [action] = await reader.read('SX', false);
  assert.deepEqual([action.signedAxial, action.signedShear, action.signedMoment], [20, 10, 30]);
  // Magnitudes in a spectral one: its maximum row.
  const [spectral] = await reader.read('DX', true);
  assert.deepEqual([spectral.axial, spectral.shear, spectral.moment, spectral.signedShear], [30, 12, 40, undefined]);
});

test('ETABS: a cut the program rejects is said, not left out', async () => {
  const { client } = etabs();
  client.databaseTables = { getAllFieldsInTable: async () => ({ tableVersion: 1 }), setTableForEditingArray: async () => {}, applyEditedTables: async () => ({ numFatalErrors: 1, numErrorMsgs: 0, importLog: 'Group not found' }) };
  await assert.rejects(CsiSectionCutReader.define(client, model, elements, points), /rechazó los cortes de los muros: Group not found/);
});

test('SAP2000: the cut summed from its elements\' joint forces in a static case; a spectral one refused', async () => {
  const rows = (pointElm, f1, f3) => ({ pointElm, loadCase: pointElm.map(() => 'SX'), stepType: pointElm.map(() => ''), f1, f2: pointElm.map(() => 0), f3, m1: pointElm.map(() => 0), m2: pointElm.map(() => 0), m3: pointElm.map(() => 0) });
  const client = { analysisResults: {
    areaJointForceShell: async () => rows(['PA', 'PB', 'PT'], [-5, -5, 99], [5, 15, 99]),
    frameJointForce: async () => rows(['PA', 'PT'], [0, 0], [0, 0]),
  } };
  const reader = new CsiJointForceCutReader(client, model, elements, points);
  const [action] = await reader.read('SX', false);
  // R = (−10, 0, 20); about x = 1 the vertical forces 5 at x = 0 and 15 at x = 2 give M_y = −(−1·5 + 1·15) = −10.
  assert.deepEqual([action.signedAxial, action.signedShear, action.signedMoment], [20, 10, 10]);
  await assert.rejects(reader.read('DX', true), /casos espectrales/);
  client.analysisResults.areaJointForceShell = async () => rows(['PA', 'PX'], [0, 0], [0, 0]);
  await assert.rejects(reader.read('SX', false), /nudo propio, PX/);
});

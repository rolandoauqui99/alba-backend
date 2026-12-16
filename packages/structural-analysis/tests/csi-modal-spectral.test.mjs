import test from 'node:test';
import assert from 'node:assert/strict';
import { SpatialWideColumnModelAssembler } from '../dist/index.js';
import { diaphragmMass } from '@app-alba/structural-core';
import { CsiModalSpectralWriter, MODAL_CASE } from '../../csi-engine/dist/strategies/csi/CsiModalSpectralWriter.js';
import { Sap2000ModalBackend } from '../../csi-engine/dist/strategies/sap2000/Sap2000ModalBackend.js';
import { spatialSampleInput } from './fixture.mjs';

const G = 9.80665;
const definition = { edition: '2026', zone: 4, soilProfile: 'S2', useFactor: 1, reductionFactor: 6, regular: true, seismicWeightKN: 1500, baseElevation: 0,
  staticBaseShearKN: 100, combination: 'CQC', dampingRatio: .05,
  cases: [{ id: 'EX', direction: 'x', eccentricity: .05 }, { id: 'EY', direction: 'y', eccentricity: 0 }] };

/** A SAP2000 that records what it is asked, and answers with the base shears given. */
function fakeClient(shears) {
  const calls = [];
  const record = (name) => async (...args) => { calls.push([name, ...args]); };
  const rows = (ids, value) => ({ loadCase: ids, stepType: ids.map(() => 'Max') , ...value });
  const client = {
    calls,
    requestApi: async (api, method, parameters) => { calls.push([`${api}.${method}`, parameters]); },
    pointObj: { setMass: record('setMass') },
    propFrame: { getNameList: async () => ({ myName: ['MURO'] }), getModifiers: async () => ({ value: [1, 1, 1, 1, 0.5, 0.5, 1, 1] }), setModifiers: record('modifiers') },
    sapModel: { setModelIsLocked: record('unlock') },
    loadCases: { modalEigen: { setCase: record('modal'), setNumberModes: record('modes') },
      responseSpectrum: { setCase: record('rsCase'), setLoads: record('rsLoads'), setModalCase: record('rsModal'), setEccentricity: record('rsEccentricity') } },
    analysisResultsSetup: { deselectAllCasesAndCombosForOutput: record('deselect'), setCaseSelectedForOutput: record('select') },
    analysisResults: {
      baseReact: async () => rows(['EX', 'EY'], { fX: [shears.EX, 0], fY: [0, shears.EY], mZ: [0, 0] }),
      modalParticipatingMassRatios: async () => ({ loadCase: [MODAL_CASE], period: [0.5], uX: [0.95], uY: [0.95], rZ: [0.9], sumUX: [0.95], sumUY: [0.95], sumRZ: [0.9] }),
      // What the program gives once the scaled case has run again: EX's displacement 1.6 times its own.
      jointDispl: async () => rows(['EX', 'EY'], { u1: [0.016, 0], u2: [0, 0.01], r3: [0.0016, 0.001] }),
      frameForce: async () => ({ ...rows(['EX', 'EY'], { p: [1, 1], v2: [16, 10], v3: [0, 0], m2: [0, 0], m3: [32, 20] }), objSta: [0, 0] }),
    },
  };
  return client;
}

test('ETABS and SAP2000 take the mass of each level at its master joint only, the E.030 spectrum in g, a modal case and each spectral case', async () => {
  const assembled = new SpatialWideColumnModelAssembler().assemble(spatialSampleInput());
  const model = { ...assembled, floorConstraints: assembled.floorConstraints.map(floor => ({ ...floor, mass: diaphragmMass(500, 10000) })) };
  const client = fakeClient({ EX: 50, EY: 120 }), writer = new CsiModalSpectralWriter(client, new Sap2000ModalBackend(client), definition);
  const points = new Map(model.nodes.map(node => [node.id, `P${node.id}`]));
  await writer.define(model, points);
  const of = (name) => client.calls.filter(call => call[0] === name);
  // Mass and rotational inertia at each master joint, global axes, and the mass source of the joint masses alone.
  assert.equal(of('setMass').length, model.floorConstraints.length);
  const floor = model.floorConstraints[0], mass = of('setMass')[0];
  assert.deepEqual([mass[1], mass[2], mass[4]], [`P${floor.masterNodeId}`, [floor.mass.translational, floor.mass.translational, 0, 0, 0, floor.mass.rotational], false]);
  assert.deepEqual(of('cMassSource.SetMassSource')[0][1], { Name: 'MASAS_E030', MassFromElements: true, MassFromMasses: true, MassFromLoads: false, IsDefault: true, NumberLoads: 0, LoadPat: [], SF: [] });
  // SAP2000 keeps joint masses only with the elements' own: the frames' mass modifier is zero, their weight kept.
  assert.deepEqual(of('modifiers').map(call => call.slice(1)), [['MURO', [1, 1, 1, 1, 0.5, 0.5, 0, 1]]]);
  // One spectrum: Sa/g = ZUCS/R on its plateau, Z = 0.45, S = 1.10 (E.030:2026, S2 in zone 4), C = 2.5.
  const spectrum = of('cFunctionRS.SetUser')[0][1];
  assert.equal(spectrum.Name, 'E030'); assert.equal(spectrum.DampRatio, .05);
  assert.ok(Math.abs(spectrum.Value[spectrum.Period.indexOf(0.2)] - 0.45 * 1 * 2.5 * 1.10 / 6) < 1e-9);
  assert.deepEqual(of('modal').map(call => call[1]), [MODAL_CASE]);
  assert.deepEqual(of('modes')[0].slice(1), [MODAL_CASE, 3 * model.floorConstraints.length, 1]);
  // Each spectral case: its direction, the spectrum by g, the modal case, its eccentricity, CQC and 5%.
  assert.deepEqual(of('rsLoads').map(call => call.slice(1)), [['EX', 1, ['U1'], ['E030'], [G], ['Global'], [0]], ['EY', 1, ['U2'], ['E030'], [G], ['Global'], [0]]]);
  assert.deepEqual(of('rsEccentricity').map(call => call.slice(1)), [['EX', .05], ['EY', 0]]);
  assert.deepEqual(of('cCaseResponseSpectrum.SetModalComb').map(call => call[1].MyType), [1, 1]);
  assert.deepEqual(writer.caseIds, [MODAL_CASE, 'EX', 'EY']);
  // E.030 29.4: EX gives 50 kN against 80% of 100: scaled by 1.6 and run again; EY is above it, as it is.
  assert.equal(await writer.scale(), true);
  assert.equal(of('unlock').length, 1);
  const scaled = of('rsLoads').at(-1);
  assert.equal(scaled[1], 'EX'); assert.ok(Math.abs(scaled[5][0] - G * 1.6) < 1e-9);
  assert.equal(of('rsLoads').length, 3, 'only the case below the minimum is rewritten');
  // E.030 29.4: the forces read scaled; the displacements not, the program's divided by the factor of their case.
  const frames = new Map(model.wallPiers.map(pier => [pier.id, `F${pier.id}`]));
  const result = await writer.read(model, points, frames, (_direction, forces) => ({ axial: Math.abs(forces.p), shear: Math.abs(forces.v2), moment: Math.abs(forces.m3) }));
  const ex = result.cases.find(item => item.caseId === 'EX'), ey = result.cases.find(item => item.caseId === 'EY');
  assert.ok(Math.abs(ex.levels[0].ux - 0.01) < 1e-12 && Math.abs(ex.levels[0].rz - 0.001) < 1e-12);
  assert.equal(ey.levels[0].uy, 0.01);
  assert.equal(ex.wallActions[0].shear, 16);
});

test('a spectral analysis only with CQC: the products combine the modes with it', async () => {
  const client = fakeClient({ EX: 100, EY: 100 });
  const writer = new CsiModalSpectralWriter(client, new Sap2000ModalBackend(client), { ...definition, combination: 'ALTERNATIVE' });
  await assert.rejects(writer.define({ floorConstraints: [], nodes: [] }, new Map()), /CQC/);
});

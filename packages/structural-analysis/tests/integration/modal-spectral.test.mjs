import assert from 'node:assert/strict';
import test from 'node:test';
import { OpenSeesNativeSession, inspectNativeBackend } from 'opensees-ts';
import { OpenSees3DStaticStrategy, SpatialWideColumnModelAssembler } from '../../dist/index.js';
import { assembleCase, buildArtifact } from '@app-alba/opensees-engine/strategies/OpenSees3DModelAssembly';
import { diaphragmMass } from '@app-alba/structural-core';
import { e030_2026 } from '@app-alba/peru-rne';
import { spatialSampleInput } from '../fixture.mjs';

const availability = inspectNativeBackend();
const native = { skip: availability.available ? false : availability.reason };
const near = (a, b, tolerance = 1e-6) => assert.ok(Math.abs(a - b) <= tolerance * Math.max(1, Math.abs(b)), `${a} != ${b}`);

const WEIGHT = 500;
const definition = { edition: '2026', zone: 4, soilProfile: 'S2', useFactor: 1, reductionFactor: 6, regular: true, seismicWeightKN: 3 * WEIGHT, baseElevation: 0,
  staticBaseShearKN: 1, combination: 'CQC', dampingRatio: .05, cases: [{ id: 'DX', direction: 'x', eccentricity: 0 }, { id: 'DY', direction: 'y', eccentricity: 0 }] };
// A plan of 10 m each way: 5% of it, the 0.5 m of accidental eccentricity of every level.
const planOf = (model) => Object.fromEntries(model.floorConstraints.map(floor => [floor.levelId, { x: 10, y: 10 }]));
const withMass = () => {
  const model = new SpatialWideColumnModelAssembler().assemble(spatialSampleInput());
  return { ...model, floorConstraints: model.floorConstraints.map(floor => ({ ...floor, mass: diaphragmMass(WEIGHT, WEIGHT * 20) })) };
};
const modalOf = async (extra = {}) => (await new OpenSees3DStaticStrategy().analyze({ ...withMass(), modalSpectral: { ...definition, ...extra } })).modal;

test('every case in one run, as SAP2000: the static ones and each response spectrum one', native, async () => {
  const model = withMass();
  const plain = await new OpenSees3DStaticStrategy().analyze(model);
  const both = await new OpenSees3DStaticStrategy().analyze({ ...model, modalSpectral: definition });
  assert.equal(plain.modal, undefined);
  assert.deepEqual(both.cases.map(item => item.caseId), plain.cases.map(item => item.caseId), 'the static cases are solved with the spectral ones');
  assert.deepEqual(both.modal.cases.map(item => item.caseId), ['DX', 'DY']);
  assert.ok(both.modal.cases.every(item => item.wallActions.length === model.wallPiers.length));
});

test('a spectral case of one direction only, with or without its accidental eccentricity', native, async () => {
  const model = withMass();
  const cases = [{ id: 'EX', direction: 'x', eccentricity: 0 }, { id: 'EX_E', direction: 'x', eccentricity: 0.05 }, { id: 'EX_10', direction: 'x', eccentricity: 0.10 }];
  const { modal } = await new OpenSees3DStaticStrategy().analyze({ ...model, modalSpectral: { ...definition, cases, dimensions: planOf(model) } });
  assert.deepEqual(modal.cases.map(item => item.caseId), ['EX', 'EX_E', 'EX_10']);
  assert.deepEqual(modal.directions.map(item => [item.direction, item.caseId]), [['x', 'EX_10']], 'only the direction asked, its drifts with the largest eccentricity');
  const [plain, eccentric, double] = modal.cases;
  // Each case its own eccentricity: twice as much, twice the torsion it adds.
  double.wallActions.forEach((action, index) => assert.ok(Math.abs((action.shear - plain.wallActions[index].shear) - 2 * (eccentric.wallActions[index].shear - plain.wallActions[index].shear)) < 1e-6));
  eccentric.wallActions.forEach((action, index) => assert.ok(action.shear >= plain.wallActions[index].shear - 1e-9, 'the torsion only adds'));
  assert.ok(eccentric.wallActions.some((action, index) => action.shear > plain.wallActions[index].shear + 1e-9));
});

test('the first modes agree with the other eigen solver of OpenSees', native, async () => {
  const modal = await modalOf();
  const model = { ...withMass(), loads: [], loadCaseIds: ['MODAL'] };
  const session = new OpenSeesNativeSession();
  try {
    assembleCase(session, model, buildArtifact(model, 'MODAL'));
    const values = session.query.eigen('-genBandArpack', 4);
    assert.equal(values.length, 4);
    values.forEach((value, k) => near(modal.modes[k].period, 2 * Math.PI / Math.sqrt(value), 1e-6));
  } finally { session.close(); }
});

test('every mode together takes all the mass, and the response follows the spectrum', native, async () => {
  const modal = await modalOf();
  assert.equal(modal.modes.length, 9);
  const last = modal.modes.at(-1);
  near(last.cumulativeX, 1); near(last.cumulativeY, 1); near(last.cumulativeRz, 1);
  assert.ok(modal.modes.every((mode, index) => !index || mode.period <= modal.modes[index - 1].period));
  assert.deepEqual(modal.cases.map(item => item.caseId), ['DX', 'DY']);
  for (const direction of modal.directions) {
    assert.equal(direction.massCompliant, true);
    assert.equal(direction.scaleFactor, 1);
    assert.equal(direction.stories.length, 3);
    near(direction.stories[0].storyShearKN, direction.dynamicBaseShearKN);
    assert.ok(direction.stories.every((story, index) => !index || story.storyShearKN <= direction.stories[index - 1].storyShearKN));
    assert.ok(direction.stories.every(story => story.driftLimit === e030_2026.driftAndSeparation.driftLimit('masonry')));
  }
  const dx = modal.cases[0];
  assert.equal(dx.wallActions.length, 18);
  assert.ok(dx.wallActions.every(action => action.shear >= 0 && action.moment >= 0 && action.signedShear === undefined));
  assert.equal(dx.modalDrifts.length, 18);
  assert.ok(dx.levels.at(-1).ux > dx.levels[0].ux);
});

test('the longest mode is on the spectrum: a Path series gives zero at its last point', native, async () => {
  const modal = await modalOf();
  const site = e030_2026.hazard.siteParameters(4, 'S2');
  const first = modal.modes[0];
  const c = e030_2026.hazard.amplificationFactor(first.period, site.tpSeconds, site.tlSeconds);
  const coefficient = e030_2026.hazard.zoneFactor(4) * c * site.soilFactor / definition.reductionFactor;
  // The governing direction of the first mode alone takes this much of the weight.
  const direction = first.massRatioX >= first.massRatioY ? modal.directions[0] : modal.directions[1];
  const share = Math.max(first.massRatioX, first.massRatioY);
  assert.ok(direction.dynamicBaseShearKN >= .99 * share * 3 * WEIGHT * coefficient, `${direction.dynamicBaseShearKN} ${share}`);
});

test('the minimum base shear scales forces, not displacements, and accidental torsion only adds', native, async () => {
  const base = await modalOf();
  const dynamic = base.directions[0].dynamicBaseShearKN;
  const scaled = await modalOf({ staticBaseShearKN: dynamic * 2 });
  near(scaled.directions[0].scaleFactor, 1.6);
  near(scaled.directions[0].stories[0].storyShearKN, dynamic * 1.6);
  scaled.cases[0].wallActions.forEach((action, i) => near(action.shear, base.cases[0].wallActions[i].shear * 1.6));
  scaled.cases[0].levels.forEach((level, i) => near(level.ux, base.cases[0].levels[i].ux));
  const torsional = await modalOf({ dimensions: planOf(withMass()), cases: definition.cases.map(item => ({ ...item, eccentricity: 0.05 })) });
  torsional.cases[0].wallActions.forEach((action, i) => assert.ok(action.shear >= base.cases[0].wallActions[i].shear - 1e-9));
  assert.ok(torsional.cases[0].wallActions.some((action, i) => action.shear > base.cases[0].wallActions[i].shear));
});

test('each mode brings the motion of every node, not only the diaphragms', native, async () => {
  const modal = await modalOf();
  assert.equal(modal.shapes.length, 9);
  const model = withMass(), shape = modal.shapes[0];
  assert.equal(shape.nodes.length, model.nodes.length);
  const nodes = new Map(model.nodes.map(node => [node.id, node])), motion = new Map(shape.nodes.map(node => [node.nodeId, node]));
  const floor = model.floorConstraints.at(-1), master = nodes.get(floor.masterNodeId), m = motion.get(floor.masterNodeId);
  for (const id of floor.constrainedNodeIds) {
    const node = nodes.get(id), own = motion.get(id);
    near(own.ux, m.ux - m.rz * (node.y - master.y), 1e-8);
    near(own.uy, m.uy + m.rz * (node.x - master.x), 1e-8);
  }
});

test('a diaphragm without mass is rejected rather than assumed', native, async () => {
  const model = new SpatialWideColumnModelAssembler().assemble(spatialSampleInput());
  await assert.rejects(new OpenSees3DStaticStrategy().analyze({ ...model, modalSpectral: definition }), /masa/);
});

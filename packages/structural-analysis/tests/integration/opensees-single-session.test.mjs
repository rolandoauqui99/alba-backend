import assert from 'node:assert/strict';
import test from 'node:test';
import { inspectNativeBackend } from 'opensees-ts';
import { OpenSees3DStaticStrategy, SpatialWideColumnModelAssembler } from '../../dist/index.js';
import { spatialSampleInput } from '../fixture.mjs';

const availability = inspectNativeBackend();
const native = { skip: availability.available ? false : availability.reason };
// Relative, and absolute for what is zero but for the noise of the solver (the axial force of a rigid arm, 1e-9).
const near = (a, b, label) => assert.ok(Math.abs(a - b) <= 1e-9 * Math.abs(b) + 1e-7, `${label}: ${a} != ${b}`);
const same = (actual, expected) => {
  actual.levels.forEach((level, i) => ['ux', 'uy', 'rz'].forEach(key => near(level[key], expected.levels[i][key], `${actual.caseId} ${level.levelId}.${key}`)));
  actual.elementForces.forEach((element, i) => element.forces.forEach((value, slot) => near(value, expected.elementForces[i].forces[slot], `${actual.caseId} ${element.elementId}[${slot}]`)));
  actual.wallActions.forEach((action, i) => ['shear', 'moment', 'axial', 'signedShear'].forEach(key => near(action[key], expected.wallActions[i][key], `${actual.caseId} ${action.wallId}.${key}`)));
  ['fx', 'fy', 'mz'].forEach(key => near(actual.baseReaction[key], expected.baseReaction[key], `${actual.caseId} R${key}`));
};
/** Each case in a session of its own, as every case was solved before. */
const alone = async (model, caseId) => (await new OpenSees3DStaticStrategy().analyze({ ...model, loadCaseIds: [caseId] })).cases[0];

test('the cases solved in one session, the stiffness factored once, give what each gives in a session of its own', native, async () => {
  const model = new SpatialWideColumnModelAssembler().assemble(spatialSampleInput());
  const together = await new OpenSees3DStaticStrategy().analyze(model);
  for (const result of together.cases) { assert.equal(result.converged, true); same(result, await alone(model, result.caseId)); }
});


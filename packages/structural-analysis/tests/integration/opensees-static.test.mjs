import assert from 'node:assert/strict';
import test from 'node:test';
import { inspectNativeBackend } from 'opensees-ts';
import {
  OpenSees3DStaticStrategy,
  SpatialWideColumnModelAssembler,
  WallActionAggregator,
} from '../../dist/index.js';
import { spatialSampleInput } from '../fixture.mjs';

const availability = inspectNativeBackend();

test('solves the complete 3D building response in X, Y and torsion', {
  skip: availability.available ? false : availability.reason,
}, async () => {
  const model = new SpatialWideColumnModelAssembler().assemble(spatialSampleInput());
  const result = await new OpenSees3DStaticStrategy().analyze(model);
  assert.equal(result.cases.length, 3);
  for (const item of result.cases) {
    assert.equal(item.converged, true, result.diagnostics.join('\n'));
    assert.ok(item.equilibriumError < 1e-8);
    assert.equal(item.levels.length, 3);
  }
  assert.ok(result.cases.find((item) => item.caseId === 'SX').levels.at(-1).ux > 0);
  assert.ok(result.cases.find((item) => item.caseId === 'SY').levels.at(-1).uy > 0);
  assert.ok(result.cases.find((item) => item.caseId === 'ST').levels.at(-1).rz > 0);
  const totals = WallActionAggregator.byLevelAndDirection(result);
  const sx = totals.filter((item) => item.caseId === 'SX' && item.direction === 'x');
  const sy = totals.filter((item) => item.caseId === 'SY' && item.direction === 'y');
  assert.deepEqual(sx.map((item) => Math.round(item.sumShear)), [60, 50, 30]);
  assert.deepEqual(sy.map((item) => Math.round(item.sumShear)), [60, 50, 30]);
  // The overturning moment at each level (30·9 + 20·6 + 10·3 = 420 at the base) is taken by the walls' own moments and,
  // where lintels couple them (San Bartolomé), by the couple of their axial forces: the two together, exactly.
  const node = new Map(model.nodes.map((item) => [item.id, item]));
  const at = (action, axis) => node.get(model.wallPiers.find((pier) => pier.wallId === action.wallId && pier.levelId === action.levelId).startNodeId)[axis];
  for (const [caseId, direction, axis, totals] of [['SX', 'x', 'x', sx], ['SY', 'y', 'y', sy]]) {
    const actions = result.cases.find((item) => item.caseId === caseId).wallActions;
    totals.forEach((total, n) => {
      const level = `N${n + 1}`, here = actions.filter((action) => action.levelId === level);
      const couple = here.reduce((sum, action) => sum + action.signedAxial * at(action, axis), 0);
      assert.ok(Math.abs(total.sumMoment + couple - [420, 240, 90][n]) < 1e-3, `${caseId} ${level}: ${total.sumMoment} + ${couple}`);
      if (direction === 'x') assert.ok(couple > 0 && total.sumMoment < [420, 240, 90][n], 'the X walls are coupled by their lintels');
    });
  }
  assert.ok(result.cases.every((item) => item.wallActions.length === 18));
  assert.ok(result.diagnostics.every((line) => !/singular|failed|nan/i.test(line)));
});

test('signed forces follow the load, and moment and shear agree through the height of a wall', {
  skip: availability.available ? false : availability.reason,
}, async () => {
  const model = new SpatialWideColumnModelAssembler().assemble(spatialSampleInput());
  const result = await new OpenSees3DStaticStrategy().analyze(model);
  for (const [caseId, direction] of [['SX', 'x'], ['SY', 'y']]) {
    const actions = result.cases.find((item) => item.caseId === caseId).wallActions;
    for (const action of actions) {
      assert.ok(Math.abs(Math.abs(action.signedShear) - action.shear) < 1e-9);
      assert.ok(Math.abs(Math.abs(action.signedMoment) - action.moment) < 1e-9);
    }
    const along = actions.filter((action) => action.direction === direction);
    assert.ok(along.every((action) => action.signedShear > 0 && action.signedMoment > 0), caseId);
    // Through the height, a wall's moment grows by its shear times the storey height only where no lintel couples it:
    // a coupled wall takes, at each floor, the moment its rigid arms bring from the lintels.
    const coupled = new Set(model.rigidArms.map((arm) => arm.wallId));
    for (const action of along.filter((item) => !coupled.has(item.wallId))) {
      const above = along.find((other) => other.wallId === action.wallId && other.levelId === `N${Number(action.levelId.slice(1)) + 1}`);
      if (above) assert.ok(Math.abs(action.signedMoment - above.signedMoment - action.signedShear * 3) < 1e-6, `${action.wallId} ${action.levelId}`);
    }
  }
});

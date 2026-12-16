import assert from 'node:assert/strict';
import test from 'node:test';
import { SpatialWideColumnModelAssembler } from '../../dist/index.js';
import { OpenSeesLinearTimeHistory } from '@app-alba/opensees-engine/seismic/timeHistory/OpenSeesLinearTimeHistory';
import { spatialSampleInput } from '../fixture.mjs';

/** The sample building with a diaphragm mass on each floor, t·s²/m as kN·s²/m. */
function massiveModel(mass = 20) {
  const model = new SpatialWideColumnModelAssembler().assemble(spatialSampleInput());
  return { ...model, floorConstraints: model.floorConstraints.map((floor) => ({ ...floor, mass: { translational: mass, rotational: mass * 5 } })) };
}

test('a slow ground motion along X: the base shear is the total mass times the ground acceleration, nothing along Y', () => {
  // a(t) = A·sin²(πt/5): it starts with no acceleration and no slope, so no free vibration is set off.
  const model = massiveModel(), dt = 0.01, amplitude = 2, duration = 5;
  const x = Array.from({ length: 501 }, (_, i) => amplitude * Math.sin(Math.PI * i * dt / duration) ** 2), y = x.map(() => 0);
  const [recorded, rotated] = new OpenSeesLinearTimeHistory().analyze(model, { dampingRatio: 0.05, runs: [
    { pairId: 'R1', orientation: 'recorded', dt, x, y }, { pairId: 'R1', orientation: 'rotated', dt, x, y },
  ] });
  // The building's own period is a small fraction of 5 s: it follows the ground quasi-statically.
  const total = model.floorConstraints.reduce((sum, floor) => sum + floor.mass.translational, 0);
  const expected = total * amplitude;
  assert.ok(Math.abs(recorded.peakBaseShear.x - expected) <= 0.01 * expected, `Vx ${recorded.peakBaseShear.x} vs ${expected}`);
  assert.ok(recorded.peakBaseShear.y < 1e-6 * expected, 'nothing along Y');
  assert.ok(recorded.stories.every((story) => story.master.driftX > 0 && story.master.driftY < 1e-9));
  // Turned a quarter, X's record acts along Y: quasi-static as well, the same base shear whatever the stiffness.
  assert.ok(Math.abs(rotated.peakBaseShear.y - expected) <= 0.01 * expected, `Vy ${rotated.peakBaseShear.y} vs ${expected}`);
  assert.ok(rotated.peakBaseShear.x < 1e-6 * expected);
  assert.equal(recorded.roof.x.time.length, recorded.roof.x.values.length);
  assert.ok(recorded.wallActions.some((action) => action.direction === 'x' && action.shear > 0));
});

test('replaying a run gives the floors of that same run: its roof, frame by frame', () => {
  const model = massiveModel(), dt = 0.01, run = { pairId: 'R1', orientation: 'recorded', dt, x: Array.from({ length: 501 }, (_, i) => Math.sin(i * dt * 9) * Math.sin(Math.PI * i / 500)), y: Array.from({ length: 501 }, (_, i) => 0.6 * Math.cos(i * dt * 13) * Math.sin(Math.PI * i / 500)) };
  const engine = new OpenSeesLinearTimeHistory(), [result] = engine.analyze(model, { dampingRatio: 0.05, runs: [run] });
  const history = engine.floorMotion(model, { dampingRatio: 0.05, run, firstStep: 100, lastStep: 300, every: 10 });
  const floors = model.floorConstraints.length, size = 3 * floors;
  assert.deepEqual(history.levelIds, model.floorConstraints.map((floor) => floor.levelId));
  assert.equal(history.values.length, 21 * size);
  assert.ok(Math.abs(history.start - 1) < 1e-12 && Math.abs(history.step - 0.1) < 1e-12);
  for (let frame = 0; frame < 21; frame++) {
    const step = 100 + 10 * frame, top = frame * size + size - 3;
    assert.ok(Math.abs(history.values[top] - result.roof.x.values[step]) < 1e-12, `ux at step ${step}`);
    assert.ok(Math.abs(history.values[top + 1] - result.roof.y.values[step]) < 1e-12, `uy at step ${step}`);
  }
  assert.throws(() => engine.floorMotion(model, { dampingRatio: 0.05, run, firstStep: 100, lastStep: 900, every: 10 }), /tramo del registro/);
});

test('it asks for the masses and a damping it can use', () => {
  const plain = new SpatialWideColumnModelAssembler().assemble(spatialSampleInput()), runs = [{ pairId: 'R', orientation: 'recorded', dt: 0.01, x: [0, 1], y: [0, 1] }];
  assert.throws(() => new OpenSeesLinearTimeHistory().analyze(plain, { dampingRatio: 0.05, runs }), /masa del diafragma/);
  assert.throws(() => new OpenSeesLinearTimeHistory().analyze(massiveModel(), { dampingRatio: 0, runs }), /amortiguamiento/);
});

test('the periods of the modes, longest first, from the same assembly', () => {
  const periods = new OpenSeesLinearTimeHistory().periods(massiveModel());
  assert.equal(periods.length, 3 * massiveModel().floorConstraints.length);
  assert.ok(periods.every((period, i) => period > 0 && (i === 0 || period <= periods[i - 1] * (1 + 1e-9))));
  // Four times the mass, twice the period.
  const heavier = new OpenSeesLinearTimeHistory().periods(massiveModel(80));
  assert.ok(Math.abs(heavier[0] / periods[0] - 2) < 1e-4);
});

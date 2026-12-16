import assert from 'node:assert/strict';
import test from 'node:test';
import { SpatialWideColumnModelAssembler } from '../../dist/index.js';
import { assembleCase, buildArtifact } from '@app-alba/opensees-engine/strategies/OpenSees3DModelAssembly';
import { spatialSampleInput } from '../fixture.mjs';

/** Records what the assembly asks of OpenSees, without solving anything. */
function recorder() {
  const calls = [];
  const ops = new Proxy({}, { get: (_, name) => (...args) => { calls.push([name, ...args]); } });
  return { session: { ops }, calls };
}

/** The sample with its first lintel released at both ends: the engine honours a release wherever a model asks for one. */
const releasedSample = () => {
  const model = new SpatialWideColumnModelAssembler().assemble(spatialSampleInput());
  return { ...model, lintels: model.lintels.map((lintel, n) => n ? lintel : { ...lintel, releases: { inPlaneMomentStart: true, inPlaneMomentEnd: true } }) };
};

test('lintels are built into their walls\' arms, as San Bartolomé models them: they couple the walls', () => {
  const model = new SpatialWideColumnModelAssembler().assemble(spatialSampleInput());
  assert.ok(model.lintels.length && model.lintels.every((lintel) => !lintel.releases.inPlaneMomentStart && !lintel.releases.inPlaneMomentEnd));
  const { session, calls } = recorder();
  assembleCase(session, model, buildArtifact(model, model.loadCaseIds[0]));
  assert.equal(calls.filter(call => call[0] === 'equalDOF').length, 0, 'no end released');
});

test('a rigid arm a lintel reaches across its wall has no torsion, so that the lintel is not built into the wall out of its plane', () => {
  const model = new SpatialWideColumnModelAssembler().assemble(spatialSampleInput());
  const artifact = buildArtifact(model, model.loadCaseIds[0]);
  const { session, calls } = recorder();
  assembleCase(session, model, artifact);
  for (const arm of model.rigidArms) {
    const call = calls.find(item => item[0] === 'element' && item[2] === artifact.elementTags.get(arm.id));
    const [, , , , , , area, torsion] = call;
    assert.equal(!!arm.torsionFree, model.lintels.some(lintel => arm.lintelIds.includes(lintel.id) && lintel.direction !== arm.direction));
    assert.ok(arm.torsionFree ? torsion < area * 1e-3 : torsion > 0, arm.id);
  }
});

test('every bar is a Timoshenko beam; a released end is its own node tied by equalDOF but for the in-plane rotation', () => {
  const model = releasedSample();
  const artifact = buildArtifact(model, model.loadCaseIds[0]);
  const { session, calls } = recorder();
  assembleCase(session, model, artifact);
  const elements = calls.filter(call => call[0] === 'element');
  assert.ok(elements.every(call => call[1] === 'ElasticTimoshenkoBeam'), 'no Euler–Bernoulli bars where the ends are free');
  const arms = new Set(model.rigidArms.map(arm => artifact.elementTags.get(arm.id)));
  for (const call of elements.filter(call => arms.has(call[2]))) {
    const [, , , , , , area, , , , avy, avz] = call;
    assert.ok(Math.abs(avy - area * 5 / 6) < 1e-9 * area && Math.abs(avz - area * 5 / 6) < 1e-9 * area, 'rigid arms take 5/6 of their area in shear, as ETABS');
  }
  const ties = calls.filter(call => call[0] === 'equalDOF');
  const released = model.lintels.filter(lintel => lintel.releases.inPlaneMomentStart).length + model.lintels.filter(lintel => lintel.releases.inPlaneMomentEnd).length;
  assert.equal(ties.length, released, 'one tie per released end');
  for (const [, , , dofs] of ties) { assert.equal(dofs.length, 5); assert.ok(!dofs.includes(4) || !dofs.includes(5), 'the in-plane rotation is the one left free'); }
  const extra = calls.filter(call => call[0] === 'nodes').slice(1).flatMap(call => call[1].map(node => node[0]));
  assert.equal(new Set(extra).size, released, 'a node of its own for each released end');
  assert.ok(extra.every(tag => !artifact.nodeTags.has(tag) && ![...artifact.nodeTags.values()].includes(tag)));
});

test('a released bar a hundredth of a millimetre off X or Y, as drawings leave it, is taken along it; a skewed one is refused', () => {
  const model = releasedSample();
  const lintel = model.lintels.find(item => item.releases.inPlaneMomentStart || item.releases.inPlaneMomentEnd);
  assert.ok(lintel, 'the sample has a released lintel');
  const nodes = new Map(model.nodes.map(node => [node.id, node]));
  const start = nodes.get(lintel.startNodeId), end = nodes.get(lintel.endNodeId), alongX = Math.abs(end.x - start.x) > Math.abs(end.y - start.y);
  const span = Math.hypot(end.x - start.x, end.y - start.y);
  const moved = (offset) => ({ ...model, nodes: model.nodes.map(node => node.id === end.id ? { ...node, ...(alongX ? { y: node.y + offset } : { x: node.x + offset }) } : node) });
  const assemble = (shifted) => { const artifact = buildArtifact(shifted, shifted.loadCaseIds[0]); assembleCase(recorder().session, shifted, artifact); };
  assert.doesNotThrow(() => assemble(moved(5e-6)));
  assert.throws(() => assemble(moved(span * 0.1)), /solo se liberan barras horizontales en X o en Y/);
});

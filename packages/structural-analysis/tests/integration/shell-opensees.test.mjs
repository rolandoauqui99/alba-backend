import assert from 'node:assert/strict';
import test from 'node:test';
import { inspectNativeBackend } from 'opensees-ts';
import { OpenSees3DStaticStrategy } from '@app-alba/opensees-engine/strategies/OpenSees3DStaticStrategy';
import { SpatialShellModelAssembler } from '@app-alba/structural-core/assembly/SpatialShellModelAssembler';
import { SpatialWideColumnModelAssembler } from '@app-alba/structural-core/assembly/SpatialWideColumnModelAssembler';
import { meshWalls } from '@app-alba/structural-core/geometry/WallShellMesh';
import { diaphragmMass } from '@app-alba/structural-core';
import { masonry, shellBoxColumns, shellBoxInput } from '../shellBox.mjs';

const availability = inspectNativeBackend();
const native = { skip: availability.available ? false : availability.reason };
const within = (actual, expected, share, why) => assert.ok(Math.abs(actual - expected) <= share * Math.abs(expected), `${why}: ${actual} against ${expected}`);

/**
 * A wall alone, 1 m long, 4 m high, 15 cm thick, fixed at its foot and held at its head by a rigid diaphragm, P = 10 kN
 * along it at the head. Timoshenko: δ = PH³/3EI + PH/(κGA), κ = 5/6.
 */
function cantilever(target) {
  const L = 1, H = 4, t = 0.15, P = 10;
  const mesh = meshWalls([{ id: 'M', start: { x: 0, y: 0 }, end: { x: L, y: 0 }, levels: ['N1'] }], [{ id: 'N1', bottom: 0, top: H }], { target, tolerance: 1e-6 });
  const [foot] = mesh.feet, top = mesh.nodes.filter((node) => Math.abs(node.z - H) < 1e-9).map((node) => node.id);
  const model = {
    id: 'VOLADIZO', baseElevation: 0, wallPiers: [], rigidArms: [], lintels: [],
    nodes: [...mesh.nodes.map((node) => ({ ...node, role: 'shell', levelId: node.z === 0 ? 'BASE' : 'N1' })), { id: 'MASTER:N1', x: L / 2, y: 0, z: H, role: 'diaphragm-master', levelId: 'N1' }],
    shells: { panels: mesh.panels.map((panel) => ({ kind: 'spatial-shell', ...panel, thickness: t, material: masonry })),
      cuts: [{ wallId: 'M', levelId: 'N1', direction: 'x', elementIds: foot.panelIds, nodeIds: foot.nodeIds, centroid: { x: L / 2, y: 0, z: 0 } }] },
    floorConstraints: [{ levelId: 'N1', masterNodeId: 'MASTER:N1', constrainedNodeIds: top, coupledDofs: ['ux', 'uy', 'rz'] }],
    loads: [{ caseId: 'P', levelId: 'N1', nodeId: 'MASTER:N1', fx: P, fy: 0, mz: 0 }], loadCaseIds: ['P'],
    fixedNodeIds: mesh.nodes.filter((node) => node.z === 0).map((node) => node.id),
  };
  const I = t * L ** 3 / 12, A = t * L, { elasticModulus: E, shearModulus: G } = masonry;
  return { model, P, H, timoshenko: P * H ** 3 / (3 * E * I) + P * H / (5 / 6 * G * A) };
}

test('a cantilever wall of shells deflects as Timoshenko does, the finer its mesh the closer; its cut gives back P and PH', native, async () => {
  const run = async (target) => { const own = cantilever(target), [result] = (await new OpenSees3DStaticStrategy().analyze(own.model)).cases; return { ...own, result }; };
  const coarse = await run(0.25), fine = await run(0.125);
  for (const { result, P, H, timoshenko } of [coarse, fine]) {
    assert.ok(result.converged, 'equilibrium');
    within(result.levels[0].ux, timoshenko, 0.05, 'deflection');
    const [action] = result.wallActions;
    within(action.signedShear, P, 1e-6, 'shear'); within(action.signedMoment, P * H, 1e-6, 'moment');
  }
  // Converging: the finer mesh nearer, and little changed from the coarser.
  assert.ok(Math.abs(fine.result.levels[0].ux - fine.timoshenko) <= Math.abs(coarse.result.levels[0].ux - coarse.timoshenko) + 1e-9);
  within(fine.result.levels[0].ux, coarse.result.levels[0].ux, 0.02, 'mesh');
});

test('a building of shells: the walls of the direction carry the storey shears, little changed by the mesh', native, async () => {
  const solve = async (target) => (await new OpenSees3DStaticStrategy().analyze(new SpatialShellModelAssembler().assemble(shellBoxInput, { target, columns: shellBoxColumns }))).cases[0];
  const coarse = await solve(0.5), fine = await solve(0.25);
  assert.ok(coarse.converged && fine.converged);
  assert.equal(coarse.wallActions.length, 10);
  for (const [levelId, shear] of [['N1', 30], ['N2', 20]]) {
    const along = (result) => result.wallActions.filter((action) => action.direction === 'x' && action.levelId === levelId);
    within(along(coarse).reduce((sum, action) => sum + action.signedShear, 0), shear, 0.03, `storey shear ${levelId}`);
    for (const action of along(coarse)) within(action.signedShear, along(fine).find((own) => own.wallId === action.wallId).signedShear, 0.05, `${action.wallId} ${levelId} with the mesh`);
  }
  // As the equivalent frame shares it: the whole wall at y = 4 and the two pieces with the opening at y = 0.
  const frame = (await new OpenSees3DStaticStrategy().analyze(new SpatialWideColumnModelAssembler().assemble(shellBoxInput))).cases[0];
  const share = (result) => result.wallActions.find((action) => action.wallId === 'M2X' && action.levelId === 'N1').signedShear / 30;
  assert.ok(share(coarse) > 0.5 && share(frame) > 0.5, `the whole wall carries the larger share: ${share(coarse)} as shells, ${share(frame)} as piers`);
});

test('the modal spectral analysis of a building of shells gives each wall its actions and its drifts', native, async () => {
  const model = new SpatialShellModelAssembler().assemble(shellBoxInput, { target: 0.5, columns: shellBoxColumns });
  const definition = { edition: '2026', zone: 4, soilProfile: 'S2', useFactor: 1, reductionFactor: 3, regular: true, seismicWeightKN: 200, baseElevation: 0,
    staticBaseShearKN: 1, combination: 'CQC', dampingRatio: .05, cases: [{ id: 'DX', direction: 'x', eccentricity: 0 }, { id: 'DY', direction: 'y', eccentricity: 0 }] };
  const massive = { ...model, floorConstraints: model.floorConstraints.map((floor) => ({ ...floor, mass: diaphragmMass(100, 100 * 2.7) })), modalSpectral: definition };
  const { modal } = await new OpenSees3DStaticStrategy().analyze(massive);
  for (const own of modal.cases) {
    assert.equal(own.wallActions.length, 10, own.caseId);
    assert.ok(own.wallActions.every((action) => action.shear >= 0 && Number.isFinite(action.moment)));
    assert.equal(own.modalDrifts.length, 10);
  }
  // The walls along the earthquake carry it; those across it, only the torsion the opening gives the box.
  const dx = modal.cases.find((own) => own.caseId === 'DX'), base = (direction) => dx.wallActions.filter((action) => action.direction === direction && action.levelId === 'N1').reduce((sum, action) => sum + action.shear, 0);
  assert.ok(base('x') > base('y'), `X walls carry DX: ${base('x')} against ${base('y')}`);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { wallCutAction, wallCutActions } from '@app-alba/structural-core/results/WallCutActions';
import { assertPierWalls } from '@app-alba/structural-core/validation/WallRepresentationSupport';
import { wallActionFrom } from '@app-alba/opensees-engine/strategies/OpenSeesStaticRecovery';
import { OpenSeesPushover } from '@app-alba/opensees-engine/pushover/OpenSeesPushover';

const close = (actual, expected, why) => assert.ok(Math.abs(actual - expected) < 1e-9, `${why}: ${actual} against ${expected}`);
const signed = ({ signedAxial, signedShear, signedMoment }) => [signedAxial, signedShear, signedMoment];

/**
 * A wall 3 m long along X, its storey 2.6 m high, cut at its foot through the nodes of its two panels' lower edge. What
 * holds the part above: a load H = 10 along +X at the top and a weight W = 30, so the cut gives back −H and +W, and
 * the moment of H about the foot shared between its ends as vertical forces.
 */
const H = 10, W = 30, h = 2.6, d = 1.5;
const nodes = new Map([['A', { x: -d, y: 0, z: 0 }], ['B', { x: 0, y: 0, z: 0 }], ['C', { x: d, y: 0, z: 0 }], ['D', { x: -d, y: 0, z: h }], ['E', { x: d, y: 0, z: h }]]);
const cut = { wallId: 'M1X', levelId: 'N1', direction: 'x', elementIds: ['P1', 'P2'], nodeIds: ['A', 'B', 'C'], centroid: { x: 0, y: 0, z: 0 } };
const end = (W / 2) - (h * H) / (2 * d), other = (W / 2) + (h * H) / (2 * d);
const forces = new Map([
  ['P1', { elementId: 'P1', nodes: [{ nodeId: 'A', force: [-H / 2, 0, end, 0, 0, 0] }, { nodeId: 'B', force: [0, 0, 0, 0, 0, 0] }, { nodeId: 'D', force: [99, 99, 99, 9, 9, 9] }] }],
  ['P2', { elementId: 'P2', nodes: [{ nodeId: 'B', force: [0, 0, 0, 0, 0, 0] }, { nodeId: 'C', force: [-H / 2, 0, other, 0, 0, 0] }, { nodeId: 'E', force: [99, 99, 99, 9, 9, 9] }] }],
]);

test('a cut gives back what holds the part above it: compression, the shear of +X and the moment it bends with, positive', () => {
  const action = wallCutAction(cut, nodes, forces);
  assert.deepEqual([action.wallId, action.levelId, action.direction, action.station], ['M1X', 'N1', 'x', 'bottom']);
  close(action.signedAxial, W, 'compression'); close(action.signedShear, H, 'shear'); close(action.signedMoment, H * h, 'moment');
  assert.deepEqual([action.axial, action.shear, action.moment].map((value) => Math.round(value * 1e9) / 1e9), [W, H, H * h]);
});

test('signed as an equivalent pier is: the same forces at a pier foot give the same actions, in X and in Y', () => {
  // A pier's local axes in OpenSees: x up, y along −Y, z along +X; its local end forces at its foot, turned to global.
  const local = [12, -3.5, 7.25, 0.4, -18, 26];
  const [n, vy, vz, t, my, mz] = local, global = [vz, -vy, n, mz, -my, t];
  for (const direction of ['x', 'y']) {
    const pier = { wallId: 'M', levelId: 'N1', direction };
    const own = wallCutAction({ ...pier, elementIds: ['P'], nodeIds: ['O'], centroid: { x: 2, y: 5, z: 0 } }, new Map([['O', { x: 2, y: 5, z: 0 }]]), new Map([['P', { elementId: 'P', nodes: [{ nodeId: 'O', force: global }] }]]));
    signed(wallActionFrom(pier, local)).forEach((value, k) => close(signed(own)[k], value, `${direction} ${['axial', 'shear', 'moment'][k]}`));
  }
});

test('every cut of the model, and none taken without the forces of its elements', () => {
  const model = { nodes: [...nodes].map(([id, node]) => ({ id, ...node, role: 'shell', levelId: 'N1' })), shells: { panels: [], cuts: [cut] } };
  assert.equal(wallCutActions(model, [...forces.values()]).length, 1);
  assert.throws(() => wallCutActions(model, [forces.get('P1')]), /faltan las fuerzas del elemento P2/);
});

test('what analyses walls as piers alone refuses a model of shells rather than analyse it without its walls', () => {
  assert.throws(() => assertPierWalls({ shells: { panels: [], cuts: [] } }, 'OpenSees'), /OpenSees aún no analiza muros modelados como shells/);
  assert.doesNotThrow(() => assertPierWalls({}, 'OpenSees'));
  assert.throws(() => new OpenSeesPushover({}).analyze({ shells: { panels: [], cuts: [] } }, {}), /El pushover de OpenSees aún no analiza muros modelados como shells/);
});

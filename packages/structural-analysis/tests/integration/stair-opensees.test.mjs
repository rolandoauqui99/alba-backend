import assert from 'node:assert/strict';
import test from 'node:test';
import { inspectNativeBackend } from 'opensees-ts';
import { OpenSees3DStaticStrategy } from '@app-alba/opensees-engine/strategies/OpenSees3DStaticStrategy';
import { SpatialWideColumnModelAssembler } from '@app-alba/structural-core/assembly/SpatialWideColumnModelAssembler';
import { stairSection } from '@app-alba/structural-core/assembly/StairModelAssembler';
import { lintelPieces } from '@app-alba/structural-core/domain/LintelPieces';
import { concrete, shellBoxInput } from '../shellBox.mjs';

const availability = inspectNativeBackend();
const native = { skip: availability.available ? false : availability.reason };

/**
 * A stair of two flights and a landing (ida y vuelta) in the first storey of the box, as San Bartolomé's (2006, Fig. 15):
 * up along +x from M1Y to the landing against M2Y at mid height, back along −x to M1Y at the floor above.
 */
const stair = { id: 'E1', levels: ['N1'], width: 1.0, waist: 0.12, material: { ...concrete, weightPerVolume: 24, compressiveStrength: 17161.6 }, strips: [
  { start: { wallId: 'M1Y' }, end: { wallId: 'M2Y' }, points: [{ x: 0.15, y: 1, rise: 0 }, { x: 0.9, y: 1, rise: 0 }, { x: 2.9, y: 1, rise: 0.5 }, { x: 3.85, y: 1, rise: 0.5 }] },
  { start: { wallId: 'M2Y' }, end: { wallId: 'M1Y' }, points: [{ x: 3.85, y: 2.5, rise: 0.5 }, { x: 2.9, y: 2.5, rise: 0.5 }, { x: 0.9, y: 2.5, rise: 1 }, { x: 0.15, y: 2.5, rise: 1 }] }] };
const assemble = (input) => new SpatialWideColumnModelAssembler().assemble(input);

test('a stair in the model: bars of its width and waist, links without torsion, the wall split where its landing rests', () => {
  const model = assemble({ ...shellBoxInput, stairs: [stair] });
  const bars = model.frames.filter((frame) => frame.role === 'stair'), links = model.frames.filter((frame) => frame.role === 'rigid-link');
  // 3 bars a strip (landing, flight, landing), and a link at each of its ends.
  assert.deepEqual([bars.length, links.length], [6, 4]);
  assert.deepEqual(bars[0].section, stairSection(stair));
  assert.ok(Math.abs(bars[0].section.i33 - 1.0 * 0.12 ** 3 / 12) < 1e-15);
  assert.ok(links.every((link) => link.section.torsion < bars[0].section.torsion * 1e-5));
  // M2Y, the landing's wall, split at 1.30 m: the pier to it, its continuation above, the base forces still the pier's.
  const pier = model.wallPiers.find((item) => item.wallId === 'M2Y' && item.levelId === 'N1');
  const split = model.nodes.find((node) => node.id === pier.endNodeId);
  assert.equal(Number(split.z.toFixed(6)), 1.3);
  assert.ok(pier.storyEndNodeId && pier.storyEndNodeId !== pier.endNodeId);
  assert.equal(model.sillFrames.filter((frame) => frame.role === 'wall-continuation' && frame.wallId === 'M2Y').length, 1);
  // At the floors it rests on M1Y's own nodes: M1Y is not split.
  assert.equal(model.wallPiers.find((item) => item.wallId === 'M1Y' && item.levelId === 'N1').storyEndNodeId, undefined);
});

test('a stair whose end is not on its wall in the storey is said, not modelled', () => {
  assert.throws(() => assemble({ ...shellBoxInput, stairs: [{ ...stair, strips: [{ ...stair.strips[0], end: { wallId: 'NADA' } }] }] }), /muro NADA no está en el piso N1/);
  assert.throws(() => assemble({ ...shellBoxInput, stairs: [{ ...stair, levels: ['N9'] }] }), /nivel N9 no existe/);
});

test('OpenSees: the stair braces the storey along its flights, and every wall keeps its actions', native, async () => {
  const without = await new OpenSees3DStaticStrategy().analyze(assemble(shellBoxInput));
  const withStair = await new OpenSees3DStaticStrategy().analyze(assemble({ ...shellBoxInput, stairs: [stair] }));
  const ux = (result) => result.cases[0].levels.find((level) => level.levelId === 'N1').ux;
  assert.ok(withStair.cases[0].converged);
  // The flights run along X: the storey's drift along X drops, by the strut the stair is.
  assert.ok(ux(withStair) < 0.9 * ux(without), `${ux(withStair)} against ${ux(without)}`);
  const walls = (result) => result.cases[0].wallActions.map((action) => `${action.wallId}/${action.levelId}`).sort();
  assert.deepEqual(walls(withStair), walls(without));
});

/**
 * A flight from the ground of the first storey up to the lintel D1 at its floor, as the flights of San Bartolomé
 * (2006) rest on the central beam of axis A: the lintel split under it, in two pieces, the flight held at the base.
 */
const onLintel = { id: 'E2', levels: ['N1'], width: 1.0, waist: 0.12, material: stair.material, strips: [
  { start: { ground: true }, end: { lintelIds: ['D1'] }, points: [{ x: 2, y: 2.4, rise: 0 }, { x: 2, y: 2, rise: 0 }, { x: 2, y: 0.4, rise: 1 }, { x: 2, y: 0.15, rise: 1 }] }] };

test('a stair on a lintel splits it where it rests, and on the ground is held there', () => {
  const model = assemble({ ...shellBoxInput, stairs: [onLintel] }), lintel = model.lintels.find((item) => item.id === 'D1');
  assert.equal(lintel.throughNodeIds.length, 1);
  const at = model.nodes.find((node) => node.id === lintel.throughNodeIds[0]);
  assert.deepEqual([at.x, Number(at.y.toFixed(6)), at.z], [2, 0.075, 2.6]);
  assert.deepEqual(lintelPieces(lintel).map((piece) => [piece.id, piece.first, piece.last]), [['D1', true, false], ['D1#2', false, true]]);
  const link = model.frames.find((frame) => frame.role === 'rigid-link');
  assert.deepEqual([link.startNodeId, link.section.torsion < stairSection(onLintel).torsion * 1e-5], [at.id, true]);
  const start = model.frames.find((frame) => frame.role === 'stair').startNodeId;
  assert.ok(model.fixedNodeIds.includes(start));
  // A lintel holds it only at a floor; the ground, only at the base.
  assert.throws(() => assemble({ ...shellBoxInput, stairs: [{ ...onLintel, strips: [{ ...onLintel.strips[0], end: { lintelIds: ['D1'] }, points: onLintel.strips[0].points.map((p) => ({ ...p, rise: p.rise / 2 })) }] }] }), /solo a la altura de un piso/);
  assert.throws(() => assemble({ ...shellBoxInput, stairs: [{ ...onLintel, levels: ['N2'] }] }), /terreno solo en la base/);
});

test('OpenSees: a stair on a lintel and the ground, analysed, every wall keeping its actions', native, async () => {
  const without = await new OpenSees3DStaticStrategy().analyze(assemble(shellBoxInput));
  const withStair = await new OpenSees3DStaticStrategy().analyze(assemble({ ...shellBoxInput, stairs: [onLintel] }));
  assert.ok(withStair.cases[0].converged);
  const walls = (result) => result.cases[0].wallActions.map((action) => `${action.wallId}/${action.levelId}`).sort();
  assert.deepEqual(walls(withStair), walls(without));
  // Along its flight, in Y, the storey stiffer.
  const uy = (result) => result.cases.map((item) => Math.abs(item.levels.find((level) => level.levelId === 'N1').uy));
  assert.ok(Math.max(...uy(withStair)) <= Math.max(...uy(without)) + 1e-12);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { EtabsClient } from 'csi-ts';
import { SpatialWideColumnModelAssembler, Etabs3DStaticStrategy } from '../dist/index.js';
import { planEtabsPropertyNames, csiFrameMembers } from '../dist/strategies/etabs/EtabsPropertyNaming.js';
import { concrete, shellBoxInput } from './shellBox.mjs';

const fc = 17161.6, concreteOf = { ...concrete, compressiveStrength: fc };
const input = { ...shellBoxInput, lintels: shellBoxInput.lintels.map((lintel) => ({ ...lintel, material: concreteOf })) };
const stair = { id: 'E1', levels: ['N1'], width: 1.0, waist: 0.12, material: concreteOf, strips: [
  { start: { wallId: 'M1Y' }, end: { wallId: 'M2Y' }, points: [{ x: 0.15, y: 1, rise: 0 }, { x: 0.9, y: 1, rise: 0 }, { x: 2.9, y: 1, rise: 0.5 }, { x: 3.85, y: 1, rise: 0.5 }] }] };

test('ETABS: a model of piers takes its stairs, their bars and links as general sections of their own, the split wall as its continuation', async () => {
  const model = new SpatialWideColumnModelAssembler().assemble({ ...input, stairs: [stair] });
  assert.equal(csiFrameMembers(model).length, 5);
  const names = planEtabsPropertyNames(model);
  assert.deepEqual([...new Set(names.columns.values())].map((name) => name.replace(/_\d+$/, '')).sort(), ['ESCALERA', 'ESCALERA_APOYO']);
  const calls = [];
  const client = new EtabsClient({ async request(message) {
    calls.push(message);
    if (message.api === 'cPropMaterial' && message.method === 'GetNameList') return { myName: ['REBAR_DEFAULT'] };
    if (message.api === 'cPropRebar' && message.method === 'GetNameList') return { myName: ['#3', '#4'] };
    if (message.method === 'GetTypeRebar') return { myType: message.parameters.Name.startsWith('SOLERA') ? 2 : 1 };
    if (message.method === 'AddCartesian' || message.method === 'AddByPoint') return { name: message.parameters.UserName };
  } });
  await new Etabs3DStaticStrategy(client).createModel(model);
  const frames = calls.filter((call) => call.api === 'cFrameObj' && call.method === 'AddByPoint').map((call) => call.parameters.UserName);
  assert.equal(frames.filter((name) => name.startsWith('STAIR')).length, 5);
  // The wall the landing rests on, split: its continuation above the landing is a frame of the model too.
  assert.ok(frames.some((name) => name.includes('M2Y') && name.includes('STAIR')), frames.join(', '));
  const sections = calls.filter((call) => call.api === 'cPropFrame' && call.method === 'SetGeneral').map((call) => call.parameters.Name);
  assert.ok(sections.some((name) => name.startsWith('ESCALERA_')));
});

test('ETABS: a frame of columns, beams or braces in a model of piers is still refused; a stair alone is not', async () => {
  const withStair = new SpatialWideColumnModelAssembler().assemble({ ...input, stairs: [stair] });
  const column = { kind: 'spatial-frame', id: 'C', frameId: 'C', role: 'column', levelId: 'N1', startNodeId: withStair.nodes[0].id, endNodeId: withStair.nodes[1].id, section: withStair.frames[0].section, material: concreteOf, pinned: false };
  await assert.rejects(new Etabs3DStaticStrategy({}).analyze({ ...withStair, frames: [...withStair.frames, column] }), /aún no se exportan a ETABS/);
  assert.equal(csiFrameMembers({ ...withStair, frames: [...withStair.frames, column] }).length, 5);
});

test('ETABS: a lintel a stair rests on goes in two pieces of its section, offsets at its own ends; the stair on the ground held', async () => {
  const onLintel = { ...stair, id: 'E2', strips: [{ start: { ground: true }, end: { lintelIds: ['D1:N1', 'D1'] }, points: [{ x: 2, y: 2.4, rise: 0 }, { x: 2, y: 2, rise: 0 }, { x: 2, y: 0.4, rise: 1 }, { x: 2, y: 0.15, rise: 1 }] }] };
  const model = new SpatialWideColumnModelAssembler().assemble({ ...input, stairs: [onLintel] });
  const calls = [];
  const client = new EtabsClient({ async request(message) {
    calls.push(message);
    if (message.api === 'cPropMaterial' && message.method === 'GetNameList') return { myName: ['REBAR_DEFAULT'] };
    if (message.api === 'cPropRebar' && message.method === 'GetNameList') return { myName: ['#3', '#4'] };
    if (message.method === 'GetTypeRebar') return { myType: message.parameters.Name.startsWith('SOLERA') ? 2 : 1 };
    if (message.method === 'AddCartesian' || message.method === 'AddByPoint') return { name: message.parameters.UserName };
  } });
  await new Etabs3DStaticStrategy(client).createModel(model);
  const lintels = calls.filter((call) => call.api === 'cFrameObj' && call.method === 'AddByPoint' && call.parameters.UserName.startsWith('LINTEL'));
  assert.equal(lintels.length, 2, lintels.map((call) => call.parameters.UserName).join(', '));
  assert.equal(new Set(lintels.map((call) => call.parameters.PropName)).size, 1);
  // The two pieces meet where the stair rests: the end of one, the start of the other.
  assert.ok(lintels[0].parameters.Point2 && lintels[0].parameters.Point2 === lintels[1].parameters.Point1, JSON.stringify(lintels.map((call) => call.parameters)));
  const restraints = calls.filter((call) => call.api === 'cPointObj' && call.method === 'SetRestraint').map((call) => call.parameters.Name);
  assert.ok(restraints.some((name) => name.includes('STAIR')), restraints.join(', '));
});

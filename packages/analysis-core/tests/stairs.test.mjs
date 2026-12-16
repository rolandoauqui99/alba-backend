import test from 'node:test';
import assert from 'node:assert/strict';
import { FloorMassCalculator, flightSelfWeight, stairContributions, stairStripLoads } from '../dist/index.js';

const close = (actual, expected, tolerance = 1e-9) => assert.ok(Math.abs(actual - expected) <= tolerance * Math.max(1, Math.abs(expected)), `${actual} != ${expected}`);
const rect = (handle, tag, x0, y0, x1, y1, extra = {}) => ({
  geometry: { handle, closed: true, points: [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }] }, tag, ...extra,
});
// San Bartolomé (PUCP, 2006), §6.1 and Fig. 3: landings of 1.0 m, a flight of 2.0 m, t/m.
const strip = { segments: [{ kind: 'landing', run: 1 }, { kind: 'flight', run: 2, riser: 0.16, tread: 0.25 }, { kind: 'landing', run: 1 }], waist: 0.12, unitWeight: 2.4, finishes: 0.1, live: 0.2 };

test('the stair of San Bartolomé: 0.53 t/m² its flight, 0.63 with finishes, 1.02 and 0.40 t/m its reactions', () => {
  close(flightSelfWeight(0.16, 0.25, 0.12, 2.4), 2.4 * (0.08 + 0.12 * Math.hypot(1, 0.64)));
  assert.equal(flightSelfWeight(0.16, 0.25, 0.12, 2.4).toFixed(2), '0.53');
  const loads = stairStripLoads(strip);
  assert.deepEqual(loads.segments.map((segment) => segment.dead.toFixed(2)), ['0.39', '0.63', '0.39']);
  assert.deepEqual([loads.start.dead, loads.end.dead].map((value) => value.toFixed(2)), ['1.02', '1.02']);
  assert.deepEqual([loads.start.live, loads.end.live].map((value) => value.toFixed(2)), ['0.40', '0.40']);
  // An unequal strip, a landing of 2 m at the start, span 5 m: by the lever rule, by hand,
  // end = (0.388·2·1 + 0.634·2·3 + 0.388·1·4.5) / 5 = 1.265 and start = 2.432 − 1.265 = 1.167 t/m.
  const uneven = stairStripLoads({ ...strip, segments: [{ kind: 'landing', run: 2 }, ...strip.segments.slice(1)] });
  assert.deepEqual([uneven.start.dead, uneven.end.dead].map((value) => value.toFixed(3)), ['1.167', '1.265']);
  close(uneven.start.dead + uneven.end.dead, 0.388 * 3 + (flightSelfWeight(0.16, 0.25, 0.12, 2.4) + 0.1) * 2);
  assert.throws(() => stairStripLoads({ ...strip, segments: [] }), /no tiene/);
});

const geometry = {
  walls: [rect('A', 'X7', 0, 0, 0.13, 3, { category: 'wall-y' }), rect('B', 'Y1', 4.13, 0, 4.26, 3, { category: 'wall-y' })],
  lintels: [], slabs: [],
};
const strategy = (liveLoadFactor) => ({ kind: liveLoadFactor === 1 ? 'axial' : 'seismic', verticalElementHeight: 2.4, liveLoadFactor, liveLoadWeight: (area, q) => area * q * liveLoadFactor });
const base = { liveLoadPerArea: 0, lintelDepths: {}, sillHeight: 1, plasterThickness: 0, slab: { type: 'bidirectional', thickness: 0.12 },
  specificWeights: { masonry: 1.8, concrete: 2.4, plaster: 2 }, includePlaster: false, includeBondBeams: false };
const stair = { name: 'Escalera E-1', width: 1.14, strip, start: { handle: 'A', at: { x: 0.13, y: 1.5 } }, end: { handle: 'B', at: { x: 4.13, y: 1.5 } } };

test('a stair loads the walls it rests on: dead as itself, live by the share of the metering, at where it rests', () => {
  const run = (factor, stairs) => FloorMassCalculator.calculateWeights(geometry, { ...base, strategy: strategy(factor), stairs });
  const without = run(1, []), service = run(1, [stair]), seismic = run(0.25, [stair]);
  const own = (result, kind, handle) => result.contributions.filter((item) => item.itemName === 'Escalera E-1' && item.kind === kind && item.sourceHandle === handle).reduce((sum, item) => sum + item.weight, 0);
  const reaction = stairStripLoads(strip);
  close(own(service, 'stair', 'A'), reaction.start.dead * 1.14);
  close(own(service, 'live-load', 'A'), reaction.start.live * 1.14);
  close(own(seismic, 'live-load', 'B'), reaction.end.live * 1.14 * 0.25);
  // The whole stair reaches the storey: its dead load and its full live load in service.
  close(service.totalWeight - without.totalWeight, (reaction.start.dead + reaction.end.dead + reaction.start.live + reaction.end.live) * 1.14);
  assert.throws(() => run(1, [{ ...stair, end: { handle: 'Z', at: { x: 0, y: 0 } } }]), /apoyo de fin no es un muro, una viga, un dintel ni la losa/);
});

// San Bartolomé (2006), §6.1: "½ (2.47)(1.02 + 0.25x0.4)" on each X2, the central beam of axis A (a lintel of 2.47 m
// between them) carrying the two flights that meet there side by side, each as wide as half of it.
test('on a lintel, each wall takes what of the width lies on its half; on the slab, each its cells; below, the floor under', () => {
  const lintels = [rect('L:a', 'X2', 0.13, 0, 1.365, 0.13, { sourceHandle: 'L', owner: { handle: 'A', tag: 'X2' }, category: 'lintel' }),
    rect('L:b', 'X2', 1.365, 0, 2.6, 0.13, { sourceHandle: 'L', owner: { handle: 'B', tag: "X2'" }, category: 'lintel' })];
  const floor = { walls: [rect('A', 'X2', -1.37, 0, 0.13, 0.13, { category: 'wall-x' }), rect('B', "X2'", 2.6, 0, 4.1, 0.13, { category: 'wall-x' })], lintels, slabs: [] };
  const on = (x) => ({ handle: 'L', at: { x, y: 0.13 }, across: { x: 1, y: 0 } });
  const flights = [{ ...stair, width: 1.235, start: on(0.13 + 0.6175), end: on(0.13 + 0.6175) }, { ...stair, width: 1.235, start: on(0.13 + 1.8525), end: on(0.13 + 1.8525) }]
    .map((item, k) => ({ ...item, name: `T${k}`, start: { ...item.start, below: true } }));
  // The upper end of the storey's flight and the lower end of the one above, on the same beam.
  const carried = [...stairContributions(floor, [flights[0]], 0.25), ...stairContributions(floor, [flights[1]], 0.25, 'below')];
  const on2 = (handle) => carried.filter((item) => item.sourceHandle === handle).reduce((sum, item) => sum + item.weight, 0);
  const reaction = stairStripLoads(strip);
  close(on2('A'), 1.235 * (reaction.end.dead + 0.25 * reaction.end.live));
  close(on2('B'), 1.235 * (reaction.start.dead + 0.25 * reaction.start.live));
  // As printed, of the reactions rounded to 1.02 and 0.40: within that rounding (0.5 %).
  close(on2('A'), 0.5 * 2.47 * (1.02 + 0.25 * 0.4), 0.005);
  assert.ok(carried.every((item) => item.lintel === 'L'));
  // One flight in the middle of the beam: half on each X2.
  const middle = stairContributions(floor, [{ ...stair, width: 1.14, start: on(1.365), end: on(1.365) }], 1).filter((item) => item.kind === 'stair');
  assert.deepEqual(middle.map((item) => [item.sourceHandle, Number((item.weight / (reaction.start.dead * 1.14)).toFixed(9))]).sort(), [['A', 0.5], ['A', 0.5], ['B', 0.5], ['B', 0.5]]);
  // Off the lintel, said.
  assert.throws(() => stairContributions(floor, [{ ...stair, start: on(5), end: on(5) }], 1), /no cae sobre el dintel/);
  // On the slab: the cells of the walls that own them, by what of the width lies on each.
  const slabs = [rect('S1', 'X2', 0, 0.13, 2, 3, { owner: { handle: 'A', tag: 'X2' } }), rect('S2', "X2'", 2, 0.13, 4, 3, { owner: { handle: 'B', tag: "X2'" } })];
  const slab = { handle: 'LOSA', on: 'slab', at: { x: 1.8, y: 1 }, across: { x: 1, y: 0 } };
  const onSlab = stairContributions({ ...floor, slabs }, [{ ...stair, width: 1.0, start: slab, end: slab }], 1).filter((item) => item.kind === 'stair');
  close(onSlab.filter((item) => item.sourceHandle === 'B').reduce((sum, item) => sum + item.weight, 0), 2 * 0.3 * reaction.start.dead);
});

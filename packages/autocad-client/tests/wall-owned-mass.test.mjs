import { everyLintel } from './lintel-depths.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { wallOwnedFloorGeometry, FloorCenterOfMassService, AxialFloorWeightStrategy, BuildingCenterOfMassService } from '../dist/analysis.js';

const ring = (x0, x1, y0, y1) => [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
const tagged = (handle, points, category) => ({ tag: handle, category, geometry: { handle, closed: true, points: points.map(p => ({ ...p, z: 0 })), type: 'Polyline' } });
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, `${a} != ${b}`);
function prepare() {
  const walls = [tagged('M1X', ring(0, 1, 0, .2), 'wall-x'), tagged('M2X', ring(3, 4, 0, .2), 'wall-x')];
  const lintel = tagged('D', ring(1, 3, 0, .2), 'lintel');
  const slab = tagged('S', ring(0, 4, .2, 2.2));
  const loaded = { geometry: { walls, lintels: [lintel], slabs: [slab] }, warnings: [],
    sourceGeometry: { supports: [], slabs: [slab.geometry] } };
  const cell = (supportHandle, polygon, area) => ({ supportHandle, supportTag: supportHandle, supportKind: supportHandle === 'D' ? 'lintel' : 'wall-x', polygon, area });
  const tributary = { warnings: [], slabs: [{ slabHandle: 'S', slabPolygon: ring(0, 4, .2, 2.2), slabArea: 8, assignedArea: 8, unassignedArea: 0, warnings: [], cells: [
    cell('M1X', ring(0, 1, .2, 2.2), 2), cell('D', ring(1, 3, .2, 2.2), 4), cell('M2X', ring(3, 4, .2, 2.2), 2),
  ] }] };
  return wallOwnedFloorGeometry(loaded, tributary, .01);
}
const common = { sources: {}, strategy: new AxialFloorWeightStrategy({ totalLevelHeight: 3 }), liveLoadPerArea: 2,
  lintelDepths: everyLintel(.3), plasterThickness: 0, slab: { type: 'bidirectional', thickness: .2 },
  specificWeights: { masonry: 18, concrete: 24, plaster: 20 } };

test('half the lintel length and its tributary cell belong to each end wall; all weights retain physical centroids', () => {
  const prepared = prepare();
  const mass = FloorCenterOfMassService.calculatePrepared(prepared.loaded, prepared.tributary, common);
  assert.ok(mass.contributions.every(c => ['M1X', 'M2X'].includes(c.sourceHandle)));
  for (const tag of ['M1X', 'M2X']) {
    const items = mass.contributions.filter(c => c.sourceHandle === tag);
    near(items.filter(c => c.kind === 'lintel').reduce((s, c) => s + c.weight, 0), 1.44);
    near(items.filter(c => c.kind === 'slab').reduce((s, c) => s + c.weight, 0), 19.2);
    near(items.filter(c => c.kind === 'live-load').reduce((s, c) => s + c.weight, 0), 8);
    near(prepared.tributary.slabs[0].cells.filter(c => c.supportHandle === tag).reduce((s, c) => s + c.area, 0), 4);
  }
  const halves = mass.contributions.filter(c => c.kind === 'lintel');
  near(halves[0].centroid.x, 1.5); near(halves[1].centroid.x, 2.5);
  near(mass.centerOfMass.x, 2);
  near(mass.totalWeight, 2 * (10.8 + .96 + 1.44 + 19.2 + 8));
});

test('a wall-targeted item uses its own tributary, solera and half-lintel surfaces; extra coating is not shared twice', () => {
  const p = prepare();
  const mass = FloorCenterOfMassService.calculatePrepared(p.loaded, p.tributary, { ...common, areaWeights: [
    { name: 'Acabado', weightPerArea: 2, targets: { tags: ['M1X'] }, surfaces: ['internal-tributary', 'solera-plan', 'lintel-plan'], additionalAreas: [{ tag: 'M1X', area: 1 }] },
  ] });
  const added = mass.contributions.filter(c => c.kind === 'area-load');
  assert.ok(added.every(c => c.sourceHandle === 'M1X'));
  near(added.reduce((s, c) => s + c.planArea, 0), 4 + .2 + .2 + 1);
  near(added.reduce((s, c) => s + c.weight, 0), 10.8);
});

test('roof live load and its participating fraction are independent from intermediate floors', async () => {
  const p = prepare();
  const mass = await BuildingCenterOfMassService.calculate({}, { slabThickness: .2, specificWeights: common.specificWeights,
    metering: { type: 'seismic', alpha: .5 }, levels: [
      { id: 'Piso', wallHeight: 2.8, sources: {}, slab: { type: 'bidirectional' }, liveLoadPerArea: 2, lintelDepths: everyLintel(.3), plasterThickness: 0 },
      { id: 'Techo', wallHeight: 2.8, sources: {}, slab: { type: 'bidirectional' }, liveLoadPerArea: 1, seismicLiveLoadFactor: .25, lintelDepths: everyLintel(.3), plasterThickness: 0 },
    ] }, p);
  const live = i => mass.levels[i].result.contributions.filter(c => c.kind === 'live-load').reduce((s, c) => s + c.weight, 0);
  near(live(0), 8); near(live(1), 2);
  near(mass.levels[0].effectiveVerticalHeight, 3); near(mass.levels[1].effectiveVerticalHeight, 1.5);
  assert.ok(mass.levels.every(l => l.result.strategy === 'seismic'));
});

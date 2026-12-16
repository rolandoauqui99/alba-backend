import test from 'node:test';
import assert from 'node:assert/strict';
import { ContactDetector } from '../dist/analysis/ContactDetector.js';
import { WallFusionService } from '../dist/analysis/WallFusionService.js';
import { ringDistance, segmentDistance, toRing } from '../dist/analysis/geometryMath.js';

const rect = (handle, x0, y0, x1, y1) => ({ handle, type: 'Polyline', closed: true, area: (x1 - x0) * (y1 - y0), length: 2 * (x1 - x0 + y1 - y0), points: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(([x, y]) => ({ x, y, z: 0 })) });
const main = rect('main', 0, 0, 5, 0.13);
const crossing = rect('crossing', 2.5, -7, 2.63, 5);

test('segments that cross are at no distance, though every end is far from the other', () => {
  const across = { p1: { x: 0, y: 0 }, p2: { x: 10, y: 0 } }, along = { p1: { x: 5, y: -5 }, p2: { x: 5, y: 5 } };
  assert.equal(segmentDistance(across, along), 0);
  assert.equal(ringDistance(toRing(main), toRing(crossing)), 0);
});

test('segments apart keep their distance, and a shared end is still a contact', () => {
  const low = { p1: { x: 0, y: 0 }, p2: { x: 10, y: 0 } };
  assert.equal(segmentDistance(low, { p1: { x: 0, y: 2 }, p2: { x: 10, y: 2 } }), 2);
  assert.equal(segmentDistance(low, { p1: { x: 10, y: 0 }, p2: { x: 10, y: 3 } }), 0);
});

test('a transverse wall that passes through the wall is one of its contacts', () => {
  assert.deepEqual(ContactDetector.findContacts(main, [crossing, rect('far', 9, -1, 9.13, 1)], 0.02).map((contact) => contact.candidate.handle), ['crossing']);
});

test('it gives a flange on each side, by the length available on that side', () => {
  const limiter = (thickness, available) => Math.min(available / 2, Math.max(available / 4, 6 * thickness));
  const [result] = WallFusionService.fuseAll([main], [crossing], limiter, 0.02, [], true);
  assert.equal(result.contactCount, 1);
  const used = Object.fromEntries(result.trace.effectiveContributions.map((piece) => [piece.side, piece.usedLength]));
  assert.ok(Math.abs(used.top - limiter(0.13, 4.87)) < 1e-9);
  assert.ok(Math.abs(used.bottom - limiter(0.13, 7)) < 1e-9);
});

// Coordinates as drawn, with their rounding noise: an exact drawing does not show the gap.
const drawn = (handle, points) => ({ handle, type: 'Polyline', closed: true, area: 1, length: 1, points: points.map(({ x, y }) => ({ x, y, z: 0 })) });
const AS_DRAWN = {"wall":[{"x":7.979999999999911,"y":13.189999999999817},{"x":7.979999999999911,"y":17},{"x":7.84999999999991,"y":17},{"x":7.84999999999991,"y":13.189999999999817}],"x":[[{"x":3.4999999999997726,"y":16.87},{"x":12.13000000000011,"y":16.87},{"x":12.13000000000011,"y":17.000000000000004},{"x":3.4999999999997726,"y":17.000000000000004}],[{"x":5.25,"y":14.34999999999991},{"x":10.5,"y":14.34999999999991},{"x":10.5,"y":14.47999999999991},{"x":5.25,"y":14.47999999999991}]],"columns":[[{"x":7.849999999999908,"y":17},{"x":7.979999999999913,"y":17},{"x":7.979999999999913,"y":16.869999999999997},{"x":7.849999999999908,"y":16.869999999999997}],[{"x":7.849999999999908,"y":14.479999999999908},{"x":7.979999999999913,"y":14.479999999999908},{"x":7.979999999999913,"y":14.349999999999909},{"x":7.849999999999908,"y":14.349999999999909}]]};

test('a flange stacked on a transformed column stays joined to it', () => {
  const across = AS_DRAWN.x.map((points, index) => drawn('x' + index, points)), columns = AS_DRAWN.columns.map((points, index) => drawn('c' + index, points));
  const [result] = WallFusionService.fuseAllWithEndSections([drawn('wall', AS_DRAWN.wall)], across, columns, new Set(columns.map((column) => column.handle)), () => 0.78, { transformationFactor: 0.7938 / 0.13, placement: 'centered' }, 0.02, 0.02, true);
  assert.equal(result.polygons.length, 1);
});

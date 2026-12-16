import assert from 'node:assert/strict';
import test from 'node:test';
import { TributaryAreaService, TributaryPartitioner, ringArea } from '../dist/analysis.js';

// L panel: 10x4 lower arm and 4x6 upper arm, re-entrant corner at (4, 4).
const lRing = [
  { x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 4 }, { x: 4, y: 4 }, { x: 4, y: 10 }, { x: 0, y: 10 },
];

// Stepped panel: M27Y descends 0.65 m from M14X and the step runs to M15Y.
const stepped = [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 2.95 }, { x: 2.6, y: 2.95 }, { x: 2.6, y: 3.6 }, { x: 0, y: 3.6 }];

const shapes = {
  T: [{ x: 0, y: 6 }, { x: 4, y: 6 }, { x: 4, y: 0 }, { x: 8, y: 0 }, { x: 8, y: 6 }, { x: 12, y: 6 }, { x: 12, y: 10 }, { x: 0, y: 10 }],
  U: [{ x: 0, y: 0 }, { x: 12, y: 0 }, { x: 12, y: 10 }, { x: 8, y: 10 }, { x: 8, y: 4 }, { x: 4, y: 4 }, { x: 4, y: 10 }, { x: 0, y: 10 }],
  step: [{ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 5, y: 2 }, { x: 10, y: 2 }, { x: 10, y: 8 }, { x: 0, y: 8 }],
  inclined: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 4 }, { x: 5, y: 4 }, { x: 3, y: 9 }, { x: 0, y: 9 }],
  clockwiseFar: [
    { x: 500000, y: 8000000 }, { x: 500000, y: 8000010 }, { x: 500004, y: 8000010 },
    { x: 500004, y: 8000004 }, { x: 500010, y: 8000004 }, { x: 500010, y: 8000000 },
  ],
};

test('bidirectional L panel keeps 45-degree convex corners and resolves the re-entrant corner with straight lines', () => {
  const cells = TributaryPartitioner.partitionBidireccional(lRing, edgesOf(lRing));

  assertAreas(cells, { w0: 18, w1: 4, w2: 10, w3: 10, w4: 4, w5: 18 });
  // Each wall at the re-entrant corner (4,4) ends perpendicular to its face instead of on a bisector.
  assert.ok(hasVertex(cellOf(cells, 'w2').polygon, 4, 2));
  assert.ok(hasVertex(cellOf(cells, 'w3').polygon, 2, 4));
});

test('unidirectional X on an L panel cuts each arm at mid-span and ends the step strip straight at the corner', () => {
  const cells = TributaryPartitioner.partitionUnidireccional(lRing, edgesOf(lRing), 'x', 0.2);

  assertAreas(cells, { w0: 7.36, w1: 12.64, w2: 4.48, w3: 10.72, w4: 2.56, w5: 26.24 });
  // Walls parallel to the span keep a max(4e, 0.8) strip.
  assert.ok(Math.abs(Math.max(...cellOf(cells, 'w0').polygon.map((p) => p.y)) - 0.8) < 1e-9);
  assert.ok(Math.abs(Math.min(...cellOf(cells, 'w2').polygon.map((p) => p.y)) - 3.2) < 1e-9);
  // No mid-span cut lies between the corner and the left wall, so the strip stops at x = 4.
  assert.ok(hasVertex(cellOf(cells, 'w2').polygon, 4, 3.2));
  // The lower arm spans 0..10 and is cut at x = 5; the upper arm spans 0..4 and is cut at x = 2.
  assert.ok(Math.abs(Math.min(...cellOf(cells, 'w1').polygon.map((p) => p.x)) - 5) < 1e-9);
  assert.ok(Math.abs(Math.min(...cellOf(cells, 'w3').polygon.map((p) => p.x)) - 2) < 1e-9);
});

test('a strip past a re-entrant corner continues straight up to the mid-span cut of its bay', () => {
  // Stepped panel: M27Y descends from M14X and its foot runs to M15Y.
  const ring = [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 2.95 }, { x: 2.6, y: 2.95 }, { x: 2.6, y: 3.6 }, { x: 0, y: 3.6 }];
  const edges = [
    { id: 'M16X', p1: ring[0], p2: ring[1] }, { id: 'M15Y', p1: ring[1], p2: ring[2] },
    { id: 'M27Y', p1: ring[2], p2: ring[3] }, { id: 'M27Y', p1: ring[3], p2: ring[4] },
    { id: 'M14X', p1: ring[4], p2: ring[5] }, { id: 'M16Y', p1: ring[5], p2: ring[0] },
  ];

  const cells = TributaryPartitioner.partitionUnidireccional(ring, edges, 'x', 0.2);

  assertAreas(cells, { M16X: 2.56, M14X: 1.44, M27Y: 1.51, M15Y: 3.34, M16Y: 4.64 });
  // M27Y follows the M14X 45-degree cut, the M14X strip line, the mid-span cut x = 2 and its own 0.8 strip.
  for (const [x, y] of [[1.8, 2.8], [2, 2.8], [2, 2.15], [3.2, 2.15]]) assert.ok(hasVertex(cellOf(cells, 'M27Y').polygon, x, y), `${x},${y}`);
  // M16Y keeps a clean bay: a straight cut at x = 2 between the M16X and M14X strips.
  assert.equal(Math.max(...cellOf(cells, 'M16Y').polygon.map((p) => p.x)), 2);
});

test('a lintel reached by a wall only across a re-entrant corner goes whole to its other end wall', () => {
  // The step is a lintel between M15Y and M27Y; the second panel leaves M27Y's thickness between them.
  for (const ring of [stepped, [...stepped.slice(0, 3), { x: 2.73, y: 2.95 }, ...stepped.slice(3)]]) {
    const at = (x, y) => ring.find((p) => p.x === x && p.y === y);
    const edges = [
      { id: 'M16X', p1: at(0, 0), p2: at(4, 0) }, { id: 'M15Y', p1: at(4, 0), p2: at(4, 2.95) },
      { id: 'D1', p1: at(4, 2.95), p2: ring[3], isDintel: true, startWallId: 'M15Y', endWallId: 'M27Y' },
      { id: 'M27Y', p1: at(2.6, 2.95), p2: at(2.6, 3.6) }, { id: 'M14X', p1: at(2.6, 3.6), p2: at(0, 3.6) },
      { id: 'M16Y', p1: at(0, 3.6), p2: at(0, 0) },
    ];
    for (const spanDirection of ['x', 'y']) {
      const cells = TributaryPartitioner.partitionUnidireccional(ring, edges, spanDirection, 0.2);
      // One polygon per wall: nothing is left touching its wall only at a vertex.
      assert.equal(cells.length, new Set(cells.map((cell) => cell.wallId)).size, spanDirection);
      const m27y = cellOf(cells, 'M27Y').polygon;
      assert.ok(m27y.every((p) => p.x <= 2.6 + 1e-9 || p.y >= 2.95 - 1e-9), `${spanDirection}: M27Y stays on its own side`);
    }
  }
});

test('bidirectional stepped panel is cut along the prolonged vertical wall', () => {
  const edges = [
    { id: 'M16X', p1: stepped[0], p2: stepped[1] }, { id: 'M15Y', p1: stepped[1], p2: stepped[2] },
    { id: 'M27Y', p1: stepped[2], p2: stepped[3] }, { id: 'M27Y', p1: stepped[3], p2: stepped[4] },
    { id: 'M14X', p1: stepped[4], p2: stepped[5] }, { id: 'M16Y', p1: stepped[5], p2: stepped[0] },
  ];

  const cells = TributaryPartitioner.partitionBidireccional(stepped, edges);

  // M27Y has one area at each of its faces: the vertical one and the step.
  assertAreas(cells, { M16X: 4.04, M15Y: 2.17, M27Y: 1.19125, M14X: 2.84875, M16Y: 3.24 }, 6);
  // Left of the cut x = 2.6, M14X and M16X meet at mid-height; M27Y keeps only the area facing its face.
  assert.ok(hasVertex(cellOf(cells, 'M14X').polygon, 2.6, 1.8));
  assert.ok(cells.filter((cell) => cell.wallId === 'M27Y').every((cell) => cell.polygon.every((p) => p.x >= 1.95 - 1e-9)));
});

test('unidirectional Y on the mirrored L panel matches unidirectional X', () => {
  const mirrored = lRing.map(({ x, y }) => ({ x: y, y: x }));
  const x = areasOf(TributaryPartitioner.partitionUnidireccional(lRing, edgesOf(lRing), 'x', 0.2));
  const y = areasOf(TributaryPartitioner.partitionUnidireccional(mirrored, edgesOf(mirrored), 'y', 0.2));

  for (const [wallId, area] of x) assert.ok(Math.abs(y.get(wallId) - area) < 1e-6, wallId);
});

test('re-entrant panels conserve area in every load criterion, with or without a free edge', () => {
  for (const [name, ring] of Object.entries(shapes)) {
    const area = ringArea(ring);
    for (const skip of [[], [1]]) {
      const edges = edgesOf(ring).filter((_, index) => !skip.includes(index));
      for (const cells of [
        TributaryPartitioner.partitionBidireccional(ring, edges),
        TributaryPartitioner.partitionUnidireccional(ring, edges, 'x', 0.15),
        TributaryPartitioner.partitionUnidireccional(ring, edges, 'y', 0.15),
      ]) {
        const assigned = cells.reduce((sum, cell) => sum + ringArea(cell.polygon), 0);
        assert.ok(Math.abs(assigned - area) < 1e-6, `${name} ${assigned} != ${area}`);
        assert.ok(cells.every((cell) => edges.some((edge) => edge.id === cell.wallId)), name);
      }
    }
  }
});

test('clockwise panels far from the origin give the same partition as the L panel', () => {
  const cells = TributaryPartitioner.partitionBidireccional(shapes.clockwiseFar, edgesOf(shapes.clockwiseFar));
  assertAreas(cells, { w0: 18, w1: 4, w2: 10, w3: 10, w4: 4, w5: 18 });
});

test('U panel walls inside the notch resolve their inner faces and receive their tributary areas', () => {
  const t = 0.3;
  const supports = [
    box('bottom', 'wall-x', -t, -t, 12 + t, 0), box('right', 'wall-y', 12, -t, 12 + t, 10 + t),
    box('rtop', 'wall-x', 8, 10, 12 + t, 10 + t), box('nright', 'wall-y', 8 - t, 4, 8, 10 + t),
    box('nbottom', 'wall-x', 4, 4, 8, 4 + t), box('nleft', 'wall-y', 4, 4, 4 + t, 10 + t),
    box('ltop', 'wall-x', -t, 10, 4, 10 + t), box('left', 'wall-y', -t, -t, 0, 10 + t),
  ];
  const slab = geometry('U', shapes.U);

  const result = TributaryAreaService.analyzeGeometry({ slabs: [slab], supports }, { slabBehavior: { type: 'bidirectional' } });
  const areas = new Map(result.slabs[0].cells.map((cell) => [cell.supportHandle, cell.area]));

  assert.deepEqual(result.warnings, []);
  const expected = { bottom: 24, right: 18, rtop: 4, nright: 10, nbottom: 8, nleft: 10, ltop: 4, left: 18 };
  for (const [handle, area] of Object.entries(expected)) assert.ok(Math.abs(areas.get(handle) - area) < 1e-6, handle);
});

function edgesOf(ring) {
  return ring.map((p1, index) => ({ id: `w${index}`, p1, p2: ring[(index + 1) % ring.length] }));
}

function areasOf(cells) {
  const areas = new Map();
  for (const cell of cells) areas.set(cell.wallId, (areas.get(cell.wallId) ?? 0) + ringArea(cell.polygon));
  return areas;
}

function assertAreas(cells, expected, count = Object.keys(expected).length) {
  const areas = areasOf(cells);
  assert.equal(cells.length, count);
  for (const [wallId, area] of Object.entries(expected)) {
    assert.ok(Math.abs(areas.get(wallId) - area) < 1e-6, `${wallId}: ${areas.get(wallId)} != ${area}`);
  }
}

function cellOf(cells, wallId) {
  return cells.find((cell) => cell.wallId === wallId);
}

function hasVertex(polygon, x, y) {
  return polygon.some((point) => Math.abs(point.x - x) < 1e-6 && Math.abs(point.y - y) < 1e-6);
}

function box(handle, kind, x0, y0, x1, y1) {
  return { kind, geometry: geometry(handle, [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }]) };
}

function geometry(handle, points) {
  return { handle, type: 'Polyline', points: points.map(({ x, y }) => ({ x, y, z: 0 })), length: 0, closed: true, area: 0 };
}

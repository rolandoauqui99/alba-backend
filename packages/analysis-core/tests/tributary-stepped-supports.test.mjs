import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { PanoBoundaryResolver } from '../dist/analysis/tributary/PanoBoundaryResolver.js';
import { TributaryAreaService } from '../dist/analysis/tributary/TributaryAreaService.js';
import { BoundaryLineResolver } from '../dist/analysis/tributary/partitioning/BoundaryLineResolver.js';
import { supportBoundary } from '../dist/analysis/tributary/partitioning/SupportBoundary.js';
import { PolygonOps } from '../dist/analysis/PolygonOps.js';
import { ringArea } from '../dist/analysis/geometryMath.js';

const polygon = (handle, points) => ({ handle, type: 'Polyline', closed: true, area: 0, length: 0,
    points: points.map(([x, y]) => ({ x, y, z: 0 })) });
const rectangle = (id, x0, y0, x1, y1) => polygon(id, [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]);
const support = (geometry, kind) => ({ geometry, kind });
const close = (a, b, tolerance = 1e-7) => assert.ok(Math.abs(a - b) <= tolerance, `${a} != ${b}`);

function corner(notch = .02) {
    const slab = polygon('S', [[0, 0], [4, 0], [4, 6 - notch], [4 - notch, 6 - notch], [4 - notch, 6], [0, 6]]);
    const supports = [
        support(rectangle('B', 0, -.24, 4, 0), 'wall-x'),
        support(rectangle('L', -.24, 0, 0, 6), 'wall-y'),
        support(rectangle('R', 4, 0, 4.24, 6 - notch), 'wall-y'),
        support(rectangle('TOP', 0, 6, 1, 6.24), 'wall-x'),
        support(rectangle('D', 1, 6, 4 - notch, 6.24), 'lintel'),
    ];
    return { slab, supports };
}
function stepped() {
    const { supports } = corner(0);
    supports[2] = support(rectangle('R', 4, 0, 4.24, 6.08), 'wall-y');
    supports[4] = support(polygon('D', [[1, 6], [2, 6], [2, 6.08], [4, 6.08], [4, 6.32], [1, 6.32]]), 'lintel');
    return { slab: polygon('S', [[0, 0], [4, 0], [4, 6.08], [2, 6.08], [2, 6], [0, 6]]), supports };
}
function analyze({ slab, supports }, type = 'unidirectional', spanDirection = 'x') {
    return TributaryAreaService.analyzeGeometry({ slabs: [slab], supports, warnings: [] }, {
        contactTolerance: .02,
        slabBehavior: type === 'bidirectional' ? { type } : { type, spanDirection, thickness: .2 },
    }).slabs[0];
}
function assertPartition(result) {
    close(result.assignedArea, result.slabArea);
    assert.deepEqual(result.warnings, []);
    assert.ok(result.cells.every((cell) => cell.supportHandle !== 'D'));
    for (const cell of result.cells) {
        close(PolygonOps.intersection(cell.polygon, result.slabPolygon).reduce((sum, piece) => sum + ringArea(piece), 0), cell.area);
    }
    for (let i = 0; i < result.cells.length; i++) for (let j = i + 1; j < result.cells.length; j++) {
        close(PolygonOps.intersection(result.cells[i].polygon, result.cells[j].polygon).reduce((sum, piece) => sum + ringArea(piece), 0), 0);
    }
}
function hasVertex(cell, x, y) {
    return cell.polygon.some((p) => Math.abs(p.x - x) < 1e-7 && Math.abs(p.y - y) < 1e-7);
}

test('stepped lintel resolves both inner faces and retains one physical midpoint and two end receivers', () => {
    const { slab, supports } = stepped();
    const before = JSON.stringify({ slab, supports });
    const faces = PanoBoundaryResolver.resolve(slab, supports, .02).filter((edge) => edge.id === 'D');
    assert.equal(faces.length, 2);
    for (const face of faces) {
        assert.equal(face.startWallId, 'TOP');
        assert.equal(face.endWallId, 'R');
        close(face.lintelMidpoint.x, 2.5);
    }
    assert.equal(JSON.stringify({ slab, supports }), before);
});

test('a 2 cm corner jog retains the lintel midpoint partition without changing slab geometry', () => {
    const geometry = corner();
    const before = JSON.stringify(geometry);
    const result = analyze(geometry);
    assertPartition(result);
    // The physical lintel spans 1..3.98: split at 2.49, not at the extended reference corner.
    const top = result.cells.find((cell) => cell.supportHandle === 'TOP');
    assert.ok(hasVertex(top, 2.49, 6));
    assert.ok(hasVertex(top, 2.49, 5.2));
    close(top.area, .8 * (2.49 - .4));
    close(result.slabArea, 24 - .02 ** 2);
    assert.equal(JSON.stringify(geometry), before);
});

test('thickness step does not create separate lintel bisectors or lose the convex 45 degree cut', () => {
    const geometry = stepped();
    const result = analyze(geometry);
    assertPartition(result);
    const top = result.cells.find((cell) => cell.supportHandle === 'TOP');
    assert.ok(hasVertex(top, 2.5, 6.08));
    assert.ok(hasVertex(top, 2.5, 5.28));
    assert.ok(hasVertex(top, .8, 5.28));
    // A single corner ray at 45 degrees, clipped at the actual lower slab face y=6.
    assert.ok(hasVertex(top, .08, 6));
});

test('both criteria preserve area and receivers for mirrored, clockwise and translated stepped panels', () => {
    for (const factory of [corner, stepped]) for (const mirror of [false, true]) for (const reverse of [false, true]) {
        const source = factory();
        const transform = (geometry) => ({ ...geometry, points: (reverse ? [...geometry.points].reverse() : geometry.points)
            .map(({ x, y, z }) => ({ x: 1320 + (mirror ? y : x), y: 2500 + (mirror ? x : y), z })) });
        const geometry = { slab: transform(source.slab), supports: source.supports.map((s) => ({ ...s, geometry: transform(s.geometry) })) };
        for (const type of ['unidirectional', 'bidirectional']) {
            const result = analyze(geometry, type, mirror ? 'y' : 'x');
            assertPartition(result);
            assert.deepEqual(new Set(result.cells.map((cell) => cell.supportHandle)), new Set(['B', 'L', 'R', 'TOP']));
        }
    }
});

test('actual bays and abstract boundary edges are not flattened using an absolute tolerance', () => {
    const { slab, supports } = corner(.65);
    const faces = PanoBoundaryResolver.resolve(slab, supports, .02);
    assert.equal(supportBoundary(slab.points, faces), undefined);
    const small = corner();
    const abstract = PanoBoundaryResolver.resolve(small.slab, small.supports, .02)
        .map(({ bearingDepth, ...edge }) => edge);
    assert.equal(supportBoundary(small.slab.points, abstract), undefined);
});

test('fragmented contact faces split only at the complete lintel midpoint', () => {
    const groups = BoundaryLineResolver.resolve([
        { id: 'left', p1: { x: 0, y: 0 }, p2: { x: 1, y: 0 } },
        { id: 'D', p1: { x: 1, y: 0 }, p2: { x: 2, y: 0 }, isDintel: true, lintelMidpoint: { x: 2.5, y: 0 } },
        { id: 'D', p1: { x: 2, y: .08 }, p2: { x: 4, y: .08 }, isDintel: true, lintelMidpoint: { x: 2.5, y: .08 } },
        { id: 'right', p1: { x: 4, y: .08 }, p2: { x: 5, y: .08 } },
    ], { x: 2, y: 3 });
    const first = groups.find((group) => group.line.c === 0);
    assert.equal(first.spans.length, 1);
    assert.equal(first.spans[0].ownerId, 'left');
    const second = groups.find((group) => group.line.c !== 0);
    assert.equal(second.spans.length, 2);
    close(second.spans[0].p2.x, 2.5);
});

test('a square support keeps contact in either principal direction', () => {
    const slab = rectangle('S', 0, 0, 4, 4);
    for (const geometry of [rectangle('W', -.3, 1, 0, 1.3), rectangle('W', 1, -.3, 1.3, 0)]) {
        assert.equal(PanoBoundaryResolver.resolve(slab, [support(geometry, 'wall-x')], .001).length, 1);
    }
});

test('a thickness change between distinct bearing members keeps the shared reference boundary', () => {
    const source = stepped();
    source.supports.splice(4, 1,
        support(rectangle('D', 1, 6, 2, 6.32), 'lintel'),
        support(rectangle('D2', 2, 6.08, 4, 6.32), 'lintel'));
    const edges = PanoBoundaryResolver.resolve(source.slab, source.supports, .02);
    const reference = supportBoundary(source.slab.points, edges);
    assert.ok(reference);
    assert.equal(reference.polygon.length, 4);
    const result = analyze(source);
    assertPartition(result);
    assert.ok(result.cells.every((cell) => cell.supportHandle !== 'D2'));
});

test('contact normalization follows physical depth under coherent scaling, not a fixed drawing unit', () => {
    const source = stepped();
    for (const scale of [.001, 1, 1000]) {
        const transform = (geometry) => ({ ...geometry, points: geometry.points.map(({ x, y, z }) => ({ x: x * scale, y: y * scale, z })) });
        const slab = transform(source.slab), supports = source.supports.map((s) => ({ ...s, geometry: transform(s.geometry) }));
        const reference = supportBoundary(slab.points, PanoBoundaryResolver.resolve(slab, supports, .02 * scale));
        assert.ok(reference);
        assert.equal(reference.polygon.length, 4);
        close(ringArea(reference.polygon) / scale ** 2, 4 * 6.08);
    }
});

const realPanel = JSON.parse(readFileSync(new URL('./fixtures/tributary-p-ed53fe.json', import.meta.url), 'utf8'));
test('P-ed53fe: submillimetre slab inclination retains M12X and the lower lintel as boundary supports', () => {
    const before = JSON.stringify(realPanel);
    const edges = PanoBoundaryResolver.resolve(realPanel.slab, realPanel.supports, realPanel.options.contactTolerance);
    assert.ok(edges.some((edge) => edge.id === '535'), 'M12X must not disappear because of a 0.6 mm slope');
    assert.ok(edges.some((edge) => edge.id === '536'), 'the lower lintel must remain a support');
    for (const spanDirection of ['x', 'y']) {
        const result = TributaryAreaService.analyzeGeometry({ slabs: [realPanel.slab], supports: realPanel.supports, warnings: [] }, {
            ...realPanel.options, slabBehavior: { ...realPanel.options.slabBehavior, spanDirection },
        }).slabs[0];
        assertPartition(result);
        const bottom = result.cells.find((cell) => cell.supportHandle === '535');
        assert.ok(bottom.area > 1, 'the bottom strip reaches the physical lower wall');
        const corner = realPanel.slab.points.at(-1);
        const lowerDiagonals = bottom.polygon.flatMap((p, i, ring) => {
            const q = ring[(i + 1) % ring.length];
            const dx = Math.abs(p.x - q.x), dy = Math.abs(p.y - q.y);
            if (Math.max(p.y, q.y) > corner.y + .81 || dx < .01 || Math.abs(dx - dy) > .001) return [];
            return [p.y < q.y ? p : q];
        }).sort((a, b) => a.x - b.x);
        assert.equal(lowerDiagonals.length, 2);
        // Both visible diagonals start at the lintel split, clear of the slab corners.
        close(lowerDiagonals[0].y - corner.y, .63401, .001);
        close(lowerDiagonals[1].x - corner.x, 2.03077, .001);
        close(lowerDiagonals[1].y - corner.y, .40060, .001);
        assert.ok(!result.cells.some((cell) => ['531', '537'].includes(cell.supportHandle)),
            'walls outside the lower corners must not extend the diagonals past the lintel split');
        // 53E (M7Y) has no long face on this panel, but its end rests on the edge between two lintels: it takes their
        // halves there through its thickness, as no wall bears that area on its face.
        assert.ok(result.cells.some((cell) => cell.supportHandle === '53E'), 'the wall between the two lintels takes their halves');
        if (spanDirection === 'y') {
            const centralEdges = bottom.polygon.flatMap((p, i, ring) => {
                const q = ring[(i + 1) % ring.length];
                return p.y > 5.8 && p.y < 6.1 && Math.abs(p.y - q.y) < .001
                    ? [Math.abs(p.x - q.x)] : [];
            });
            assert.ok(centralEdges.reduce((total, length) => total + length, 0) > .8,
                'Y direction produces the middle horizontal span division');
        }
    }
    assert.equal(JSON.stringify(realPanel), before);
});

test('contact tolerance does not accept an inclined face merely because it crosses the slab boundary', () => {
    const slab = rectangle('S', 0, 0, 4, 6);
    for (const ends of [[[0, 6.019], [4, 6.038]], [[0, 5.95], [4, 6.05]]]) {
        const line = { ...polygon('W', ends), closed: false, type: 'Line' };
        assert.equal(PanoBoundaryResolver.resolve(slab, [support(line, 'wall-x')], .02).length, 0);
    }
    const line = { ...polygon('W', [[0, 6.0001], [4, 6.0007]]), closed: false, type: 'Line' };
    assert.equal(PanoBoundaryResolver.resolve(slab, [support(line, 'wall-x')], .02).length, 1);
});

test('what a lintel carries of its walls\' areas is known apart, in front of each half, and leaves their areas as they are', () => {
    for (const type of ['unidirectional', 'bidirectional']) {
        const result = analyze(corner(), type);
        assertPartition(result);
        const shares = result.cells.flatMap((cell) => (cell.lintelShares ?? []).map((share) => ({ cell, share })));
        assert.deepEqual([...new Set(shares.map(({ cell }) => cell.supportHandle))].sort(), ['R', 'TOP'], `${type}: each half to the wall at its end`);
        for (const { cell, share } of shares) {
            assert.equal(share.lintelHandle, 'D');
            close(PolygonOps.intersection(share.polygon, cell.polygon).reduce((sum, piece) => sum + ringArea(piece), 0), share.area, 1e-6);
            const xs = share.polygon.map((p) => p.x), [from, to] = cell.supportHandle === 'TOP' ? [1, 2.49] : [2.49, 3.98];
            assert.ok(Math.min(...xs) >= from - 1e-7 && Math.max(...xs) <= to + 1e-7, `${type}: in front of its half`);
        }
        assert.ok(shares.reduce((sum, { share }) => sum + share.area, 0) > 1, `${type}: the lintel carries slab`);
    }
});

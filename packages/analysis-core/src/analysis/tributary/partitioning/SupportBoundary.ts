import { PolygonOps, type Ring } from '../../PolygonOps.js';
import { ringArea, resolvedRingArea } from '../../geometryMath.js';
import type { PanoWallEdge, Point2D, WallTributaryArea } from './types.js';

type Side = { p1: Point2D; p2: Point2D };

/** A member's thickness step is not a new structural bay. Build an enclosing
 * reference contour across thickness-sized jogs bounded by physical supports.
 * The original slab is retained and all resulting cells are clipped back to it.
 * A short side face at the thickness step is not a new bay. Abstract edges,
 * free boundaries and actual re-entrant bays remain unchanged. */
export function supportBoundary(polygon: Ring, walls: PanoWallEdge[]): { polygon: Ring; walls: PanoWallEdge[] } | undefined {
    if (!walls.some((wall) => wall.isDintel && (wall.bearingDepth ?? 0) > 0)) return undefined;
    const extent = Math.max(...polygon.map((p) => p.x)) - Math.min(...polygon.map((p) => p.x))
        + Math.max(...polygon.map((p) => p.y)) - Math.min(...polygon.map((p) => p.y));
    const epsilon = extent * 1e-9;
    let ring = distance(polygon[0], polygon[polygon.length - 1]) <= epsilon ? polygon.slice(0, -1) : polygon;
    let edges = walls;
    let changed = false;
    for (let pass = 0; pass < polygon.length; pass++) {
        const count = ring.length;
        const at = (i: number) => ring[(i + count) % count];
        const supports = ring.map((a, i) => edges.filter((edge) => (edge.bearingDepth ?? 0) > 0
            && sameLine({ p1: a, p2: at(i + 1) }, edge, epsilon) && overlap({ p1: a, p2: at(i + 1) }, edge) > epsilon));
        let replacement: Ring | undefined;
        for (let i = 0; i < count && !replacement; i++) {

            for (const jogCount of [1, 2]) {
                if (jogCount === 2 && Array.from({ length: jogCount }, (_, j) => supports[(i + j) % count]).some((items) => items.length > 0)) continue;
                const previous = supports[(i + count - 1) % count], next = supports[(i + jogCount) % count];
                const pair = previous.flatMap((a) => next.map((b) => [a, b] as const)).find(([a, b]) =>
                    (a.isDintel || b.isDintel));
                if (!pair) continue;
                const depth = Math.min(pair[0].bearingDepth!, pair[1].bearingDepth!);
                const jogLength = Array.from({ length: jogCount }, (_, j) => distance(at(i + j), at(i + j + 1))).reduce((a, b) => a + b, 0);
                if (jogLength > 2 * depth + epsilon) continue;
                const a = at(i - 1), b = at(i), c = at(i + jogCount), d = at(i + jogCount + 1);
                const before = { p1: a, p2: b }, after = { p1: c, p2: d };
                let candidate: Ring | undefined;
                if (jogCount === 1 && parallel(before, after)
                    && (b.x - a.x) * (d.x - c.x) + (b.y - a.y) * (d.y - c.y) > 0) {
                    const orientation = Math.sign(signedArea(ring));
                    const cross = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
                    const outer = cross * orientation < 0 ? after : before;
                    const start = intersection(outer, { p1: at(i - 2), p2: a });
                    const end = intersection(outer, { p1: d, p2: at(i + jogCount + 2) });
                    if (start && end && distance(a, start) <= depth + epsilon && distance(d, end) <= depth + epsilon) {
                        candidate = [start, end, ...walk(ring, i + jogCount + 2, i - 2)];
                    }
                } else if (jogCount === 2 && !parallel(before, after)) {
                    const corner = intersection(before, after);
                    if (corner && distance(b, corner) <= depth + epsilon && distance(c, corner) <= depth + epsilon) {
                        candidate = [corner, ...walk(ring, i + jogCount + 1, i - 1)];
                    }
                }
                if (!candidate || candidate.length < 3 || candidate.length >= ring.length) continue;
                // Never cut away a real slab region or accept an invalid reference polygon.
                const area = ringArea(ring);
                try {
                    const contained = PolygonOps.intersection(candidate, ring).reduce((sum, piece) => sum + ringArea(piece), 0);
                    if (Math.abs(contained - area) > area * 1e-8) continue;
                } catch { continue; }
                replacement = candidate;
                break;
            }
        }
        if (!replacement) break;
        edges = projectSupports(replacement, ring, edges, epsilon);
        ring = replacement;
        changed = true;
    }
    if (!changed) return undefined;
    // Do not normalize again when the public facade partitions the reference contour.
    return { polygon: ring, walls: edges.map(({ bearingDepth: _, ...edge }) => edge) };
}

/** Reuse the polygon kernel; no approximation or redistribution of actual slab area. */
export function clipReferenceCells(cells: WallTributaryArea[], slab: Ring): WallTributaryArea[] {
    return cells.flatMap((cell) => PolygonOps.intersection(cell.polygon, slab)
        .filter((polygon) => resolvedRingArea(polygon) > 0).map((polygon) => ({ wallId: cell.wallId, polygon, ...(cell.lintelId ? { lintelId: cell.lintelId } : {}) })));
}

function projectSupports(ring: Ring, previous: Ring, walls: PanoWallEdge[], epsilon: number): PanoWallEdge[] {
    const sides = ring.map((p1, i) => ({ p1, p2: ring[(i + 1) % ring.length] }));
    return walls.flatMap((wall) => {
        const depth = wall.bearingDepth ?? 0;
        const candidates = sides.filter((side) => parallel(side, wall) && overlap(side, wall) > epsilon
            && offset(side, wall.p1) <= depth + epsilon);
        const nearest = Math.min(...candidates.map((side) => offset(side, wall.p1)));
        return candidates.filter((side) => offset(side, wall.p1) <= nearest + epsilon).map((side) => {
            const length = distance(side.p1, side.p2), ux = (side.p2.x - side.p1.x) / length, uy = (side.p2.y - side.p1.y) / length;
            const project = (p: Point2D) => (p.x - side.p1.x) * ux + (p.y - side.p1.y) * uy;
            const point = (p: Point2D) => {
                let s = Math.max(0, Math.min(length, project(p)));
                const wasCorner = previous.some((vertex) => distance(p, vertex) <= epsilon);
                if (wasCorner && distance(p, side.p1) <= depth + epsilon) s = 0;
                else if (wasCorner && distance(p, side.p2) <= depth + epsilon) s = length;
                return { x: side.p1.x + s * ux, y: side.p1.y + s * uy };
            };
            return { ...wall, p1: point(wall.p1), p2: point(wall.p2) };
        });
    });
}

function walk(ring: Ring, start: number, end: number): Ring {
    const count = ring.length, result: Ring = [];
    for (let i = (start + count) % count; ; i = (i + 1) % count) {
        result.push(ring[i]);
        if (i === (end + count) % count) return result;
    }
}
function distance(a: Point2D, b: Point2D): number { return Math.hypot(a.x - b.x, a.y - b.y); }
function signedArea(ring: Ring): number {
    const origin = ring[0];
    return ring.reduce((sum, p, i) => {
        const q = ring[(i + 1) % ring.length];
        return sum + (p.x - origin.x) * (q.y - origin.y) - (q.x - origin.x) * (p.y - origin.y);
    }, 0) / 2;
}
function parallel(a: Side, b: Side): boolean {
    return Math.abs((a.p2.x - a.p1.x) * (b.p2.y - b.p1.y) - (a.p2.y - a.p1.y) * (b.p2.x - b.p1.x))
        <= 1e-9 * distance(a.p1, a.p2) * distance(b.p1, b.p2);
}
function offset(side: Side, p: Point2D): number {
    return Math.abs((side.p2.x - side.p1.x) * (p.y - side.p1.y) - (side.p2.y - side.p1.y) * (p.x - side.p1.x)) / distance(side.p1, side.p2);
}
function sameLine(a: Side, b: Side, epsilon: number): boolean { return parallel(a, b) && offset(a, b.p1) <= epsilon; }
function overlap(a: Side, b: Side): number {
    const length = distance(a.p1, a.p2), ux = (a.p2.x - a.p1.x) / length, uy = (a.p2.y - a.p1.y) / length;
    const values = [b.p1, b.p2].map((p) => (p.x - a.p1.x) * ux + (p.y - a.p1.y) * uy);
    return Math.min(length, Math.max(...values)) - Math.max(0, Math.min(...values));
}
function intersection(a: Side, b: Side): Point2D | undefined {
    const ax = a.p2.x - a.p1.x, ay = a.p2.y - a.p1.y, bx = b.p2.x - b.p1.x, by = b.p2.y - b.p1.y;
    const denominator = ax * by - ay * bx;
    if (Math.abs(denominator) <= 1e-9 * distance(a.p1, a.p2) * distance(b.p1, b.p2)) return undefined;
    const s = ((b.p1.x - a.p1.x) * by - (b.p1.y - a.p1.y) * bx) / denominator;
    return { x: a.p1.x + s * ax, y: a.p1.y + s * ay };
}

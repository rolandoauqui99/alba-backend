import type { Ring } from '../../PolygonOps.js';
import type { PanoWallEdge, Point2D } from './types.js';

const EPSILON = 1e-9;

/** Splits a panel at each re-entrant corner by prolonging its vertical (or most vertical)
 * edge across the panel, until every part is convex or no cut can be traced. */
export function splitAtReentrantCorners(ring: Ring): { parts: Ring[]; cuts: { p1: Point2D; p2: Point2D }[] } {
    const cuts: { p1: Point2D; p2: Point2D }[] = [];
    const split = (points: Ring, depth: number): Ring[] => {
        const corner = reflexVertices(points)[0];
        const cut = corner === undefined || depth > 64 ? undefined : verticalCut(points, corner);
        if (!cut) return [points];
        cuts.push(cut.line);
        return cut.parts.flatMap((part) => split(part, depth + 1));
    };
    return { parts: split(open(ring), 0), cuts };
}

/** The portions of each support edge lying on the boundary of `part`. */
export function edgesOn(part: Ring, edges: PanoWallEdge[]): PanoWallEdge[] {
    const sides = part.map((p1, index) => ({ p1, p2: part[(index + 1) % part.length] }));
    return edges.flatMap((edge) => {
        const dx = edge.p2.x - edge.p1.x, dy = edge.p2.y - edge.p1.y, length = Math.hypot(dx, dy);
        if (length <= EPSILON) return [];
        const ux = dx / length, uy = dy / length;
        const along = (p: Point2D) => (p.x - edge.p1.x) * ux + (p.y - edge.p1.y) * uy;
        const off = (p: Point2D) => Math.abs((p.x - edge.p1.x) * uy - (p.y - edge.p1.y) * ux);
        return sides.flatMap((side) => {
            if (off(side.p1) > 1e-6 || off(side.p2) > 1e-6) return [];
            const low = Math.max(0, Math.min(along(side.p1), along(side.p2)));
            const high = Math.min(length, Math.max(along(side.p1), along(side.p2)));
            if (high - low <= 1e-6) return [];
            const at = (t: number) => ({ x: edge.p1.x + t * ux, y: edge.p1.y + t * uy });
            return [{ ...edge, p1: at(low), p2: at(high) }];
        });
    });
}

function verticalCut(points: Ring, index: number): { parts: [Ring, Ring]; line: { p1: Point2D; p2: Point2D } } | undefined {
    const v = points[index], count = points.length;
    const previous = points[(index + count - 1) % count], next = points[(index + 1) % count];
    // Prolong the incident edge closer to vertical beyond the corner, into the panel.
    const from = Math.abs(v.x - previous.x) * Math.hypot(next.x - v.x, next.y - v.y)
        <= Math.abs(next.x - v.x) * Math.hypot(v.x - previous.x, v.y - previous.y) ? previous : next;
    const length = Math.hypot(v.x - from.x, v.y - from.y);
    const d = { x: (v.x - from.x) / length, y: (v.y - from.y) / length };

    let hit: { t: number; edge: number; point: Point2D } | undefined;
    for (let edge = 0; edge < count; edge++) {
        if (edge === index || (edge + 1) % count === index) continue;
        const a = points[edge], b = points[(edge + 1) % count];
        const ex = b.x - a.x, ey = b.y - a.y, denominator = d.x * ey - d.y * ex;
        if (Math.abs(denominator) <= EPSILON) continue;
        const t = ((a.x - v.x) * ey - (a.y - v.y) * ex) / denominator;
        const s = ((a.x - v.x) * d.y - (a.y - v.y) * d.x) / denominator;
        if (t > 1e-7 && s >= -EPSILON && s <= 1 + EPSILON && (!hit || t < hit.t)) {
            hit = { t, edge, point: { x: v.x + t * d.x, y: v.y + t * d.y } };
        }
    }
    if (!hit) return undefined;

    const walk = (start: number, end: number) => {
        const result: Ring = [];
        for (let i = start; ; i = (i + 1) % count) { result.push(points[i]); if (i === end) break; }
        return result;
    };
    const first = dedupe([...walk(index, hit.edge), hit.point]);
    const second = dedupe([hit.point, ...walk((hit.edge + 1) % count, index)]);
    return first.length >= 3 && second.length >= 3 ? { parts: [first, second], line: { p1: v, p2: hit.point } } : undefined;
}

function reflexVertices(points: Ring): number[] {
    const orientation = Math.sign(signedArea(points));
    return points.flatMap((vertex, index) => {
        const previous = points[(index + points.length - 1) % points.length];
        const next = points[(index + 1) % points.length];
        const cross = (vertex.x - previous.x) * (next.y - vertex.y) - (vertex.y - previous.y) * (next.x - vertex.x);
        const scale = Math.hypot(vertex.x - previous.x, vertex.y - previous.y) * Math.hypot(next.x - vertex.x, next.y - vertex.y);
        return orientation !== 0 && cross * orientation < -1e-9 * scale ? [index] : [];
    });
}

function signedArea(ring: Ring): number {
    return ring.reduce((sum, point, index) => {
        const next = ring[(index + 1) % ring.length];
        return sum + point.x * next.y - next.x * point.y;
    }, 0) / 2;
}

function dedupe(ring: Ring): Ring {
    return open(ring.filter((point, index) => index === 0 || Math.hypot(point.x - ring[index - 1].x, point.y - ring[index - 1].y) > EPSILON));
}

function open(ring: Ring): Ring {
    const last = ring[ring.length - 1];
    return ring.length > 1 && Math.hypot(ring[0].x - last.x, ring[0].y - last.y) <= EPSILON ? ring.slice(0, -1) : ring;
}

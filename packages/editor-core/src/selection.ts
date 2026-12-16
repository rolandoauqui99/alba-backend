import { PolygonWithHoles } from '@rolandoauqui99/geometry-ts/sections';
import { edges, measureEntity, type Point, type GeometryEntity, type Box } from './geometry.js';
const cross = (a: Point, b: Point) => a.x * b.y - a.y * b.x;
export function intersection(a: Point, b: Point, c: Point, d: Point): Point | undefined { const u = { x: b.x - a.x, y: b.y - a.y }, v = { x: d.x - c.x, y: d.y - c.y }, den = cross(u, v); if (Math.abs(den) <= Number.EPSILON * 32 * Math.hypot(u.x, u.y) * Math.hypot(v.x, v.y))
    return; const w = { x: c.x - a.x, y: c.y - a.y }, t = cross(w, v) / den, s = cross(w, u) / den; if (t < 0 || t > 1 || s < 0 || s > 1)
    return; return { x: a.x + t * u.x, y: a.y + t * u.y }; }
export function selectBox(entities: readonly GeometryEntity[], box: Box, crossing = false): readonly string[] { const inside = (p: Point) => p.x >= box.minX && p.x <= box.maxX && p.y >= box.minY && p.y <= box.maxY; const corners = [{ x: box.minX, y: box.minY }, { x: box.maxX, y: box.minY }, { x: box.maxX, y: box.maxY }, { x: box.minX, y: box.maxY }]; return entities.filter(e => !e.hidden && (crossing ? (e.points.some(inside) || edges(e).some(([a, b]) => corners.some((p, i) => intersection(a, b, p, corners[(i + 1) % 4]!))) || (e.closed && new PolygonWithHoles({ outer: e.points, holes: e.holes ?? [] }).locate(corners[0]!) !== 'outside')) : e.points.every(inside))).map(e => e.id); }
/** The side of a contour within reach of a point, and the point on it closest to that point. */
export function nearestEdge(e: GeometryEntity, point: Point, tolerance: number): { index: number; point: Point } | undefined {
    let best: { index: number; point: Point } | undefined, reach = tolerance;
    edges(e).forEach(([a, b], index) => {
        const u = { x: b.x - a.x, y: b.y - a.y }, squared = u.x * u.x + u.y * u.y;
        const t = squared ? Math.min(1, Math.max(0, ((point.x - a.x) * u.x + (point.y - a.y) * u.y) / squared)) : 0;
        const closest = { x: a.x + t * u.x, y: a.y + t * u.y }, distance = Math.hypot(point.x - closest.x, point.y - closest.y);
        if (distance <= reach) {
            reach = distance;
            best = { index, point: closest };
        }
    });
    return best;
}

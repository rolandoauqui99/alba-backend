import { Polygon } from '@rolandoauqui99/geometry-ts';
import { Transform2D, PolygonWithHoles } from '@rolandoauqui99/geometry-ts/sections';
export interface Point {
    readonly x: number;
    readonly y: number;
}
export interface GeometryEntity {
    readonly id: string;
    readonly layer: string;
    readonly category: string;
    readonly points: readonly Point[];
    readonly closed: boolean;
    readonly holes?: readonly (readonly Point[])[];
    readonly hidden?: boolean;
    readonly locked?: boolean;
}
export interface GeometryDocument {
    readonly entities: readonly GeometryEntity[];
}
export interface Box {
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
}
export function validateEntity(e: GeometryEntity): void { if (!e.id || e.points.length < (e.closed ? 3 : 1) || e.points.some(p => !Number.isFinite(p.x) || !Number.isFinite(p.y)))
    throw new Error('Invalid geometry'); if (e.closed)
    new PolygonWithHoles({ outer: e.points, holes: e.holes ?? [] }); }
export function transformEntity(e: GeometryEntity, t: Transform2D): GeometryEntity { if (e.locked)
    throw new Error('Entity is locked'); const next = { ...e, points: e.points.map(p => t.apply(p)), ...(e.holes ? { holes: e.holes.map(r => r.map(p => t.apply(p))) } : {}) }; validateEntity(next); return next; }
export function editVertex(e: GeometryEntity, index: number, operation: 'move' | 'insert' | 'remove', point?: Point): GeometryEntity { if (e.locked)
    throw new Error('Entity is locked'); if (index < 0 || index >= e.points.length)
    throw new Error('Unknown vertex'); const points = [...e.points]; if (operation === 'remove')
    points.splice(index, 1);
else {
    if (!point)
        throw new Error('Missing point');
    if (operation === 'move')
        points[index] = point;
    else
        points.splice(index + 1, 0, point);
} const next = { ...e, points }; validateEntity(next); return next; }
export function edges(e: GeometryEntity): readonly (readonly [
    Point,
    Point
])[] { return e.points.flatMap((p, i) => i + 1 < e.points.length ? [[p, e.points[i + 1]!] as const] : e.closed ? [[p, e.points[0]!] as const] : []); }
export function measureEntity(e: GeometryEntity): {
    area: number;
    perimeter: number;
    centroid: Point;
} { validateEntity(e); const perimeter = edges(e).reduce((s, [a, b]) => s + Math.hypot(b.x - a.x, b.y - a.y), 0); if (!e.closed) {
    const length = perimeter;
    return { area: 0, perimeter, centroid: length ? edges(e).reduce((c, [a, b]) => { const w = Math.hypot(b.x - a.x, b.y - a.y) / length; return { x: c.x + (a.x + b.x) / 2 * w, y: c.y + (a.y + b.y) / 2 * w }; }, { x: 0, y: 0 }) : e.points[0]! };
} const outer = new Polygon([...e.points]), holes = (e.holes ?? []).map(r => new Polygon([...r])); const area = outer.A() - holes.reduce((s, p) => s + p.A(), 0); return { area, perimeter: perimeter + (e.holes ?? []).reduce((s, r) => s + edges({ ...e, points: r, holes: [] }).reduce((v, [a, b]) => v + Math.hypot(b.x - a.x, b.y - a.y), 0), 0), centroid: { x: (outer.A() * outer.Cx() - holes.reduce((s, p) => s + p.A() * p.Cx(), 0)) / area, y: (outer.A() * outer.Cy() - holes.reduce((s, p) => s + p.A() * p.Cy(), 0)) / area } }; }

import type { Point, Bounds, Primitive, Role, DetailFormatter, DrawingOptions } from './types.js';
export const point = (x: number, y: number): Point => ({ x, y });
export function rectangle(width: number, depth: number): Point[] { return [point(-width / 2, -depth / 2), point(width / 2, -depth / 2), point(width / 2, depth / 2), point(-width / 2, depth / 2)]; }
export function bounds(points: readonly Point[]): Bounds { if (!points.length)
    return { min: point(0, 0), max: point(0, 0) }; let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const p of points) {
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y))
        throw new RangeError('Nonfinite drawing coordinate');
    x0 = Math.min(x0, p.x);
    y0 = Math.min(y0, p.y);
    x1 = Math.max(x1, p.x);
    y1 = Math.max(y1, p.y);
} return { min: point(x0, y0), max: point(x1, y1) }; }
export function primitiveBounds(p: Primitive): Bounds { if (p.kind === 'dimension')
    return bounds([p.a, p.b, p.lineA, p.lineB, p.textPosition, point(p.textPosition.x + p.text.length * p.textHeight * .8, p.textPosition.y + p.textHeight * 1.4)]); let points: readonly Point[]; if (p.kind === 'line')
    points = [p.a, p.b];
else if (p.kind === 'polyline')
    points = p.points;
else if (p.kind === 'text')
    points = [p.position, point(p.position.x + Array.from(p.text).length * p.height * .8, p.position.y + p.height * 1.4)];
else
    points = [point(p.center.x - p.radius, p.center.y - p.radius), point(p.center.x + p.radius, p.center.y + p.radius)]; return bounds(points); }
export function sceneBounds(items: readonly Primitive[]): Bounds { return bounds(items.flatMap(p => { const b = primitiveBounds(p); return [b.min, b.max]; })); }
export function translatePrimitive(p: Primitive, dx: number, dy: number): Primitive { const move = (v: Point) => point(v.x + dx, v.y + dy); if (p.kind === 'dimension')
    return { ...p, a: move(p.a), b: move(p.b), lineA: move(p.lineA), lineB: move(p.lineB), textPosition: move(p.textPosition) }; if (p.kind === 'line')
    return { ...p, a: move(p.a), b: move(p.b) }; if (p.kind === 'polyline')
    return { ...p, points: p.points.map(move) }; if (p.kind === 'text')
    return { ...p, position: move(p.position) }; return { ...p, center: move(p.center) }; }
/** Sheet-coordinate operations and physical-coordinate operations are deliberately distinct. */
export class ViewGraphics {
    readonly items: Primitive[] = [];
    private next = 0;
    constructor(readonly id: string, readonly scale: number, readonly textHeight: number, readonly offset: number, readonly format: DetailFormatter, readonly options?: DrawingOptions) { }
    map(p: Point) { return point(p.x * this.scale, p.y * this.scale); }
    private base(role: Role) { return { id: this.id + '/' + this.next++, role }; }
    sheetLine(a: Point, b: Point, role: Role = 'steel') { this.items.push({ ...this.base(role), kind: 'line', a, b }); }
    sheetPath(points: readonly Point[], closed: boolean, role: Role = 'symbols', filled = false) { this.items.push({ ...this.base(role), kind: 'polyline', points, closed, filled }); }
    line(a: Point, b: Point, role: Role = 'steel') { this.sheetLine(this.map(a), this.map(b), role); }
    path(points: readonly Point[], closed: boolean, role: Role = 'concrete') { this.items.push({ ...this.base(role), kind: 'polyline', points: points.map(p => this.map(p)), closed }); }
    circle(center: Point, radius: number, role: Role = 'steel', filled = role === 'steel') { this.sheetCircle(this.map(center), radius * this.scale, role, filled); }
    sheetCircle(center: Point, radius: number, role: Role = 'symbols', filled = false) { this.items.push({ ...this.base(role), kind: 'circle', center, radius, filled }); }
    arc(center: Point, radius: number, start: number, end: number, role: Role = 'ties') { this.items.push({ ...this.base(role), kind: 'arc', center: this.map(center), radius: radius * this.scale, start, end }); }
    text(text: string, position: Point, role: Role = 'labels', height = this.textHeight) { this.items.push({ ...this.base(role), kind: 'text', position, height, text }); }
    note(text: string) { const b = sceneBounds(this.items), position = point(b.min.x, b.max.y + this.textHeight); this.text(text, position); return position; }
    arrow(tip: Point, toward: Point) { const n = Math.hypot(toward.x - tip.x, toward.y - tip.y); if (!n)
        return; const size = this.options?.symbols?.arrowSize ?? this.textHeight * .8, dx = (toward.x - tip.x) / n, dy = (toward.y - tip.y) / n; this.sheetPath([tip, point(tip.x + dx * size - dy * size * .3, tip.y + dy * size + dx * size * .3), point(tip.x + dx * size + dy * size * .3, tip.y + dy * size - dx * size * .3)], true, 'symbols', true); }
    leader(anchor: Point, landing: Point, text: string) { const tip = this.map(anchor), knee = point(landing.x - this.textHeight * 2, landing.y); this.sheetLine(tip, knee, 'symbols'); this.sheetLine(knee, landing, 'symbols'); this.arrow(tip, knee); this.text(text, point(landing.x + this.textHeight * .4, landing.y + this.textHeight * .25)); }
    title(title: string, subtitle: string) { const b = sceneBounds(this.items), y = b.min.y - this.textHeight * 3.2, h = this.textHeight * 1.25; this.text(title, point(b.min.x, y), 'titles', h); this.sheetLine(point(b.min.x, y - this.textHeight * .5), point(b.min.x + Math.max(h * title.length * .75, h * 8), y - this.textHeight * .5), 'titles'); this.text(subtitle, point(b.min.x, y - this.textHeight * 2.3), 'labels', this.textHeight * .85); }
    mark(label: string, position: Point) { const r = this.options?.symbols?.radius ?? this.textHeight; this.sheetCircle(position, r); this.text(label, point(position.x - label.length * this.textHeight * .28, position.y - this.textHeight * .3), 'symbols', this.textHeight * .8); }
    sectionCut(a: Point, b: Point, label: string) { const A = this.map(a), B = this.map(b), r = this.options?.symbols?.radius ?? this.textHeight; this.sheetLine(A, B, 'axes'); this.mark(label, point(A.x - r * 1.7, A.y)); this.mark(label, point(B.x + r * 1.7, B.y)); this.arrow(A, point(A.x, A.y + r * 3)); this.arrow(B, point(B.x, B.y + r * 3)); }
    /** A dimension remains a semantic primitive: AutoCAD receives a real DIMENSION, SVG renders its glyphs. */
    dimension(a: Point, b: Point, axis: 'x' | 'y' | 'aligned', label?: string, lineCoordinate?: number) {
        const A = this.map(a), B = this.map(b), extent = sceneBounds(this.items), d = this.offset, n = Math.hypot(B.x - A.x, B.y - A.y);
        if (!(n > 0))
            return;
        const normal = point((B.y - A.y) / n, -(B.x - A.x) / n);
        const P = axis === 'aligned' ? point(A.x + normal.x * d, A.y + normal.y * d) : axis === 'x' ? point(A.x, lineCoordinate ?? extent.min.y - d) : point(lineCoordinate ?? extent.min.x - d, A.y), Q = axis === 'aligned' ? point(B.x + normal.x * d, B.y + normal.y * d) : axis === 'x' ? point(B.x, P.y) : point(P.x, B.y);
        const text = label ?? this.format.length(Math.hypot(b.x - a.x, b.y - a.y)), height = this.options?.dimensionStyle?.textHeight ?? this.textHeight * .85;
        const position = axis === 'y' ? point(P.x - height * .8 - text.length * height * .8, (P.y + Q.y) / 2) : point((P.x + Q.x) / 2 - text.length * height * .4, Math.min(P.y, Q.y) + height * .4);
        this.items.push({ ...this.base('dimensions'), kind: 'dimension', a: A, b: B, lineA: P, lineB: Q, textPosition: position, textHeight: height, extensionOffset: this.options?.dimensionStyle?.extensionOffset ?? height * .4, arrowSize: this.options?.dimensionStyle?.arrowSize ?? height * .8, text, measurement: Math.hypot(b.x - a.x, b.y - a.y) });
    }
}
/** Rounded rectangular hoop uses the actual inside bend diameter plus bar radius. */
export function roundedTie(g: ViewGraphics, path: readonly Point[], radius: number): boolean {
    if (path.length !== 4)
        return false;
    const b = bounds(path), w = b.max.x - b.min.x, h = b.max.y - b.min.y;
    if (!(radius > 0) || radius * 2 >= Math.min(w, h))
        return false;
    const { min: a, max: z } = b;
    g.line(point(a.x + radius, a.y), point(z.x - radius, a.y), "ties");
    g.line(point(z.x, a.y + radius), point(z.x, z.y - radius), "ties");
    g.line(point(z.x - radius, z.y), point(a.x + radius, z.y), "ties");
    g.line(point(a.x, z.y - radius), point(a.x, a.y + radius), "ties");
    g.arc(point(z.x - radius, a.y + radius), radius, -Math.PI / 2, 0);
    g.arc(point(z.x - radius, z.y - radius), radius, 0, Math.PI / 2);
    g.arc(point(a.x + radius, z.y - radius), radius, Math.PI / 2, Math.PI);
    g.arc(point(a.x + radius, a.y + radius), radius, Math.PI, Math.PI * 1.5);
    return true;
}

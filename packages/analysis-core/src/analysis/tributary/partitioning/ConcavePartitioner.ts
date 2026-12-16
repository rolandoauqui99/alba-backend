import ClipperLib from 'clipper-lib';
import type { Ring } from '../../PolygonOps.js';
import { lintelShares } from './LintelShares.js';
import type { BoundaryLineGroup, OwnedBoundarySpan, Point2D, WallTributaryArea } from './types.js';

type Paths = ClipperLib.Paths;

interface HalfPlane { a: number; b: number; c: number }

interface Source {
    group: BoundaryLineGroup;
    span: OwnedBoundarySpan;
    min: number;
    max: number;
    /** Candidate region bounded by the bisectors of its re-entrant corners. */
    candidate: Paths;
    /** Re-entrant corners at the ends of the span, with the unit direction back into the span. */
    reflexEnds: { v: Point2D; inward: Point2D }[];
}

/** Where a source competes and the distance it competes with. */
interface Competition { candidate(source: Source): Paths; line(source: Source): HalfPlane }

interface Claim { ownerId: string; region: Paths; source: Source }

interface ReflexWedge { v: Point2D; edges: [Point2D, Point2D][]; planes: HalfPlane[] }

const SCALE = 1e8;
const ON_EDGE_TOLERANCE = 1e-5;
const SLIVER_AREA = 1e-8;
const SLIVER_WIDTH = 1e-5;

/** Envelope partition for panels with re-entrant corners.
 * Comparing infinite boundary lines is exact only for convex panels: a line through
 * a re-entrant corner crosses the panel and captures area of distant supports. Here
 * every span competes only on the inner side of its line and, at the re-entrant
 * corners at its ends, is cut by straight lines (never by a corner bisector). */
export class ConcavePartitioner {
    private readonly origin: Point2D;
    private readonly center: Point2D;
    private readonly radius: number;
    private readonly slab: Paths;
    private readonly sources: Source[];
    private readonly reflexPoints: Point2D[];
    private readonly envelope: Competition = { candidate: (source) => source.candidate, line: (source) => source.group.line };

    constructor(polygon: Ring, groups: BoundaryLineGroup[]) {
        this.origin = polygon[0];
        const xs = polygon.map((point) => point.x), ys = polygon.map((point) => point.y);
        this.center = { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
        this.radius = 4 * Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) + 1;
        this.slab = [this.path(polygon)];
        const wedges = reflexWedges(polygon);
        this.reflexPoints = wedges.map((wedge) => wedge.v);
        this.sources = groups.flatMap((group) => group.spans.map((span) => {
            const project = (point: Point2D) => -group.line.b * point.x + group.line.a * point.y;
            const values = [project(span.p1), project(span.p2)];
            // The inner side is widened by a micrometre so it never re-cuts the slab edge it lies on.
            const inner = this.intersect(this.slab, this.halfPlane({ a: group.line.a, b: group.line.b, c: group.line.c - 1e-6 }));
            const bisectors: HalfPlane[] = [];
            const reflexEnds: Source['reflexEnds'] = [];
            for (const wedge of wedges) {
                wedge.edges.forEach(([start, end], index) => {
                    if (!onSegment(span.p1, start, end) || !onSegment(span.p2, start, end)) return;
                    const other = near(start, wedge.v) ? end : start;
                    bisectors.push(wedge.planes[index]);
                    reflexEnds.push({ v: wedge.v, inward: unit(other.x - wedge.v.x, other.y - wedge.v.y) });
                });
            }
            return {
                group,
                span,
                min: Math.min(...values),
                max: Math.max(...values),
                candidate: bisectors.reduce((region, plane) => this.intersect(region, this.halfPlane(plane)), inner),
                reflexEnds,
            };
        }));
    }

    static isConcave(polygon: Ring): boolean {
        return reflexVertices(polygon).length > 0;
    }

    /** Fallback for parts that cannot be cut straight: re-entrant corners split by their bisector. */
    bidirectional(): WallTributaryArea[] {
        return this.distribute(this.slab, this.sources).flatMap(({ source, region }) => this.cells(source, region));
    }

    /** One-way panels resolve re-entrant corners with straight lines, never with a corner bisector:
     * 1. Supports parallel to the span keep a `stripWidth` strip, cut at 45 degrees at convex corners.
     *    At a re-entrant corner the strip ends straight, unless a mid-span cut lies between the corner
     *    and the opposite support: then it continues straight up to that cut.
     * 2. Inside a strip, the corner beyond its 45-degree cut belongs to the perpendicular support
     *    meeting it at that convex corner.
     * 3. The rest spans straight along `spanDirection` and is cut midway between the perpendicular
     *    supports that each line of the span actually reaches. */
    unidirectional(parallel: ReadonlySet<BoundaryLineGroup>, stripWidth: number, spanDirection: 'x' | 'y'): WallTributaryArea[] {
        const isParallel = (source: Source) => parallel.has(source.group);
        const perpendicular = this.sources.filter((source) => !isParallel(source));
        const strips = this.sources.filter(isParallel)
            .sort((a, b) => a.reflexEnds.length - b.reflexEnds.length);
        const envelope = byOwner(this.distribute(this.slab, this.sources));
        const span: Competition = {
            candidate: (source) => this.sweep(source, spanDirection),
            line: (source) => alongSpan(source.group.line, spanDirection),
        };
        const bays = byOwner(perpendicular.length > 0 ? this.distribute(this.slab, perpendicular, span) : []);
        const claims: Claim[] = [];
        let claimed: Paths = [];

        for (const source of strips) {
            const band = this.band(source, stripWidth);
            const reach = source.reflexEnds.length > 0
                ? this.intersect(this.openCell(source), this.reach(source, bays))
                : envelope.get(source) ?? [];
            const strip = this.difference(this.intersect(band, reach), claimed);
            claimed = [...claimed, ...strip];
            claims.push({ source, ownerId: source.span.ownerId, region: strip });
        }

        let rest = this.difference(this.slab, claimed);
        for (const source of perpendicular) {
            const bands = strips.filter((strip) => this.meetAtConvexCorner(source, strip))
                .flatMap((strip) => this.band(strip, stripWidth));
            if (bands.length === 0) continue;
            const corner = this.intersect(this.intersect(rest, envelope.get(source) ?? []), bands);
            rest = this.difference(rest, corner);
            claims.push({ source, ownerId: source.span.ownerId, region: corner });
        }

        claims.push(...(perpendicular.length > 0 ? this.distribute(rest, perpendicular, span) : this.distribute(rest, this.sources)));
        return claims.flatMap(({ source, region }) => this.cells(source, region));
    }

    /** Lower envelope of the competitors' distances restricted to their candidate regions.
     * Uncovered remnants go to the nearest competitor span. */
    private distribute(region: Paths, competitors: Source[], competition = this.envelope): Claim[] {
        const cells = competitors.map((source) => {
            let cell = this.intersect(region, competition.candidate(source));
            for (const other of competitors) {
                if (other === source || cell.length === 0) continue;
                const preferred = winsOver(other, source, competition.line(other), competition.line(source));
                cell = this.difference(cell, this.intersect(competition.candidate(other), this.halfPlane(preferred)));
            }
            return { source, ownerId: source.span.ownerId, region: cell };
        });
        const covered = cells.flatMap((cell) => cell.region);
        const leftover = covered.length > 0 ? this.difference(region, covered) : region;
        for (const piece of this.pieces(leftover)) {
            const nearest = nearestSource(centroid(piece), competitors);
            if (nearest) cells.push({ source: nearest, ownerId: nearest.span.ownerId, region: [this.path(piece)] });
        }
        return cells;
    }

    /** Envelope cell of a span ignoring its own re-entrant corner bisectors. */
    private openCell(source: Source): Paths {
        const { a, b, c } = source.group.line;
        let cell = this.intersect(this.slab, this.halfPlane({ a, b, c: c - 1e-6 }));
        for (const other of this.sources) {
            if (other === source || cell.length === 0) continue;
            const preferred = winsOver(other, source, other.group.line, source.group.line);
            cell = this.difference(cell, this.intersect(other.candidate, this.halfPlane(preferred)));
        }
        return cell;
    }

    /** Points within `width` of the span's support line, on the panel side. */
    private band(source: Source, width: number): Paths {
        const { a, b, c } = source.group.line;
        return this.intersect(
            this.intersect(this.slab, this.halfPlane({ a, b, c: c - 1e-6 })),
            this.halfPlane({ a: -a, b: -b, c: -(c + width) }),
        );
    }

    /** Points whose straight line along the span direction meets the support. */
    private readonly sweeps = new Map<string, Paths>();
    private sweep(source: Source, spanDirection: 'x' | 'y'): Paths {
        const key = `${this.sources.indexOf(source)}:${spanDirection}`;
        const cached = this.sweeps.get(key);
        if (cached) return cached;
        const across = (point: Point2D) => spanDirection === 'x' ? point.y : point.x;
        const low = Math.min(across(source.span.p1), across(source.span.p2));
        const high = Math.max(across(source.span.p1), across(source.span.p2));
        const { a, b, c } = source.group.line;
        const region = high - low <= 1e-9 ? [] : [
            { a, b, c: c - 1e-6 },
            spanDirection === 'x' ? { a: 0, b: 1, c: low } : { a: 1, b: 0, c: low },
            spanDirection === 'x' ? { a: 0, b: -1, c: -high } : { a: -1, b: 0, c: -high },
        ].reduce((result, plane) => this.intersect(result, this.halfPlane(plane)), this.slab);
        this.sweeps.set(key, region);
        return region;
    }

    /** Where a strip may lie: alongside its own span, and past a re-entrant corner only inside a bay
     * (mid-span cell of a perpendicular support) that the span borders and whose support stands on
     * the span's side of the corner, so the strip stops at that bay's mid-span cut. */
    private reach(source: Source, bays: Map<Source, Paths>): Paths {
        const alongside = source.reflexEnds.reduce((region, end) => this.intersect(region, this.halfPlane(sideOf(end))), this.slab);
        const { a, b } = source.group.line, depth = 1e-4;
        const edge = [this.path([
            source.span.p1, source.span.p2,
            { x: source.span.p2.x + depth * a, y: source.span.p2.y + depth * b },
            { x: source.span.p1.x + depth * a, y: source.span.p1.y + depth * b },
        ])];
        const bordered = [...bays].filter(([, bay]) => this.intersect(edge, bay).some((path) => ClipperLib.Clipper.Area(path) !== 0));
        const beyond = source.reflexEnds.flatMap((end) => {
            const back = sideOf(end), past = this.halfPlane({ a: -back.a, b: -back.b, c: -back.c });
            return bordered
                .filter(([owner]) => {
                    const middle = { x: (owner.span.p1.x + owner.span.p2.x) / 2, y: (owner.span.p1.y + owner.span.p2.y) / 2 };
                    return (middle.x - end.v.x) * end.inward.x + (middle.y - end.v.y) * end.inward.y > 1e-9;
                })
                .flatMap(([, bay]) => this.intersect(bay, past));
        });
        return [...alongside, ...beyond];
    }

    private meetAtConvexCorner(first: Source, second: Source): boolean {
        const ends = (source: Source) => [source.span.p1, source.span.p2];
        return ends(first).some((point) => ends(second).some((other) => near(point, other))
            && !this.reflexPoints.some((reflex) => near(point, reflex)));
    }

    private cells(source: Source, region: Paths): WallTributaryArea[] {
        return lintelShares(this.pieces(region), source.span, -source.group.line.b, source.group.line.a);
    }

    /** Hole-free rings; a region with a hole is split through the hole until none remain. */
    private pieces(region: Paths): Ring[] {
        if (region.length === 0) return [];
        const engine = new ClipperLib.Clipper();
        engine.StrictlySimple = true;
        engine.AddPaths(region, ClipperLib.PolyType.ptSubject, true);
        const tree = new ClipperLib.PolyTree();
        engine.Execute(ClipperLib.ClipType.ctUnion, tree, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero);
        const rings: Ring[] = [];
        const visit = (node: ClipperLib.PolyNode): void => {
            const holes = node.Childs().filter((child) => child.IsHole());
            if (holes.length > 0) {
                const paths = [node.Contour(), ...holes.map((hole) => hole.Contour())];
                const x = this.origin.x + holes[0].Contour()[0].X / SCALE;
                rings.push(
                    ...this.pieces(this.intersect(paths, this.halfPlane({ a: -1, b: 0, c: -x }))),
                    ...this.pieces(this.intersect(paths, this.halfPlane({ a: 1, b: 0, c: x }))),
                );
            } else if (!isSliver(node.Contour())) {
                rings.push(node.Contour().map((point) => ({
                    x: this.origin.x + point.X / SCALE,
                    y: this.origin.y + point.Y / SCALE,
                })));
            }
            node.Childs().forEach((child) => child.Childs().forEach(visit));
        };
        tree.Childs().forEach(visit);
        return rings;
    }

    /** a*x + b*y >= c as a large quadrilateral. Negated coefficients share the exact
     * same integer boundary, so complementary half-planes never leave slivers. */
    private halfPlane({ a, b, c }: HalfPlane): Paths {
        const norm = Math.hypot(a, b);
        if (norm <= 1e-12) return c <= 1e-9 ? [this.square()] : [];
        const nx = a / norm, ny = b / norm, offset = (c / norm) - (nx * this.center.x + ny * this.center.y);
        const r = this.radius;
        // A boundary beyond the working radius keeps or drops the whole panel (e.g. very wide strips).
        if (offset <= -r) return [this.square()];
        if (offset >= r) return [];
        const q = { x: this.center.x + offset * nx, y: this.center.y + offset * ny };
        return [this.path([
            { x: q.x + r * ny, y: q.y - r * nx },
            { x: q.x - r * ny, y: q.y + r * nx },
            { x: q.x - r * ny + 2 * r * nx, y: q.y + r * nx + 2 * r * ny },
            { x: q.x + r * ny + 2 * r * nx, y: q.y - r * nx + 2 * r * ny },
        ])];
    }

    private square(): ClipperLib.Path {
        const { x, y } = this.center, r = 2 * this.radius;
        return this.path([{ x: x - r, y: y - r }, { x: x + r, y: y - r }, { x: x + r, y: y + r }, { x: x - r, y: y + r }]);
    }

    private path(ring: Ring): ClipperLib.Path {
        const path = ring.map((point) => ({
            X: Math.round((point.x - this.origin.x) * SCALE),
            Y: Math.round((point.y - this.origin.y) * SCALE),
        }));
        if (!ClipperLib.Clipper.Orientation(path)) path.reverse();
        return path;
    }

    private intersect(subject: Paths, clip: Paths): Paths {
        return execute(subject, clip, ClipperLib.ClipType.ctIntersection);
    }

    private difference(subject: Paths, clip: Paths): Paths {
        return execute(subject, clip, ClipperLib.ClipType.ctDifference);
    }
}

function execute(subject: Paths, clip: Paths, type: ClipperLib.ClipType): Paths {
    if (subject.length === 0) return [];
    if (clip.length === 0) return type === ClipperLib.ClipType.ctIntersection ? [] : subject;
    const engine = new ClipperLib.Clipper();
    engine.AddPaths(subject, ClipperLib.PolyType.ptSubject, true);
    engine.AddPaths(clip, ClipperLib.PolyType.ptClip, true);
    const solution: Paths = [];
    engine.Execute(type, solution, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero);
    return solution;
}

/** Rounding seams: negligible area, or thinner on average than SLIVER_WIDTH. */
function isSliver(path: ClipperLib.Path): boolean {
    const area = Math.abs(ClipperLib.Clipper.Area(path)) / SCALE ** 2;
    const perimeter = path.reduce((sum, point, index) => {
        const next = path[(index + 1) % path.length];
        return sum + Math.hypot(next.X - point.X, next.Y - point.Y) / SCALE;
    }, 0);
    return area <= SLIVER_AREA || 2 * area / perimeter < SLIVER_WIDTH;
}

function byOwner(claims: Claim[]): Map<Source, Paths> {
    const regions = new Map<Source, Paths>();
    for (const claim of claims) regions.set(claim.source, [...(regions.get(claim.source) ?? []), ...claim.region]);
    return regions;
}

/** Distance measured along the span direction, so mid-span cuts are straight. */
function alongSpan(line: HalfPlane, spanDirection: 'x' | 'y'): HalfPlane {
    const scale = Math.abs(spanDirection === 'x' ? line.a : line.b);
    return scale <= 1e-9 ? line : { a: line.a / scale, b: line.b / scale, c: line.c / scale };
}

/** The span's side of the line through a re-entrant corner, perpendicular to the span. */
function sideOf(end: { v: Point2D; inward: Point2D }): HalfPlane {
    return { a: end.inward.x, b: end.inward.y, c: end.inward.x * end.v.x + end.inward.y * end.v.y };
}

function near(a: Point2D, b: Point2D): boolean {
    return Math.hypot(a.x - b.x, a.y - b.y) <= 1e-4;
}

/** Region where `other` is strictly preferred to `source`. */
function winsOver(other: Source, source: Source, o: HalfPlane, s: HalfPlane): HalfPlane {
    if (other.group === source.group) {
        // Collinear spans of one support line meet at the perpendicular midway between them.
        const tx = -source.group.line.b, ty = source.group.line.a;
        return other.min >= source.max
            ? { a: tx, b: ty, c: (source.max + other.min) / 2 }
            : { a: -tx, b: -ty, c: -(other.max + source.min) / 2 };
    }
    // distance(other) < distance(source)  <=>  (s - o) . p >= s.c - o.c
    return { a: s.a - o.a, b: s.b - o.b, c: s.c - o.c };
}

function reflexVertices(polygon: Ring): number[] {
    const ring = open(polygon);
    const orientation = Math.sign(signedArea(ring));
    return ring.flatMap((vertex, index) => {
        const previous = ring[(index + ring.length - 1) % ring.length];
        const next = ring[(index + 1) % ring.length];
        const cross = (vertex.x - previous.x) * (next.y - vertex.y) - (vertex.y - previous.y) * (next.x - vertex.x);
        const scale = Math.hypot(vertex.x - previous.x, vertex.y - previous.y) * Math.hypot(next.x - vertex.x, next.y - vertex.y);
        return orientation !== 0 && cross * orientation < -1e-9 * scale ? [index] : [];
    });
}

/** At a re-entrant corner the angle bisector separates the two adjacent supports.
 * Collinear vertices are dropped so each corner edge spans its whole straight side. */
function reflexWedges(polygon: Ring): ReflexWedge[] {
    const ring = withoutCollinear(open(polygon));
    return reflexVertices(ring).flatMap((index) => {
        const v = ring[index];
        const previous = ring[(index + ring.length - 1) % ring.length];
        const next = ring[(index + 1) % ring.length];
        const toPrevious = unit(previous.x - v.x, previous.y - v.y), toNext = unit(next.x - v.x, next.y - v.y);
        const direction = { x: toPrevious.x + toNext.x, y: toPrevious.y + toNext.y };
        if (Math.hypot(direction.x, direction.y) <= 1e-9) return [];
        const normal = { x: -direction.y, y: direction.x }, level = normal.x * v.x + normal.y * v.y;
        const keep = (point: Point2D): HalfPlane => normal.x * point.x + normal.y * point.y >= level
            ? { a: normal.x, b: normal.y, c: level }
            : { a: -normal.x, b: -normal.y, c: -level };
        return [{ v, edges: [[previous, v], [v, next]], planes: [keep(previous), keep(next)] }];
    });
}

function nearestSource(point: Point2D, sources: Source[]): Source | undefined {
    let best: Source | undefined, bestDistance = Infinity;
    for (const source of sources) {
        const distance = segmentDistance(point, source.span.p1, source.span.p2);
        if (distance < bestDistance) { best = source; bestDistance = distance; }
    }
    return best;
}

function onSegment(point: Point2D, start: Point2D, end: Point2D): boolean {
    return segmentDistance(point, start, end) <= ON_EDGE_TOLERANCE;
}

function segmentDistance(point: Point2D, start: Point2D, end: Point2D): number {
    const dx = end.x - start.x, dy = end.y - start.y, lengthSquared = dx * dx + dy * dy;
    const t = lengthSquared === 0 ? 0 : Math.max(0, Math.min(1, ((point.x - start.x) * dx + (point.y - start.y) * dy) / lengthSquared));
    return Math.hypot(point.x - (start.x + t * dx), point.y - (start.y + t * dy));
}

function centroid(ring: Ring): Point2D {
    const total = ring.reduce((sum, point) => ({ x: sum.x + point.x, y: sum.y + point.y }), { x: 0, y: 0 });
    return { x: total.x / ring.length, y: total.y / ring.length };
}

function signedArea(ring: Ring): number {
    return ring.reduce((sum, point, index) => {
        const next = ring[(index + 1) % ring.length];
        return sum + point.x * next.y - next.x * point.y;
    }, 0) / 2;
}

function unit(x: number, y: number): Point2D {
    const length = Math.hypot(x, y);
    return { x: x / length, y: y / length };
}

function withoutCollinear(ring: Ring): Ring {
    return ring.filter((vertex, index) => {
        const previous = ring[(index + ring.length - 1) % ring.length], next = ring[(index + 1) % ring.length];
        const cross = (vertex.x - previous.x) * (next.y - vertex.y) - (vertex.y - previous.y) * (next.x - vertex.x);
        return Math.abs(cross) > 1e-12 * Math.hypot(vertex.x - previous.x, vertex.y - previous.y) * Math.hypot(next.x - vertex.x, next.y - vertex.y);
    });
}

function open(ring: Ring): Ring {
    const last = ring[ring.length - 1];
    return ring.length > 1 && Math.hypot(ring[0].x - last.x, ring[0].y - last.y) <= 1e-9 ? ring.slice(0, -1) : ring;
}

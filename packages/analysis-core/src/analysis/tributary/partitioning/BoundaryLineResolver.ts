import type { Ring } from '../../PolygonOps.js';
import type { BoundaryLineGroup, InwardLine, OwnedBoundarySpan, PanoWallEdge, Point2D } from './types.js';

interface RawLineGroup { line: InwardLine; edges: PanoWallEdge[] }
const TOPOLOGY_TOLERANCE = 1e-3;

/** Normalizes collinear overlaps and assigns each half-lintel directly to an adjacent wall. */
export class BoundaryLineResolver {
    /** `interior` may be the panel ring: in re-entrant panels a single interior point
     * can lie outside the panel or behind a re-entrant wall, flipping its inner side. */
    static resolve(edges: PanoWallEdge[], interior: Point2D | Ring, tolerance = 1e-6): BoundaryLineGroup[] {
        const groups = groupByLine(edges.filter((edge) => edgeLength(edge) > 1e-9), interior, tolerance);
        for (const group of groups) group.edges = normalizeOverlaps(group);
        const structural = groups.flatMap((group) => group.edges).filter((edge) => !edge.isDintel && !edge.placeholder);
        const reflex = Array.isArray(interior) ? reflexPoints(interior) : [];
        const faced = new Set(structural.map((edge) => edge.id));
        const halves = new Map(groups.flatMap((group) => group.edges.filter((edge) => edge.isDintel)
            .map((edge) => [edge, lintelHalves(edge, group, groups, structural, reflex)] as const)));
        const throughThickness = settleCornerHalves([...halves.values()].flat(), faced, structural);
        const resolved = groups
            .map((group) => ({ line: group.line, spans: spansOf(group, halves) }))
            .filter((group) => group.spans.length > 0);
        const placeholders = new Set(groups.flatMap((group) => group.edges).filter((edge) => edge.placeholder).map((edge) => edge.id));
        return bearingOnly(resolved, new Set([...faced, ...throughThickness])).map((group) => acrossColumns(group, placeholders));
    }
}

/**
 * A half-lintel still owned by a wall with no face on the panel takes no part: that part of the panel goes to the walls
 * bearing on it, with no diagonal from that corner. A panel with no wall of its own keeps its lintels, so that none of
 * its area is left without an owner.
 */
function bearingOnly(groups: BoundaryLineGroup[], faced: ReadonlySet<string>): BoundaryLineGroup[] {
    const bearing = groups
        .map((group) => ({ line: group.line, spans: group.spans.filter((span) => !span.lintel || faced.has(span.ownerId)) }))
        .filter((group) => group.spans.length > 0);
    return bearing.length > 0 ? bearing : groups;
}

/**
 * What lies on a line between two stretches of the same wall, as a column between its face and a lintel half it carries,
 * is that wall's too: an empty gap, or a cut through the panel. Nothing else faces the panel there.
 */
function acrossColumns(group: BoundaryLineGroup, placeholders: ReadonlySet<string>): BoundaryLineGroup {
    const along = (point: Point2D) => -group.line.b * point.x + group.line.a * point.y;
    const first = (span: OwnedBoundarySpan) => along(span.p1) <= along(span.p2) ? span.p1 : span.p2;
    const last = (span: OwnedBoundarySpan) => along(span.p1) <= along(span.p2) ? span.p2 : span.p1;
    const spans = [...group.spans].sort((a, b) => along(first(a)) - along(first(b)));
    const bearing = spans.filter((span) => !placeholders.has(span.ownerId));
    const result: OwnedBoundarySpan[] = [];
    for (const span of spans) {
        const index = bearing.indexOf(span);
        const before = index > 0 ? bearing[index - 1] : undefined;
        if (index < 0) {
            // A cut: the wall's when the stretches either side of it are.
            const previous = [...bearing].reverse().find((other) => along(last(other)) <= along(first(span)) + TOPOLOGY_TOLERANCE);
            const next = bearing.find((other) => along(first(other)) >= along(last(span)) - TOPOLOGY_TOLERANCE);
            result.push(previous && next && previous.ownerId === next.ownerId ? { ownerId: previous.ownerId, p1: span.p1, p2: span.p2 } : span);
            continue;
        }
        if (before && before.ownerId === span.ownerId && along(first(span)) - along(last(before)) > 1e-9) {
            result.push({ ownerId: span.ownerId, p1: last(before), p2: first(span) });
        }
        result.push(span);
    }
    return { line: group.line, spans: result };
}

function groupByLine(edges: PanoWallEdge[], interior: Point2D | Ring, tolerance: number): RawLineGroup[] {
    const groups: RawLineGroup[] = [];
    for (const edge of edges) {
        const line = edgeLine(edge, interior);
        const group = groups.find((item) => Math.abs(item.line.a - line.a) <= tolerance
            && Math.abs(item.line.b - line.b) <= tolerance && Math.abs(item.line.c - line.c) <= tolerance);
        if (group) group.edges.push(edge);
        else groups.push({ line, edges: [edge] });
    }
    return groups;
}

function normalizeOverlaps(group: RawLineGroup, tolerance = 1e-9): PanoWallEdge[] {
    const tx = -group.line.b;
    const ty = group.line.a;
    const project = (point: Point2D) => tx * point.x + ty * point.y;
    const intervals = group.edges.map((edge, order) => {
        const values = [project(edge.p1), project(edge.p2)];
        return { edge, order, min: Math.min(...values), max: Math.max(...values) };
    });
    const breaks = [...new Set(intervals.flatMap(({ min, max }) => [min, max]))].sort((a, b) => a - b);
    const base = { x: group.line.a * group.line.c, y: group.line.b * group.line.c };
    const pieces: PanoWallEdge[] = [];

    for (let index = 0; index < breaks.length - 1; index++) {
        const start = breaks[index];
        const end = breaks[index + 1];
        if (end - start <= tolerance) continue;
        const middle = (start + end) / 2;
        const covering = intervals.filter(({ min, max }) => middle >= min - tolerance && middle <= max + tolerance);
        if (covering.length === 0) continue;
        const selected = covering.sort((a, b) =>
            Number(Boolean(b.edge.isDintel)) - Number(Boolean(a.edge.isDintel)) || a.order - b.order)[0].edge;
        const p1 = { x: base.x + tx * start, y: base.y + ty * start };
        const p2 = { x: base.x + tx * end, y: base.y + ty * end };
        const previous = pieces[pieces.length - 1];
        if (previous && previous.id === selected.id && previous.isDintel === selected.isDintel) previous.p2 = p2;
        else {
            const followsSource = distance(p1, selected.p1) <= distance(p1, selected.p2);
            const startWallId = followsSource ? selected.startWallId : selected.endWallId;
            const endWallId = followsSource ? selected.endWallId : selected.startWallId;
            pieces.push({
                id: selected.id,
                p1,
                p2,
                ...(selected.isDintel ? { isDintel: true } : {}),
                ...(selected.placeholder ? { placeholder: true } : {}),
                ...(selected.endOwnersResolved ? { endOwnersResolved: true } : {}),
                ...(selected.lintelMidpoint ? { lintelMidpoint: selected.lintelMidpoint } : {}),
                ...(startWallId ? { startWallId } : {}),
                ...(endWallId ? { endWallId } : {}),
            });
        }
    }
    return pieces;
}

/** Half of a lintel, from its end `end` to its middle, and the wall it goes to. */
interface LintelHalf {
    edge: PanoWallEdge;
    group: RawLineGroup;
    end: Point2D;
    midpoint: Point2D;
    ownerId: string | undefined;
    sibling?: LintelHalf;
}

/** Each half of a lintel, split at its middle, goes to the wall at its end. */
function lintelHalves(edge: PanoWallEdge, group: RawLineGroup, groups: RawLineGroup[], structural: PanoWallEdge[], reflex: Point2D[]): LintelHalf[] {
    // Each contact face uses the same physical split station. A thickness step
    // or panel clipping must not create a new midpoint for every fragment.
    const midpoint = splitPoint(edge);
    let startOwner = endpointOwner(edge, edge.p1, group, groups, structural, 'start');
    let endOwner = endpointOwner(edge, edge.p2, group, groups, structural, 'end');
    // A wall that reaches the lintel end only across a re-entrant corner, or not at all,
    // touches its half at most at a vertex: the other end's wall carries the whole lintel.
    const startCarries = carries(startOwner, edge.p1, structural, reflex);
    const endCarries = carries(endOwner, edge.p2, structural, reflex);
    if (!startCarries && endCarries) startOwner = endOwner;
    if (!endCarries && startCarries) endOwner = startOwner;
    const start: LintelHalf = { edge, group, end: edge.p1, midpoint, ownerId: startOwner };
    const end: LintelHalf = { edge, group, end: edge.p2, midpoint, ownerId: endOwner, sibling: start };
    start.sibling = end;
    return [start, end];
}

/**
 * A half whose wall has no face on the panel goes, the lintel keeping its split, to the wall that goes on along its line
 * past a column at its end, directly or through a lintel that is a stretch of it; else to the wall bearing on the edge
 * that meets it at that corner. Failing those, when that edge is a lintel in the same case, the longer of the two keeps
 * its split and the shorter is the whole of the wall that goes on along it; with neither, the wall at its other end
 * takes it when it goes on along the lintel, which is then a stretch of it with no split. Only when no wall along the
 * line or the corner takes it, the half of each of two lintels on one line, apart across the end of the same wall, is
 * that wall's, through its thickness, before a wall that goes on from either lintel, on whose face that area does not
 * rest. The walls that take a half so are returned, to bear on the panel with it.
 */
function settleCornerHalves(halves: LintelHalf[], faced: ReadonlySet<string>, structural: PanoWallEdge[]): ReadonlySet<string> {
    const bears = (half: LintelHalf | undefined) => half?.ownerId !== undefined && faced.has(half.ownerId);
    const along = (half: LintelHalf, owner: LintelHalf | undefined) =>
        owner && bears(owner) && alongLintel(half.edge, owner.ownerId!, structural) ? owner.ownerId : undefined;
    const acrossOf = (half: LintelHalf) =>
        halves.find((other) => other.group !== half.group && distance(other.end, half.end) <= TOPOLOGY_TOLERANCE);
    /** The half of the lintel next along the line that faces this one's end. */
    const facingOf = (half: LintelHalf, next: PanoWallEdge) => halves.filter((other) => other.edge === next)
        .reduce<LintelHalf | undefined>((best, other) => !best || distance(other.end, half.end) < distance(best.end, half.end) ? other : best, undefined);
    const direct = (half: LintelHalf) => {
        const next = nextAlong(half);
        if (next && !next.isDintel) return next.id;
        const across = acrossOf(half);
        return along(half, next && facingOf(half, next)) ?? (bears(across) ? across!.ownerId : undefined);
    };
    // Two lintels meeting at the end of one wall rest there on its thickness, not on the face of a wall that goes on
    // from either of them: that wall takes both halves, each lintel keeping its split.
    const throughThickness = (half: LintelHalf) => {
        const next = nextAlong(half), facing = next?.isDintel ? facingOf(half, next) : undefined;
        return !!facing && facing.ownerId === half.ownerId && !bears(facing);
    };
    const fallback = (half: LintelHalf) => {
        const across = acrossOf(half);
        return (across && edgeLength(half.edge) > edgeLength(across.edge) ? along(across, across.sibling) : undefined)
            ?? along(half, half.sibling);
    };
    const held = new Set<LintelHalf>();
    const open = (half: LintelHalf) => half.ownerId !== undefined && !bears(half) && !held.has(half);
    // Each pass reads the owners the last one left; an owner once bearing or held stays, so the passes come to an end.
    const settle = (rule: (half: LintelHalf) => string | undefined) => {
        const owners = halves.map((half) => open(half) ? rule(half) : undefined);
        let changed = false;
        halves.forEach((half, index) => {
            const owner = owners[index];
            if (owner !== undefined) { half.ownerId = owner; changed = true; }
        });
        return changed;
    };
    const hold = () => {
        const kept = halves.filter((half) => open(half) && throughThickness(half));
        kept.forEach((half) => held.add(half));
        return kept.length > 0;
    };
    do { while (settle(direct)); } while (hold() || settle(fallback));
    return new Set([...held].map((half) => half.ownerId!));
}

/** The member next along the lintel's line past its end, across a gap, such as a column, no longer than the half. */
function nextAlong(half: LintelHalf): PanoWallEdge | undefined {
    const ux = half.end.x - half.midpoint.x, uy = half.end.y - half.midpoint.y, reach = Math.hypot(ux, uy);
    if (reach <= 0) return undefined;
    const ahead = (point: Point2D) => ((point.x - half.end.x) * ux + (point.y - half.end.y) * uy) / reach;
    return half.group.edges
        .filter((edge) => edge.id !== half.edge.id && !edge.placeholder)
        .map((edge) => ({ edge, gap: Math.min(ahead(edge.p1), ahead(edge.p2)) }))
        .filter(({ gap }) => gap >= -TOPOLOGY_TOLERANCE && gap <= reach)
        .sort((a, b) => a.gap - b.gap)[0]?.edge;
}

function spansOf(group: RawLineGroup, halves: ReadonlyMap<PanoWallEdge, LintelHalf[]>): OwnedBoundarySpan[] {
    const spans: OwnedBoundarySpan[] = [];
    for (const edge of group.edges) {
        if (!edge.isDintel) {
            appendSpan(spans, { ownerId: edge.id, p1: edge.p1, p2: edge.p2 });
            continue;
        }
        const [start, end] = halves.get(edge)!;
        if (start.ownerId) appendSpan(spans, { ownerId: start.ownerId, p1: edge.p1, p2: start.midpoint, lintel: true, lintels: [{ lintelId: edge.id, p1: edge.p1, p2: start.midpoint }] });
        if (end.ownerId) appendSpan(spans, { ownerId: end.ownerId, p1: end.midpoint, p2: edge.p2, lintel: true, lintels: [{ lintelId: edge.id, p1: end.midpoint, p2: edge.p2 }] });
    }
    return spans;
}

/** Whether the wall has a face on the panel parallel to the lintel, on its line or across a step of thickness. */
function alongLintel(lintel: PanoWallEdge, owner: string, structural: PanoWallEdge[]): boolean {
    const lx = lintel.p2.x - lintel.p1.x, ly = lintel.p2.y - lintel.p1.y;
    return structural.some((face) => {
        if (face.id !== owner) return false;
        const fx = face.p2.x - face.p1.x, fy = face.p2.y - face.p1.y;
        return Math.abs(lx * fy - ly * fx) <= 1e-4 * Math.hypot(lx, ly) * Math.hypot(fx, fy);
    });
}

function splitPoint(edge: PanoWallEdge): Point2D {
    const dx = edge.p2.x - edge.p1.x, dy = edge.p2.y - edge.p1.y;
    const reference = edge.lintelMidpoint;
    const t = reference ? Math.max(0, Math.min(1,
        ((reference.x - edge.p1.x) * dx + (reference.y - edge.p1.y) * dy) / (dx * dx + dy * dy))) : 0.5;
    return { x: edge.p1.x + t * dx, y: edge.p1.y + t * dy };
}

function endpointOwner(
    edge: PanoWallEdge,
    point: Point2D,
    group: RawLineGroup,
    groups: RawLineGroup[],
    structural: PanoWallEdge[],
    endpoint: 'start' | 'end',
): string | undefined {
    const physicalOwner = endpoint === 'start' ? edge.startWallId : edge.endWallId;
    // A wall incident on this panel owns the corner. Prefer it over a wall
    // beyond the corner so the lintel split terminates the corner diagonal.
    const incidentWall = nearestIncidentWall(point, group, groups);
    if (incidentWall) return incidentWall;
    if (edge.endOwnersResolved && physicalOwner) return physicalOwner;

    return nearestWallId(point, structural) ?? physicalOwner;
}

function nearestIncidentWall(
    point: Point2D,
    group: RawLineGroup,
    groups: RawLineGroup[],
): string | undefined {
    const incidentGroups = groups.filter((candidate) =>
        candidate === group || pointOnLine(point, candidate.line),
    );
    const walls = incidentGroups.flatMap((candidate) =>
        candidate.edges.filter((edge) => !edge.isDintel && distanceToSegment(point, edge) <= TOPOLOGY_TOLERANCE),
    );
    if (walls.length === 0) return undefined;
    return walls.reduce((nearest, wall) =>
        distanceToSegment(point, wall) < distanceToSegment(point, nearest) ? wall : nearest,
    ).id;
}

/** Only checked on re-entrant panels (`reflex` given): the owner's face ends at the lintel end
 * through a convex corner. Owners without a face on the panel carry the lintel from outside. */
function carries(owner: string | undefined, end: Point2D, structural: PanoWallEdge[], reflex: Point2D[]): boolean {
    if (!owner || reflex.length === 0) return true;
    const faces = structural.filter((wall) => wall.id === owner);
    if (faces.length === 0) return true;
    const touches = faces.some((face) => distance(face.p1, end) <= TOPOLOGY_TOLERANCE || distance(face.p2, end) <= TOPOLOGY_TOLERANCE);
    return touches && !reflex.some((corner) => distance(corner, end) <= TOPOLOGY_TOLERANCE);
}

function reflexPoints(ring: Ring): Point2D[] {
    const area = ring.reduce((sum, p, i) => sum + p.x * ring[(i + 1) % ring.length].y - ring[(i + 1) % ring.length].x * p.y, 0);
    return ring.filter((vertex, index) => {
        const previous = ring[(index + ring.length - 1) % ring.length], next = ring[(index + 1) % ring.length];
        const cross = (vertex.x - previous.x) * (next.y - vertex.y) - (vertex.y - previous.y) * (next.x - vertex.x);
        return cross * Math.sign(area) < -1e-12;
    });
}

function pointOnLine(point: Point2D, line: InwardLine, tolerance = TOPOLOGY_TOLERANCE): boolean {
    return Math.abs(line.a * point.x + line.b * point.y - line.c) <= tolerance;
}

function appendSpan(spans: OwnedBoundarySpan[], span: OwnedBoundarySpan): void {
    if (distance(span.p1, span.p2) <= 1e-9) return;
    const previous = spans[spans.length - 1];
    if (previous && previous.ownerId === span.ownerId && distance(previous.p2, span.p1) <= 1e-9) {
        previous.p2 = span.p2;
        // A span touching the owner wall anywhere counts as the wall itself.
        if (!span.lintel) delete previous.lintel;
        if (span.lintels) previous.lintels = [...previous.lintels ?? [], ...span.lintels];
    } else spans.push(span);
}

function nearestWallId(point: Point2D, walls: PanoWallEdge[]): string | undefined {
    if (walls.length === 0) return undefined;
    return walls.reduce((nearest, wall) => distanceToSegment(point, wall) < distanceToSegment(point, nearest) ? wall : nearest).id;
}

function distanceToSegment(point: Point2D, edge: PanoWallEdge): number {
    const dx = edge.p2.x - edge.p1.x;
    const dy = edge.p2.y - edge.p1.y;
    const lengthSquared = dx * dx + dy * dy;
    if (lengthSquared === 0) return distance(point, edge.p1);
    const value = ((point.x - edge.p1.x) * dx + (point.y - edge.p1.y) * dy) / lengthSquared;
    const t = Math.max(0, Math.min(1, value));
    return distance(point, { x: edge.p1.x + t * dx, y: edge.p1.y + t * dy });
}

function edgeLine(edge: PanoWallEdge, interior: Point2D | Ring): InwardLine {
    const dx = edge.p2.x - edge.p1.x;
    const dy = edge.p2.y - edge.p1.y;
    const length = Math.hypot(dx, dy);
    let a = -dy / length;
    let b = dx / length;
    let c = a * edge.p1.x + b * edge.p1.y;
    if (inwardSign(edge, { a, b, c }, interior) < 0) { a = -a; b = -b; c = -c; }
    return { a, b, c };
}

function inwardSign(edge: PanoWallEdge, line: InwardLine, interior: Point2D | Ring): number {
    if (!Array.isArray(interior)) return Math.sign(line.a * interior.x + line.b * interior.y - line.c) || 1;
    // Probe both sides of the edge midpoint; fall back to the vertex average when the edge is off the panel.
    const middle = { x: (edge.p1.x + edge.p2.x) / 2, y: (edge.p1.y + edge.p2.y) / 2 };
    const step = Math.max(1e-6, edgeLength(edge) * 1e-4);
    const positive = pointInRing({ x: middle.x + step * line.a, y: middle.y + step * line.b }, interior);
    const negative = pointInRing({ x: middle.x - step * line.a, y: middle.y - step * line.b }, interior);
    if (positive !== negative) return positive ? 1 : -1;
    const center = interior.reduce((sum, point) => ({ x: sum.x + point.x / interior.length, y: sum.y + point.y / interior.length }), { x: 0, y: 0 });
    return inwardSign(edge, line, center);
}

function pointInRing(point: Point2D, ring: Ring): boolean {
    let inside = false;
    for (let index = 0, previous = ring.length - 1; index < ring.length; previous = index++) {
        const a = ring[index], b = ring[previous];
        if ((a.y > point.y) !== (b.y > point.y) && point.x < (b.x - a.x) * (point.y - a.y) / (b.y - a.y) + a.x) inside = !inside;
    }
    return inside;
}

function edgeLength(edge: PanoWallEdge): number { return distance(edge.p1, edge.p2); }
function distance(a: Point2D, b: Point2D): number { return Math.hypot(a.x - b.x, a.y - b.y); }

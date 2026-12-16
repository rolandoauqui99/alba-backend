import type { RawGeometry } from '../../contracts/GeometrySource.js';
import type { PanoWallEdge } from '../TributaryPartitioner.js';
import { boundingBox, distance, segmentDistance, toRing, toSegments, type BoundingBox, type Segment } from '../geometryMath.js';
import type { Ring } from '../PolygonOps.js';
import type { TributarySupport, TributarySupportKind } from './types.js';

export interface ResolvedPanoEdge extends PanoWallEdge {
    supportKind: TributarySupportKind;
}

interface PreparedSupport {
    support: TributarySupport;
    ring: Ring;
    bounds: BoundingBox;
    segments: Segment[];
    faces: Segment[];
}

/** Resolves support faces using the geometry of one calculation. */
export class PanoBoundaryResolver {
    private readonly structural: PreparedSupport[];

    private constructor(private readonly supports: PreparedSupport[]) {
        this.structural = supports.filter(({ support }) => support.kind !== 'lintel');
    }

    static prepare(supports: TributarySupport[]): PanoBoundaryResolver {
        return new PanoBoundaryResolver(supports.map((support) => {
            const ring = toRing(support.geometry);
            const segments = toSegments(ring);
            const contour = normalizeRing(ring);
            const faces = principalFaces(support.geometry, contour, contour === ring ? segments : toSegments(contour));
            return { support, ring, bounds: boundingBox(ring), segments, faces };
        }));
    }

    static resolve(
        slab: RawGeometry,
        supports: TributarySupport[],
        tolerance = 0.02,
    ): ResolvedPanoEdge[] {
        if (!slab.closed || slab.points.length < 3) return [];
        return this.prepare(supports).resolve(slab, tolerance);
    }

    resolve(slab: RawGeometry, tolerance = 0.02): ResolvedPanoEdge[] {
        const slabRing = normalizeRing(toRing(slab));
        if (!slab.closed || slabRing.length < 3) return [];

        const slabBounds = boundingBox(slabRing);
        const slabEdges = toSegments(slabRing);
        const resolved: ResolvedPanoEdge[] = [];

        for (const { support, ring, bounds, faces } of this.supports) {
            if (!boundsMayTouch(slabBounds, bounds, tolerance)) continue;
            for (const edge of slabEdges) {
                const touching: { face: Segment; distance: number }[] = [];
                let minimum = Infinity;
                for (const face of faces) {
                    if (!touchesBoundary(face, edge, tolerance)) continue;
                    const separation = segmentDistance(face, edge);
                    touching.push({ face, distance: separation });
                    minimum = Math.min(minimum, separation);
                }
                const straddled = touching.length === 0 ? straddledFace(faces, edge, tolerance) : undefined;
                if (straddled) { touching.push({ face: straddled, distance: 0 }); minimum = 0; }
                // If both faces fall inside the contact tolerance, use the nearest one.
                for (const candidate of touching) {
                    if (!(candidate.distance <= minimum + 1e-9)) continue;
                    const { face } = candidate;
                    const clipped = projectToBoundary(face, edge);
                    const extent = support.kind === 'lintel' ? memberExtent(face, ring) : undefined;
                    resolved.push({
                        id: support.geometry.handle,
                        p1: clipped.p1,
                        p2: clipped.p2,
                        isDintel: support.kind === 'lintel',
                        ...(extent
                            ? { ...endpointOwners(extent, this.structural), endOwnersResolved: true,
                                lintelMidpoint: segmentMidpoint(extent) }
                            : {}),
                        bearingDepth: memberDepth(face, ring),
                        supportKind: support.kind,
                    });
                }
            }
        }

        return resolved;
    }
}

/** Broad phase only. Leave room for projections and floating-point roundoff. */
function boundsMayTouch(a: BoundingBox, b: BoundingBox, tolerance: number): boolean {
    const scale = Math.max(
        Math.abs(a.xMin), Math.abs(a.xMax), Math.abs(a.yMin), Math.abs(a.yMax),
        Math.abs(b.xMin), Math.abs(b.xMax), Math.abs(b.yMin), Math.abs(b.yMax),
    );
    const padding = 2 * tolerance + 256 * Number.EPSILON * scale;
    return !(a.xMin - b.xMax > padding || b.xMin - a.xMax > padding
        || a.yMin - b.yMax > padding || b.yMin - a.yMax > padding);
}

/** Accepted CAD contact tolerance must resolve to one exact slab boundary,
 * not to competing infinite lines a few micrometres apart. Trim the span to
 * the panel while retaining endpoint ownership from the physical member. */
function projectToBoundary(face: Segment, edge: Segment): Segment {
    const dx = edge.p2.x - edge.p1.x, dy = edge.p2.y - edge.p1.y;
    const length = Math.hypot(dx, dy), ux = dx / length, uy = dy / length;
    const project = (p: Segment['p1']) => (p.x - edge.p1.x) * ux + (p.y - edge.p1.y) * uy;
    const first = project(face.p1), last = project(face.p2);
    const low = Math.max(0, Math.min(first, last)), high = Math.min(length, Math.max(first, last));
    const point = (distance: number) => ({ x: edge.p1.x + distance * ux, y: edge.p1.y + distance * uy });
    return first <= last ? { p1: point(low), p2: point(high) } : { p1: point(high), p2: point(low) };
}

/** Keep endpoint ownership attached to the entire member, not to each thickness step. */
function memberExtent(face: Segment, ring: Ring): Segment {
    const length = segmentLength(face), ux = (face.p2.x - face.p1.x) / length, uy = (face.p2.y - face.p1.y) / length;
    const values = ring.map((p) => (p.x - face.p1.x) * ux + (p.y - face.p1.y) * uy);
    const at = (s: number) => ({ x: face.p1.x + s * ux, y: face.p1.y + s * uy });
    return { p1: at(Math.min(...values)), p2: at(Math.max(...values)) };
}

function memberDepth(face: Segment, ring: Ring): number {
    const length = segmentLength(face), nx = -(face.p2.y - face.p1.y) / length, ny = (face.p2.x - face.p1.x) / length;
    const values = ring.map((p) => (p.x - face.p1.x) * nx + (p.y - face.p1.y) * ny);
    return Math.max(...values) - Math.min(...values);
}

function endpointOwners(face: Segment, structural: PreparedSupport[]): { startWallId?: string; endWallId?: string } {
    const startWallId = nearestSupportId(face.p1, face, structural);
    const endWallId = nearestSupportId(face.p2, face, structural);
    return {
        ...(startWallId ? { startWallId } : {}),
        ...(endWallId ? { endWallId } : {}),
    };
}

function nearestSupportId(
    point: { x: number; y: number },
    lintelFace: Segment,
    supports: PreparedSupport[],
): string | undefined {
    if (supports.length === 0) return undefined;
    // Alignment is only a tie-breaker. A remote collinear wall is not a support
    // when a perpendicular wall actually meets the lintel endpoint.
    const ranked = supports.map((member) => ({ member, distance: pointToGeometryDistance(point, member.segments) }));
    const minimum = Math.min(...ranked.map((item) => item.distance));
    const nearest = ranked.filter((item) => item.distance <= minimum + 1e-9);
    return (nearest.find(({ member }) => member.faces.some((face) => areParallel(lintelFace, face)))
        ?? nearest[0]).member.support.geometry.handle;
}

function pointToGeometryDistance(point: { x: number; y: number }, segments: Segment[]): number {
    const endpoint = { p1: point, p2: point };
    let minimum = Infinity;
    for (const segment of segments) minimum = Math.min(minimum, segmentDistance(endpoint, segment));
    return minimum;
}

/** Principal direction, rather than principal length: changes of thickness split
 * an inner face into shorter spans without changing the member's bearing direction. */
function principalFaces(geometry: RawGeometry, ring: Ring, contourSegments: Segment[]): Segment[] {
    if (ring.length < 2) return [];
    if (geometry.type === 'Line' || !geometry.closed) return [{ p1: ring[0], p2: ring[ring.length - 1] }];
    const segments = contourSegments.filter((face) => segmentLength(face) > 0);
    if (segments.length === 0) return [];
    const longest = segments.reduce((best, face) => segmentLength(face) > segmentLength(best) ? face : best);
    return segments.filter((face) => segmentLength(face) >= segmentLength(longest) * 0.95 || areParallel(face, longest));
}

function touchesBoundary(face: Segment, edge: Segment, tolerance: number): boolean {
    return withinContactAngle(face, edge, tolerance)
        && projectedOverlap(face, edge) > tolerance
        && overlapWithinDistance(face, edge, tolerance);
}

/** Small CAD angular discrepancies are accepted by their physical deviation,
 * not by a fixed angle that rejects a submillimetre error on a short panel. */
function withinContactAngle(a: Segment, b: Segment, tolerance: number): boolean {
    if (areParallel(a, b)) return true;
    const ax = a.p2.x - a.p1.x, ay = a.p2.y - a.p1.y;
    const bx = b.p2.x - b.p1.x, by = b.p2.y - b.p1.y;
    const scale = Math.max(segmentLength(a), segmentLength(b));
    return scale > 0 && Math.abs(ax * by - ay * bx) / scale <= tolerance;
}

/** Both ends of the overlapping span must be in contact. Merely crossing the
 * panel line at one point does not make an inclined member a boundary support. */
function overlapWithinDistance(face: Segment, edge: Segment, tolerance: number): boolean {
    const length = segmentLength(edge), ux = (edge.p2.x - edge.p1.x) / length, uy = (edge.p2.y - edge.p1.y) / length;
    const project = (p: Segment['p1']) => (p.x - edge.p1.x) * ux + (p.y - edge.p1.y) * uy;
    const first = project(face.p1), last = project(face.p2);
    if (first === last) return false;
    const low = Math.max(0, Math.min(first, last)), high = Math.min(length, Math.max(first, last));
    const epsilon = 32 * Number.EPSILON * Math.max(length, segmentLength(face), Math.abs(edge.p1.x), Math.abs(edge.p1.y));
    return [low, high].every((s) => {
        const t = (s - first) / (last - first);
        const x = face.p1.x + t * (face.p2.x - face.p1.x) - edge.p1.x;
        const y = face.p1.y + t * (face.p2.y - face.p1.y) - edge.p1.y;
        return Math.abs(x * uy - y * ux) <= tolerance + epsilon;
    });
}

/**
 * A member the edge runs through, between two of its faces, bears on it though neither face is within the contact
 * tolerance, as where the panel was drawn into the member. The face nearer the edge stands for it.
 */
function straddledFace(faces: Segment[], edge: Segment, tolerance: number): Segment | undefined {
    const length = segmentLength(edge);
    if (length === 0) return undefined;
    const nx = -(edge.p2.y - edge.p1.y) / length, ny = (edge.p2.x - edge.p1.x) / length;
    const sides = faces.filter((face) => areParallel(face, edge) && projectedOverlap(face, edge) > tolerance)
        .map((face) => ({ face, offset: ((face.p1.x + face.p2.x) / 2 - edge.p1.x) * nx + ((face.p1.y + face.p2.y) / 2 - edge.p1.y) * ny }));
    if (!sides.some(({ offset }) => offset > 0) || !sides.some(({ offset }) => offset < 0)) return undefined;
    return sides.reduce((nearest, side) => Math.abs(side.offset) < Math.abs(nearest.offset) ? side : nearest).face;
}

function areParallel(a: Segment, b: Segment): boolean {
    const adx = a.p2.x - a.p1.x;
    const ady = a.p2.y - a.p1.y;
    const bdx = b.p2.x - b.p1.x;
    const bdy = b.p2.y - b.p1.y;
    const denominator = Math.hypot(adx, ady) * Math.hypot(bdx, bdy);
    return denominator > 0 && Math.abs(adx * bdy - ady * bdx) / denominator <= 1e-4;
}

function projectedOverlap(a: Segment, b: Segment): number {
    const dx = a.p2.x - a.p1.x;
    const dy = a.p2.y - a.p1.y;
    const length = Math.hypot(dx, dy);
    if (length === 0) return 0;
    const ux = dx / length;
    const uy = dy / length;
    const project = (point: { x: number; y: number }) =>
        (point.x - a.p1.x) * ux + (point.y - a.p1.y) * uy;
    const b1 = project(b.p1);
    const b2 = project(b.p2);
    return Math.max(0, Math.min(length, Math.max(b1, b2)) - Math.max(0, Math.min(b1, b2)));
}

function segmentLength(segment: Segment): number {
    return distance(segment.p1, segment.p2);
}

function segmentMidpoint(segment: Segment): { x: number; y: number } {
    return {
        x: (segment.p1.x + segment.p2.x) / 2,
        y: (segment.p1.y + segment.p2.y) / 2,
    };
}

function normalizeRing(ring: Ring): Ring {
    if (ring.length < 2) return ring;
    const first = ring[0];
    const last = ring[ring.length - 1];
    return distance(first, last) <= 1e-9 ? ring.slice(0, -1) : ring;
}

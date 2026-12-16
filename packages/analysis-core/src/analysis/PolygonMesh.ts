import cdt2d from 'cdt2d';
import type { SectionPoint } from './PolygonSectionGeometry.js';

export type MeshPoint = readonly [number, number];
export type MeshTriangle = readonly [number, number, number];
export interface TriangleMesh { points: readonly MeshPoint[]; triangles: readonly MeshTriangle[] }

/** Circumradius over shortest edge, a smallest angle near 14°: looser than the theoretical √2, which multiplies the elements for nothing. */
const QUALITY = 2;
/** Largest edge, over the span: even a stocky section gets enough elements to begin with. */
const MAX_EDGE = 1 / 8;
/** Steps this small, over the span, are rounding left by polygon unions, not geometry. */
const NOISE = 1e-4;
const MAX_POINTS = 20000;
const MAX_PASSES = 200;
/** Twice the area, over the longest edge squared: below this a triangle is three collinear points after rounding. */
const SLIVER = 1e-10;

const offChord = (a: MeshPoint, p: MeshPoint, b: MeshPoint): number => {
    const dx = b[0] - a[0], dy = b[1] - a[1], span = Math.hypot(dx, dy);
    return span === 0 ? Math.hypot(p[0] - a[0], p[1] - a[1]) : Math.abs(dx * (p[1] - a[1]) - dy * (p[0] - a[0])) / span;
};

/** Without closing vertex, repeated vertices, or vertices that do not change the outline. */
function essentialRing(ring: readonly MeshPoint[]): MeshPoint[] {
    let kept = [...ring];
    for (let changed = true; changed && kept.length > 3;) {
        changed = false;
        for (let i = 0; i < kept.length && kept.length > 3; i++) {
            const previous = kept[(i + kept.length - 1) % kept.length]!, next = kept[(i + 1) % kept.length]!;
            if (offChord(previous, kept[i]!, next) <= NOISE) { kept.splice(i--, 1); changed = true; }
        }
    }
    return kept;
}

const inside = (ring: readonly MeshPoint[], [x, y]: MeshPoint): boolean => {
    let yes = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const a = ring[i]!, b = ring[j]!;
        if (a[1] > y !== b[1] > y && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) yes = !yes;
    }
    return yes;
};

function isSliver(points: readonly MeshPoint[], [a, b, c]: MeshTriangle): boolean {
    const p = points[a]!, q = points[b]!, r = points[c]!;
    const longest = Math.max(Math.hypot(q[0] - p[0], q[1] - p[1]), Math.hypot(r[0] - p[0], r[1] - p[1]), Math.hypot(r[0] - q[0], r[1] - q[1]));
    return Math.abs((q[0] - p[0]) * (r[1] - p[1]) - (r[0] - p[0]) * (q[1] - p[1])) <= SLIVER * longest ** 2;
}

const encroaches = (points: readonly MeshPoint[], [a, b]: readonly [number, number], p: MeshPoint): boolean => {
    const u = points[a]!, v = points[b]!;
    return (p[0] - u[0]) * (p[0] - v[0]) + (p[1] - u[1]) * (p[1] - v[1]) < -1e-14;
};

function circumcenter(a: MeshPoint, b: MeshPoint, c: MeshPoint): { center: MeshPoint; radius: number; ratio: number; longest: number } {
    const bx = b[0] - a[0], by = b[1] - a[1], cx = c[0] - a[0], cy = c[1] - a[1];
    const d = 2 * (bx * cy - by * cx), b2 = bx * bx + by * by, c2 = cx * cx + cy * cy;
    const ux = (cy * b2 - by * c2) / d, uy = (bx * c2 - cx * b2) / d;
    const lengths = [Math.sqrt(b2), Math.sqrt(c2), Math.hypot(b[0] - c[0], b[1] - c[1])];
    const shortest = Math.min(...lengths);
    const radius = Math.hypot(ux, uy);
    return { center: [a[0] + ux, a[1] + uy], radius, ratio: radius / shortest, longest: Math.max(...lengths) };
}

/**
 * Delaunay refinement of one polygon without holes: elements follow the local size of the section by themselves, so
 * a 13 cm wall 5 m long is resolved across its thickness without paying that size along its length.
 * Stopped by its limits it still returns a valid mesh; the solver's convergence check judges the result.
 */
function refinedPolygonMesh(contour: readonly SectionPoint[]): TriangleMesh {
    const ring = essentialRing(contour.map(({ x, y }): MeshPoint => [x, y]));
    const points: MeshPoint[] = [...ring];
    let segments: (readonly [number, number])[] = ring.map((_, i) => [i, (i + 1) % ring.length]);
    let triangles: MeshTriangle[] = [];
    for (let pass = 0; pass < MAX_PASSES; pass++) {
        triangles = (cdt2d(points as [number, number][], segments as [number, number][], { exterior: false }) as MeshTriangle[]).filter((triangle) => !isSliver(points, triangle));
        if (points.length >= MAX_POINTS) break;
        const split = new Set<number>();
        const opposite = new Map<string, number[]>();
        const edgeKey = (a: number, b: number) => a < b ? `${a},${b}` : `${b},${a}`;
        for (const [a, b, c] of triangles) for (const [u, v, w] of [[a, b, c], [b, c, a], [c, a, b]] as const) {
            const key = edgeKey(u, v);
            opposite.set(key, [...(opposite.get(key) ?? []), w]);
        }
        segments.forEach((segment, index) => {
            if (opposite.get(edgeKey(segment[0], segment[1]))?.some((v) => encroaches(points, segment, points[v]!))) split.add(index);
        });
        const added: { point: MeshPoint; clearance: number }[] = [];
        // Largest first and well apart: inserting every centre of a symmetric fan at once only breeds a finer fan.
        const bad = split.size ? [] : triangles.map(([a, b, c]) => circumcenter(points[a]!, points[b]!, points[c]!))
            .filter(({ ratio, longest }) => Number.isFinite(ratio) && (ratio > QUALITY || longest > MAX_EDGE))
            .sort((first, second) => second.radius - first.radius);
        for (const { center, radius } of bad) {
            const blocked = segments.findIndex((segment) => encroaches(points, segment, center));
            if (blocked >= 0) { split.add(blocked); continue; }
            const clearance = radius / 2;
            if (inside(ring, center) && added.every(({ point, clearance: other }) => Math.hypot(point[0] - center[0], point[1] - center[1]) > Math.max(clearance, other)))
                added.push({ point: center, clearance });
        }
        if (!split.size && !added.length) break;
        points.push(...added.map(({ point }) => point));
        segments = segments.flatMap((segment, index) => {
            if (!split.has(index)) return [segment];
            const [a, b] = segment, u = points[a]!, v = points[b]!, middle = points.push([(u[0] + v[0]) / 2, (u[1] + v[1]) / 2]) - 1;
            return [[a, middle] as const, [middle, b] as const];
        });
    }
    return { points, triangles };
}

/** The mesh of a section, in the coordinates of the section: what its limits mean does not depend on its size. */
export function sectionMesh(contour: readonly SectionPoint[]): TriangleMesh {
    const xs = contour.map((p) => p.x), ys = contour.map((p) => p.y);
    const x0 = Math.min(...xs), y0 = Math.min(...ys), span = Math.max(Math.max(...xs) - x0, Math.max(...ys) - y0);
    if (!(span > 0)) throw new Error('Degenerate section outline');
    const { points, triangles } = refinedPolygonMesh(contour.map((p) => ({ x: (p.x - x0) / span, y: (p.y - y0) / span })));
    return { triangles, points: points.map(([x, y]): MeshPoint => [x * span + x0, y * span + y0]) };
}

/** Each triangle split in four: every solution on the coarser mesh is representable on the finer one. */
export function subdividedMesh({ points, triangles }: TriangleMesh): TriangleMesh {
    const next: MeshPoint[] = [...points], middles = new Map<string, number>();
    const middle = (a: number, b: number): number => {
        const key = a < b ? `${a},${b}` : `${b},${a}`;
        let index = middles.get(key);
        if (index === undefined) {
            const u = points[a]!, v = points[b]!;
            index = next.push([(u[0] + v[0]) / 2, (u[1] + v[1]) / 2]) - 1;
            middles.set(key, index);
        }
        return index;
    };
    return { points: next, triangles: triangles.flatMap(([a, b, c]): MeshTriangle[] => {
        const ab = middle(a, b), bc = middle(b, c), ca = middle(c, a);
        return [[a, ab, ca], [ab, b, bc], [ca, bc, c], [ab, bc, ca]];
    }) };
}

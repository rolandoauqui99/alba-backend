import { isLintelShare } from './LintelShares.js';
import type { Ring } from '../../PolygonOps.js';
import type { BoundaryLineGroup, Point2D, WallTributaryArea } from './types.js';

const CONTACT = 1e-6;

interface Segment { p1: Point2D; p2: Point2D }

/** A wall may only carry an area that reaches what it bears on along an edge, directly or
 * through another of its areas: its face, or a lintel half it was given, which it carries
 * across a column. An area touching them only at a vertex goes to the neighbouring area
 * sharing its longest edge. Walls with nothing on this panel keep their areas. */
export function reassignOrphans(all: WallTributaryArea[], groups: BoundaryLineGroup[]): WallTributaryArea[] {
    // A lintel's share is no area to hand on: it stays with its wall.
    const cells = all.filter((cell) => !isLintelShare(cell)), shares = all.filter(isLintelShare);
    const faces = new Map<string, Segment[]>();
    for (const span of groups.flatMap((group) => group.spans)) {
        faces.set(span.ownerId, [...(faces.get(span.ownerId) ?? []), span]);
    }
    const result = cells.map((cell) => ({ ...cell }));
    const anchored = result.map((cell) => !faces.has(cell.wallId)
        || faces.get(cell.wallId)!.some((face) => sharedLength(edges(cell.polygon), [face]) > CONTACT));
    const shared = result.map((cell, i) => result.map((other, j) => i === j ? 0 : sharedLength(edges(cell.polygon), edges(other.polygon))));

    for (let changed = true; changed;) {
        changed = false;
        result.forEach((cell, i) => {
            if (anchored[i]) return;
            const sameWall = result.findIndex((other, j) => anchored[j] && other.wallId === cell.wallId && shared[i][j] > CONTACT);
            if (sameWall >= 0) { anchored[i] = changed = true; return; }
            let best = -1;
            result.forEach((_, j) => { if (anchored[j] && shared[i][j] > CONTACT && (best < 0 || shared[i][j] > shared[i][best])) best = j; });
            if (best >= 0) { cell.wallId = result[best].wallId; anchored[i] = changed = true; }
        });
    }
    return [...result, ...shares];
}

function edges(ring: Ring): Segment[] {
    return ring.map((p1, index) => ({ p1, p2: ring[(index + 1) % ring.length] }));
}

/** Total length of collinear overlap between two sets of segments. */
function sharedLength(first: Segment[], second: Segment[]): number {
    let total = 0;
    for (const a of first) {
        const dx = a.p2.x - a.p1.x, dy = a.p2.y - a.p1.y, length = Math.hypot(dx, dy);
        if (length <= CONTACT) continue;
        const ux = dx / length, uy = dy / length;
        const along = (p: Point2D) => (p.x - a.p1.x) * ux + (p.y - a.p1.y) * uy;
        const off = (p: Point2D) => Math.abs((p.x - a.p1.x) * uy - (p.y - a.p1.y) * ux);
        for (const b of second) {
            if (off(b.p1) > CONTACT || off(b.p2) > CONTACT) continue;
            const low = Math.max(0, Math.min(along(b.p1), along(b.p2)));
            const high = Math.min(length, Math.max(along(b.p1), along(b.p2)));
            if (high > low) total += high - low;
        }
    }
    return total;
}

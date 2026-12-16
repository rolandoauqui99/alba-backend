import type { Ring } from '../../PolygonOps.js';
import { clipToHalfPlane } from './HalfPlaneClipper.js';
import { resolvedRingArea } from '../../geometryMath.js';
import type { OwnedBoundarySpan, WallTributaryArea } from './types.js';

/**
 * A span's tributary cells as its wall owns them, and besides them, for each lintel half the span holds, the share of
 * them that lies in front of it: the part between the lines square to the span through the ends of the half. The
 * wall's cells are left as they are; a share is no more area, only what of the wall's a lintel carries to it.
 */
export function lintelShares(polygons: readonly Ring[], span: OwnedBoundarySpan, tx: number, ty: number): WallTributaryArea[] {
    const own = polygons.map((polygon): WallTributaryArea => ({ wallId: span.ownerId, polygon }));
    const shares = (span.lintels ?? []).flatMap((stretch) => {
        const ends = [tx * stretch.p1.x + ty * stretch.p1.y, tx * stretch.p2.x + ty * stretch.p2.y];
        const from = Math.min(...ends), to = Math.max(...ends);
        return polygons.flatMap((polygon) => clipToHalfPlane(polygon, tx, ty, from).flatMap((ring) => clipToHalfPlane(ring, -tx, -ty, -to)))
            .filter((ring) => resolvedRingArea(ring) > 0)
            .map((ring): WallTributaryArea => ({ wallId: span.ownerId, polygon: ring, lintelId: stretch.lintelId }));
    });
    return [...own, ...shares];
}

/** Not area of its own: the share of its wall's area that a lintel carries. */
export const isLintelShare = (cell: WallTributaryArea) => cell.lintelId !== undefined;


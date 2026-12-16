import { PolygonOps, type Ring } from '../PolygonOps.js';
import { resolvedRingArea } from '../geometryMath.js';
import type { WallTributaryArea } from './partitioning/types.js';
import type { TributaryCell } from './types.js';

/** The cells of a slab, one area per wall, each with the shares of it its lintels carry. */
export function cellsWithLintelShares(shares: readonly WallTributaryArea[], merged: readonly WallTributaryArea[]): (WallTributaryArea & { lintelShares?: NonNullable<TributaryCell['lintelShares']> })[] {
    return merged.map((cell) => {
        const same = merged.filter((other) => other.wallId === cell.wallId);
        // A wall of several cells: each share goes with the one it lies in.
        const own = shares.filter((share) => share.wallId === cell.wallId && (same.length === 1
            || same.reduce((best, other) => overlap(other.polygon, share.polygon) > overlap(best.polygon, share.polygon) ? other : best) === cell));
        const { lintelId: _, ...plain } = cell;
        return own.length ? { ...plain, lintelShares: own.map((share) => ({ lintelHandle: share.lintelId!, polygon: share.polygon, area: resolvedRingArea(share.polygon) })) } : plain;
    });
}

const overlap = (a: Ring, b: Ring) => PolygonOps.intersection(a, b).reduce((sum, ring) => sum + resolvedRingArea(ring), 0);

/** A cell in pieces: what lies in front of each lintel half, with its lintel, and the rest, its wall's own. */
export function cellPieces(cell: Pick<TributaryCell, 'polygon' | 'area' | 'lintelShares'>): { polygon: Ring; area: number; lintelHandle?: string }[] {
    const shares = cell.lintelShares ?? [];
    if (!shares.length) return [{ polygon: cell.polygon, area: cell.area }];
    const rest = PolygonOps.difference(cell.polygon, shares.map((share) => share.polygon)).map((polygon) => ({ polygon, area: resolvedRingArea(polygon) })).filter((piece) => piece.area > 0);
    return [...shares.map((share) => ({ polygon: share.polygon, area: share.area, lintelHandle: share.lintelHandle })), ...rest];
}

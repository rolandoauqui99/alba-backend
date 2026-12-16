import type { Ring } from './PolygonOps.js';
import { supportBoundary, clipReferenceCells } from './tributary/partitioning/SupportBoundary.js';
import { BoundaryLineResolver } from './tributary/partitioning/BoundaryLineResolver.js';
import { mergeCellsByWall } from './tributary/partitioning/CellMerger.js';
import { ConcavePartitioner } from './tributary/partitioning/ConcavePartitioner.js';
import { EnvelopePartitioner } from './tributary/partitioning/EnvelopePartitioner.js';
import { clipToHalfPlane } from './tributary/partitioning/HalfPlaneClipper.js';
import { reassignOrphans } from './tributary/partitioning/OrphanCells.js';
import { edgesOn, splitAtReentrantCorners } from './tributary/partitioning/ReentrantDecomposition.js';
import type { BoundaryLineGroup, PanoWallEdge, Point2D, WallTributaryArea } from './tributary/partitioning/types.js';

export type { PanoWallEdge, WallTributaryArea } from './tributary/partitioning/types.js';

/** Owner id of a cut placeholder; never a CAD handle. */
const CUT = '\u0000cut';

/** Public facade for envelope-based slab tributary partitioning. */
export class TributaryPartitioner {
    static partitionBidireccional(panoPolygon: Ring, walls: PanoWallEdge[]): WallTributaryArea[] {
        const reference = supportBoundary(panoPolygon, walls);
        if (reference) return mergeCellsByWall(clipReferenceCells(
            this.partitionBidireccional(reference.polygon, reference.walls), panoPolygon));
        if (ConcavePartitioner.isConcave(panoPolygon)) {
            // Re-entrant corners are cut along the prolonged vertical wall; each part keeps its 45-degree envelope.
            const { parts, cuts } = splitAtReentrantCorners(panoPolygon);
            const cells = parts.flatMap((part) => {
                const supports = edgesOn(part, walls);
                if (supports.length === 0) return nearestWallCell(part, walls);
                if (ConcavePartitioner.isConcave(part)) {
                    return new ConcavePartitioner(part, BoundaryLineResolver.resolve(supports, part)).bidirectional();
                }
                // The cut competes as a placeholder support: a wall in line with it keeps only the area
                // facing its own face, and the area facing the cut goes to the part's other walls.
                const cut = edgesOn(part, cuts.map((segment) => ({ id: CUT, placeholder: true, ...segment })));
                const groups = BoundaryLineResolver.resolve([...supports, ...cut], centroidOf(part));
                const others = groups.filter((group) => group.spans.every((span) => span.ownerId !== CUT));
                return EnvelopePartitioner.partition(part, groups).flatMap((cell) => cell.wallId !== CUT ? [cell]
                    : others.length > 0 ? EnvelopePartitioner.partition(cell.polygon, others) : nearestWallCell(cell.polygon, walls));
            });
            return mergeCellsByWall(reassignOrphans(cells, BoundaryLineResolver.resolve(walls, panoPolygon)));
        }
        const groups = BoundaryLineResolver.resolve(walls, centroidOf(panoPolygon));
        return mergeCellsByWall(EnvelopePartitioner.partition(panoPolygon, groups));
    }

    static partitionUnidireccional(
        panoPolygon: Ring,
        walls: PanoWallEdge[],
        spanDirection: 'x' | 'y',
        losaThickness: number,
    ): WallTributaryArea[] {
        if (!Number.isFinite(losaThickness) || losaThickness <= 0) {
            throw new RangeError('losaThickness must be a finite positive number.');
        }

        const reference = supportBoundary(panoPolygon, walls);
        if (reference) return mergeCellsByWall(clipReferenceCells(
            this.partitionUnidireccional(reference.polygon, reference.walls, spanDirection, losaThickness), panoPolygon));
        const stripWidth = Math.max(4 * losaThickness, 0.8);
        if (ConcavePartitioner.isConcave(panoPolygon)) {
            const groups = BoundaryLineResolver.resolve(walls, panoPolygon);
            const parallel = new Set(groups.filter((group) => groupAxis(group) === spanDirection));
            const cells = new ConcavePartitioner(panoPolygon, groups).unidirectional(parallel, stripWidth, spanDirection);
            return mergeCellsByWall(reassignOrphans(cells, groups));
        }
        const groups = BoundaryLineResolver.resolve(walls, centroidOf(panoPolygon));
        const parallel = groups.filter((group) => groupAxis(group) === spanDirection);
        const perpendicular = groups.filter((group) => groupAxis(group) !== spanDirection);
        const cells: WallTributaryArea[] = [];

        for (const group of groups) {
            const nearest = EnvelopePartitioner.nearestCell(panoPolygon, group, groups);
            if (!parallel.includes(group)) {
                cells.push(...EnvelopePartitioner.subdivide(nearest, group));
                continue;
            }

            const { a, b, c } = group.line;
            const strip = nearest.flatMap((ring) => clipToHalfPlane(ring, -a, -b, -(c + stripWidth)));
            cells.push(...EnvelopePartitioner.subdivide(strip, group));

            const overflow = nearest.flatMap((ring) => clipToHalfPlane(ring, a, b, c + stripWidth));
            for (const remnant of overflow) {
                cells.push(...(
                    perpendicular.length > 0
                        ? EnvelopePartitioner.partition(remnant, perpendicular)
                        : EnvelopePartitioner.subdivide([remnant], group)
                ));
            }
        }

        return mergeCellsByWall(cells);
    }
}

/** A part bounded only by cuts and free edges goes whole to the nearest wall. */
function nearestWallCell(part: Ring, walls: PanoWallEdge[]): WallTributaryArea[] {
    const center = centroidOf(part);
    const distance = (edge: PanoWallEdge) => {
        const dx = edge.p2.x - edge.p1.x, dy = edge.p2.y - edge.p1.y, lengthSquared = dx * dx + dy * dy;
        const t = lengthSquared === 0 ? 0 : Math.max(0, Math.min(1, ((center.x - edge.p1.x) * dx + (center.y - edge.p1.y) * dy) / lengthSquared));
        return Math.hypot(center.x - edge.p1.x - t * dx, center.y - edge.p1.y - t * dy);
    };
    const structural = walls.filter((wall) => !wall.isDintel);
    const nearest = structural.reduce<PanoWallEdge | undefined>((best, wall) => !best || distance(wall) < distance(best) ? wall : best, undefined);
    return nearest ? [{ wallId: nearest.id, polygon: part }] : [];
}

function centroidOf(ring: Ring): Point2D {
    const total = ring.reduce(
        (sum, point) => ({ x: sum.x + point.x, y: sum.y + point.y }),
        { x: 0, y: 0 },
    );
    return { x: total.x / ring.length, y: total.y / ring.length };
}

function groupAxis(group: BoundaryLineGroup): 'x' | 'y' {
    const span = group.spans[0];
    return Math.abs(span.p2.x - span.p1.x) >= Math.abs(span.p2.y - span.p1.y) ? 'x' : 'y';
}

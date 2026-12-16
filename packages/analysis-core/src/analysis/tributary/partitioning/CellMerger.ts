import ClipperLib from 'clipper-lib';
import type { Ring } from '../../PolygonOps.js';
import type { WallTributaryArea } from './types.js';

/** Dissolve partition seams with integer topology, without moving vertices by
 * millimetres or inventing boundaries by tracing unoriented edges. A lintel's shares merge apart, by their lintel. */
export function mergeCellsByWall(cells: WallTributaryArea[]): WallTributaryArea[] {
    const grouped = new Map<string, { wallId: string; lintelId?: string; polygons: Ring[] }>();
    for (const cell of cells) {
        const key = `${cell.wallId}|${cell.lintelId ?? ''}`;
        const group = grouped.get(key) ?? { wallId: cell.wallId, ...(cell.lintelId ? { lintelId: cell.lintelId } : {}), polygons: [] };
        group.polygons.push(cell.polygon);
        grouped.set(key, group);
    }
    return [...grouped.values()].flatMap(({ wallId, lintelId, polygons }) => {
        const tagged = (polygon: Ring): WallTributaryArea => ({ wallId, polygon, ...(lintelId ? { lintelId } : {}) });
        if (polygons.length === 1) return [tagged(polygons[0])];
        // Local coordinates retain precision even when the CAD plan is far from 0,0.
        const origin = polygons[0][0], scale = 1e8;
        const paths = nodeSharedEdges(polygons).map(ring => {
            const path = ring.map(p => ({ X: Math.round((p.x - origin.x) * scale), Y: Math.round((p.y - origin.y) * scale) }));
            if (!ClipperLib.Clipper.Orientation(path)) path.reverse();
            return path;
        });
        const clipper = new ClipperLib.Clipper();
        clipper.StrictlySimple = true;
        clipper.AddPaths(paths, ClipperLib.PolyType.ptSubject, true);
        const tree = new ClipperLib.PolyTree();
        if (!clipper.Execute(ClipperLib.ClipType.ctUnion, tree, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero)) {
            throw new Error(`No se pudieron unir las areas tributarias del apoyo ${wallId}.`);
        }
        // A cell's public representation has one contour. Keep the original
        // partition pieces if their union has a hole instead of filling it.
        const children = tree.Childs();
        const merged = children.some(node => node.ChildCount() > 0) ? polygons
            : children.map(node => node.Contour().map(p => ({ x: origin.x + p.X / scale, y: origin.y + p.Y / scale })));
        return merged.map(tagged);
    });
}

/** Split shared edges at every incident vertex before integer rounding. Otherwise
 * a rounded T junction can open a one-unit gap along an oblique shared edge. */
function nodeSharedEdges(polygons: Ring[]): Ring[] {
    const vertices = polygons.flat();
    const tolerance = 1e-9;
    return polygons.map(ring => ring.flatMap((start, index) => {
        const end = ring[(index + 1) % ring.length];
        const dx = end.x - start.x, dy = end.y - start.y;
        const length = Math.hypot(dx, dy);
        if (length <= tolerance) return [];
        const incident = vertices.flatMap(point => {
            const along = ((point.x - start.x) * dx + (point.y - start.y) * dy) / length;
            const distance = Math.abs((point.x - start.x) * dy - (point.y - start.y) * dx) / length;
            return along > tolerance && along < length - tolerance && distance <= tolerance
                ? [{ point, along }] : [];
        }).sort((a, b) => a.along - b.along);
        return [start, ...incident.filter((entry, i) => i === 0 || entry.along - incident[i - 1].along > tolerance)
            .map(entry => entry.point)];
    }));
}

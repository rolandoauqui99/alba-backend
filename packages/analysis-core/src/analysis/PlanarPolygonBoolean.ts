import ClipperLib from 'clipper-lib';
import type { MultiPolygon, Pair } from 'polygon-clipping';

/** Integer topology for physical plan surfaces, including holes and disconnected islands. */
export class PlanarPolygonBoolean {
    private readonly scale = 1e8;

    union(...regions: MultiPolygon[]): MultiPolygon {
        return this.execute(regions.flat(), [], ClipperLib.ClipType.ctUnion);
    }

    intersection(subject: MultiPolygon, clip: MultiPolygon): MultiPolygon {
        return this.execute(subject, clip, ClipperLib.ClipType.ctIntersection);
    }

    difference(subject: MultiPolygon, clip: MultiPolygon): MultiPolygon {
        return this.execute(subject, clip, ClipperLib.ClipType.ctDifference);
    }

    /**
     * Morphological closing: the region grown by half the width and shrunk back, so that gaps and slits narrower
     * than the width are filled and the rest keeps its shape, square corners square.
     */
    closing(region: MultiPolygon, width: number): MultiPolygon {
        if (!(width >= 0) || !Number.isFinite(width)) throw new RangeError('El ancho del cierre debe ser finito y no negativo.');
        const origin = region[0]?.[0]?.[0];
        if (!origin) return [];
        const offset = (paths: ClipperLib.Paths) => {
            // A right angle needs a miter of √2; 2 keeps every corner of a plan sharp.
            const engine = new ClipperLib.ClipperOffset(2);
            engine.AddPaths(paths, ClipperLib.JoinType.jtMiter, ClipperLib.EndType.etClosedPolygon);
            return engine;
        };
        const half = width / 2 * this.scale, grown: ClipperLib.Paths = [], tree = new ClipperLib.PolyTree();
        offset(this.paths(region, origin)).Execute(grown, half);
        offset(grown).Execute(tree, -half);
        return this.regions(tree, origin);
    }

    private execute(subject: MultiPolygon, clip: MultiPolygon, operation: ClipperLib.ClipType): MultiPolygon {
        const origin = subject[0]?.[0]?.[0];
        if (!origin) return [];
        const subjects = this.paths(subject, origin);
        if (!subjects.length) return [];
        const engine = new ClipperLib.Clipper();
        engine.StrictlySimple = true;
        engine.AddPaths(subjects, ClipperLib.PolyType.ptSubject, true);
        const clips = this.paths(clip, origin);
        if (clips.length) engine.AddPaths(clips, ClipperLib.PolyType.ptClip, true);
        const tree = new ClipperLib.PolyTree();
        if (!engine.Execute(operation, tree, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero)) {
            throw new Error('No se pudo completar el recorte de las superficies del metrado.');
        }
        return this.regions(tree, origin);
    }

    private paths(regions: MultiPolygon, origin: Pair): ClipperLib.Paths {
        return regions.flatMap(polygon => polygon.flatMap((ring, index) => {
            const path = ring.map(([x, y]) => {
                const X = Math.round((x - origin[0]) * this.scale), Y = Math.round((y - origin[1]) * this.scale);
                if (![X, Y].every(n => Number.isSafeInteger(n) && Math.abs(n) < 2 ** 52)) {
                    throw new Error('La superficie contiene coordenadas no finitas o excede la precision del recorte.');
                }
                return { X, Y };
            });
            if (path.length < 3) throw new Error('Una superficie requiere al menos tres vertices.');
            if (ClipperLib.Clipper.Area(path) === 0) return [];
            // Exterior and hole contours must have opposite winding.
            if (ClipperLib.Clipper.Orientation(path) !== (index === 0)) path.reverse();
            return [path];
        }));
    }

    private regions(tree: ClipperLib.PolyTree, origin: Pair): MultiPolygon {
        const contour = (node: ClipperLib.PolyNode): Pair[] => node.Contour().map(p => [origin[0] + p.X / this.scale, origin[1] + p.Y / this.scale]);
        const result: MultiPolygon = [];
        const visit = (node: ClipperLib.PolyNode) => {
            if (!node.IsHole()) result.push([contour(node), ...node.Childs().filter(child => child.IsHole()).map(contour)]);
            // Islands inside holes become their own polygons.
            node.Childs().forEach(visit);
        };
        tree.Childs().forEach(visit);
        return result;
    }
}

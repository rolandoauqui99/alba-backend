import { Polygon } from '@rolandoauqui99/geometry-ts';
import { PolygonOps, type Ring } from '../PolygonOps.js';
import { toRing, localAxis, minWidth } from '../geometryMath.js';
import { resolveEndWalls, lintelFaces } from './WallEndContacts.js';
import type { FloorMassGeometryLoadResult } from './FloorMassGeometrySource.js';
import type { TributaryAnalysisResult, TributaryCell } from '../tributary/types.js';
import { cellPieces } from '../tributary/lintelPieces.js';
import type { OwnedLintelPlan, OwnedSillPlan, TaggedFloorGeometry } from './types.js';

/** One physical partition, shared by permanent loads, live loads, area items, drawings and reports. */
export function wallOwnedFloorGeometry(loaded: FloorMassGeometryLoadResult, tributary: TributaryAnalysisResult, tolerance: number) {
    const walls = loaded.geometry.walls;
    const byHandle = new Map(walls.map(wall => [wall.geometry.handle, wall]));
    // A beam owns the slab cells it bounds, as a wall does; frames carry their own weight.
    const beams = new Map((loaded.geometry.frames ?? []).filter(frame => frame.category === 'beam').map(beam => [beam.geometry.handle, beam]));
    const candidates = walls.map(wall => ({ id: wall.geometry.handle, reference: wall.geometry,
        sectionPolygon: toRing(wall.geometry), direction: wall.category === 'wall-x' ? 'x' as const : 'y' as const }));
    const plans = new Map<string, OwnedLintelPlan[]>();
    const sillPlans = new Map<string, OwnedSillPlan[]>();
    const owners = new Map<string, { axis: 'x' | 'y'; middle: number; start: TaggedFloorGeometry; end: TaggedFloorGeometry }>();
    const lintels: TaggedFloorGeometry[] = [];
    const part = (source: TaggedFloorGeometry, ring: Ring, owner: TaggedFloorGeometry, suffix: string, lintel?: string): TaggedFloorGeometry => {
        const axis = localAxis(toRing(source.geometry));
        const positions = ring.map(point => point[axis]);
        return {
        ...source, sourceHandle: source.sourceHandle ?? source.geometry.handle, owner: { handle: owner.geometry.handle, tag: owner.tag }, ...(lintel ? { lintel } : {}),
        planLength: Math.max(...positions) - Math.min(...positions),
        geometry: { ...source.geometry, handle: `${source.geometry.handle}:${suffix}`, closed: true,
            points: ring.map(p => ({ ...p, z: 0 })), area: new Polygon(ring).A() },
        };
    };
    const half = (ring: Ring, axis: 'x' | 'y', middle: number, start: boolean) => {
        const values = ring.map(p => p[axis]);
        const low = Math.min(...values), high = Math.max(...values);
        if (start ? high <= middle : low >= middle) return [ring];
        if (start ? low >= middle : high <= middle) return [];
        const other = axis === 'x' ? 'y' : 'x';
        const minOther = Math.min(...ring.map(p => p[other])) - 1, maxOther = Math.max(...ring.map(p => p[other])) + 1;
        const from = start ? low - 1 : middle, to = start ? middle : high + 1;
        const band = axis === 'x'
            ? [{ x: from, y: minOther }, { x: to, y: minOther }, { x: to, y: maxOther }, { x: from, y: maxOther }]
            : [{ x: minOther, y: from }, { x: maxOther, y: from }, { x: maxOther, y: to }, { x: minOther, y: to }];
        return PolygonOps.intersection(ring, band)
            .filter(r => new Polygon(r).A() > 1e-12);
    };
    for (const lintel of loaded.geometry.lintels) {
        const ring = toRing(lintel.geometry), axis = localAxis(ring);
        const faces = lintelFaces(lintel.geometry, axis);
        const pair = resolveEndWalls(faces.startFace, faces.endFace, candidates, axis, minWidth(ring), tolerance);
        if (!pair) throw new Error(`El dintel ${lintel.tag ?? lintel.geometry.handle} debe contactar con un muro en cada extremo para asignar su peso.`);
        const start = byHandle.get(pair[0].id)!, end = byHandle.get(pair[1].id)!;
        const middle = (faces.startFace[axis] + faces.endFace[axis]) / 2;
        owners.set(lintel.geometry.handle, { axis, middle, start, end });
        const own = lintel.sourceHandle ?? lintel.geometry.handle;
        for (const [isStart, owner] of [[true, start], [false, end]] as const) for (const [i, r] of half(ring, axis, middle, isStart).entries()) {
            lintels.push(part(lintel, r, owner, `half-${isStart}-${i}`, lintel.role === 'sill' ? undefined : own));
            const at = owner.geometry.handle;
            if (lintel.role === 'sill') sillPlans.set(at, [...(sillPlans.get(at) ?? []), { ring: r, sill: own }]);
            else plans.set(at, [...(plans.get(at) ?? []), { ring: r, lintel: own }]);
        }
    }
    const ownedTributary: TributaryAnalysisResult = { ...tributary, slabs: tributary.slabs.map(slab => ({ ...slab,
        cells: slab.cells.flatMap(cell => {
            const directWall = byHandle.get(cell.supportHandle) ?? beams.get(cell.supportHandle);
            if (directWall) return [{ ...cell, supportTag: directWall.tag }];
            const ownership = owners.get(cell.supportHandle);
            if (!ownership) throw new Error(`No se encontro el muro propietario del area tributaria ${cell.supportHandle}.`);
            const cells: TributaryCell[] = [];
            for (const [isStart, owner] of [[true, ownership.start], [false, ownership.end]] as const) {
                for (const ring of half(cell.polygon, ownership.axis, ownership.middle, isStart)) cells.push({ ...cell,
                    supportHandle: owner.geometry.handle, supportTag: owner.tag,
                    supportKind: owner.category === 'wall-x' ? 'wall-x' : 'wall-y', polygon: ring, area: new Polygon(ring).A(),
                    // Borne by the lintel itself: all of it is the lintel's, handed to the wall at that end.
                    lintelShares: [{ lintelHandle: cell.supportHandle, polygon: ring, area: new Polygon(ring).A() }] });
            }
            if (Math.abs(cells.reduce((s, c) => s + c.area, 0) - cell.area) > Math.max(1e-8, cell.area * 1e-6)) throw new Error('La particion tributaria del dintel no conserva el area.');
            return cells;
        }),
    })) };
    const slabs = ownedTributary.slabs.flatMap(slab => slab.cells.flatMap((cell, i) => {
        const source = loaded.geometry.slabs.find(item => item.geometry.handle === slab.slabHandle);
        if (!source) throw new Error(`No existe la losa fisica ${slab.slabHandle}.`);
        return cellPieces(cell).map((piece, n) => part(source, piece.polygon, byHandle.get(cell.supportHandle) ?? beams.get(cell.supportHandle)!, `cell-${i}${n ? `-${n}` : ''}`, piece.lintelHandle));
    }));
    return { loaded: { ...loaded, geometry: { ...loaded.geometry, walls, lintels, slabs, ownedLintelPlans: plans, ownedSillPlans: sillPlans } }, tributary: ownedTributary };
}

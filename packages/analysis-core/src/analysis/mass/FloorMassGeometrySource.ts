import {slabPanelId} from '../tributary/SlabPanelAssignments.js';
import type { GeometryQuery, RawGeometry } from '../../contracts/GeometrySource.js';
import { ImplicitSlabDetector } from '../tributary/ImplicitSlabDetector.js';
import { TributaryGeometrySource, type TributaryGeometrySet } from '../tributary/TributaryGeometrySource.js';
import type {
    FloorMassGeometry,
    FloorMassSourceSelectors,
    TaggedFloorGeometry,
} from './types.js';

export interface FloorMassGeometryLoadResult {
    geometry: FloorMassGeometry;
    sourceGeometry: TributaryGeometrySet;
    warnings: string[];
}

/** Loads tagged plan geometry and infers slab panels when they are not drawn. */
export class FloorMassGeometrySource {
    static async load(
        query: GeometryQuery,
        selectors: FloorMassSourceSelectors,
        closureTolerance = 0.05,
    ): Promise<FloorMassGeometryLoadResult> {
        const sourceGeometry = await TributaryGeometrySource.load(query, selectors);
        const walls = sourceGeometry.supports
            .filter((support) => support.kind === 'wall-x' || support.kind === 'wall-y')
            .map((support) => support.geometry);
        const beams = sourceGeometry.supports.filter((support) => support.kind === 'beam').map((support) => support.geometry);
        const [frameColumns, braces] = await Promise.all([selectors.frameColumns?.resolve(query) ?? [], selectors.braces?.resolve(query) ?? []]);
        const lintels = sourceGeometry.supports
            .filter((support) => support.kind === 'lintel')
            .map((support) => support.geometry);
        const detection = sourceGeometry.slabs.length === 0 && !sourceGeometry.explicitSlabs
            ? ImplicitSlabDetector.detect(sourceGeometry.supports, closureTolerance)
            : undefined;
        const slabs = sourceGeometry.slabs.length > 0
            ? sourceGeometry.slabs
            : detection?.slabs.map((slab) => slab.geometry) ?? [];
        const tags = await loadTags(query, [...walls, ...lintels, ...sourceGeometry.slabs, ...beams, ...frameColumns, ...braces]);
        const frames = [...tagged(frameColumns, tags).map((item) => ({ ...item, category: 'frame-column' as const })),
            ...tagged(beams, tags).map((item) => ({ ...item, category: 'beam' as const })), ...tagged(braces, tags).map((item) => ({ ...item, category: 'brace' as const }))];

        return {
            sourceGeometry,
            geometry: {
                walls: tagged(walls, tags).map(wall => ({ ...wall, category: sourceGeometry.supports.find(s => s.geometry.handle === wall.geometry.handle)!.kind })),
                lintels: tagged(lintels, tags).map(lintel => ({ ...lintel, category: 'lintel' as const,
                    ...(sourceGeometry.supports.find(s => s.geometry.handle === lintel.geometry.handle)?.role === 'sill' ? { role: 'sill' as const } : {}) })),
                slabs: tagged(slabs, tags).map(slab=>slab.geometry.closed&&slab.geometry.points.length>=3?{...slab,panelId:slabPanelId(slab.geometry.points)}:slab),
                ...(frames.length ? { frames } : {}),
            },
            warnings: detection?.warnings ?? [],
        };
    }
}

async function loadTags(
    query: GeometryQuery,
    geometries: RawGeometry[],
): Promise<Record<string, string | null>> {
    const handles = [...new Set(geometries.map((geometry) => geometry.handle))];
    if (handles.length === 0) return {};
    try {
        return await query.getTagsByHandles(handles);
    } catch {
        return {};
    }
}

function tagged(
    geometries: RawGeometry[],
    tags: Record<string, string | null>,
): TaggedFloorGeometry[] {
    return geometries.map((geometry) => ({ geometry, tag: tags[geometry.handle] ?? null }));
}

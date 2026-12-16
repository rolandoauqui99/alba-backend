import type { GeometryQuery, RawGeometry } from '../../contracts/GeometrySource.js';
import type { GeometrySelector } from '../../contracts/GeometrySource.js';
import type { TributarySourceSelectors, TributarySupport, TributarySupportKind } from './types.js';

export interface TributaryGeometrySet {
    slabs: RawGeometry[];
    explicitSlabs?:boolean;
    supports: TributarySupport[];
}

/** Loads geometry through the existing layer/tag selector abstraction. */
export class TributaryGeometrySource {
    static async load(
        query: GeometryQuery,
        selectors: TributarySourceSelectors,
    ): Promise<TributaryGeometrySet> {
        const [slabs, wallsX, wallsY, lintels, sills, beams] = await Promise.all([
            resolveOptional(selectors.slabs, query),
            resolveOptional(selectors.wallsX, query),
            resolveOptional(selectors.wallsY, query),
            resolveOptional(selectors.lintels, query),
            resolveOptional(selectors.sills, query),
            resolveOptional(selectors.beams, query),
        ]);

        return {
            slabs: uniqueByHandle(slabs),
            ...(selectors.slabs?{explicitSlabs:true}:{}),
            supports: mergeSupports([
                ['wall-x', wallsX],
                ['wall-y', wallsY],
                ['lintel', lintels],
                ['lintel', sills],
                ['beam', beams],
            ]).map(support => sills.some(sill => sill.handle === support.geometry.handle) ? { ...support, role: 'sill' } : support),
        };
    }
}

function resolveOptional(
    selector: GeometrySelector | undefined,
    query: GeometryQuery,
): Promise<RawGeometry[]> {
    return selector?.resolve(query) ?? Promise.resolve([]);
}

function mergeSupports(
    groups: Array<[TributarySupportKind, RawGeometry[]]>,
): TributarySupport[] {
    const supports = new Map<string, TributarySupport>();
    for (const [kind, geometries] of groups) {
        for (const geometry of geometries) {
            if (!supports.has(geometry.handle)) {
                supports.set(geometry.handle, { geometry, kind });
            }
        }
    }
    return [...supports.values()];
}

function uniqueByHandle(geometries: RawGeometry[]): RawGeometry[] {
    return [...new Map(geometries.map((geometry) => [geometry.handle, geometry])).values()];
}

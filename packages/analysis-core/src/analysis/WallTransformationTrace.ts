import type { RawGeometry } from '../contracts/GeometrySource.js';
import type { Ring } from './PolygonOps.js';

export interface EffectiveWallTrace {
    sourceHandle: string; side: string; thickness: number;
    availableLength: number; boundedLength: number; usedLength: number; polygon: Ring;
}
export interface TransformedColumnTrace {
    source: RawGeometry; position: string; adjacency: string; occupiedSide?: string;
    factor: number; placement: string; thickness: number; alongWallLength: number; polygon: Ring;
}
export interface WallTransformationTrace {
    transverseWalls: RawGeometry[];
    effectiveContributions: EffectiveWallTrace[];
    effectiveSection: Ring[];
    columns: TransformedColumnTrace[];
    finalSection: Ring[];
}

/** Optional observer: captures the actual geometry passed through fusion, never recalculates it. */
export class WallTransformationTraceRecorder {
    private readonly effectiveContributions: EffectiveWallTrace[] = [];
    constructor(private readonly transverseWalls: RawGeometry[]) {}
    recordEffectiveContribution(value: EffectiveWallTrace): void { this.effectiveContributions.push(structuredClone(value)); }
    finish(polygons: Ring[]): WallTransformationTrace {
        return structuredClone({ transverseWalls: this.transverseWalls, effectiveContributions: this.effectiveContributions,
            effectiveSection: polygons, columns: [], finalSection: polygons });
    }
}

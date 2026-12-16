import type {BuildingWeightResult} from './buildingTypes.js';
import type { GeometryQuery } from '../../contracts/GeometrySource.js';
import { FloorWeightService } from './FloorWeightService.js';
import { sillHeightFields } from './SillHeight.js';
import { BuildingWeightStrategyFactory } from './BuildingWeightStrategyFactory.js';
import type { FloorMassGeometryLoadResult } from './FloorMassGeometrySource.js';
import type { TributaryAnalysisResult } from '../tributary/types.js';
import type {
    BuildingCenterOfMassOptions,
    BuildingCenterOfMassResult,
    BuildingLevelMassResult,
} from './buildingTypes.js';

/** Weight contributions only; no building or floor mass-property calculation. */
export class BuildingWeightService {
    static async calculate(
        query: GeometryQuery,
        options: BuildingCenterOfMassOptions,
        prepared?: { loaded: FloorMassGeometryLoadResult; tributary: TributaryAnalysisResult },
    ): Promise<BuildingWeightResult> {
        validateBuilding(options);
        const levels: BuildingWeightResult['levels'] = [];

        for (let index = 0; index < options.levels.length; index++) {
            const level = options.levels[index];
            const strategy = BuildingWeightStrategyFactory.create(options, index);
            const slab = level.slab.type === 'bidirectional'
                ? { type: 'bidirectional' as const, thickness: options.slabThickness }
                : {
                    type: 'unidirectional' as const,
                    thickness: options.slabThickness,
                    selfWeightPerArea: level.slab.selfWeightPerArea,
                    spanDirection: level.slab.spanDirection,
                };
            let result;
            try {
                const floorOptions = {
                    areaWeights: (options.areaWeights ?? []).filter(item => item.enabled !== false && (!item.levels || item.levels.includes(level.id))),
                    wallCoatings: (options.wallCoatings ?? []).filter(item => item.enabled !== false && (!item.levels || item.levels.includes(level.id))),
                    stairs: (options.stairs ?? []).filter(item => !item.levels || item.levels.includes(level.id)),
                    // The ends at this floor of the stairs of the storey above; the first storey's at its base, on the ground.
                    stairsAbove: (options.stairs ?? []).filter(item => options.levels[index + 1] && (!item.levels || item.levels.includes(options.levels[index + 1]!.id))),
                    sources: level.sources,
                    strategy,
                    liveLoadPerArea: level.liveLoadPerArea,
                    lintelDepths: level.lintelDepths,
                    ...sillHeightFields(level),
                    plasterThickness: level.plasterThickness,
                    slab,
                    ...(level.bondBeamDepth===undefined?{}:{bondBeamDepth:level.bondBeamDepth}),
                    ...(level.slabAssignments?{slabAssignments:level.slabAssignments}:{}),
                    specificWeights: options.specificWeights,
                    ...(options.frameMembers ? { frameMembers: options.frameMembers } : {}),
                    ...(options.openings ? { openings: options.openings } : {}),
                    ...(options.wallsWithoutBondBeam ? { wallsWithoutBondBeam: options.wallsWithoutBondBeam } : {}),
                    ...(options.objectLevels ? { present: (key: string) => !options.objectLevels![key] || options.objectLevels![key]!.includes(level.id) } : {}),
                    ...(options.includePlaster !== undefined
                        ? { includePlaster: options.includePlaster }
                        : {}),
                    ...(options.includeBondBeams !== undefined
                        ? { includeBondBeams: options.includeBondBeams }
                        : {}),
                    ...(level.closureTolerance !== undefined
                        ? { closureTolerance: level.closureTolerance }
                        : {}),
                };
                result = prepared
                    ? FloorWeightService.calculatePrepared(prepared.loaded, prepared.tributary, floorOptions)
                    : await FloorWeightService.calculate(query, floorOptions);
            } catch (error) {
                const detail = error instanceof Error ? error.message : String(error);
                throw Object.assign(new Error(
                    `Unable to calculate building level "${level.id}": ${detail}`,
                ), { cause: error });
            }
            levels.push({
                id: level.id,
                index,
                wallHeight: level.wallHeight,
                effectiveVerticalHeight: strategy.verticalElementHeight,
                result,
            });
        }

        const totalWeight = levels.reduce((sum, level) => sum + level.result.totalWeight, 0);
        return {totalWeight,levels,warnings:levels.flatMap(level=>level.result.warnings.map(warning=>`[${level.id}] ${warning}`))};

    }
}

function validateBuilding(options: BuildingCenterOfMassOptions): void {
    for (const item of options.areaWeights ?? []) {
        if (item.levels?.some(id => !options.levels.some(level => level.id === id))) throw new Error(`Unknown level in area-weight item ${item.name}`);
    }
    if (options.levels.length === 0) throw new RangeError('At least one building level is required.');
    if (!Number.isFinite(options.slabThickness) || options.slabThickness <= 0) {
        throw new RangeError('slabThickness must be a finite positive number.');
    }
    const ids = new Set<string>();
    for (const level of options.levels) {
        if (!level.id.trim()) throw new RangeError('Every building level requires a non-empty id.');
        if (ids.has(level.id)) throw new RangeError(`Duplicate building level id: ${level.id}.`);
        ids.add(level.id);
        if (!Number.isFinite(level.wallHeight) || level.wallHeight <= 0) {
            throw new RangeError(`wallHeight for level ${level.id} must be a finite positive number.`);
        }
    }
}

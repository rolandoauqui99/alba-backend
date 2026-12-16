import {buildingLevelDimensions} from './BuildingLevelDimensions.js';
import {
    AxialFloorWeightStrategy,
    SeismicFloorWeightStrategy,
    type AdjacentLevelDimensions,
    type FloorWeightStrategy,
} from './FloorWeightStrategy.js';
import type { BuildingCenterOfMassOptions } from './buildingTypes.js';

/** Creates the floor strategy from the ordered building-level definition. */
export class BuildingWeightStrategyFactory {
    static create(
        options: BuildingCenterOfMassOptions,
        levelIndex: number,
    ): FloorWeightStrategy {
        const level = options.levels[levelIndex];
        if (!level) throw new RangeError(`No building level exists at index ${levelIndex}.`);
        const resolved=buildingLevelDimensions(options.levels,options.slabThickness,options.baseElevation??0);
        const current = {...dimensions(level.wallHeight,resolved[levelIndex]!.bondBeamDepth),totalHeight:resolved[levelIndex]!.storyHeight};

        if (options.metering.type === 'axial') {
            return new AxialFloorWeightStrategy({
                // The slab/bond beam is metered separately; masonry occupies only its clear height.
                totalLevelHeight: current.wallHeight,
            });
        }

        const next = options.levels[levelIndex + 1];
        const levelAbove = next
            ? {...dimensions(next.wallHeight,resolved[levelIndex+1]!.bondBeamDepth),totalHeight:resolved[levelIndex+1]!.storyHeight}
            : options.metering.topAdjacentLevel;
        return new SeismicFloorWeightStrategy({
            levelBelow: current,
            ...(levelAbove ? { levelAbove } : {}),
            alpha: level.seismicLiveLoadFactor ?? options.metering.alpha,
        });
    }
}

function dimensions(wallHeight: number, slabThickness: number): AdjacentLevelDimensions {
    return { wallHeight, slabThickness };
}

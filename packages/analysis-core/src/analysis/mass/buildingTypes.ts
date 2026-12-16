import type { AreaWeightItem, FloorCenterOfMassResult, FloorMassSourceSelectors, SpecificWeight, WallCoatingItem } from './types.js';
import type { AdjacentLevelDimensions } from './FloorWeightStrategy.js';

export type BuildingMeteringStrategy =
    | { type: 'seismic'; alpha: number; topAdjacentLevel?: AdjacentLevelDimensions }
    | { type: 'axial' };

export type BuildingLevelSlab =
    | { type: 'unidirectional'; selfWeightPerArea: number; spanDirection: 'x' | 'y' }
    | { type: 'bidirectional' };

export interface BuildingMassLevel {
    elevation?:number;
    bondBeamDepth?:number;
    slabAssignments?:readonly import('../tributary/SlabPanelAssignments.js').SlabPanelAssignment[];
    id: string;
    /** Clear masonry-wall height for this level. */
    wallHeight: number;
    sources: FloorMassSourceSelectors;
    liveLoadPerArea: number;
    /** Optional level-specific participation, e.g. an independently configured roof. */
    seismicLiveLoadFactor?: number;
    /** The depth of each lintel, by handle. */
    lintelDepths: import('./LintelDepth.js').LintelDepths;
    sillHeight?: number;
    sillHeights?: Readonly<Record<string, number>>;
    plasterThickness: number;
    slab: BuildingLevelSlab;
    closureTolerance?: number;
}

export interface BuildingCenterOfMassOptions {
    baseElevation?:number;
    areaWeights?: readonly AreaWeightItem[];
    wallCoatings?: readonly WallCoatingItem[];
    /** The stairs, each on the storeys whose walls and beams carry it; absent levels, all of them. */
    stairs?: readonly import('./StairContributions.js').StairLoadItem[];
    levels: readonly BuildingMassLevel[];
    slabThickness: number;
    metering: BuildingMeteringStrategy;
    specificWeights: {
        masonry: SpecificWeight;
        concrete: SpecificWeight;
        plaster: SpecificWeight;
    };
    includePlaster?: boolean;
    includeBondBeams?: boolean;
    wallsWithoutBondBeam?: readonly string[];
    /** γ and cross-section area of each frame member, by handle. */
    frameMembers?: Readonly<Record<string, { specificWeight: number; sectionArea: number }>>;
    openings?: import('./types.js').FloorOpenings;
    /** The storeys of the objects that are not on all of them. */
    objectLevels?: Readonly<Record<string, readonly string[]>>;
}

export interface BuildingLevelMassResult {
    id: string;
    index: number;
    wallHeight: number;
    effectiveVerticalHeight: number;
    result: FloorCenterOfMassResult;
}

export interface BuildingCenterOfMassResult {
    centerOfMass: { x: number; y: number };
    totalWeight: number;
    levels: BuildingLevelMassResult[];
    warnings: string[];
}

export interface BuildingWeightResult {
 totalWeight:number;warnings:string[];
 levels:(Omit<BuildingLevelMassResult,'result'> & {result:import('./types.js').FloorWeightResult})[];
}

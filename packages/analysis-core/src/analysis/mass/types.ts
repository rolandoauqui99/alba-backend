import type { RawGeometry } from '../../contracts/GeometrySource.js';
import type { GeometrySelector } from '../../contracts/GeometrySource.js';
import type { Ring } from '../PolygonOps.js';
import type { SillHeights } from './SillHeight.js';
import type { FloorWeightStrategy, FloorWeightStrategyKind } from './FloorWeightStrategy.js';

export interface FloorMassSourceSelectors {
    slabs?: GeometrySelector;
    wallsX?: GeometrySelector;
    wallsY?: GeometrySelector;
    lintels?: GeometrySelector;
    sills?: GeometrySelector;
    /** Frame members: columns and braces of a frame, and beams, which also bound the slab panels. */
    frameColumns?: GeometrySelector;
    beams?: GeometrySelector;
    braces?: GeometrySelector;
}

export type FloorMassElementKind = 'wall' | 'lintel' | 'sill' | 'slab' | 'plaster' | 'bond-beam' | 'live-load' | 'area-load' | 'frame' | 'opening' | 'stair';

/** Permanent force/area loads in the same consistent system as geometry and specific weight. */
export interface AreaWeightItem {
    name: string;
    /** Disabled items are kept in the project but not applied; default enabled. */
    enabled?: boolean;
    weightPerArea: number;
    levels?: readonly string[];
    targets?: { categories?: readonly ('wall-x' | 'wall-y' | 'lintel')[]; tags?: readonly string[] };
    surfaces: readonly ('internal-tributary' | 'solera-plan' | 'lintel-plan' | 'sill-plan' | 'sill-faces')[];
    /** Developed areas, already measured net of overlaps. Defaults to the host's physical centroid. */
    additionalAreas?: readonly { tag: string; area: number; centroid?: { x: number; y: number } }[];
}

/** A wall coating (plaster, render…) defined by thickness and specific weight, F/L³. */
export interface WallCoatingItem {
    faceExclusions?:readonly {handle:string;faces:readonly ('positive'|'negative')[]}[];
    /** Explicit surface assignments use stable geometry handles; faces is then legacy metadata only. */
    faceSelections?:readonly {handle:string;faces:readonly import('./WallFaceGeometry.js').WallFaceId[]}[];
    name: string;
    enabled?: boolean;
    thickness: number;
    specificWeight: number;
    /** Coated faces of each wall. */
    faces: 1 | 2;
    levels?: readonly string[];
    targets?: { categories?: readonly ('wall-x' | 'wall-y')[]; tags?: readonly string[] };
    /** Also coat the faces of sills. */
    includeSills?: boolean;
    /** Face area per wall tag: positive for faces outside the wall polygon (confinement columns), negative for openings or uncoated zones. */
    areaAdjustments?: readonly { tag: string; area: number }[];
}

export interface WeightElementContext {
    kind: FloorMassElementKind;
    geometry: RawGeometry;
    tag: string | null;
}

export type SpecificWeight = number | ((element: WeightElementContext) => number);

/**
 * A group's specific weight, except for the objects made of another material (a concrete placa among masonry
 * walls), by drawing handle. Without exceptions it is the plain number, as it always was.
 */
export function specificWeightByObject(base: number, byHandle?: Readonly<Record<string, number>>): SpecificWeight {
    return byHandle && Object.keys(byHandle).length ? (element) => byHandle[element.geometry.handle] ?? base : base;
}

export type SlabMassBehavior =
    | {
        type: 'unidirectional';
        thickness: number;
        selfWeightPerArea: number;
        spanDirection: 'x' | 'y';
    }
    | { type: 'bidirectional'; thickness: number };

export interface FloorCenterOfMassOptions extends SillHeights {
    bondBeamDepth?:number;
    slabAssignments?:readonly import('../tributary/SlabPanelAssignments.js').SlabPanelAssignment[];
    sources: FloorMassSourceSelectors;
    strategy: FloorWeightStrategy;
    /** Unreduced live load in force/area units. */
    liveLoadPerArea: number;
    /** The depth of each lintel, by handle. */
    lintelDepths: import('./LintelDepth.js').LintelDepths;
    plasterThickness: number;
    slab: SlabMassBehavior;
    specificWeights: {
        masonry: SpecificWeight;
        concrete: SpecificWeight;
        plaster: SpecificWeight;
    };
    includePlaster?: boolean;
    includeBondBeams?: boolean;
    /** Walls with no bond beam, by handle: a concrete placa runs through that band, which is part of the wall. */
    wallsWithoutBondBeam?: readonly string[];
    areaWeights?: readonly AreaWeightItem[];
    wallCoatings?: readonly WallCoatingItem[];
    /** The stairs that rest on this storey's walls and beams. */
    stairs?: readonly import('./StairContributions.js').StairLoadItem[];
    /** The stairs of the storey above: those of their ends at this floor (below theirs) rest here. */
    stairsAbove?: readonly import('./StairContributions.js').StairLoadItem[];
    closureTolerance?: number;
    /** γ and cross-section area of each frame member, by handle: its weight is A·length·γ. */
    frameMembers?: Readonly<Record<string, { specificWeight: number; sectionArea: number }>>;
    /** Holes of the plan: what they remove is subtracted, where it was. */
    openings?: FloorOpenings;
    /** Whether an object is on this storey, by handle (a slab, by panel); absent, everything is. */
    present?: (key: string) => boolean;
}

export interface FloorOpenings {
    walls: readonly { handle: string; center: { x: number; y: number }; width: number; height: number }[];
    slabs: readonly { center: { x: number; y: number }; width: number; length: number }[];
}

export type FrameCategory = 'frame-column' | 'beam' | 'brace';

export interface FloorMassContribution {
    coatingFace?:import('./WallFaceGeometry.js').WallFaceId;
    /** Numeric diagnostic operands; dimension labels are semantic, not physical units. */
    calculation?: { formula: string; factors: { name: string; value: number; dimension: string }[] };
    kind: FloorMassElementKind;
    itemName?: string;
    sourceHandle: string;
    sourceTag: string | null;
    /** The lintel that carries this weight to the wall it belongs to. */
    lintel?: string;
    centroid: { x: number; y: number };
    planArea: number;
    /** Own polar radius of gyration squared about `centroid`, (Ix + Iy)/A of the plan; absent for point loads. */
    gyrationRadiusSquared?: number;
    /** Physical longitudinal length of the member portion assigned to this owner. */
    planLength?: number;
    volume?: number;
    loadPerArea?: number;
    specificWeight?: number;
    weight: number;
}

export interface FloorCenterOfMassResult {
    strategy: FloorWeightStrategyKind;
    liveLoadFactor: number;
    centerOfMass: { x: number; y: number };
    totalWeight: number;
    momentX: number;
    momentY: number;
    /** Polar inertia of the weight about the center of mass, in weight·length² (divide by g for mass). */
    rotationalInertia: number;
    contributions: FloorMassContribution[];
    warnings: string[];
}

export interface TaggedFloorGeometry {
    /** Original physical object identity, independent of the wall receiving its weight. */
    sourceHandle?: string;
    /** Identity of the original whole panel, preserved when split into wall-owned cells. */
    panelId?:string;
    /** Preserves the source member's longitudinal axis after splitting its footprint. */
    planLength?: number;
    role?: 'sill';
    /** Physical parts retain their own centroid but their weight belongs to this wall. */
    owner?: { handle: string; tag: string | null };
    /** The lintel that carries this part to its wall: half of the lintel itself, or the slab in front of it. */
    lintel?: string;
    category?: 'wall-x' | 'wall-y' | 'lintel' | FrameCategory;
    geometry: RawGeometry;
    tag: string | null;
}

/** The plan of a sill a wall owns, with the sill it is of: its height is that sill's. */
export interface OwnedSillPlan { ring: Ring; sill: string }

export interface FloorMassGeometry extends SillHeights {
    /** Present in wall-owned project metering; manual extra areas also target these walls. */
    ownedLintelPlans?: ReadonlyMap<string, OwnedLintelPlan[]>;
    ownedSillPlans?: ReadonlyMap<string, OwnedSillPlan[]>;
    walls: TaggedFloorGeometry[];
    lintels: TaggedFloorGeometry[];
    /** Frame members, each owning its own weight and, a beam, the slab cells it bounds. */
    frames?: TaggedFloorGeometry[];
    slabs: TaggedFloorGeometry[];
    tributaryAreas?: WallTributaryLoadArea[];
}

export interface WallTributaryLoadArea {
    panelId?: string;
    wallHandle: string;
    wallTag: string | null;
    polygon: Ring;
    area: number;
    /** The lintel in front of which it lies, which carries it to the wall. */
    lintelHandle?: string;
}

/** Half of a lintel's plan, owned by the wall at that end. */
export interface OwnedLintelPlan { ring: Ring; lintel: string }

/** Weights and their locations, before any building/floor mass properties are evaluated. */
export type FloorWeightResult=Omit<FloorCenterOfMassResult,'centerOfMass'|'momentX'|'momentY'|'rotationalInertia'>;

import type { LayerReference } from '@app-alba/layers';
import type {
  BuildingCategory,
  E030SeismicZone,
  E030SoilProfile,
  MasonryUnitClassification,
  MasonryUnitGeometry,
  MasonryUnitMaterial,
  MasonryUnitProduction,
  MasonryTable9Properties,
  MasonryTable9Unit,
  RuleResult,
} from '@app-alba/peru-rne';

export type AutoCadSelectorInput =
  | { type: 'layer'; values: readonly LayerReference[] }
  | { type: 'tag'; values: readonly string[] };

export type LevelSlabInput =
  | { type: 'bidirectional' }
  | { type: 'unidirectional'; spanDirection: 'x' | 'y'; selfWeightPerArea: number };

export interface BuildingLevelInput {
  /** Absolute floor top elevation; omitted only by legacy callers. */
  elevation?:number;
  /** Physical bond-beam depth, independent of each panel thickness. */
  bondBeamDepth?:number;
  id: string;
  wallHeight: number;
  /**
   * A stair box on the roof (caja de escalera), the last level: no storey of the building (E.030 art. 31 d; E.070, N),
   * carried to the roof as permanent loads by whoever reads the project. Absent: a storey.
   */
  stairBox?: boolean;
}

export interface TypicalFloorInput {
  slabAssignments?:readonly import('@app-alba/analysis-core/analysis/tributary/SlabPanelAssignments').SlabPanelAssignment[];
  sources: {
    wallsX: AutoCadSelectorInput;
    wallsY: AutoCadSelectorInput;
    lintels?: AutoCadSelectorInput;
    sills?: AutoCadSelectorInput;
    slabs?: AutoCadSelectorInput;
    columns?: AutoCadSelectorInput;
    /** Frame members: columns of a frame (not confinement columns), beams and braces. */
    frameColumns?: AutoCadSelectorInput;
    beams?: AutoCadSelectorInput;
    braces?: AutoCadSelectorInput;
    /** Parapets of the roof as drawn: the desktop carries them to the roof as loads, no calculation reads them here. */
    parapets?: AutoCadSelectorInput;
  };
  liveLoadPerArea: number;
  /** The depth of each lintel, by handle: none is typical, a lintel without one stops the calculation naming it. */
  lintelDepths?: Readonly<Record<string, number>>;
  /** The typical sill height: what a sill with no height of its own stands to. */
  sillHeight?: number;
  /** The heights of the sills that have their own, by handle. */
  sillHeights?: Readonly<Record<string, number>>;
  plasterThickness: number;
  /** Legacy fallback for callers without explicit slabAssignments. Desktop defines every panel. */
  slab: LevelSlabInput;
  closureTolerance?: number;
  /** Contact tolerance in normalized metres, independent of closure tolerance. */
  contactTolerance?: number;
}

export interface BuildingVerificationInput {
  /** App policy: maximum active panel thickness controls soleras and the common floor reference. */
  slabReferencePolicy?:'maximum-panel-thickness';
  /** Drawing coordinates are normalized to metres by the source adapter. */
  drawingLengthUnit?: 'm'|'cm'|'mm'|'ft'|'in';
  /** Gross typical-plan area adopted for E.070 density, independent of slab metering area. */
  /** Physical strength from tests; omission retains the selected Table 9 value. */
  masonryStrengthMpa?: number;
  /** Physical v'm from tests; omission retains the selected Table 9 value. */
  masonryShearStrengthMpa?: number;
  roof?: {liveLoadPerArea?:number;areaWeights?:readonly import('@app-alba/analysis-core').AreaWeightItem[];parapets?:readonly import('@app-alba/structural-core').RoofParapetLoad[]};
  areaWeights?: readonly import('@app-alba/analysis-core').AreaWeightItem[];
  /** Wall coatings (plaster, render…); they replace the legacy plasterThickness/includePlaster pair. */
  wallCoatings?: readonly import('@app-alba/analysis-core').WallCoatingItem[];
  levels: readonly BuildingLevelInput[];
  typicalFloor: TypicalFloorInput;
  /** Legacy fallback only. Panel thicknesses, level elevations and solera depths take precedence. */
  slabThickness: number;
  seismicLiveLoadFactor: number;
  specificWeights: {
    masonry: number;
    concrete: number;
    plaster: number;
  };
  /**
   * Objects of a material other than their role's, by drawing handle: a wall drawn as a concrete placa. Its weight
   * is metered with its own γ and the E.070 masonry checks leave it out. Absent when every object takes its role's.
   */
  objectMaterials?: Readonly<Record<string, import('@app-alba/structural-core/materials/MaterialCatalog').ObjectMaterial>>;
  /** Em of the masonry in model units (kN/m²), the same the model uses; required with concrete placas (Ec/Em). */
  masonryElasticModulus?: number;
  /** The storeys of the objects that are not on all of them, by handle (a slab, by panel). Absent: a typical floor. */
  objectLevels?: Readonly<Record<string, readonly string[]>>;
  /** The stairs, on the walls and beams that carry them: their weight and live load reach those supports. Model units. */
  stairs?: readonly import('@app-alba/analysis-core').StairLoadItem[];
  /** Holes in walls and slabs: discounted from the metered weight. They do not change the stiffness of the model. */
  openings?: import('@app-alba/analysis-core').FloorOpenings;
  /**
   * Frame members with a section or a material of their own, by handle (model units). Omitted: a rectangle of the
   * drawing (a beam needs its depth) and the concrete of the project.
   */
  frames?: Readonly<Record<string, { section?: import('@app-alba/structural-core').FrameSectionInput; material?: { elastic: import('@app-alba/structural-core').ElasticMaterial; specificWeight: number } }>>;
  masonryUnit: MasonryUnitClassification;
  seismicParameters: {
    /** The edition of E.030 the project is designed with. */
    edition: import('@app-alba/peru-rne').E030EditionId;
    zone: E030SeismicZone;
    soilProfile: E030SoilProfile;
    category: BuildingCategory;
    baseIsolated?: boolean;
    vs30Mps?: number;
  };
  includePlaster?: boolean;
  includeBondBeams?: boolean;
}

/** Integration results and procedures are expressed in the declared building kN–m convention. */
export interface WeightContributionDetail {
  levelId: string;
  owner: string;
  component: string;
  weight: number;
  live: boolean;
  /** The lintel that carries it to its wall, by its handle: what a lintel is designed for. */
  lintel?: string;
  centroid: PlanPoint;
  calculation?: import('@app-alba/analysis-core').FloorMassContribution['calculation'];
}
export interface WallAxialVerification {
  clearHeight?: number;
  utilization?: number;
  procedure?: import('@app-alba/structural-core/verification/CalculationProcedure').CalculationProcedure;
  tag: string;
  levelId?: string;
  direction: 'x' | 'y';
  wallLength: number;
  effectiveThickness: number;
  serviceDeadLoad: number;
  serviceLiveLoad: number;
  tributaryAreaPerFloor: number;
  accumulatedTributaryArea: number;
  /** Net horizontal footprint of wall, assigned lintels and sills, excluding internal slab cells. */
  externalPlanArea?: number;
  accumulatedExternalPlanArea?: number;
  result: RuleResult;
}

export interface WallThicknessVerification {
  tag: string;
  levelId: string;
  direction: 'x' | 'y';
  thickness: number;
  clearHeight: number;
  result: RuleResult;
}

export interface PlanPoint { x: number; y: number }

/** Typical-floor plan in metres, as read from the drawing; for display and element selection. */
export interface BuildingPlanGeometry {
  walls: readonly { tag: string; direction: 'x' | 'y'; points: readonly PlanPoint[] }[];
  lintels: readonly (readonly PlanPoint[])[];
  /** Results saved before columns were kept lack them. */
  columns?: readonly (readonly PlanPoint[])[];
  slabs: readonly (readonly PlanPoint[])[];
  /** Tributary cell of each support, as used by the metering. */
  tributary: readonly { panelId?:string; supportTag: string; area: number; points: readonly PlanPoint[] }[];
}

export interface DirectionDensityVerification {
  procedure?: import('@app-alba/structural-core/verification/CalculationProcedure').CalculationProcedure;
  /** thickness is the effective one: a concrete placa's real thickness times ecEm (E.070 7.1.2b). */
  contributions?: readonly {tag:string;length:number;thickness:number;ecEm?:number}[];
  direction: 'x' | 'y';
  wallCount: number;
  providedWallArea: number;
  floorArea: number;
  result: RuleResult;
}

export interface LevelVerificationResult {
  seismicContributions?: readonly WeightContributionDetail[];
  serviceContributions?: readonly WeightContributionDetail[];
  id: string;
  index: number;
  seismicWeight: number;
  totalServiceWeight: number;
  warnings: readonly string[];
}

export interface ResolvedSeismicParameters {
  /** The edition of E.030 these were resolved with, the one every seismic check of the project follows. */
  edition: import('@app-alba/peru-rne').E030EditionId;
  zone: E030SeismicZone;
  soilProfile: E030SoilProfile;
  category: BuildingCategory;
  zoneFactor: number;
  useFactor: number;
  soilFactor: number;
}

export interface BuildingVerificationResult {
  /** Backend-owned metering preparation, absent in legacy standalone calculations. */
  preparedLoadsId?:string;
  /** Older serialized results without a version must be recalculated by applications. */
  calculationVersion?:string;
  source: 'autocad';
  generatedAt: string;
  /** Tags of the walls that are concrete placas: metered, but outside every E.070 masonry check. */
  placas?: readonly string[];
  levels: readonly LevelVerificationResult[];
  axial: readonly WallAxialVerification[];
  axialByLevel?: readonly WallAxialVerification[];
  density: readonly DirectionDensityVerification[];
  /** E.070 19.1 minimum effective thickness, per wall and story. */
  thickness: readonly WallThicknessVerification[];
  plan: BuildingPlanGeometry;
  seismicParameters: ResolvedSeismicParameters;
  masonryUnit: BuildingVerificationInput['masonryUnit'];
  masonryProperties: MasonryTable9Properties;
  warnings: readonly string[];
}

/** Geometry and site data only. No loads, material weights or slab metering properties. */
export interface BuildingStructuringInput {
 drawingLengthUnit?:BuildingVerificationInput['drawingLengthUnit'];
 levels:readonly BuildingLevelInput[];
 typicalFloor:Pick<TypicalFloorInput,'sources'|'closureTolerance'|'contactTolerance'>;
 seismicParameters:BuildingVerificationInput['seismicParameters'];
 objectMaterials?:NonNullable<BuildingVerificationInput['objectMaterials']>;
 objectLevels?:NonNullable<BuildingVerificationInput['objectLevels']>;
 masonryElasticModulus?:number;
}
export interface BuildingStructuringResult {
 calculationVersion:string;source:'autocad';generatedAt:string;
 levels:readonly {id:string;index:number}[];
 density:readonly DirectionDensityVerification[];
 thickness:readonly WallThicknessVerification[];
 plan:BuildingPlanGeometry;
 seismicParameters:ResolvedSeismicParameters;
 warnings:readonly string[];
}

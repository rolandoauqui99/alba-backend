import type { NumberFormatSettings } from '@app-alba/engineering-units';
import type { SectionPlacement } from '@app-alba/analysis-core';
import type { LayerReference } from '@app-alba/layers';
import type { ProjectReportOptions, CsiConfigurationReportOptions } from '@app-alba/reporting';
import type { UnitFor } from '@app-alba/engineering-units';
import type { DrawFusionOptions, DrawTributaryOptions } from '@app-alba/autocad-client/analysis';
import type { BuildingLevelSlab, AreaWeightItem, WallCoatingItem } from '@app-alba/analysis-core';
import type { ElasticMaterial, SoleraInput } from '@app-alba/structural-core/domain/types';
import type { PlanBounds } from '../sources/PlanGeometrySelector.js';
import type { SpatialModelPlacementOptions } from '@app-alba/structural-core/geometry/SpatialModelPlacement';
import type { StaticSeismicOptions } from '@app-alba/structural-core/seismic/StaticSeismicLoadService';
import type { EtabsProjectConfiguration } from './EtabsProjectConfiguration.js';
import type { StructuralUnitSelection } from '@app-alba/structural-core/units/StructuralModelUnits';
import type { AxialVerificationOptions, RoofParapetLoad } from '@app-alba/structural-core/axial/AxialLoadService';
import type { WallTransformationReportOptions } from '@app-alba/report-word/reports/wall-transformation/WallTransformationReportOptions';
import type { ProjectModelingConfiguration } from '@app-alba/structural-core/workflows/ProjectModelingConfiguration';

/** Geometry in metres, materials/loads in kN-m; report units are independently selectable. */
/**
 * The slab analysed with each lintel: on each side that has slab, a flange `perSide` times as wide as it is thick (4 in
 * San Bartolomé and Hernández Pinedo). A solid slab gives its whole thickness; a joist slab only its top slab, as thick
 * as `topping`, which neither source sets. Without it, the lintel is its rectangle alone.
 */
export interface LintelSlabOption {
  flange: 'solid' | 'topping'; perSide: number; topping?: number;
  /** J of the T or L: solved on its outline (absent), or the sum of its rectangles. */
  torsion?: 'section' | 'rectangles';
}

export interface ProjectAnalysisOptions {
  id: string;
  outputDirectory: string;
  /** Destination for preparation CSVs. */
  intermediateDirectory: string;
  /** Exact user-selected destination for detailed ETABS reports. */
  etabsReportsDirectory: string;
  /** Explicit SAP2000 destinations; required only when that engine is enabled. */
  sap2000?: { modelPath: string; gridFilePath: string; reportsDirectory: string };
  reportUnits: StructuralUnitSelection;
  /** Omitted preserves CSV-only output for existing calling modules. */
  reports?: ProjectReportOptions;
  documents?: { wallTransformation?: WallTransformationReportOptions; csiConfiguration?: CsiConfigurationReportOptions };
  geometry: {
    slabAssignments?:readonly import('@app-alba/analysis-core/analysis/tributary/SlabPanelAssignments').SlabPanelAssignment[];
    drawingLengthUnit: UnitFor<'length'>;
    layers: { wallsX: LayerReference; wallsY: LayerReference; lintels: LayerReference; columns: LayerReference; slabs?: LayerReference; sills?: LayerReference;
      frameColumns?: LayerReference; beams?: LayerReference; braces?: LayerReference };
    /** The storeys of the objects that are not on all of them. */
    objectLevels?: Readonly<Record<string, readonly string[]>>;
    /** Select only entities fully contained in this original CAD window (metres). */
    planBounds?: PlanBounds;
    levels: readonly { id: string; wallHeight: number; elevation?:number; bondBeamDepth?:number }[];
    baseElevation: number;
    slab: BuildingLevelSlab & { thickness: number };
    plasterThickness: number;
    /** Width is the maximum physical thickness of the two supporting walls; the slab analysed with it, when the project sets one. */
    lintel: { depths: Readonly<Record<string, number>>; slab?: LintelSlabOption };
    /**
     * Window sills; thickness and masonry material are inherited from their supporting walls. Height: the typical one;
     * heights: those of the sills that have their own, by handle. Integrated: the sills built with the walls, by handle,
     * so analysed with them (E.070 16.3, 24.4); the others are isolated from them by their joints (E.070 15.7): their
     * weight only.
     */
    sill?: { height?: number; heights?: Readonly<Record<string, number>>; integrated?: readonly string[] };
    /** The stairs that are part of the structure (San Bartolomé, 2006, §7.4); the others are only their weight. */
    stairs?: readonly import('../sources/AutoCadSpatialModelSource.js').SourceStairInput[];
    /** Width follows each wall; depth equals slab.thickness. */
    solera: Pick<SoleraInput, 'stiffnessFactor'>;
    placement: SpatialModelPlacementOptions;
    /** How flanges and transformed columns are laid across each wall in its section. */
    sectionPlacement?: SectionPlacement;
    transverseLengthFormula?: import('../adapters/TransverseLengthFormula.js').TransverseLengthFormula;
    contactTolerance: number;
    closureTolerance: number;
  };
  materials: {
    masonry: ElasticMaterial;
    concrete: ElasticMaterial;
    specificWeights: { masonry: number; concrete: number; plaster: number };
    /** Walls of their own material (concrete placas), by handle, with their γ as weightPerVolume. */
    objects?: Readonly<Record<string, ElasticMaterial>>;
    /** Frame members' own sections and materials, by handle. */
    frames?: import('../sources/AutoCadSpatialModelSource.js').FrameMemberOptions;
  };
  metering: { liveLoadPerArea: number; seismicLiveLoadFactor: number;
    roof: { liveLoadPerArea: number; seismicLiveLoadFactor: number; parapets?: readonly RoofParapetLoad[] };
    axial?: AxialVerificationOptions;
    includePlaster: boolean; includeBondBeams: boolean; areaWeights?: readonly AreaWeightItem[]; wallCoatings?: readonly WallCoatingItem[] };
  seismic: StaticSeismicOptions;
  modeling?: ProjectModelingConfiguration;
  /** How documents write numbers; it changes no calculated value. */
  numberFormat?: NumberFormatSettings;
  drawings: {
    sections: { enabled: boolean; x: DrawFusionOptions; y: DrawFusionOptions;
      presentation?: 'plan' | 'sheets'; sheet?: import('../drawings/SectionSheetLayoutPlanner.js').SectionSheetOptions };
    tributary: { enabled: boolean; options: DrawTributaryOptions };
  };
  etabs: EtabsProjectConfiguration;
}

/** Geometry/material preparation has no seismic, metering or solver-report inputs. */
export type ProjectModelOptions=Pick<ProjectAnalysisOptions,'numberFormat'|'id'|'outputDirectory'|'reportUnits'|'documents'|'geometry'|'materials'|'modeling'|'drawings'|'etabs'>;

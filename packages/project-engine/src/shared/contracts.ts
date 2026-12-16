/** A step of a long call: what it is doing, the stage it is in, and how far along that stage, counted. */
export interface ProgressUpdate { message: string; stage?: string; done?: number; total?: number }
/** What a call says as it runs: a line, or a step it counts. */
export type ProgressReport = string | ProgressUpdate;
export type CadConnectionState='connected'|'connecting'|'disconnected';
/** `document`: the drawing read from, the one chosen among those open or else the active one; `documents`: every drawing open in AutoCAD. */
export interface CadImportContext {drawingUnit?:NonNullable<ProjectBuilding['drawingLengthUnit']>;insunits?:number;state:CadConnectionState;document?:{id:string;name:string};documents?:readonly {id:string;name:string;active:boolean}[];layers:readonly string[]}
export type CadImportContextResult={ok:true;data:CadImportContext}|{ok:false;message:string};
import type {BuildingShearRequest as LocalShearRequest,LocalShearResult} from '@app-alba/building-analysis';
export type {LocalShearResult,LocalShearRow,GlobalShearRow} from '@app-alba/building-analysis';
import type {MasonryDesignRequest,MasonryDesignResponse,MasonryBatchResponse,MasonryImportRequest,MasonryImportResponse,MasonryAnalysisSnapshot} from './masonry-contracts.js';
export type BridgeId = 'autocad' | 'etabs';
export type BridgeConnectionState = 'connected' | 'disconnected';

/** An installation of ETABS or SAP2000 on this computer: the name of its folder and its program. */
export interface CsiInstallation { name: string; executable: string }
/** A program's installations on this computer, as detected last, and the one every project opens. */
export interface CsiInstallations { installations: readonly CsiInstallation[]; selected?: string }

export interface BridgeStatus {
  id: BridgeId;
  name: string;
  port: number;
  state: BridgeConnectionState;
  checkedAt: string;
}

export interface RuntimeInfo {
  appVersion: string;
  /** Only on the desktop: a server has none. */
  electronVersion?: string;
  nodeVersion: string;
  platform: string;
}

export interface DesktopActionResult {
  ok: boolean;
  message: string;
}

export type {
  BuildingLevelInput,
  TypicalFloorInput,
  AutoCadSelectorInput,
  BuildingStructuringInput,
  BuildingStructuringResult,
  BuildingVerificationInput,
  BuildingVerificationResult,
  DirectionDensityVerification,
  LevelVerificationResult,
  ResolvedSeismicParameters,
  WallAxialVerification,
  WallThicknessVerification,
  BuildingPlanGeometry,
  PlanPoint,
} from '@app-alba/building-analysis';

import type {
  BuildingStructuringInput,
  BuildingStructuringResult,
  BuildingVerificationInput,
  BuildingVerificationResult,
} from '@app-alba/building-analysis';
import type { BuildingProjectSettings } from '@app-alba/structural-analysis/project';
import type {ProjectGeometry as NumericProjectGeometry} from '@app-alba/analysis-core/geometry/ProjectGeometry';
/** Normalized import appearance, independent of CAD color indices and analysis inputs. */
export type ImportedLayerStyles=Readonly<Record<string,Readonly<{color:string}>>>;
export interface ProjectGeometry extends NumericProjectGeometry {sourceLayerStyles?:ImportedLayerStyles}
import type { SpatialLevelResponse, WallStoryAction } from '@app-alba/structural-core';
export type { BuildingProjectSettings } from '@app-alba/structural-analysis/project';

/**
 * Building data owned by the project; material properties come from the material catalog
 * and are merged in by the project adapter before reaching the backend.
 */
export type ProjectBuilding = Omit<BuildingVerificationInput, 'masonryUnit' | 'specificWeights' | 'masonryStrengthMpa' | 'masonryShearStrengthMpa' | 'includeBondBeams' | 'wallCoatings' | 'stairs'> & {
  wallCoatings?: readonly ProjectWallCoating[];
};

/** A wall coating of the project: its weight comes from a catalog material (γ). */
export interface ProjectWallCoating {
  /** Stable identity for individually editable assignments. */
  id?: string;
    faceExclusions?:readonly {handle:string;faces:readonly ('positive'|'negative')[]}[];
  faceSelections?:readonly {handle:string;faces:readonly ('positive'|'negative')[]}[];
  name: string;
  enabled?: boolean;
  materialId: string;
  thickness: number;
  faces: 1 | 2;
  /** Walls of one direction; omitted for X and Y. Applies to every level. */
  direction?: 'wall-x' | 'wall-y';
  includeSills?: boolean;
  /** The finish its faces are, by the id of one of the project's finishes; unset, not defined. */
  finish?: string;
}

/**
 * What a finish is as the Norma Técnica de Metrados measures it: the plaster of walls, columns and beams (OE.3.2), the
 * plaster of ceilings (OE.3.3), the subfloor (OE.3.4.1), the ground slab (OE.2.2.9) or the paint (OE.3.11).
 */
export type ProjectFinishKind = import('./bim.js').BimFinishKind;
/** A finish of the project: its name, what it is and how thick, m; each one a partida of its own. */
export interface ProjectFinish { id: string; name: string; kind: ProjectFinishKind; thickness?: number }
/**
 * The finishes of the project and where each is done, by the ids of its finishes. A wall's faces have their coatings'
 * finishes; each of the others, those of its kind: unset, not defined, and not metered; empty, none.
 */
export interface ProjectFinishes {
  types: readonly ProjectFinish[];
  /** Done over each face of a wall that has a coating, as the paint over its plaster. */
  overWalls?: readonly string[];
  columns?: readonly string[];
  beams?: readonly string[];
  /** Of each room: its ceiling, its floor, the paint of its ceiling. */
  rooms?: readonly string[];
}

export type {
  MaterialCatalog,
  MaterialDefinition,
  MaterialKind,
  MaterialElement,
  MaterialAssignments,
} from '@app-alba/structural-core/materials/MaterialCatalog';

export type BuildingVerificationActionResult =
  | { ok: true; data: BuildingVerificationResult }
  | { ok: false; message: string };

export type { StructuralEngine } from './engines.js';
import type { CsiEngine, CsiProgram, StructuralEngine } from './engines.js';

export type { ObjectEdit, PlanEdits, GeometryChanges } from '@app-alba/analysis-core/geometry/ProjectGeometry';
export interface GeometryImportRequest {layers:readonly string[];}
export type GeometryImportActionResult={ok:true;data:ProjectGeometry}|{ok:false;message:string};
export interface BuildingVerificationRequest {input:BuildingVerificationInput;geometry:ProjectGeometry;}
export interface BuildingLoadsReference extends BuildingVerificationRequest {preparationId?:string}
export interface BuildingStructuringRequest {input:BuildingStructuringInput;geometry:ProjectGeometry}
export type BuildingStructuringActionResult={ok:true;data:BuildingStructuringResult}|{ok:false;message:string};
export interface StructuralModelRequest {loadsPreparationId?:string;settings:Omit<BuildingProjectSettings,'seismic'> & {seismic?:BuildingProjectSettings['seismic']};geometry:ProjectGeometry;}
export interface StructuralModelReference extends StructuralModelRequest {preparationId:string;}
/**
 * Stiffness of the rigid diaphragms, floors bottom to top. full: 3n by 3n, ux, uy, rz of each floor in turn (kN/m,
 * kN/rad and kN·m/rad by block). The others condensed, the other DOFs of every floor free: lateral in X and in Y in
 * kN/m, torsional in kN·m/rad.
 */
/** A project the start screen remembers: where it is, its name, when it was last opened or saved, and a drawing of its plan. */
export interface RecentProjectEntry { path:string; name:string; openedAt:string; /** SVG markup, small. */ thumbnail?:string }
/** As listed: whether its file is still there. */
export interface RecentProject extends RecentProjectEntry { exists:boolean }
/** A linear time-history analysis of the model in memory: its records as pairs, m/s². */
export interface TimeHistoryRequest {
 model:StructuralModelReference;
 pairs:readonly import('@app-alba/structural-core/seismic/timeHistory/GroundMotion').GroundMotionPair[];
 /** E.030 48.5: 0.05 at most. */
 dampingRatio:number;
 /** Also each pair turned a quarter, x along Y. */
 rotate:boolean;
}
/**
 * A pushover of the model in memory: the cracking shear of each confined masonry wall, from the shear verification,
 * and the fundamental period of each direction, which shapes the E.030 distribution of the lateral forces.
 */
export interface PushoverRequest {
 model:StructuralModelReference;
 walls:readonly import('@app-alba/structural-core/domain/Pushover').PushoverWall[];
 /** v′m of the masonry, kPa, as the shear verification took it: the sill posts crack at their own Vm with it. */
 masonryShearStrength:number;
 periods:{x:number;y:number};
}
/** Results saved under another version are run again. */
export const PUSHOVER_RESULT_VERSION='pushover/2';
export interface PushoverAnalysisResult {
 calculationVersion:typeof PUSHOVER_RESULT_VERSION;
 /** +X and +Y. */
 runs:readonly import('@app-alba/structural-core/domain/Pushover').PushoverResult[];
 /** The share of each floor in the lateral force of each direction. */
 patterns:{x:Readonly<Record<string,number>>;y:Readonly<Record<string,number>>};
 /** The envelope of the walls, its source. */
 backbone:string;
 /** How the sill posts were taken, said to the engineer. */
 sills:string;
 targetRoofDrift:number;
 stopAtStrengthShare:number;
}
/** One run of a time-history already solved, asked again to replay it. */
export interface FloorMotionRequest {
 model:StructuralModelReference;
 pair:TimeHistoryRequest['pairs'][number];
 /** The scale the analysis gave the pair. */
 factor:number;
 orientation:import('@app-alba/structural-core/domain/TimeHistory').TimeHistoryRun['orientation'];
 dampingRatio:number;
 fundamentalPeriod:number;
}
/** Results saved under another version are run again. */
export const TIME_HISTORY_RESULT_VERSION='time-history/1';
export interface TimeHistoryResult {
 calculationVersion:typeof TIME_HISTORY_RESULT_VERSION;
 periods:readonly number[];
 fundamentalPeriod:number;
 scaling:import('@app-alba/structural-core/seismic/timeHistory/RecordScaling').RecordScalingResult;
 runs:readonly import('@app-alba/structural-core/domain/TimeHistory').TimeHistoryRunResult[];
 /** E.030 49.1: the mean of each run's maxima. */
 envelope:import('@app-alba/structural-core/seismic/timeHistory/TimeHistoryEnvelope').TimeHistoryEnvelope;
 /** 48.5 damping, 47.1 number of sets, 47.5 mean spectrum. */
 checks:readonly import('@app-alba/peru-rne').RuleResult[];
 /** 49.2: storey by storey and direction, against 1.25 times Table 14. */
 driftChecks:readonly import('@app-alba/peru-rne').RuleResult[];
}
export interface DiaphragmStiffnessResult {
 levelIds:readonly string[];
 full:readonly (readonly number[])[];
 lateralX:readonly (readonly number[])[];
 lateralY:readonly (readonly number[])[];
 torsional:readonly (readonly number[])[];
 /** What the unit loads at the masters measured, 3n × 3n in the order of `full`: the matrix it is the inverse of. */
 flexibility?:readonly (readonly number[])[];
}
export interface SectionMember {handle:string;ring:readonly Point2[]}
/** Transformed section of one wall, in drawing coordinates and model units. */
export interface TransformedSection {
 tag:string;direction:'x'|'y';
 polygon:readonly Point2[];centroid:Point2;
 properties:{area:number;as2:number;as3:number;i22:number;i33:number;torsion:number};
 /** The wall, its flanges and its columns before the transformation; each member names the plan object it is part of. */
 real?:{wall:readonly (readonly Point2[])[];flanges:readonly SectionMember[];columns:readonly SectionMember[];faces:readonly [number,number]};
}
/**
 * The section a lintel is analysed with, in model units: across it x, up it y, its top at y = 0. Its rectangle, or a T
 * or an L with the slab that collaborates with it, as the project's analysis options set.
 */
export interface LintelSection {
 id:string;tag:string;levelId:string;kind:'rectangle'|'L'|'T';
 width:number;depth:number;
 /** The thickness of slab its flange has on each side, 0 where it has none. */
 flanges:readonly [number,number];
 polygon:readonly Point2[];centroid:Point2;
 properties:{area:number;as2:number;as3:number;i22:number;i33:number;torsion:number};
}
export type AnalyticalBarKind='wall-x'|'wall-y'|'arm'|'lintel'|'sill'|'frame-column'|'frame-beam'|'frame-brace'|'frame-link'|'stair';
export interface AnalyticalFrame {
 id:string;kind:AnalyticalBarKind;levelId:string;wallId?:string;startNodeId?:string;endNodeId?:string;
 /** A frame member: the object it comes from, by its name in the plan. */
 memberId?:string;
 start:Point2&{z:number};end:Point2&{z:number};
 /** A wall pier's section as it is solved, in its plane: what its stresses are read with. Models prepared earlier do not have it. */
 inPlane?:{area:number;inertia:number};
 /** Rectangular member dimensions for display, around the bar: what is solved stays where it is solved. */
 section?:{width:number;depth:number;direction:'x'|'y';bottomOffset?:number;angle?:number};
}
/** What is actually analysed, in drawing coordinates (m). Results saved earlier do not have it. */
/** A shell of a wall modelled as shells: its nodes round it and where they are, its thickness. */
export interface AnalyticalPanel {
 id:string;wallId:string;levelId:string;direction:'x'|'y';thickness:number;
 nodeIds:readonly string[];corners:readonly {x:number;y:number;z:number}[];
}
export interface AnalyticalModelGraph {
 baseElevation:number;
 frames:readonly AnalyticalFrame[];
 /** The walls' shells, where the walls are shells. */
 panels?:readonly AnalyticalPanel[];
 masters:readonly (Point2&{levelId:string;z:number;nodeId?:string})[];
 supports:readonly (Point2&{z:number})[];
}
/** Geometry composition revision; older transformed sections must be regenerated. */
export const STRUCTURAL_MODEL_RESULT_VERSION='structural-model/sections-8';
export interface StructuralModelResult {
 graph?:AnalyticalModelGraph;
 calculationVersion?:string;
 rigidity?:import('@app-alba/structural-core/seismic/CenterOfRigidityService').CenterOfRigidityResult;
 preparationId:string;modelId:string;generatedAt:string;
 levels:readonly {id:string;elevation:number;centerOfMass?:Point2}[];
 walls:readonly AnalysisWallSummary[];
 sections:readonly TransformedSection[];
 /** Every lintel's section, sills apart; absent in results of earlier versions. */
 lintelSections?:readonly LintelSection[];
 counts:{nodes:number;walls:number;lintels:number;rigidArms:number};
 warnings:readonly string[];
}
export type StructuralModelActionResult={ok:true;data:StructuralModelResult}|{ok:false;message:string};

export interface StructuralAnalysisInput {
  settings: BuildingProjectSettings;
  geometry: ProjectGeometry;
  engines: readonly StructuralEngine[];
  preparationId:string;
  loadsPreparationId?:string;
}

export interface Point2 { x: number; y: number }

/** Per level, in drawing coordinates (m) and kN. */
export interface AnalysisLevelSummary {
  id: string;
  elevation: number;
  seismicWeightKN: number;
  centerOfMass: Point2;
  centerOfRigidity: Point2;
  /** From the centre of rigidity to the centre of mass. Results saved earlier do not have it. */
  naturalEccentricity?: Point2;
  lateralStiffness: { x: number; y: number };
  forceKN: number;
  storyShearKN: number;
  /** Shear of the modal cases by direction, scaled, when the analysis has them. */
  designStoryShearKN?: { x: number; y: number };
}

/** Wide-column pier of one story, in drawing coordinates (m). */
export interface AnalysisWallSummary {
  id: string;
  levelId: string;
  direction: 'x' | 'y';
  center: Point2;
  length: number;
  thickness: number;
}

/** Elastic drift of each wall from detailed ETABS results. */
export interface WallDriftRow { wallId: string; levelId: string; height: number; driftX: number; driftY: number }

export interface EngineCaseSummary {
  /** A design case of the modal analysis: magnitudes without sign. */
  modal?: boolean;
  /** It includes the accidental eccentricity of E.030; results saved earlier do not say. */
  accidentalTorsion?: boolean;
  /**
   * What the case is for: the earthquake of a direction alone, to understand the building (reference); a part another
   * is made of, such as the accidental torsion alone (component); another case the engineer ran, of patterns of both
   * (case); a combination he defined to design the walls with (design), or to look at (combination). Results saved
   * earlier do not say.
   */
  role?: 'reference' | 'component' | 'case' | 'design' | 'combination';
  /** The cases a combined one is made of, each with its factor. */
  terms?: readonly { caseId: string; factor: number }[];
  /** Its values are magnitudes, without sign: a combination of absolute values or an envelope. */
  unsigned?: boolean;
  details?:import('@app-alba/structural-core/domain/DetailedAnalysisResults').DetailedAnalysisResults;
  direction?:'x'|'y';
  caseId: string;
  converged: boolean;
  equilibriumError: number;
  levels: readonly SpatialLevelResponse[];
  wallActions: readonly WallStoryAction[];
  /** Every element's end forces, by the id of its bar in the model graph; results saved earlier do not have them. */
  elementForces?: readonly import('@app-alba/structural-core/results/ElementForces').ElementEndForces[];
  drifts: readonly WallDriftRow[];
  /** Storey displacements and elastic drifts, the same for every engine. Results saved earlier do not have them. */
  stories?: readonly import('@app-alba/structural-core').StoryDisplacementRow[];
}

export interface AnalysisFrameGeometry {id:string;levelId:string;wallId:string;start:Point2&{z:number};end:Point2&{z:number};local2:readonly [number,number,number];local3:readonly [number,number,number]}
export interface EngineSummary {
  frames?:readonly AnalysisFrameGeometry[];
  modes?:readonly import('@app-alba/structural-core/domain/ModalShape').ModalShape[];
  modal?:Omit<import('@app-alba/structural-core/domain/ModalSpectral').ModalSpectralResult,'cases'|'shapes'>;
  engine: string;
  cases: readonly EngineCaseSummary[];
  diagnostics: readonly string[];
}

/** Results of ProjectAnalysisWorkflow, reduced to what the interface presents. kN, m. */
export interface StructuralAnalysisResult {
  /** Identifies the solved analysis that the documentation stage publishes. */
  analysisId: string;
  modelId: string;
  generatedAt: string;
  seismic: {
    level: 'moderate' | 'severe';
    zoneFactor: number;
    useFactor: number;
    soilFactor: number;
    amplificationFactor: number;
    reductionFactor: number;
    periodSeconds: number;
    coefficient: number;
    seismicWeightKN: number;
    baseShearKN: number;
    /**
     * Directions of different adopted systems (E.030 22.1), each with its R, T, C and base shear; the fields above
     * are then X's. Absent in a building of one system.
     */
    directions?: Readonly<Record<'x' | 'y', { system: string; reductionFactor: number; periodSeconds: number; amplificationFactor: number; coefficient: number; baseShearKN: number }>>;
  };
  levels: readonly AnalysisLevelSummary[];
  walls: readonly AnalysisWallSummary[];
  engines: readonly EngineSummary[];
  comparison?: { allWithinTolerance: boolean; maximumRelativeDifference: number };
  /**
   * E.030's accidental eccentricity of each level and direction where its torsion is applied: the plan dimension across
   * the direction, the ratio taken of it, the eccentricity, the static force of the level and the moment F·e (m, kN, kN·m).
   * Results saved earlier do not have it.
   */
  accidentalTorsion?: readonly { levelId: string; direction: 'x' | 'y'; dimension: number; ratio: number; eccentricity: number; force: number; moment: number }[];
  warnings: readonly string[];
}

export type StructuralAnalysisActionResult =
  | { ok: true; data: StructuralAnalysisResult }
  | { ok: false; message: string };

export interface DocumentationRequest {
  settings: BuildingProjectSettings;
  analysisId: string;
  selection: { sections: boolean; tributary: boolean; metering: boolean };
}

export interface DocumentationResult { files: Readonly<Record<string, string>>; warnings: readonly string[] }

export type DocumentationActionResult =
  | { ok: true; data: DocumentationResult }
  | { ok: false; message: string };

export type FileActionResult<T> = { ok: true; path: string; data: T } | { ok: false; message: string; cancelled?: boolean };

export interface AlbaDesktopApi {
  /** With `documentId`, that open drawing is the one read from, until another is chosen or it is closed. */
  cadImportContext(action:'connect'|'refresh'|'disconnect'|'snapshot',documentId?:string):Promise<CadImportContextResult>;
  cadConnectionState():Promise<CadConnectionState>;
  verifyLocalShear(input:LocalShearRequest):Promise<{ok:true;data:LocalShearResult}|{ok:false;message:string}>;
  calculateBuildingMetering(input:BuildingVerificationRequest):Promise<BuildingVerificationActionResult>;
  verifyBuildingAxial(input:BuildingLoadsReference):Promise<BuildingVerificationActionResult>;
  calculateBuildingStructuring(input:BuildingStructuringRequest):Promise<BuildingStructuringActionResult>;
  isBuildingLoadsAvailable(input:BuildingLoadsReference):Promise<boolean>;
  runMasonryDesign(request:MasonryDesignRequest):Promise<MasonryDesignResponse>;
  runMasonryDesignBatch(requests:readonly MasonryDesignRequest[]):Promise<MasonryBatchResponse>;
  cancelMasonryDesign():Promise<void>;
  importMasonryDemands(request:MasonryImportRequest):Promise<MasonryImportResponse>;
  getMasonryAnalysisSources():Promise<MasonryAnalysisSnapshot[]>;
  getBridgeStatuses(): Promise<BridgeStatus[]>;
  getRuntimeInfo(): Promise<RuntimeInfo>;
  launchEtabsHost(): Promise<DesktopActionResult>;
  /** The installations of each CSI program, as detected last; detected the first time. */
  csiInstallations(): Promise<Record<CsiProgram, CsiInstallations>>;
  detectCsiInstallations(): Promise<Record<CsiProgram, CsiInstallations>>;
  /** The installation of the program every project opens from now on. */
  selectCsiInstallation(program: CsiProgram, executable: string): Promise<void>;
  importGeometry(request:GeometryImportRequest):Promise<GeometryImportActionResult>;
  calculateBuildingVerification(request: BuildingVerificationRequest): Promise<BuildingVerificationActionResult>;
  prepareStructuralModel(input:StructuralModelRequest):Promise<StructuralModelActionResult>;
  isStructuralModelAvailable(input:StructuralModelReference):Promise<boolean>;
  isAnalysisAvailable(analysisId:string):Promise<boolean>;
  runStructuralAnalysis(input: StructuralAnalysisInput): Promise<StructuralAnalysisActionResult>;
  generateDocumentation(request: DocumentationRequest): Promise<DocumentationActionResult>;
  /** Draws a prepared scene in the open AutoCAD drawing. */
  exportCad(request: import('./cadScene.js').CadExportRequest): Promise<import('./cadScene.js').CadExportResult>;
  /** Asks where to save a DWG; undefined when cancelled. */
  chooseDwgPath(defaultPath: string): Promise<string | undefined>;
  /** Where to print a sheet to: a PDF file, from a proposed path; undefined when cancelled. */
  choosePdfPath(defaultPath: string): Promise<string | undefined>;
  chooseIfcPath(defaultPath: string): Promise<string | undefined>;
  /** Asks where, and under what name, a CSI engine saves its model; `base` is the path proposed, without extension. Undefined when cancelled. */
  chooseModelPath(engine: CsiEngine, base: string): Promise<string | undefined>;
  /** Progress lines of the running workflow; returns the unsubscribe function. */
  onWorkflowProgress(listener: (progress: ProgressReport) => void): () => void;
  /** Whether the project has changes not yet saved, so closing the window can ask first. */
  reportUnsavedChanges(unsaved: boolean): void;
  /** The window is closing and the user chose to save first; returns the unsubscribe function. */
  onSaveBeforeClose(listener: () => void): () => void;
  /** Closes the window once what had to be saved is saved. */
  closeWindow(): Promise<void>;
  pickDirectory(current?: string): Promise<string | undefined>;
  /** Writes text files, UTF-8, into a folder the engineer picked; each by a plain name, none outside it. */
  writeTextFiles(request: { directory: string; files: readonly { name: string; content: string }[] }): Promise<FileActionResult<null>>;
  /** A file of a work of the budget program, from where the one given is; undefined when cancelled. */
  pickBudgetDatabase(current?: string): Promise<string | undefined>;
  saveProject(document: unknown, path?: string): Promise<FileActionResult<null>>;
  openProject(): Promise<FileActionResult<unknown>>;
  /** A project file known by its path, as from the recent list. */
  openProjectAt(path: string): Promise<FileActionResult<unknown>>;
  recentProjects(): Promise<readonly RecentProject[]>;
  rememberRecentProject(entry: Omit<RecentProjectEntry, 'openedAt'>): Promise<void>;
  forgetRecentProject(path: string): Promise<void>;
  openPath(path: string): Promise<void>;
  /** The project of the last session, as it was kept for the next one; undefined when there is none. */
  readAutosave(): Promise<unknown>;
  /** Keeps the open project for the next session, apart from the files the engineer saves. */
  writeAutosave(document: unknown): Promise<void>;
  /** Saves a recorded video where the user picks, under a name; its extension says its format. */
  saveVideo(video: { name: string; extension: 'mp4' | 'webm'; data: Uint8Array }): Promise<FileActionResult<null>>;
  /** Saves a table, as it is seen, to an .xlsx file the user picks. */
  saveTableWorkbook(table: { name: string; headers: readonly string[]; rows: readonly (readonly (string | number | null)[])[] }): Promise<FileActionResult<null>>;
  /** Several tables, a sheet each, in one workbook the engineer places; a sheet may be split in titled blocks and show set decimals. */
  saveWorkbook(book: WorkbookBook): Promise<FileActionResult<null>>;
  /** The calculation report, as data, composed to a PDF the engineer places; what it was composed from written beside it. */
  /** The PDF, and with `source` its editable Typst source in a folder beside it. */
  saveCalculationReport(report: { name: string; document: import('@app-alba/calculation-report').ReportDocument; source: boolean }): Promise<FileActionResult<{ source?: string }>>;
  /** The same report as a CivilMath sheet (.ict) the engineer places, its figures in a folder beside it. */
  saveCalculationReportIct(report: { name: string; document: import('@app-alba/calculation-report').ReportDocument }): Promise<FileActionResult<{ images?: string }>>;
  /** The same report as a Mathcad Prime sheet (.mcdx), made by CivilMath's ingecalc: how its regions went, and whether CivilMath found errors in it. */
  saveCalculationReportMcdx(report: { name: string; document: import('@app-alba/calculation-report').ReportDocument; mathcadMath: boolean }): Promise<FileActionResult<{ routes: MathcadRoutes; sheetErrors: boolean }>>;
  /** The force diagrams of the walls, in a Word file or as an image each in a folder the engineer picks. */
  saveWallForces(forces: WallForcesExport): Promise<FileActionResult<null>>;
  /** The sections of the walls and the lintels, their drawings and properties, in a Word file. */
  saveSections(report: CardsReport): Promise<FileActionResult<null>>;
  /**
   * The section dialogs of each wall and what it is assigned, photographed in the ETABS that is open, in a Word file: the
   * walls it does not have, and those it shows with other values than the project.
   */
  saveEtabsSections(report: { name: string; walls: readonly EtabsWallSection[] }): Promise<FileActionResult<{ missing: string[]; different: string[] }>>;
  /** The model open in ETABS: its cases and combinations, and which have results. */
  readEtabsModel(): Promise<EtabsModelResult>;
  /** Runs its analysis, which saves it, with the cases it has set to run. */
  analyzeEtabsModel(): Promise<EtabsModelResult>;
  /** That model in captures of ETABS itself, each part in a Word file of the folder that is chosen. */
  saveEtabsModel(request: EtabsModelRequest): Promise<FileActionResult<EtabsModelExport>>;
  /** A procedure explained step by step, in a Word file. */
  saveProcedureWord(report: { name: string; title: string; blocks: readonly ProcedureBlock[] }): Promise<FileActionResult<null>>;
  /** Ends a capture of ETABS after what it is on, without a file. */
  stopEtabsSections(): Promise<void>;
  /** Where ingecalc is, or why it is not found. */
  ingecalcStatus(): Promise<IngecalcStatus>;
  /** Asks for ingecalc.exe and keeps its path on this computer; `reset` goes back to looking where it is by default. */
  chooseIngecalc(reset?: boolean): Promise<IngecalcStatus>;
  /** How the workbooks look, as set on this computer, and how they start. */
  excelStyle(): Promise<{ style: ExcelStyle; defaults: ExcelStyle }>;
  /** Sets how the workbooks look from now on; without a style, as they start. */
  setExcelStyle(style?: ExcelStyle): Promise<ExcelStyle>;
  /** The font families installed on this computer, by name: those the calculation report can be set in. */
  installedFonts(): Promise<readonly string[]>;
  /** The calculation report as its pages would print, an SVG of each; nothing is written. */
  previewCalculationReport(document: import('@app-alba/calculation-report').ReportDocument): Promise<{ ok: true; pages: readonly string[] } | { ok: false; message: string }>;  /** Of the structural model in memory; it runs the unit loads only if the model step did not. */
  diaphragmStiffness(reference: StructuralModelReference): Promise<{ ok: true; data: DiaphragmStiffnessResult } | { ok: false; message: string }>;
  /** The types the project open in Revit offers to build the BIM model with. */
  revitCatalog(): Promise<{ ok: true; data: import('./bim.js').RevitCatalog } | { ok: false; message: string }>;
  /** Makes and loads into the open Revit project a rectangular concrete beam family sized by the parameters named; the catalog with it. */
  createRevitBeamFamily(request: { width: string; depth: string }): Promise<{ ok: true; data: import('./bim.js').RevitCatalog } | { ok: false; message: string }>;
  /** The BIM model into the project open in Revit, from the types chosen. */
  exportToRevit(request: { model: import('./bim.js').BimModel; choice: import('./bim.js').RevitChoice }): Promise<{ ok: true; data: import('./bim.js').RevitExportResult } | { ok: false; message: string }>;
  /** The project open in Revit to an IFC file at the path given, for Navisworks. */
  exportRevitIfc(request: { path: string }): Promise<{ ok: true; data: { document: string; path: string } } | { ok: false; message: string }>;
  /** The works of the budget program served at that address, to choose where the quantities go. */
  budgetProjects(connection: import('./budget.js').BudgetConnection): Promise<{ ok: true; data: readonly import('./budget.js').BudgetProject[] } | { ok: false; message: string }>;
  /** The budgets of a work of the program, with their partidas and the rules each has for ALBA's model of that code. */
  budgetBooks(request: { connection: import('./budget.js').BudgetConnection; projectId: string; modelCode: string }): Promise<{ ok: true; data: readonly import('./budget.js').BudgetBook[] } | { ok: false; message: string }>;
  /** The quantities of the model into a work of the budget program, as a new revision of ALBA's model there. */
  exportToBudget(capture: import('./budget.js').BudgetCapture): Promise<{ ok: true; data: import('./budget.js').BudgetCaptureResult } | { ok: false; message: string }>;
  /** The foundation into a new SAFE, left open with the model unsaved. */
  exportToSafe(request: { model: import('./safe.js').SafeFoundationModel }): Promise<{ ok: true; data: import('./safe.js').SafeExportResult } | { ok: false; message: string }>;
  runTimeHistory(request: TimeHistoryRequest): Promise<{ ok: true; data: TimeHistoryResult } | { ok: false; message: string }>;
  runPushover(request: PushoverRequest): Promise<{ ok: true; data: PushoverAnalysisResult } | { ok: false; message: string }>;
  floorMotion(request: FloorMotionRequest): Promise<{ ok: true; data: import('@app-alba/structural-core/domain/TimeHistory').FloorMotionHistory } | { ok: false; message: string }>;
  /** Text of the ground-motion files the engineer picks; undefined if cancelled. */
  pickRecordFiles(): Promise<readonly { name: string; text: string }[] | undefined>;
}

export const IPC_CHANNELS = {
  reportUnsavedChanges:'window:unsaved',
  saveBeforeClose:'window:save-before-close',
  closeWindow:'window:close',
  cadImportContext:'cad:import-context',
  cadConnectionState:'cad:connection-state',
  verifyLocalShear:'building:local-shear',
  calculateBuildingMetering:'building:metering',
  verifyBuildingAxial:'building:axial',
  calculateBuildingStructuring:'building:structuring',
  buildingLoadsAvailable:'building:loads-available',
  masonryRun:'design:masonry:run',masonryBatch:'design:masonry:batch',masonryCancel:'design:masonry:cancel',masonryImport:'design:masonry:import',masonrySources:'design:masonry:sources',
  bridgeStatuses: 'bridge:statuses',
  launchEtabsHost: 'bridge:launch-etabs-host',
  csiInstallations: 'bridge:csi-installations',
  detectCsiInstallations: 'bridge:detect-csi-installations',
  selectCsiInstallation: 'bridge:select-csi-installation',
  runtimeInfo: 'system:runtime-info',
  calculateBuildingVerification: 'analysis:calculate-building-verification',
  prepareStructuralModel:'model:prepare',
  importGeometry:'geometry:import',
  structuralModelAvailable:'model:available',
  analysisAvailable:'analysis:available',
  runStructuralAnalysis: 'analysis:run-structural',
  generateDocumentation: 'documentation:generate',
  exportCad: 'cad:export-scene',
  chooseDwgPath: 'cad:choose-dwg-path',
  choosePdfPath: 'cad:choose-pdf-path',
  chooseIfcPath: 'revit:choose-ifc-path',
  chooseModelPath: 'analysis:choose-model-path',
  workflowProgress: 'workflow:progress',
  pickDirectory: 'file:pick-directory',
  writeTextFiles: 'file:write-text-files',
  pickBudgetDatabase: 'budget:pick-database',
  saveProject: 'project:save',
  openProject: 'project:open',
  openProjectAt: 'project:open-at',
  recentProjects: 'project:recent',
  rememberRecentProject: 'project:remember',
  forgetRecentProject: 'project:forget',
  openPath: 'shell:open-path',
  saveTableWorkbook: 'table:save-workbook',
  saveVideo: 'video:save',
  readAutosave: 'autosave:read',
  writeAutosave: 'autosave:write',
  diaphragmStiffness: 'model:diaphragm-stiffness',
  revitCatalog: 'revit:catalog',
  createRevitBeamFamily: 'revit:create-beam-family',
  exportToRevit: 'revit:export',
  exportRevitIfc: 'revit:export-ifc',
  exportToSafe: 'safe:export',
  budgetProjects: 'budget:projects',
  budgetBooks: 'budget:books',
  exportToBudget: 'budget:export',
  saveWorkbook: 'workbook:save',
  saveCalculationReport: 'report:save-calculation',
  saveCalculationReportIct: 'report:save-calculation-ict',
  saveCalculationReportMcdx: 'report:save-calculation-mcdx',
  saveWallForces: 'report:save-wall-forces',
  saveSections: 'report:save-sections',
  saveEtabsSections: 'report:save-etabs-sections',
  stopEtabsSections: 'report:stop-etabs-sections',
  readEtabsModel: 'report:read-etabs-model',
  analyzeEtabsModel: 'report:analyze-etabs-model',
  saveEtabsModel: 'report:save-etabs-model',
  saveProcedureWord: 'report:save-procedure-word',
  ingecalcStatus: 'ingecalc:status',
  chooseIngecalc: 'ingecalc:choose',
  excelStyle: 'excel:style',
  setExcelStyle: 'excel:set-style',
  previewCalculationReport: 'report:preview-calculation',  installedFonts: 'fonts:installed',
  runTimeHistory: 'analysis:time-history',
  runPushover: 'analysis:pushover',
  floorMotion: 'analysis:floor-motion',
  pickRecordFiles: 'records:pick-files',
} as const;

/**
 * What the backend computes wherever it runs, on the desktop or on a server, by the channel it answers on: the
 * engineering itself, which needs no program installed beside it.
 */
export const COMPUTE_CHANNELS = {
  verifyLocalShear: IPC_CHANNELS.verifyLocalShear,
  calculateBuildingMetering: IPC_CHANNELS.calculateBuildingMetering,
  verifyBuildingAxial: IPC_CHANNELS.verifyBuildingAxial,
  calculateBuildingStructuring: IPC_CHANNELS.calculateBuildingStructuring,
  isBuildingLoadsAvailable: IPC_CHANNELS.buildingLoadsAvailable,
  calculateBuildingVerification: IPC_CHANNELS.calculateBuildingVerification,
  prepareStructuralModel: IPC_CHANNELS.prepareStructuralModel,
  isStructuralModelAvailable: IPC_CHANNELS.structuralModelAvailable,
  isAnalysisAvailable: IPC_CHANNELS.analysisAvailable,
  runStructuralAnalysis: IPC_CHANNELS.runStructuralAnalysis,
  diaphragmStiffness: IPC_CHANNELS.diaphragmStiffness,
  runTimeHistory: IPC_CHANNELS.runTimeHistory,
  runPushover: IPC_CHANNELS.runPushover,
  floorMotion: IPC_CHANNELS.floorMotion,
  runMasonryDesign: IPC_CHANNELS.masonryRun,
  runMasonryDesignBatch: IPC_CHANNELS.masonryBatch,
  cancelMasonryDesign: IPC_CHANNELS.masonryCancel,
  importMasonryDemands: IPC_CHANNELS.masonryImport,
  getMasonryAnalysisSources: IPC_CHANNELS.masonrySources,
} as const satisfies Partial<Record<keyof AlbaDesktopApi, string>>;

/** What only the desktop backend reaches: AutoCAD, ETABS, SAP2000, SAFE, Revit and the budget program, on the engineer's computer. */
export const INTEGRATION_CHANNELS = {
  cadImportContext: IPC_CHANNELS.cadImportContext,
  cadConnectionState: IPC_CHANNELS.cadConnectionState,
  importGeometry: IPC_CHANNELS.importGeometry,
  exportCad: IPC_CHANNELS.exportCad,
  generateDocumentation: IPC_CHANNELS.generateDocumentation,
  getBridgeStatuses: IPC_CHANNELS.bridgeStatuses,
  launchEtabsHost: IPC_CHANNELS.launchEtabsHost,
  csiInstallations: IPC_CHANNELS.csiInstallations,
  detectCsiInstallations: IPC_CHANNELS.detectCsiInstallations,
  selectCsiInstallation: IPC_CHANNELS.selectCsiInstallation,
  revitCatalog: IPC_CHANNELS.revitCatalog,
  createRevitBeamFamily: IPC_CHANNELS.createRevitBeamFamily,
  exportToRevit: IPC_CHANNELS.exportToRevit,
  exportRevitIfc: IPC_CHANNELS.exportRevitIfc,
  exportToSafe: IPC_CHANNELS.exportToSafe,
  budgetProjects: IPC_CHANNELS.budgetProjects,
  budgetBooks: IPC_CHANNELS.budgetBooks,
  exportToBudget: IPC_CHANNELS.exportToBudget,
} as const satisfies Partial<Record<keyof AlbaDesktopApi, string>>;

export const BACKEND_CHANNELS = { ...COMPUTE_CHANNELS, ...INTEGRATION_CHANNELS } as const;
export type ComputeMethod = keyof typeof COMPUTE_CHANNELS;
export type BackendMethod = keyof typeof BACKEND_CHANNELS;
export const COMPUTE_METHODS = Object.keys(COMPUTE_CHANNELS) as ComputeMethod[];

/** Where CivilMath's ingecalc is, the path the engineer set if any, or why it is not found. */
export interface IngecalcStatus { path?: string; configured?: string; reason?: string }
/** A table of a Word report: a row of values for each thing, under what they are all of when it has a title. */
export interface ReportTable { title?: string; columns: readonly { label: string; unit: string }[]; rows: readonly (readonly string[])[] }
/**
 * An element on its card of a Word report: its drawings, PNG images of a size in px, beside or below one another, and at
 * their right its values, by kind or in a table.
 */
export interface ReportCard {
  title: string; note: string; beside: boolean;
  /** Beside one another, each drawing has the room its width asks for instead of all the same. */
  fitted?: boolean;
  views: readonly { label: string; png: Uint8Array; width: number; height: number }[];
  groups: readonly { title: string; rows: readonly { label: string; value: string; unit: string }[] }[];
  table?: ReportTable;
}
/** A wall whose section is looked for in ETABS, by its tag, and what the model of the project gives it, in metres. */
export interface EtabsWallSection { tag: string; title: string; note: string; properties: TransformedSection['properties'] }
/** A part of a document that explains a procedure: a title, a text, an equation, a table or a figure. */
export type ProcedureBlock = import('@app-alba/report-word/reports/procedure/procedureWord').ProcedureBlock;
/** The model open in ETABS: its name, and its cases and combinations, with whether ETABS has their results. */
export interface EtabsOpenModel { name: string; cases: { name: string; kind: 'case' | 'modal' | 'combo'; ready: boolean }[] }
export type EtabsModelResult = { ok: true; model: EtabsOpenModel } | { ok: false; message: string };
/** The parts of the model that can be photographed in ETABS. */
export interface EtabsModelParts { views: boolean; materials: boolean; sections: boolean; diaphragms: boolean; loads: boolean; tables: boolean }
/** The Word files written, how many captures they have, and what could not be taken. */
export interface EtabsModelExport { files: string[]; images: number; notes: string[] }
/** What to photograph: its parts and, of some cases and combinations, their results. `walls`: the forces of every wall, a long table. */
export interface EtabsModelRequest { parts: EtabsModelParts; results?: { cases: readonly string[]; shapes: boolean; diagrams: boolean; plots: boolean; tables: boolean; walls: boolean } }
/** A Word report: what all its elements measure, in tables, and then the card of each. */
export interface CardsReport { name: string; summaries: readonly ReportTable[]; cards: readonly ReportCard[] }
/** The force diagrams of the walls: a Word report, or PNG images each under the title it is read with. */
export type WallForcesExport = { format: 'docx' } & CardsReport | { name: string; format: 'png'; figures: readonly { title: string; png: Uint8Array }[] };
/** The regions of a Mathcad sheet by how they went. */
export interface MathcadRoutes { nativa: number; congelada: number; imagen: number; texto: number; otras: number }

/** A table as the interface sees it, to be saved as a workbook of one sheet. */
export type WorkbookTable = Parameters<AlbaDesktopApi['saveTableWorkbook']>[0];
/** How every workbook looks: font, colours of headings, block titles and data rows (rrggbb), frames, printing and headings in view. */
export interface ExcelStyle { font: string; size: number; header: string; title: string; data: string; borders: boolean; orientation: 'portrait' | 'landscape'; fitWidth: boolean; freeze: boolean }
/** A cell of a workbook: a text, a number, or a number worked from others with its formula (see FormulaCell of report-excel). */
export type WorkbookCell = string | number | null | { value: number; formula?: string };
type WorkbookRow = readonly WorkbookCell[];
/** Several tables, a sheet each, in one workbook; a sheet may be split in titled blocks, each with its own headings and decimals, and be signed. With `formulas`, the numbers worked from others go as their formulas. */
export interface WorkbookBook {
  name: string; formulas?: boolean;
  sheets: readonly { name: string; headers: readonly string[]; rows: readonly WorkbookRow[];
    sections?: readonly { title: string; rows: readonly WorkbookRow[]; headers?: readonly string[]; decimals?: readonly (number | null)[]; cellDecimals?: readonly (readonly (number | null)[])[]; dataRows?: number }[];
    decimals?: readonly (number | null)[]; thousands?: boolean; signature?: readonly string[] }[];
}
/** Several tables, a sheet each, to be saved as one workbook. */
export type Workbook = WorkbookBook;
/** The files the backend builds for the platform to place: a workbook, or the calculation report as a PDF. */
export type BuiltFileKind = 'table-workbook' | 'workbook' | 'calculation-report';

/** What the platform the interface runs on reaches besides the computations, so it offers only what it can do. */
export interface PlatformCapabilities {
  /** AutoCAD open on the same computer: importing the geometry, drawing plans, the documentation. */
  autocad: boolean;
  /** Revit open on the same computer. */
  revit: boolean;
  /** ETABS, SAP2000 and SAFE installed on the same computer. */
  csi: boolean;
  /** Folders and files of the computer by their path: the results folder, opening a file where it is. */
  localFiles: boolean;
}

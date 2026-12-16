import { orthogonalGridLines } from './references/gridLines.js';
import { analysisCombinations } from './seismicCombinations.js';
import { casesToRun, loadPatterns } from './analysisCases.js';
import { localizeProjectSettings } from './localCoordinates.js';
import { analysisSystems } from './structuralSystem.js';
import { objectInputs } from './objectMaterials.js';
import { withLiveCoatingFaces, withoutDeletedCoatingFaces } from './coatingReferences.js';
import { CURRENT_E030_EDITION, isE030EditionId, STRUCTURAL_SYSTEMS } from '@app-alba/peru-rne';
import { normalizeNumberFormat, type NumberFormatSettings } from '@app-alba/engineering-units';
import type { ForceLengthUnits, TemperatureUnit } from '@app-alba/engineering-units';
import type { MaterialCatalog } from '@app-alba/structural-core/materials/MaterialCatalog';
import { NO_PLAN_EDITS, type PlanEdits, type ProjectGeometry } from '@app-alba/analysis-core/geometry/ProjectGeometry';
import {currentSlabBuilding,migrateSlabPanelSettings,withoutRepeatedSlabContours} from './slabPanels.js';
import {analysisLevels,foldRoof,withoutRoofSources} from './stairBox.js';
import {withLintelDepthsOfTheirOwn} from './objectHeights.js';
import {planObjects} from './geometry.js';
import { migratedWallEdits } from './masonryPlan.js';
import { tributaryLayersByWall } from './tributaryLayers.js';
import type { DesignMaterials } from '@rolandoauqui99/masonry-design';
import { adoptCoatingMaterials, migrateLegacyPlaster } from './legacyLoads.js';
import { finishesFromCoatings } from './finishAssignments.js';
import { stairModelInputs } from './stairs.js';
import { migrateLegacyMaterials, modelMaterials, normalizeMasonryStrengths, verificationInput, type LegacyMaterialSettings } from './materials.js';
import type {
  BuildingProjectSettings,
  BuildingVerificationInput,
  BuildingStructuringResult,
  BuildingStructuringInput,
  BuildingVerificationResult,
  DocumentationResult,
  ProjectBuilding,
  StructuralAnalysisResult,
  StructuralModelResult,
  StructuralEngine,
} from '../../shared/contracts.js';

/** Display and report units; the model and its results are always stored in kN–m. */
export interface UnitPreferences extends ForceLengthUnits {
  readonly temperature: TemperatureUnit;
}

export const DEFAULT_UNITS: UnitPreferences = { force: 'kN', length: 'm', temperature: 'C' };

/** Everything the engineer configures. Edited only through the specialized dialogs. */
type ReportPageSettings = import('@app-alba/calculation-report').ReportPage;
/** The page of the calculation report as the project keeps it: only what the engineer changed, each part on its own. */
export type StoredReportPage = Partial<Pick<ReportPageSettings, 'paper' | 'accent' | 'rules' | 'tableColor' | 'plans'>> & {
  margins?: Partial<ReportPageSettings['margins']>;
  fonts?: { [Role in keyof ReportPageSettings['fonts']]?: Partial<ReportPageSettings['fonts'][Role]> };
  header?: Partial<ReportPageSettings['header']>;
  footer?: Partial<ReportPageSettings['footer']>;
};

export interface ProjectSettings {
  /** Removed detected panels, keyed by their stable geometric identity. */
  deletedSlabPanels?:readonly string[];
  importedLayerStyles?:import('../../shared/contracts.js').ImportedLayerStyles;
  drawingLayers?:import('@app-alba/editor-core').DrawingLayers;
  slabConfigurationVersion?:1|2;
  /** Infer slab panels only when no explicit slab source is available. */
  autoDetectSlabs?:boolean;
  /** E.070: the walls of the first storey are taken as cracked. A criterion of the shear check, not a datum of the building. Unset: yes. */
  firstStoryCracked?:boolean;
  /** What goes to AutoCAD and on which layers; unset, the defaults. */
  cadExport?: Partial<import('./cadExport/cadExportSettings.js').CadExportSettings>;
  /** The colours of the force diagrams of the walls, on screen and exported; each unset, the theme's. */
  wallForceColors?: import('../workspace/wallForceColors.js').WallForceColors;
  /** The stiffness matrices last sent to Excel; unset, none. */
  stiffnessExport?: { matrices: readonly string[]; procedure?: boolean };
  /** The parts of the metering last sent to Excel; unset, none. */
  meteringExport?: { parts: readonly import('../workspace/meteringSheets.js').MeteringPart[] };
  /** Whether the workbooks exported go with the formulas their numbers come from, where they have them; unset, values only. */
  excelFormulas?: boolean;
  /** Who the project is for, where it is built and who is responsible for it, as the engineer gave them; each optional. */
  projectInfo?: { owner?: string; location?: string; engineer?: string; license?: string; date?: string; revision?: string };
  /** The chapters of the calculation report last generated, unset all of them; its page, each setting unset as it starts; and a logo, its bytes in base64. */
  calculationReport?: {
    chapters?: readonly string[];
    /** What the engineer set of each chapter, by chapter and option; one not set is as it starts. */
    options?: Readonly<Record<string, Readonly<Record<string, boolean | string>>>>;
    page?: StoredReportPage;
    logo?: { data: string; format: 'png' | 'jpg' };
    /** Whether its Typst source is saved beside the PDF; unset, only the PDF. */
    source?: boolean;
    /** Whether the Mathcad sheet sets its formulas in Mathcad's own style; unset, CivilMath's. */
    mathcadMath?: boolean;
    /** The authors under its title (APA), one by one. */
    authors?: readonly string[];
    /** What the engineer writes of it: its abstract, introduction, purpose and discussion; one left empty is not reported. */
    texts?: Partial<Record<import('../workspace/calculationReport/chapters.js').ReportTextId, string>>;
  };
  /** The Revit types last exported from, by family and name, and the parameters of a section; unset, none yet. */
  revitExport?: { types: Partial<Record<string, { family: string; name: string }>>; width: string; depth: string; ifc?: string };
  /** The 4D for Navisworks: when the work starts, how many days a week are worked, the daily outputs changed (by item code) and the folder. */
  navisworksExport?: { start?: string; perWeek?: 5 | 6; outputs?: Readonly<Record<string, number>>; directory?: string };
  /** The masonry units the walls are laid with, by their size; unset, none. */
  masonryUnits?: readonly import('./masonryUnits.js').MasonryUnit[];
  /** The finishes of the building and where each is done; unset, none defined. */
  finishes?: import('../../shared/contracts.js').ProjectFinishes;
  /** Where the quantities last went in the budget program: its service, the work's file and the work; unset, none yet. */
  budgetExport?: { url: string; database: string; projectId?: string; budgetId?: string };
  /** The load patterns, as in SAP2000: the earthquake of each direction and its accidental torsion; unset, those it starts with. */
  loadPatterns?: readonly import('./analysisCases.js').LoadPattern[];
  /** The analysis cases of step 6, as in SAP2000; unset, each load pattern alone. */
  analysisCases?: readonly import('./analysisCases.js').AnalysisCase[];
  /** The combinations of the seismic cases the engineer defined; unset, those the project starts with. */
  seismicCombinations?: readonly import('./seismicCombinations.js').SeismicCombination[];
  /** strict: a step runs only after the one before is conforming; free: after it has current results, whatever they say. Unset: strict. */
  workflowMode?: 'strict' | 'free';
  /**
   * Sections of the frame members that are not a plain rectangle of the drawing, by handle: a beam's depth, or the
   * properties of a general section (a steel profile), in model units. Part of the plan (section 'geometry').
   */
  frameSections?: Readonly<Record<string, import('@app-alba/structural-core').FrameSectionInput>>;
  /** The colours the tributary areas of each wall are drawn among; unset, colours as far apart as can be. */
  tributaryPalette?: readonly string[];
  /** Saved views and how they are laid out. A view holds how to look, never what is looked at. */
  views?: readonly import('./views/projectViews.js').ProjectView[];
  /** The architecture of a generated house, only to look at: drawn in its view and beneath the plan. */
  architecture?: import('./house/houseArchitecture.js').HouseArchitecture;
  viewLayout?: import('./views/projectViews.js').ViewLayout;
  /** The storeys of the objects not of the typical floor, by handle (a slab, by panel). */
  objectLevels?: Readonly<Record<string, import('./objectLevels.js').ObjectLevels>>;
  /** The height of each parapet of the roof, by handle; absent, the typical one (PARAPET_HEIGHT). */
  parapetHeights?: Readonly<Record<string, number>>;
  /** How each parapet of the roof is braced, by handle; absent, a cantilever (PARAPET_BRACING). */
  parapetBracing?: Readonly<Record<string, import('./parapets.js').ParapetBracing>>;
  /** Holes hosted by walls and slabs. */
  openings?: readonly import('./openings.js').Opening[];
  /** The stairs, on the walls and beams that carry them. */
  stairs?: readonly import('./stairs.js').ProjectStair[];
  /** Shared definitions of elements, and which type each instance is, by handle. */
  elementTypes?: readonly import('./elementTypes.js').ElementType[];
  objectTypes?: Readonly<Record<string, string>>;
  /** Explicit constructive relations: ends of members that follow their hosts. */
  objectRelations?: readonly import('./objectRelations.js').ObjectRelation[];
  /** Structural axes of the building, and the objects explicitly tied to them. No calculation reads them. */
  grids?: readonly import('./references/structuralGrids.js').StructuralGrid[];
  gridConstraints?: readonly import('./references/structuralGrids.js').GridConstraint[];
  /** Permanent dimensions, by reference to what they measure. */
  dimensions?: readonly import('./references/planDimensions.js').PlanDimension[];
  /** E.030 22.1, the system of each direction; projects saved before it are masonry in both (structuralSystem.ts). */
  structuralSystem?: import('./structuralSystem.js').StructuralSystemSelection;
  /** Records of the linear time-history analysis, m/s², and how it runs. */
  timeHistory?: TimeHistorySettings;
  /** How the elastic wall forces are treated before the shear check. Unset: as the analysis gives them. */
  elasticForces?:import('@app-alba/building-analysis').ElasticForceAdjustment;
  /** Round bars the design may use, each catalog with its steel. Unset: the default catalog. */
  barCatalogs?:readonly import('./barCatalogs.js').BarCatalog[];
  /** The engineer's decisions for confinement design; the rest comes from the project and the code. */
  confinementCriteria?:import('./confinementCriteria.js').ConfinementCriteria;
  /** Sections and cages the engineer set by hand, by element: verified in place of the automatic search. */
  confinementEdits?:Readonly<Record<string,import('./confinementCage.js').ConfinementEdit>>;
  /** Explicit functions assigned by the editor, independent of visual layers. */
  structuralRoles?:Readonly<Record<string,string>>;
  id: string;
  units: UnitPreferences;
  building: ProjectBuilding;
  /** Imported geometry in the project's fixed local XY reference; no live CAD connection is needed. */
  geometry?: ProjectGeometry;
  /** What was done to the plan in the application, applied over the import. */
  planEdits: PlanEdits;
  /** Single source of material properties and their assignment to element groups. */
  materials: MaterialCatalog;
  seismic: BuildingProjectSettings['seismic'];
  /** What the model takes as the section properties of each wall. */
  wallSections: NonNullable<BuildingProjectSettings['wallSections']>;
  /** How numbers are shown; never part of a calculation. */
  numberFormat: NumberFormatSettings;
  /** How flanges and transformed columns are laid across each wall in its section. */
  sectionPlacement: NonNullable<BuildingProjectSettings['sectionPlacement']>;
  /** The slab analysed with each lintel; absent, each lintel is its rectangle alone. */
  lintelSlab?: BuildingProjectSettings['lintelSlab'];
  /** The window sills built with the walls, by handle; the others are isolated from them by joints, as E.070 asks. */
  integratedSills?: BuildingProjectSettings['integratedSills'];
  transverseLengthFormula?: BuildingProjectSettings['transverseLengthFormula'];
  documents: BuildingProjectSettings['documents'];
  engines: readonly StructuralEngine[];
  documentation: { sections: boolean; tributary: boolean; metering: boolean };
  /** What the soil study gives and how the foundation rests on the soil (E.050); absent until it is set. */
  soil?: import('./foundations/soil.js').SoilSettings;
  /** How the slabs are built and designed, besides what each panel sets. */
  slabs?: Partial<import('./slabs/slabSettings.js').SlabSettings>;
}

/** Independently versioned groups of inputs; a job is stale when one it read has changed. */
/** A wall works in its plane: section area times its shape factor, and next to nothing about the other axis. */
export const DEFAULT_WALL_SECTIONS: ProjectSettings['wallSections'] = { inPlaneShearArea: 'effective', weakAxisInertia: 'factor', weakAxisShearArea: 'factor', weakAxisFactor: 1e-8 };

export const INPUT_SECTIONS = ['project', 'geometry', 'materials', 'modeling', 'presentation', 'loads', 'seismic', 'analysis', 'cracking', 'elastic-forces', 'workflow', 'export', 'time-history', 'system', 'references', 'documents', 'design', 'design-edits', 'units', 'soil', 'combinations', 'finishes'] as const;

export interface TimeHistorySettings {
  /** E.030 48.5: 0.05 at most. */
  dampingRatio: number;
  /** Also each pair turned a quarter. */
  rotate: boolean;
  pairs: readonly import('@app-alba/structural-core/seismic/timeHistory/GroundMotion').GroundMotionPair[];
}
export const DEFAULT_TIME_HISTORY: TimeHistorySettings = { dampingRatio: 0.05, rotate: true, pairs: [] };
export type InputSection = (typeof INPUT_SECTIONS)[number];
export type Revisions = Readonly<Record<InputSection, number>>;

export type JobId = 'local-shear' | 'geometry' | 'metering' | 'structuring' | 'model' | 'verification' | 'analysis' | 'time-history' | 'pushover' | 'confinement' | 'documentation';

/** One verified confinement element, as reported by the design engine. */
export interface ConfinementElementRecord {
  id: string;
  kind: string;
  wallId: string;
  levelId: string;
  status: 'VERIFIED' | 'REJECTED' | 'INCOMPLETE';
  /** What is designed, as listed: "Solera", "Columnas de extremo 130x250". */
  label?: string;
  /** Section, bars and stirrup chosen. */
  summary?: string;
  /** Why it has no design. */
  message?: string;
  /** What a design that holds still asks of the model: a section wider than drawn, say. */
  note?: string;
  /** Section and longitudinal steel chosen, in mm and mm²: what makes one design larger than another. */
  section?: import('@rolandoauqui99/masonry-design').SectionShape;
  steelArea?: number;
  /** The design worked step by step for the case that asks it most (E.070 Table 11, 27.3–27.4), in the units of the designs. */
  procedure?: import('@app-alba/masonry-design-integration').ConfinementProcedure;
  /** Columns of the plan the design is for, to find those that walls share. */
  columns?: readonly string[];
  /** The lintel of the plan a lintel design is for. */
  lintel?: string;
  /** A wall's foundation worked step by step, in the units of the model. */
  footingProcedure?: import('./foundations/foundationDesign.js').FoundationProcedure;
  /** A slab panel's design worked step by step, in the units of the model. */
  slabProcedure?: import('./slabs/slabDesign.js').SlabProcedure;
  /** A wall's foundation as designed: its footing and sobrecimiento. */
  foundation?: import('./foundations/foundationDesign.js').FoundationDetail;
  /** A slab panel as designed: its section and its bars. */
  slab?: import('./slabs/slabDesign.js').SlabDetail;
  /** Where the element stands in its wall, to draw it. */
  place?: import('./confinementDetail.js').ConfinementPlace;
  /** The reinforcement chosen, as placed by the design, to draw it. */
  detail?: import('./confinementDetail.js').ConfinementDetail;
  /** The cage of the design, as the engineer would set it: what an edit starts from. */
  cage?: import('@rolandoauqui99/masonry-design').CageSpecification;
  /** Set by the engineer, not found by the search. */
  manual?: boolean;
  /** A column common to several walls (E.070 26.1 a): the walls it serves. */
  walls?: readonly string[];
  /** Of those walls, the ones that see a common element turned: its depth runs across them, its width along. */
  turned?: readonly string[];
  /** A common column cast as one where walls cross, an L, a T or a cross: its section joins a rectangle along each wall. */
  shape?: 'L' | 'T' | '+';
}

export interface JobData {
  'local-shear':import('../../shared/contracts.js').LocalShearResult;
  'time-history':import('../../shared/contracts.js').TimeHistoryResult;
  pushover:import('../../shared/contracts.js').PushoverAnalysisResult;
  geometry:{entityCount:number};
  metering:BuildingVerificationResult;
  structuring:BuildingStructuringResult;
  model:StructuralModelResult;
  verification: BuildingVerificationResult;
  analysis: StructuralAnalysisResult;
  confinement: { elements: readonly ConfinementElementRecord[] };
  documentation: DocumentationResult;
}

export interface JobRecord<T> {
  runId: string;
  finishedAt: string;
  /** Input revisions read by the run. */
  inputs: Partial<Revisions>;
  /** Run ids of the upstream jobs it consumed. */
  upstream: Partial<Record<JobId, string>>;
  data: T;
}

export type JobRecords = { readonly [K in JobId]?: JobRecord<JobData[K]> };

export interface ProjectDocument {
  format: 'app-alba/project';
  version: 1;
  settings: ProjectSettings;
  revisions: Revisions;
  jobs: JobRecords;
}

export function createProjectDocument(settings: ProjectSettings): ProjectDocument {
  return {
    format: 'app-alba/project',
    version: 1,
    settings,
    revisions: Object.fromEntries(INPUT_SECTIONS.map((section) => [section, 0])) as Record<InputSection, number>,
    jobs: {},
  };
}

/**
 * Accepts only documents written by this application; results are kept as saved. Documents from
 * earlier versions are migrated: units default to kN–m, plaster becomes a coating and material
 * properties move to the catalog (`legacyDesign` supplies those that only the design window held).
 */
export function parseProjectDocument(value: unknown, legacyDesign?: DesignMaterials): ProjectDocument {
  if (!value || typeof value !== 'object') throw new Error('El archivo no contiene un proyecto.');
  const document = value as Partial<ProjectDocument>;
  if (document.format !== 'app-alba/project' || document.version !== 1) throw new Error('Formato de proyecto no reconocido.');
  if (!document.settings?.building || !document.revisions || !document.jobs) throw new Error('El proyecto está incompleto.');
  // A saved system must be one of Table 10; a project saved before it has none and is read as masonry (structuralSystem.ts).
  const system=document.settings.structuralSystem as Partial<Record<'x'|'y',unknown>>|undefined;
  const adopted=(system as {adopted?:Partial<Record<'x'|'y',unknown>>}|undefined)?.adopted;
  if(system!==undefined&&(!(['x','y'] as const).every(direction=>STRUCTURAL_SYSTEMS.some(item=>item.id===system[direction]))||(adopted!==undefined&&!(['x','y'] as const).every(direction=>adopted[direction]===undefined||STRUCTURAL_SYSTEMS.some(item=>item.id===adopted[direction])))))throw new Error('El sistema estructural del proyecto no es uno de los sistemas de la E.030.');
  if(document.settings.deletedSlabPanels!==undefined&&(!Array.isArray(document.settings.deletedSlabPanels)||document.settings.deletedSlabPanels.some(id=>typeof id!=='string'||!id)))throw new Error('La lista de losas eliminadas no es válida.');
  const { wallEdits, ...saved } = document.settings as ProjectSettings & { wallEdits?: Parameters<typeof migratedWallEdits>[1] };
  // Earlier projects declared the plan area; it is now measured from the plan.
  // The first-storey criterion was briefly kept with the building; it belongs to the shear check.
  const { floorAreaM2: _declaredArea, firstStoryCracked: crackedBefore, ...building } = saved.building as ProjectSettings['building'] & { floorAreaM2?: number; firstStoryCracked?: boolean };
  if (crackedBefore !== undefined && saved.firstStoryCracked === undefined) (saved as ProjectSettings).firstStoryCracked = crackedBefore;
  // Forces are always applied at the calculated centre of mass. Results obtained at the one ETABS reports must not stand.
  const { application: forcesAt, ...seismic } = (saved.seismic ?? {}) as ProjectSettings['seismic'] & { application?: string };
  const current = migrateSettings({ ...saved, ...(saved.seismic ? { seismic } : {}), building, sectionPlacement: saved.sectionPlacement ?? 'adjacent', numberFormat: normalizeNumberFormat(saved.numberFormat), wallSections: saved.wallSections ?? DEFAULT_WALL_SECTIONS, units: saved.units ?? DEFAULT_UNITS, planEdits: saved.planEdits ?? NO_PLAN_EDITS }, legacyDesign);
  const previousCoordinates = migrateSlabPanelSettings(wallEdits?.length && !saved.planEdits ? { ...current, planEdits: migratedWallEdits(current, wallEdits) } : current);
  const localized = localizeProjectSettings(previousCoordinates);
  const coordinatesChanged = localized !== previousCoordinates;
  // The repeated contours gave a single panel: taking them out changes no result.
  // An opened project has no undo: the coating faces of what was deleted are dropped, as the calculations already did.
  const cleaned = withoutDeletedCoatingFaces(tributaryLayersByWall(withoutRepeatedSlabContours(localized), [document.jobs?.verification, document.jobs?.metering]));
  const settings = withLintelDepthsOfTheirOwn(cleaned, planObjects(cleaned).filter((object) => object.category === 'lintel').map((object) => object.handle));
  // Sections added after a project was saved start at revision 0.
  const { output: _output, ...kept } = document.revisions as typeof document.revisions & { output?: number };
  const revisions = { ...Object.fromEntries(INPUT_SECTIONS.map((section) => [section, 0])), ...kept,
    ...(forcesAt === 'etabs-center-of-mass' ? { analysis: (document.revisions.analysis ?? 0) + 1 } : {}) };
  if(document.settings.slabConfigurationVersion!==2 || coordinatesChanged)revisions.geometry+=1;
  const migrated = { ...document, settings, revisions, ...(coordinatesChanged ? {jobs: {}} : {}) };
  for (const section of INPUT_SECTIONS) {
    if (!Number.isInteger(migrated.revisions[section])) throw new Error(`Revisión inválida: ${section}.`);
  }
  return migrated as ProjectDocument;
}

/** What the calculations read of the project's building: only what stands in the model now. */
export function projectVerificationInput(settings: ProjectSettings): BuildingVerificationInput {
  // A stair box on the roof is no storey: carried to the roof as permanent loads.
  return foldRoof(settings, verificationInput(withLiveCoatingFaces(currentSlabBuilding(settings), settings), settings.materials, objectInputs(settings)));
}

/**
 * What the backend reads of the project; the files it writes go to the folder chosen when they are written, and the
 * model of each CSI engine to the file chosen for it.
 */
export function toBuildingProjectSettings(settings: ProjectSettings, outputDirectory = '', models?: BuildingProjectSettings['models']): BuildingProjectSettings {
  return {
    id: settings.id,
    ...(settings.geometry?.localOrigin ? {coordinateSystem: 'local-plan' as const} : {}),
    building: projectVerificationInput(settings),
    ...modelMaterials(settings.materials),
    // The adopted system of each direction reaches the analysis only when it is not E.070 masonry in both.
    seismic: { ...settings.seismic, ...(analysisSystems(settings) ? { structuralSystems: analysisSystems(settings)! } : {}),
      // The cases step 6 runs, and the combinations written with them to ETABS and SAP2000.
      patterns: loadPatterns(settings), cases: casesToRun(settings), combinations: analysisCombinations(settings) },
    sectionPlacement: settings.sectionPlacement,
    ...(settings.transverseLengthFormula ? {transverseLengthFormula:settings.transverseLengthFormula} : {}),
    numberFormat: settings.numberFormat,
    ...(settings.grids?.length ? { grids: orthogonalGridLines(settings.grids) } : {}),
    wallSections: settings.wallSections,
    ...(settings.lintelSlab ? { lintelSlab: settings.lintelSlab } : {}),
    ...(settings.integratedSills?.length ? { integratedSills: settings.integratedSills } : {}),
    // The stairs that are part of the structure, as the model takes them.
    ...(stairModelInputs(settings).length ? { stairs: stairModelInputs(settings) } : {}),
    outputDirectory,
    ...(models && Object.keys(models).length ? { models } : {}),
    reportUnits: { force: settings.units.force, length: settings.units.length },
    documents: settings.documents,
  };
}

type LegacySettings = ProjectSettings & Partial<Pick<LegacyMaterialSettings, 'wallMaterial' | 'lintelMaterial'>> & {
  building: ProjectBuilding & LegacyMaterialSettings['building'] & { masonryShearStrengthMpa?: number };
};

function migrateSettings(stored: ProjectSettings, legacyDesign: DesignMaterials | undefined): ProjectSettings {
  // The results folder a project once kept: each file is now written where it is asked for.
  const { wallMaterial, lintelMaterial, outputDirectory: _outputDirectory, ...settings } = stored as LegacySettings & { outputDirectory?: string };
  const legacyBuilding = settings.building;
  const coated = legacyBuilding.specificWeights ? migrateLegacyPlaster(legacyBuilding as unknown as BuildingVerificationInput) : legacyBuilding;
  const { masonryUnit: _unit, specificWeights: _weights, masonryStrengthMpa: _fm, masonryShearStrengthMpa: _vm, includeBondBeams: _bondBeams, wallCoatings, ...building } = coated as LegacySettings['building'] & { includeBondBeams?: boolean };
  let materials: MaterialCatalog;
  if (settings.materials) materials = normalizeMasonryStrengths(settings.materials);
  else if (legacyDesign) materials = migrateLegacyMaterials({ building: legacyBuilding, ...(wallMaterial ? { wallMaterial } : {}), ...(lintelMaterial ? { lintelMaterial } : {}) }, legacyDesign);
  else throw new Error('Faltan los materiales del diseño de confinamientos para migrar el proyecto.');
  // Coatings that stored γ inline now reference a catalog material with that γ.
  const adopted = adoptCoatingMaterials((wallCoatings ?? []) as Parameters<typeof adoptCoatingMaterials>[0], materials);
  // A project without finishes takes them from its coatings of mortar.
  return finishesFromCoatings({ ...settings, building: { ...building, seismicParameters: migrateE030Edition(building.seismicParameters), wallCoatings: adopted.coatings }, materials: adopted.catalog }, adopted.catalog);
}

/** Projects saved before the edition was chosen were calculated with the one in force then; one this program does not implement cannot be opened. */
function migrateE030Edition(stored: ProjectBuilding['seismicParameters']): ProjectBuilding['seismicParameters'] {
  const edition = (stored as { edition?: unknown }).edition ?? CURRENT_E030_EDITION;
  if (!isE030EditionId(edition)) throw new Error(`El proyecto usa la E.030 ${String(edition)}, que esta versión del programa no implementa.`);
  return { ...stored, edition };
}

/** Stage 1 deliberately reads no material properties, loads or slab metering assignments. */
export function toStructuringInput(settings:ProjectSettings):BuildingStructuringInput {
 const building=currentSlabBuilding(settings),floor=building.typicalFloor;
 return {levels:analysisLevels(settings,building.levels),seismicParameters:building.seismicParameters,...(building.drawingLengthUnit?{drawingLengthUnit:building.drawingLengthUnit}:{}),
  typicalFloor:{sources:withoutRoofSources(floor.sources),...(floor.closureTolerance===undefined?{}:{closureTolerance:floor.closureTolerance}),...(floor.contactTolerance===undefined?{}:{contactTolerance:floor.contactTolerance})},
  ...(({ objectMaterials, masonryElasticModulus, objectLevels }) => ({ ...(objectMaterials ? { objectMaterials } : {}), ...(masonryElasticModulus === undefined ? {} : { masonryElasticModulus }), ...(objectLevels ? { objectLevels } : {}) }))(objectInputs(settings))};
}

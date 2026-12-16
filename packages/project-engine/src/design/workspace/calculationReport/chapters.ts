/**
 * The chapters of the calculation report. Each reads only the current results of its step, through the same tables
 * the application shows (RESULT_TABLES) whenever it has one, and quotes the provision each check applies; none
 * computes anything of its own. How the report is written, its page, its tables, its figures and its mathematics, is
 * the calculation-report package's.
 */
import { NumberFormatter, type ConsistentDimension } from '@app-alba/engineering-units';
import { structuralSystem, type RuleResult, type RuleStatus, type StructuralSystem } from '@app-alba/peru-rne';
import type { BuildingPlanGeometry } from '@app-alba/building-analysis';
import {
  blockedTable, e030Provisions, gallery, modelIsometricSvg, modelPlanSvg, planAspect, planFigure, sectionSvg, facts, heading, lineChartSvg, paragraph, planSvg, procedure, procedureEquation, provision, PROVISIONS, type ProcedureCheck,
  storeySteps, svgFigure, table, tributarySvg, GREYS, RATIO_COLORS, type Block, type ChartSeries, type HeaderGroup, type PlanColors, type SlabSpan, type ModelBarKind, type ReportModel,
} from '@app-alba/calculation-report';
import { mainAxisAngle, readableAngle } from '@app-alba/analysis-core';
import { slabRegimeResolver } from '@app-alba/analysis-core/analysis/tributary/SlabPanelAssignments';
import { e030SpectrumFunction } from '@app-alba/structural-core/seismic/E030DesignSpectrum';
import type { CalculationProcedure, ProcedureValue } from '@app-alba/structural-core/verification/CalculationProcedure';
import type { EngineeringUnitsValue } from '../../features/units/displayUnits.js';
import { projectVerificationInput, type ConfinementElementRecord, type JobRecords, type ProjectSettings } from '../../project/ProjectDocument.js';
import type { AnalyticalBarKind } from '../../../shared/contracts.js';
import { ANALYSIS_CASE_TYPES, casesToRun, LOAD_PATTERN_TYPES, loadPatterns } from '../../project/analysisCases.js';
import { COMBINATION_TYPES, seismicCombinationsOf } from '../../project/seismicCombinations.js';
import { checkedCases } from '../../project/seismicCases.js';
import { storyDriftChecks, type StoryDriftCheck } from '../../project/driftCheck.js';
import type { StageId } from '../../project/stageSpec.js';
import { physicalLevels } from '../../project/buildingLevels.js';
import { directionSystem } from '../../project/structuralSystem.js';
import { modelMaterials } from '../../project/materials.js';
import type { MaterialDefinition } from '@app-alba/structural-core/materials/MaterialCatalog';
import { planObjects, sameTag } from '../../project/geometry.js';
import { layerColor } from '../../project/drawingLayers.js';
import { planPanels } from '../../project/slabPanels.js';
import { bimModel } from '../../project/bim/bimModel.js';
import { rebarSchedule, type ScheduleLine } from '../../project/bim/rebarSchedule.js';
import { ANALYTICAL_NODE_COLORS, analyticalColor, analyticalPrism } from '../../project/editor/AnalyticalSceneAdapter.js';
import { slabDirectionGeometry } from '../plan/slabDirectionGeometry.js';
import { tributaryLayerOf } from '../../project/tributaryLayers.js';
import { sectionColors } from '../sectionResults.js';
import { procedureNumber, procedureStep, procedureUnit } from '../CalculationProcedureView.js';
import type { TableData } from '../data-table/core/tableData.js';
import type { TableView } from '../data-table/core/view.js';
import type { Formatter } from '../format.js';
import { meteringSheets, type MeteringSheet } from '../meteringSheets.js';
import { RESULT_TABLES, type TableContext } from '../ResultTables.js';
import { activeEngine, ENGINE_LABELS } from '../selectors.js';
import { lotOutline } from '../../project/house/houseArchitecture.js';
import { stairBoxLevel } from '../../project/stairBox.js';
import { localShearTable } from '../tables/ShearTables.js';
import { CRACKED_COLUMN, FOOTING, SLAB_ONE_WAY, SLAB_TWO_WAY, SOLERA, UNCRACKED_COLUMN, rowExactCells, sequenceTable, transposedTables, workedByHand, workedExample, type ElementColumn, type SequenceStep, type Shown, type StepUnit } from './designSequences.js';
import type { ConfinementProcedure } from '@app-alba/masonry-design-integration';
import { barsText, sectionSize } from '../../project/confinementDetail.js';
import { confinementCriteria } from '../../project/confinementCriteria.js';
import { fromDesign } from '../../project/designUnits.js';
import type { SlabProcedure } from '../../project/slabs/slabDesign.js';
import { slabMaterials, slabsOf } from '../../project/slabs/slabSettings.js';
import { parapetChecks, sillChecks, stairBoxChecks, type ParapetCheck } from '../../project/complementary/roofChecks.js';
import { modelValueFrom, modelValueIn } from '../../../shared/units.js';
import { measurement } from '../tables/columns.js';
import { timeHistorySheets } from '../timeHistorySheets.js';
import { difference, figures, fixedNumbers, liveStep, measures, type Measure, type Quantity } from './liveSteps.js';
import { eccentricityBlocks, irregularityBlocks, staticComparisonBlocks } from './seismicChecks.js';

/** What every chapter reads: the project, its current results, how numbers are shown, and how figures are drawn. */
export interface ReportContext {
  settings: ProjectSettings;
  jobs: JobRecords;
  format: Formatter;
  numbers: NumberFormatter;
  units: EngineeringUnitsValue;
  /** The tone of the report and the family of its text, for the figures. */
  theme: { accent: string; font: string };
}

/** What the engineer can set of a chapter: a part shown or not, or one of a few ways of it. */
export type ChapterOption = { id: string; label: string } & (
  | { kind: 'toggle'; initial: boolean }
  | { kind: 'choice'; initial: string; choices: readonly { value: string; label: string }[] });
/** What the engineer set of a chapter, by option; one not set is as it starts. */
export type ChapterOptionValues = Readonly<Record<string, boolean | string>>;
/** A chapter's options as its body reads them. */
export interface ChapterSettings { on(id: string): boolean; choice(id: string): string }

export interface ReportChapter {
  id: string;
  title: string;
  /** What can be set of it, in the order shown. */
  options?: readonly ChapterOption[];
  /** Whether the step it reports has current results, or, of what is checked as the project is, something to check. */
  available(context: Pick<ReportContext, 'jobs' | 'settings'>): boolean;
  /** Its blocks, nothing where a part has nothing to report. */
  body(context: ReportContext, settings: ChapterSettings): readonly (Block | undefined)[];
}

/** A chapter's options as set, each one not set, or no longer offered as it was, as it starts. */
export function chapterSettings(chapter: Pick<ReportChapter, 'options'>, values: ChapterOptionValues = {}): ChapterSettings {
  const option = (id: string) => chapter.options?.find((item) => item.id === id);
  return {
    on: (id) => { const own = option(id), value = values[id]; return own?.kind === 'toggle' ? (typeof value === 'boolean' ? value : own.initial) : true; },
    choice: (id) => { const own = option(id), value = values[id]; return own?.kind === 'choice' ? (typeof value === 'string' && own.choices.some((item) => item.value === value) ? value : own.initial) : ''; },
  };
}
const toggle = (id: string, label: string, initial = true): ChapterOption => ({ id, label, kind: 'toggle', initial });
const choice = (id: string, label: string, choices: readonly { value: string; label: string }[], initial = choices[0]!.value): ChapterOption => ({ id, label, kind: 'choice', initial, choices });

/** A report picks no rows. */
const noPick = () => ({});
/** The rows of a table of the application, as it shows them, the optional columns named brought in, those named left out. */
function appData(context: ReportContext, stage: StageId, id: string, scope: Partial<TableContext> = {}, added: readonly string[] = [], hidden: readonly string[] = []): TableData | undefined {
  const definition = RESULT_TABLES[stage]?.find((item) => item.id === id);
  if (!definition?.available(context.jobs)) return undefined;
  const view: Partial<TableView> = { added, hidden };
  const data = definition.prepare({ jobs: context.jobs, format: context.format, pick: noPick, settings: context.settings, ...scope }).data(view, { asShown: true });
  return data.rows.length ? data : undefined;
}
const cellsOf = (data: TableData) => data.rows.map((cells) => cells.map((cell) => cell === null ? '' : String(cell)));
/** A table of the application as it is shown, under a caption; nothing when it has no rows. */
const shownTable = (caption: string, data: TableData | undefined, groups?: readonly HeaderGroup[]): Block | undefined =>
  data ? table({ caption, headers: data.headers, rows: cellsOf(data), ...(groups ? { groups } : {}) }) : undefined;
const appTable = (context: ReportContext, stage: StageId, id: string, caption: string, scope: Partial<TableContext> = {}, added: readonly string[] = []) =>
  shownTable(caption, appData(context, stage, id, scope, added));

/** A section under its heading, the provisions it applies first, only when some table or figure of it is reported. */
const section = (title: string, parts: readonly (Block | undefined)[], provisions: readonly Block[] = []): readonly Block[] => {
  const own = parts.filter((part): part is Block => !!part);
  return own.length ? [heading(2, title), ...provisions, ...own] : [];
};
const quantity = ({ format }: ReportContext, value: number | undefined, dimension: ConsistentDimension) => value === undefined ? '' : `${format.quantity(value, dimension)} ${format.unit(dimension)}`;
const natural = (a: string, b: string) => a.localeCompare(b, 'es', { numeric: true });

/** A value of a procedure as it is substituted: with its unit, a number with the figures it needs. */
function procedureValue(context: ReportContext, value: ProcedureValue): string {
  const unit = procedureUnit(value, context.format);
  return value.dimension === 'number' ? figures(context, value.value) : `${procedureNumber(value, context.format)}${unit ? ` ${unit}` : ''}`;
}

/**
 * A procedure as it was made: each step an equation where its expression can be read as one, else as text, its values
 * with their units. Its utilization (η, the demand over the limit) left out: it closes with the check itself.
 */
function showProcedure(context: ReportContext, value: CalculationProcedure | undefined, checks: readonly ProcedureCheck[] = []): Block | undefined {
  if (!value) return undefined;
  const { format } = context;
  return procedure(cited(value.reference), value.steps.filter((step) => step.result.symbol !== 'η').map((step) => {
    const values = Object.fromEntries(step.inputs.map((input) => [input.symbol, procedureValue(context, input)]));
    const result = step.result.dimension === 'number' ? figures(context, step.result.value) : procedureNumber(step.result, format);
    const equation = procedureEquation({ expression: step.expression, values, result: { symbol: step.result.symbol, value: result, unit: procedureUnit(step.result, format) } });
    // The same, unrounded, in the units shown: what the step is worked again from.
    const raw = (own: ProcedureValue) => ({ value: own.dimension === 'number' ? own.value : format.toDisplay(own.value, own.dimension), unit: procedureUnit(own, format) });
    const live = { expression: step.expression, values: Object.fromEntries(step.inputs.map((input) => [input.symbol, raw(input)])), result: { symbol: step.result.symbol, ...raw(step.result) } };
    return { label: step.label, ...procedureStep(step, format), ...(equation ? { equation } : {}), live };
  }), checks);
}
/** A check as a procedure closes with it: the demand, the relation and the limit, and the verdict of its rule. */
const ruleCheck = (text: string, status: RuleStatus, compare?: ProcedureCheck['compare']): ProcedureCheck => ({ text, verdict: status === 'fail' ? 'No cumple' : 'Cumple', ...(compare ? { compare } : {}) });
/** The two sides of a check by a symbol of each, unrounded in the unit shown: what a sheet checks again. */
function sides(context: ReportContext, measure: Measure, left: readonly [string, number], relation: '≥' | '≤', right: readonly [string, number]): ProcedureCheck['compare'] {
  const own = measures(context), side = ([symbol, value]: readonly [string, number]) => ({ symbol, value: own.raw(value, measure), unit: own.unit(measure) });
  return { left: side(left), relation, right: side(right) };
}

/** A sheet of a workbook the application writes, each number with the decimals its column is written with. */
function sheetTable(context: ReportContext, sheet: MeteringSheet, caption: string): Block {
  const fixed = fixedNumbers(context.numbers);
  const cells = (row: MeteringSheet['rows'][number]) => row.map((cell, n) => { const value = cell !== null && typeof cell === 'object' ? cell.value : cell;
    return typeof value === 'number' ? fixed(value, sheet.decimals[n] ?? context.numbers.decimals()) : value ?? ''; });
  return table({ caption, headers: sheet.headers, ...(sheet.sections ? { blocks: sheet.sections.map((part) => ({ title: part.title, rows: part.rows.map(cells) })) } : { rows: sheet.rows.map(cells) }) });
}

/** The plan as the step that measured it kept it: the density check's, else the metering's. */
export const planOf = (jobs: JobRecords): BuildingPlanGeometry | undefined => (jobs.structuring ?? jobs.verification ?? jobs.metering)?.data.plan;
const metered = (jobs: JobRecords) => (jobs.verification ?? jobs.metering)?.data;
const DIRECTIONS = ['x', 'y'] as const;
type Direction = (typeof DIRECTIONS)[number];
export const levelOrder = (settings: ProjectSettings) => physicalLevels(settings).map(({ level }) => level.id);

/**
 * The codes of the RNE the report applies, each with the edition it was worked with: the only place their years are
 * said, the rest of the report citing them without. Concrete only where the confinements are designed.
 */
export const appliedCodes = ({ settings, jobs }: Pick<ReportContext, 'settings' | 'jobs'>): readonly (readonly [string, string])[] => [
  ['RNE E.020:2006', 'Cargas'], [`RNE E.030:${settings.building.seismicParameters.edition}`, 'Diseño Sismorresistente'],
  // Soils and foundations where the footings of the walls are designed (E.050 5.11, 22, 23.3 and 28).
  ...(footings(jobs).length ? [['RNE E.050:2018', 'Suelos y Cimentaciones'] as const] : []),
  // Concrete where the confinements are designed or the columnetas bracing the non-bearing walls.
  ...(jobs.confinement || hasColumnetas({ settings, jobs }) ? [['RNE E.060:2009', 'Concreto Armado'] as const] : []), ['RNE E.070:2006', 'Albañilería'],
];
/** A code as the report cites it after its start: without its year. */
const cited = (reference: string) => reference.replace(/(E\.\d{3}):\d{4}/g, '$1');

const STATUS = (status: RuleStatus | undefined) => status === undefined ? '' : status === 'fail' ? 'No cumple' : 'Cumple';

/** The colours the project draws its plan with: each wall that of its layer; columns, lintels and slabs those of the first of each. */
/** The way each slab panel of the plan spans, as the engineer assigned it. */
function slabSpans(settings: ProjectSettings): readonly SlabSpan[] {
  const floor = settings.building.typicalFloor, regime = slabRegimeResolver(floor.slab, floor.slabAssignments);
  return planPanels(settings).flatMap((panel) => {
    const own = regime(panel.id), symbol = slabDirectionGeometry(panel.points, own.type === 'bidirectional' ? 'both' : own.spanDirection, 1);
    // The room the panel has there: the figure draws every symbol at one size within it.
    return symbol ? [{ center: symbol.center, half: symbol.halfSize / 0.22 * 0.4, direction: symbol.direction }] : [];
  });
}
function planColors(settings: ProjectSettings): PlanColors {
  const objects = planObjects(settings), first = (category: string) => objects.find((object) => object.category === category)?.color ?? GREYS.mid;
  return { wall: (tag) => objects.find((object) => object.category === 'wall' && sameTag(object.name, tag))?.color ?? GREYS.mid,
    column: first('column'), lintel: first('lintel'), slab: first('slab') };
}

/** The engine reported, with the combinations of the engineer among its cases. */
const reportedEngine = ({ jobs, settings }: ReportContext) => activeEngine(jobs.analysis?.data, undefined, seismicCombinationsOf(settings));
/** The combinations the walls are designed with, X before Y. */
const designCombinations = (context: ReportContext) => { const engine = reportedEngine(context); return engine ? DIRECTIONS.flatMap((direction) => checkedCases(engine).filter((item) => item.direction === direction)) : []; };
/** The E.030 drift check of each design combination in its direction. */
const driftChecks = (context: ReportContext): readonly { caseId: string; direction: Direction; stories: readonly StoryDriftCheck[] }[] =>
  designCombinations(context).flatMap((item) => item.direction ? [{ caseId: item.caseId, direction: item.direction, stories: storyDriftChecks(context.settings, context.jobs.analysis!.data, item, item.direction) }] : [])
    .filter((item) => item.stories.length);

/**
 * A table of the application by the case of each row: a block for each design combination, named by its direction,
 * the case column left out; within it, by wall and from the first level up.
 */
function byCase(context: ReportContext, caption: string, data: TableData | undefined): Block | undefined {
  if (!data) return undefined;
  const column = (name: string) => data.headers.indexOf(name);
  const caseAt = column('Caso'), wallAt = column('Muro'), levelAt = column('Nivel');
  if (caseAt < 0) return shownTable(caption, data);
  const directions = new Map(designCombinations(context).map((item) => [item.caseId, item.direction]));
  const levels = levelOrder(context.settings);
  const byWall = (a: readonly string[], b: readonly string[]) => wallAt < 0 ? 0 : natural(a[wallAt] ?? '', b[wallAt] ?? '');
  const byLevel = (a: readonly string[], b: readonly string[]) => levelAt < 0 ? 0 : levels.indexOf(a[levelAt] ?? '') - levels.indexOf(b[levelAt] ?? '');
  const compare = (a: readonly string[], b: readonly string[]) => byWall(a, b) || byLevel(a, b);
  const rows = cellsOf(data);
  // A block named by its direction alone where that direction has one case in the table; with the case where it has more.
  const cases = new Map<string, Set<string>>();
  for (const row of rows) { const direction = directions.get(row[caseAt] ?? ''); if (direction) cases.set(direction, (cases.get(direction) ?? new Set()).add(row[caseAt]!)); }
  return blockedTable({ caption, headers: data.headers, rows }, caseAt, (value) => {
    const direction = directions.get(value);
    if (!direction) return value;
    return cases.get(direction)!.size > 1 ? `Dirección ${direction.toUpperCase()}: ${value}` : `Dirección ${direction.toUpperCase()}`;
  }, compare);
}

/** A table of every level split into one for each, in the order of the levels, its level column left out; each in blocks by case, its walls in order. */
function perLevel(context: ReportContext, caption: (levelId: string) => string, data: TableData | undefined): Block[] {
  const levelAt = data ? data.headers.indexOf('Nivel') : -1;
  if (!data || levelAt < 0) { const whole = byCase(context, caption(''), data); return whole ? [whole] : []; }
  const without = <T>(cells: readonly T[]) => cells.filter((_, index) => index !== levelAt);
  return levelOrder(context.settings).flatMap((levelId) => {
    const rows = data.rows.filter((row) => String(row[levelAt] ?? '') === levelId);
    const own = rows.length ? byCase(context, caption(levelId), { headers: without(data.headers), rows: rows.map(without) }) : undefined;
    return own ? [own] : [];
  });
}

/** Columns of each level under the level's name: «N1» over «Ve | Me». */
function levelColumns(context: ReportContext, data: TableData | undefined): { data: TableData; groups: HeaderGroup[] } | undefined {
  if (!data) return undefined;
  const levels = new Set(levelOrder(context.settings)), groups: HeaderGroup[] = [];
  const headers = data.headers.map((header) => {
    const space = header.indexOf(' '), level = space > 0 ? header.slice(0, space) : '';
    const title = levels.has(level) ? level : '', last = groups.at(-1);
    if (last && title && last.title === title) last.span += 1; else groups.push({ title, span: 1 });
    return title ? header.slice(space + 1) : header;
  });
  return { data: { headers, rows: data.rows }, groups };
}

/**
 * The materials the project uses, a table for each kind with the properties of that kind: masonry, concrete, steel.
 * A material no element takes, and a kind with none, left out.
 */
function materialTables({ settings, format }: ReportContext): Block[] {
  const catalog = settings.materials, used = new Set([...Object.values(catalog.assignments), ...Object.values(catalog.elements ?? {})]);
  const own = catalog.materials.filter((material) => used.has(material.id));
  const s = format.unit('stress'), gamma = `γ (${format.unit('volumetricWeight')})`, stress = (value: number) => format.quantity(value, 'stress');
  const elastic = (material: MaterialDefinition) => [stress(material.elasticModulus), format.number(material.poissonRatio), format.quantity(material.specificWeight, 'volumetricWeight')];
  const of = <K extends MaterialDefinition['kind']>(kind: K) => own.filter((material): material is Extract<MaterialDefinition, { kind: K }> => material.kind === kind);
  const kinds = [
    { caption: 'Propiedades de la albañilería', headers: ['Material', 'Unidad', `f´b (${s})`, `f´m (${s})`, `v´m (${s})`, `E (${s})`, 'ν', gamma],
      rows: of('masonry').map((material) => [material.name, material.unit.unitClass, stress(material.unitStrength), stress(material.compressiveStrength), stress(material.shearStrength), ...elastic(material)]) },
    { caption: 'Propiedades del concreto', headers: ['Material', `f´c (${s})`, `E (${s})`, 'ν', gamma], rows: of('concrete').map((material) => [material.name, stress(material.compressiveStrength), ...elastic(material)]) },
    { caption: 'Propiedades del acero', headers: ['Material', `fy (${s})`, `E (${s})`, 'ν', gamma], rows: of('steel').map((material) => [material.name, stress(material.yieldStrength), ...elastic(material)]) },
  ];
  return kinds.filter((kind) => kind.rows.length).map((kind) => table(kind));
}

const general: ReportChapter = {
  id: 'general', title: 'Datos generales', available: () => true,
  body: (context) => {
    const { settings, format, jobs } = context;
    const site = (jobs.structuring ?? jobs.verification ?? jobs.metering)?.data.seismicParameters;
    const system = (direction: Direction) => { const own = directionSystem(settings, direction); return `${structuralSystem(own.adopted)?.label ?? own.adopted}${own.r0 === undefined ? '' : `, R0 = ${format.number(own.r0)}`}`; };
    const seismic = settings.seismic as ProjectSettings['seismic'] & { level?: string; method?: string; irregularityHeightFactor?: number; irregularityPlanFactor?: number };
    const unit = metered(jobs)?.masonryProperties;
    const s = format.unit('stress'), materials = materialTables(context);
    const { owner, location } = settings.projectInfo ?? {};
    const levels = physicalLevels(settings), area = jobs.structuring?.data.density[0]?.floorArea;
    return [
      heading(2, 'Generalidades'),
      facts([['Proyecto', settings.id], ...(owner ? [['Propietario', owner] as [string, string]] : []), ...(location ? [['Ubicación', location] as [string, string]] : []),
        ...(site ? [['Categoría de la edificación', site.category] as [string, string]] : []),
        ['Número de pisos', String(levels.length)], ...(levels.length ? [['Altura total', quantity(context, levels.at(-1)!.top, 'length')] as [string, string]] : []),
        ...(area === undefined ? [] : [['Área de la planta típica', quantity(context, area, 'area')] as [string, string]])]),
      heading(2, 'Reglamentos aplicados'),
      facts(appliedCodes(context)),
      heading(2, 'Sistema estructural'),
      provision(e030Provisions(settings.building.seismicParameters.edition).system),
      facts([['Dirección X', system('x')], ['Dirección Y', system('y')]]),
      heading(2, 'Parámetros sísmicos'),
      facts([
        ...(site ? [['Zona sísmica', String(site.zone)], ['Perfil de suelo', site.soilProfile], ['Categoría', site.category],
          ['Z', format.number(site.zoneFactor)], ['U', format.number(site.useFactor)], ['S', format.number(site.soilFactor)]] as [string, string][] : []),
        ['Sismo del análisis', seismic.level === 'severe' ? 'Severo' : 'Moderado'],
        ...(seismic.irregularityHeightFactor === undefined ? [] : [['Ia', format.number(seismic.irregularityHeightFactor)] as [string, string]]),
        ...(seismic.irregularityPlanFactor === undefined ? [] : [['Ip', format.number(seismic.irregularityPlanFactor)] as [string, string]]),
      ]),
      heading(2, 'Materiales'),
      ...materials,
      ...(unit ? [facts([['Unidad de albañilería', `${unit.denomination} (E.070 Tabla 9)`]])] : []),
    ];
  },
};

/**
 * The architectural plan in words, only facts of the project: the lot (its front and depth where it is a rectangle,
 * its area), the storeys and their height, the rooms of each storey where the house came from the generator, the
 * structural system of each direction, its slabs, the stair and the box over it; without an architecture, the plan.
 */
function planDescription(context: ReportContext): string[] {
  const { settings, jobs, format } = context, plan = planOf(jobs), architecture = settings.architecture;
  const length = (value: number) => `${format.quantity(value, 'length')} ${format.unit('length')}`, area = (value: number) => `${format.quantity(value, 'area')} ${format.unit('area')}`;
  const list = (items: readonly string[]) => items.length > 1 ? `${items.slice(0, -1).join(', ')} y ${items.at(-1)}` : items[0] ?? '';
  const box = stairBoxLevel(settings), levels = physicalLevels(settings).filter(({ level }) => level.id !== box?.id);
  const heights = [...new Set(levels.map(({ bottom, top }) => length(top - bottom)))];
  const sentences: string[] = [];
  if (architecture) {
    const lot = lotOutline(architecture), xs = lot.map((p) => p.x), ys = lot.map((p) => p.y);
    const lotArea = Math.abs(lot.reduce((sum, p, n) => { const q = lot[(n + 1) % lot.length]!; return sum + p.x * q.y - q.x * p.y; }, 0)) / 2;
    const rectangle = lot.length === 4 && lot.every((p) => (p.x === Math.min(...xs) || p.x === Math.max(...xs)) && (p.y === Math.min(...ys) || p.y === Math.max(...ys)));
    sentences.push(rectangle ? `El lote es rectangular, de ${length(Math.max(...xs) - Math.min(...xs))} de frente por ${length(Math.max(...ys) - Math.min(...ys))} de fondo, con un área de ${area(lotArea)}.`
      : `El lote es un polígono de ${lot.length} lados, con un área de ${area(lotArea)}.`);
  }
  sentences.push(`La edificación tiene ${levels.length} ${levels.length === 1 ? 'piso' : 'pisos'}${heights.length ? `, con una altura de entrepiso de ${list(heights)}` : ''}.`);
  if (architecture) {
    const floors = [...new Set(architecture.rooms.map((room) => room.floor))].sort((a, b) => a - b);
    for (const floor of floors) {
      // Each room once, how many where it repeats: «dormitorio (2)».
      const names = architecture.rooms.filter((room) => room.floor === floor && room.kind !== 'well').map((room) => room.name.toLowerCase());
      const rooms = [...new Set(names)].map((name) => { const count = names.filter((own) => own === name).length; return count > 1 ? `${name} (${count})` : name; });
      if (rooms.length) sentences.push(`El piso ${floor + 1} tiene ${list(rooms)}.`);
    }
  } else if (plan) {
    const walls = (direction: Direction) => plan.walls.filter((wall) => wall.direction === direction).length, floorArea = jobs.structuring?.data.density[0]?.floorArea;
    sentences.push(`La planta típica tiene ${walls('x')} muros en la dirección X y ${walls('y')} en la dirección Y${floorArea === undefined ? '' : `, con un área de ${area(floorArea)}`}.`);
  }
  const system = (direction: Direction) => { const own = directionSystem(settings, direction); return structuralSystem(own.adopted)?.label ?? own.adopted; };
  sentences.push(system('x') === system('y') ? `El sistema estructural es ${system('x').toLowerCase()} en ambas direcciones.` : `El sistema estructural es ${system('x').toLowerCase()} en la dirección X y ${system('y').toLowerCase()} en la dirección Y.`);
  // Its slabs, by the regime each panel was assigned.
  const floor = settings.building.typicalFloor, regime = slabRegimeResolver(floor.slab, floor.slabAssignments);
  const slabs = [...new Set(planPanels(settings).map((panel) => {
    const own = regime(panel.id), thick = own.thickness ? ` de ${length(own.thickness)}` : '';
    return own.type === 'bidirectional' ? `losa en dos direcciones${thick}` : `losa ${own.construction === 'solid' ? 'maciza' : 'aligerada'} en una dirección${thick}`;
  }))];
  if (slabs.length) sentences.push(`Los techos son de ${list(slabs)}.`);
  const stair = architecture?.rooms.some((room) => room.kind === 'stair');
  if (stair || box) sentences.push(`${stair ? 'La edificación tiene escalera' : 'La edificación'}${box ? `${stair ? ' y una' : ' tiene una'} caja de escalera sobre la azotea` : ''}.`);
  return sentences;
}

const geometry: ReportChapter = {
  id: 'geometry', title: 'Geometría', available: ({ jobs }) => !!planOf(jobs),
  options: [toggle('description', 'Descripción del plano arquitectónico'), toggle('levels', 'Tabla de niveles'), toggle('plan', 'Planta típica'), toggle('names', 'Nombres de los muros en la planta')],
  body: (context, options) => {
    const { settings, jobs, format, theme } = context, plan = planOf(jobs)!;
    const count = (direction: Direction) => String(plan.walls.filter((wall) => wall.direction === direction).length);
    const area = jobs.structuring?.data.density[0]?.floorArea;
    const figure = options.on('plan') ? planSvg(plan, { font: theme.font, colors: planColors(settings), labels: options.on('names'), spans: slabSpans(settings) }) : undefined;
    return [
      ...(options.on('description') ? [heading(2, 'Descripción del plano arquitectónico'), paragraph(planDescription(context).join(' '))] : []),
      ...(options.on('levels') ? [heading(2, 'Niveles'),
        table({ caption: 'Niveles del edificio', headers: ['Nivel', `h muro (${format.unit('length')})`, `Cota superior (${format.unit('length')})`],
          rows: physicalLevels(settings).map(({ level, top }) => [level.id, format.quantity(level.wallHeight, 'length'), format.quantity(top, 'length')]) })] : []),
      heading(2, 'Planta típica'),
      facts([['Muros en X', count('x')], ['Muros en Y', count('y')], ['Columnas', String(plan.columns?.length ?? 0)], ['Dinteles', String(plan.lintels.length)],
        ...(area === undefined ? [] : [['Área de la planta típica Ap', quantity(context, area, 'area')] as [string, string]])]),
      ...(figure ? [planFigure(figure, 'Planta típica: muros, columnas y dinteles en los colores de sus capas; dirección del aligerado en cada paño', planAspect(plan))] : []),
    ];
  },
};

const structuring: ReportChapter = {
  id: 'structuring', title: 'Estructuración', available: ({ jobs }) => !!jobs.structuring,
  options: [toggle('procedure', 'Procedimiento de la densidad')],
  body: (context, options) => {
    const result = context.jobs.structuring!.data;
    return [
      heading(2, 'Espesor efectivo'),
      provision(PROVISIONS.thickness),
      appTable(context, 'structuring', 'thickness', 'Espesor efectivo de los muros del primer nivel'),
      heading(2, 'Densidad de muros'),
      provision(PROVISIONS.density),
      appTable(context, 'structuring', 'density', 'Densidad de muros por dirección'),
      ...(options.on('procedure') ? result.density : []).flatMap((row) => row.procedure ? [paragraph(`Dirección ${row.direction.toUpperCase()}:`), showProcedure(context, row.procedure,
        row.result.demand && row.result.limit ? [ruleCheck(`ΣLt/Ap = ${context.format.percent(row.result.demand.value)} ≥ ${context.format.percent(row.result.limit.value)}`, row.result.status)] : [])] : []),
    ];
  },
};

/** The tributary areas of the slabs, drawn on the plan the metering measured, and the area each support takes. */
function tributaryAreas(context: ReportContext, options: ChapterSettings): readonly Block[] {
  const plan = metered(context.jobs)?.plan, cells = plan?.tributary ?? [];
  const { settings } = context;
  if (!options.on('tributary') && !options.on('areas')) return [];
  // Each area written along the longest side of its cell, readable from the left, as the AutoCAD plan writes it.
  const aligned = cells.map((cell) => ({ ...cell, angle: readableAngle(mainAxisAngle([...cell.points])) }));
  const figure = plan && tributarySvg(plan, aligned, { font: context.theme.font, colors: planColors(settings), area: (tag) => layerColor(settings, tributaryLayerOf(settings, tag)),
    measure: (area) => `${context.format.quantity(area, 'area')} ${context.format.unit('area')}` });
  if (!figure) return [];
  const areas = new Map<string, number>();
  for (const cell of cells) areas.set(cell.supportTag, (areas.get(cell.supportTag) ?? 0) + cell.area);
  return [
    heading(2, 'Áreas tributarias'),
    ...(options.on('tributary') ? [planFigure(figure, 'Áreas tributarias de las losas, por el elemento que las recibe', planAspect(plan))] : []),
    ...(options.on('areas') ? [table({ caption: 'Área tributaria por elemento', headers: ['Elemento', `Área (${context.format.unit('area')})`],
      rows: [...areas].sort(([a], [b]) => natural(a, b)).map(([tag, area]) => [tag, context.format.quantity(area, 'area')]) })] : []),
  ];
}

const metering: ReportChapter = {
  id: 'metering', title: 'Metrados', available: ({ jobs }) => !!metered(jobs),
  options: [toggle('tributary', 'Planta de áreas tributarias'), toggle('areas', 'Tabla de áreas tributarias'), toggle('service', 'Carga de servicio por muro')],
  body: (context, options) => {
    const { settings, format, units, numbers } = context, building = settings.building, result = metered(context.jobs)!;
    const load = (value: number | undefined) => quantity(context, value, 'areaLoad');
    const materialName = (id: string) => settings.materials.materials.find((material) => material.id === id)?.name ?? id;
    const areaWeights = [...(building.areaWeights ?? []).map((item) => ({ where: 'Planta típica', item })), ...(building.roof?.areaWeights ?? []).map((item) => ({ where: 'Azotea', item }))].filter(({ item }) => item.enabled !== false);
    const coatings = building.wallCoatings ?? [], parapets = building.roof?.parapets ?? [];
    const enabled = <T extends { enabled?: boolean }>(item: T) => item.enabled !== false;
    let sheets: MeteringSheet[] = [];
    try { sheets = meteringSheets(result, units, { decimals: (category) => numbers.decimals(category), thousands: numbers.settings.thousandsSeparator !== '' }, ['service-summary', 'seismic-summary']); }
    catch { /* results saved without the breakdown by wall: only the weights by level are reported */ }
    const sheet = (name: string) => sheets.find((item) => item.name === name);
    const l = format.unit('length');
    return [
      heading(2, 'Cargas'),
      facts([['Carga viva, planta típica', load(building.typicalFloor.liveLoadPerArea)], ...(building.roof?.liveLoadPerArea === undefined ? [] : [['Carga viva, azotea', load(building.roof.liveLoadPerArea)] as [string, string]]),
        ['Fracción de carga viva en el peso sísmico', format.percent(building.seismicLiveLoadFactor)]]),
      ...(areaWeights.length ? [table({ caption: 'Cargas permanentes por área', headers: ['Planta', 'Carga', `w (${format.unit('areaLoad')})`],
        rows: areaWeights.map(({ where, item }) => [where, item.name, format.quantity(item.weightPerArea, 'areaLoad')]) })] : []),
      ...(coatings.some(enabled) ? [table({ caption: 'Revestimientos de muros', headers: ['Revestimiento', 'Material', `e (${l})`, 'Caras'],
        rows: coatings.filter(enabled).map((item) => [item.name, materialName(item.materialId), format.quantity(item.thickness, 'length'), String(item.faces)]) })] : []),
      ...(parapets.length ? [table({ caption: 'Parapetos de la azotea', headers: ['Parapeto', 'Muro', `L (${l})`, `h (${l})`, `t (${l})`],
        rows: parapets.map((item) => [item.name, item.wallTag, format.quantity(item.length, 'length'), format.quantity(item.height, 'length'), format.quantity(item.thickness, 'length')]) })] : []),
      ...tributaryAreas(context, options),
      heading(2, 'Peso por nivel'),
      provision(e030Provisions(settings.building.seismicParameters.edition).weight),
      appTable(context, 'metering', 'weights', 'Peso sísmico y de servicio por nivel'),
      ...(sheet('Sísmico resumen') ? [sheetTable(context, sheet('Sísmico resumen')!, 'Peso sísmico por entrepiso')] : []),
      ...(options.on('service') && sheet('Servicio resumen') ? [heading(2, 'Carga de servicio en el primer nivel'), sheetTable(context, sheet('Servicio resumen')!, 'Carga de servicio que llega al primer nivel por muro')] : []),
    ];
  },
};

/** σm ≤ Fa of a wall, as its check measured them. */
function axialCheck(context: ReportContext, wall: { result: RuleResult }): ProcedureCheck[] {
  const { format } = context;
  const { demand, limit } = wall.result, stress = (value: number) => `${format.quantity(value, 'stress')} ${format.unit('stress')}`;
  const sigma = measurement(demand, 'stress'), allowed = measurement(limit, 'stress');
  return sigma === undefined || allowed === undefined ? [] : [ruleCheck(`σm = ${stress(sigma)} ≤ Fa = ${stress(allowed)}`, wall.result.status, sides(context, 'stress', ['σ_m', sigma], '≤', ['F_a', allowed]))];
}

const axial: ReportChapter = {
  id: 'axial', title: 'Verificación axial', available: ({ jobs }) => !!jobs.verification,
  options: [choice('procedure', 'Procedimiento', [{ value: 'governing', label: 'Del muro que gobierna' }, { value: 'all', label: 'De todos los muros' }, { value: 'none', label: 'Ninguno' }])],
  body: (context, options) => {
    const walls = [...context.jobs.verification!.data.axial].filter((wall) => wall.procedure).sort((a, b) => (b.utilization ?? 0) - (a.utilization ?? 0));
    const shown = options.choice('procedure') === 'all' ? walls : options.choice('procedure') === 'governing' ? walls.slice(0, 1) : [];
    const name = (wall: (typeof walls)[number]) => `${wall.tag}${wall.levelId ? ` en ${wall.levelId}` : ''}`;
    return [
      provision(PROVISIONS.axial),
      appTable(context, 'loads', 'axial', 'Esfuerzo axial de servicio por muro', {}, ['pd', 'pl']),
      ...shown.flatMap((wall, index) => [paragraph(shown.length === 1 ? `Procedimiento del muro de mayor utilización, ${name(wall)}:` : `Muro ${name(wall)}${index === 0 ? ', el de mayor utilización' : ''}:`), showProcedure(context, wall.procedure, axialCheck(context, wall))]),
    ];
  },
};

/**
 * Each wall as the model takes it, in its plane: the section transformed, its columns of concrete by n = Ec/Em, with
 * its area, shear area and inertia; its length and thickness those of the first level. Out of its plane the model
 * gives it none, and so none is reported.
 */
function transformedSections(context: ReportContext, options: ChapterSettings): readonly Block[] {
  const { format, jobs, settings } = context;
  if (!options.on('sections') && options.choice('drawings') === 'none') return [];
  const sections = (jobs.model?.data.sections ?? []).filter((item) => item.properties);
  if (!sections.length) return [];
  const first = levelOrder(settings)[0], axialRows = jobs.verification?.data.axial ?? [];
  const wall = (tag: string) => axialRows.find((row) => row.tag === tag && row.levelId === first) ?? axialRows.find((row) => row.tag === tag);
  const { wallMaterial, lintelMaterial } = modelMaterials(settings.materials);
  const [em, ec] = [wallMaterial.elasticModulus, lintelMaterial.elasticModulus];
  const a = format.unit('area'), i = format.unit('inertia'), l = format.unit('length');
  const sorted = [...sections].sort((p, q) => natural(p.tag, q.tag)), objects = planObjects(settings);
  // Each wall drawn as it is and transformed, in the colours of its layers.
  const reported = options.choice('drawings') === 'none' ? [] : sorted.map((item) => {
    const colors = sectionColors(item, objects), real = item.real;
    const members = real ? [...real.wall.map((ring) => ({ ring, color: colors.wall, kind: 'wall' as const })),
      ...real.flanges.map(({ handle, ring }) => ({ ring, color: colors.of(handle), kind: 'flange' as const })),
      ...real.columns.map(({ handle, ring }) => ({ ring, color: colors.of(handle), kind: 'column' as const }))] : [];
    return { tag: item.tag, polygon: item.polygon, centroid: item.centroid, color: colors.wall, members };
  });
  const drawings = reported.flatMap((item) => { const svg = sectionSvg(item, { font: context.theme.font, measure: (length) => format.quantity(length, 'length') }); return svg ? [{ svg, label: item.tag }] : []; });
  return [
    heading(2, 'Secciones transformadas'),
    facts([['Em', quantity(context, em, 'stress')], ['Ec', quantity(context, ec, 'stress')], ['n = Ec/Em', format.number(ec / em)]]),
    ...(drawings.length ? [gallery(`Secciones de los muros, reales y transformadas (cotas en ${l})`, drawings, Number(options.choice('drawings')))] : []),
    ...(options.on('sections') ? [table({ caption: 'Secciones transformadas, en el plano de cada muro', headers: ['Muro', `L (${l})`, `t (${l})`, `A (${a})`, `Av (${a})`, `I (${i})`],
      rows: sorted.map((item) => {
        const own = wall(item.tag), inPlane = item.direction === 'x' ? { shear: item.properties.as2, inertia: item.properties.i33 } : { shear: item.properties.as3, inertia: item.properties.i22 };
        return [item.tag, own ? format.quantity(own.wallLength, 'length') : '', own ? format.quantity(own.effectiveThickness, 'length') : '',
          format.significant(item.properties.area, 'area'), format.significant(inPlane.shear, 'area'), format.significant(inPlane.inertia, 'inertia')];
      }) })] : []),
  ];
}

/** What each kind of bar of the solved model stands for in the report. */
const MODEL_BARS: Readonly<Record<AnalyticalBarKind, { kind: ModelBarKind; label: string }>> = {
  'wall-x': { kind: 'pier', label: 'Muro en X' }, 'wall-y': { kind: 'pier', label: 'Muro en Y' }, arm: { kind: 'arm', label: 'Brazo rígido' },
  lintel: { kind: 'lintel', label: 'Dintel' }, sill: { kind: 'lintel', label: 'Alféizar' }, 'frame-column': { kind: 'frame', label: 'Columna' },
  'frame-beam': { kind: 'frame', label: 'Viga' }, 'frame-brace': { kind: 'frame', label: 'Arriostre' }, 'frame-link': { kind: 'arm', label: 'Enlace rígido' },
  stair: { kind: 'frame', label: 'Escalera' },
};

/** The bars of the solved model as the report draws them, each in the colour and with the solid it has in the 3D view. */
export function analyticalReportModel(graph: NonNullable<NonNullable<JobRecords['model']>['data']['graph']>): ReportModel {
  return {
    bars: graph.frames.map((frame) => {
      // The solid and the colour each bar is drawn with in the 3D view of the model: its section along it.
      const solid = analyticalPrism(frame);
      return { ...MODEL_BARS[frame.kind], color: analyticalColor(frame.kind), start: frame.start, end: frame.end, levelId: frame.levelId, ...(frame.wallId ? { wall: frame.wallId } : {}),
        ...(solid ? { prism: { points: solid.points, bottom: solid.elevation, height: solid.height } } : {}) };
    }),
    masters: graph.masters, supports: graph.supports, colors: ANALYTICAL_NODE_COLORS,
  };
}

/**
 * The model as it is solved: in isometric view and one level in plan, from the bars the engines solve; and what it
 * assumes, with how many nodes and bars it has. Nothing of it when the model was prepared before it kept its bars.
 */
function analyticalModel(context: ReportContext, options: ChapterSettings): readonly Block[] {
  const { jobs, settings, theme } = context, result = jobs.model?.data, graph = result?.graph;
  if (!result || !graph || !(options.on('isometric') || options.on('modelPlan') || options.on('assumptions'))) return [];
  const own = analyticalReportModel(graph);
  const first = levelOrder(settings)[0], plan = planOf(jobs);
  const isometric = options.on('isometric') ? modelIsometricSvg(own, { font: theme.font }) : undefined;
  const inPlan = options.on('modelPlan') && plan && first ? modelPlanSvg(own, plan, first, { font: theme.font }) : undefined;
  const { counts } = result;
  return [
    heading(2, 'Modelo analítico'),
    ...(options.on('assumptions') ? [facts([
      ['Muros', 'Columnas anchas en el centroide de su sección transformada'],
      ...(counts.lintels ? [['Dinteles', 'Vigas unidas a los muros por brazos rígidos'] as const] : []),
      ['Entrepisos', graph.masters.length ? 'Diafragma rígido, un nodo maestro por nivel' : 'Sin diafragma rígido'],
      ['Base', graph.supports.length ? 'Empotrada' : 'Sin apoyos fijos'],
      ['Número de nodos', String(counts.nodes)], ['Número de columnas anchas', String(counts.walls)], ['Número de dinteles', String(counts.lintels)], ['Número de brazos rígidos', String(counts.rigidArms)],
    ])] : []),
    ...(isometric ? [svgFigure(isometric, 'Modelo analítico, vista isométrica', 0.8)] : []),
    ...(inPlan && plan ? [planFigure(inPlan, `Modelo analítico del nivel ${first}, en planta sobre los muros`, planAspect(plan))] : []),
  ];
}

const model: ReportChapter = {
  id: 'model', title: 'Modelo estructural', available: ({ jobs }) => !!jobs.model,
  options: [toggle('isometric', 'Modelo analítico en vista isométrica'), toggle('modelPlan', 'Modelo analítico en planta'), toggle('assumptions', 'Hipótesis del modelo'),
    toggle('sections', 'Tabla de secciones transformadas'),
    choice('drawings', 'Gráficos de las secciones', [{ value: '2', label: 'Dos por fila' }, { value: '3', label: 'Tres por fila' }, { value: 'none', label: 'Ninguno' }]),
    toggle('centres', 'Centros de masa y de rigidez')],
  body: (context, options) => {
    return [
      ...analyticalModel(context, options),
      ...transformedSections(context, options),
      ...(options.on('centres') ? section('Centros de masa y de rigidez', [appTable(context, 'model', 'rigidity-centers', 'Centros de masa y de rigidez por nivel')]) : []),
    ];
  },
};

/** What the analysis ran, as the engineer defined it: its load patterns, its cases and the combinations of them. */
function casesAndCombinations({ settings, format }: ReportContext): readonly Block[] {
  const label = <T extends string>(list: readonly { type: T; label: string }[], type: T) => list.find((item) => item.type === type)?.label ?? type;
  // 1·SX + 0.3·DY − 1·TX: each term with its factor, the sign of each between them.
  const sum = (terms: readonly { factor: number; name: string }[]) => terms.map(({ factor, name }, index) =>
    `${index === 0 ? (factor < 0 ? '−' : '') : factor < 0 ? ' − ' : ' + '}${format.number(Math.abs(factor))}·${name}`).join('');
  const patterns = loadPatterns(settings), cases = casesToRun(settings), combinations = seismicCombinationsOf(settings).filter((item) => !item.skipped);
  return [
    heading(2, 'Casos y combinaciones'),
    table({ caption: 'Patrones de carga', headers: ['Patrón', 'Tipo', 'Dirección', 'Excentricidad'],
      rows: patterns.map((item) => [item.id, label(LOAD_PATTERN_TYPES, item.type), item.direction.toUpperCase(), item.type === 'torsion' ? format.percent(item.eccentricityRatio) : '']) }),
    table({ caption: 'Casos de análisis', headers: ['Caso', 'Tipo', 'Definición'],
      rows: cases.map((item) => [item.id, label(ANALYSIS_CASE_TYPES, item.type), item.type === 'static'
        ? sum(item.patterns.map((entry) => ({ factor: entry.factor, name: entry.pattern })))
        : `Dirección ${item.direction.toUpperCase()}, excentricidad ${format.percent(item.eccentricity)}`]) }),
    ...(combinations.length ? [table({ caption: 'Combinaciones sísmicas', headers: ['Combinación', 'Tipo', 'Diseño', 'Términos'],
      rows: combinations.map((item) => [item.name, label(COMBINATION_TYPES, item.type), item.design ? `Muros ${item.design.toUpperCase()}` : '', sum(item.terms.map((entry) => ({ factor: entry.factor, name: entry.caseId })))]) })] : []),
  ];
}

const seriesColor = ({ theme }: ReportContext, direction: Direction) => direction === 'x' ? theme.accent : GREYS.second;

/** The storeys of the building, from its base: where each starts and ends, by the level at its top. */
function storeys(context: ReportContext) {
  const levels = context.jobs.analysis!.data.levels;
  return levels.map((level, index) => ({ levelId: level.id, top: level.elevation, bottom: index === 0 ? 0 : levels[index - 1]!.elevation }));
}
const levelTicks = (context: ReportContext) => [{ value: 0, label: 'Base' }, ...storeys(context).map((story) => ({ value: story.top, label: story.levelId }))];

/** The inelastic drift of each design combination up the building, against the limit of Table 14. */
function driftChart(context: ReportContext, drifts: ReturnType<typeof driftChecks>): Block | undefined {
  const spans = storeys(context);
  const series: ChartSeries[] = drifts.map((item) => ({ name: `${item.caseId} (${item.direction.toUpperCase()})`, color: seriesColor(context, item.direction),
    points: storeySteps(item.stories.flatMap((story) => { const span = spans.find((own) => own.levelId === story.levelId); return span ? [{ bottom: span.bottom, top: span.top, value: story.inelastic }] : []; })) }));
  const limits = [...new Set(drifts.flatMap((item) => item.stories.map((story) => story.limit)))];
  const svg = lineChartSvg({ xLabel: 'Distorsión inelástica Δ/h', yLabel: 'Nivel', series, yTicks: levelTicks(context), font: context.theme.font,
    marks: limits.map((limit) => ({ x: limit, label: `Límite ${context.format.drift(limit)}`, color: RATIO_COLORS.high, dashed: true })) });
  return svg ? svgFigure(svg, 'Distorsión inelástica de entrepiso por combinación de diseño') : undefined;
}

/** The shear of each storey: the static distribution, and the modal one of each direction, scaled, where it was run. */
function shearChart(context: ReportContext): Block | undefined {
  const { format } = context, result = context.jobs.analysis!.data, spans = storeys(context), modal = reportedEngine(context)?.modal;
  const steps = (value: (levelId: string) => number | undefined) => storeySteps(spans.flatMap((span) => { const own = value(span.levelId); return own === undefined ? [] : [{ bottom: span.bottom, top: span.top, value: format.toDisplay(own, 'force') }]; }));
  const series: ChartSeries[] = [
    { name: 'Estático', color: '#333333', dashed: true, points: steps((levelId) => result.levels.find((level) => level.id === levelId)?.storyShearKN) },
    ...(modal?.directions ?? []).map((direction) => ({ name: `Dinámico ${direction.caseId}`, color: seriesColor(context, direction.direction as Direction),
      points: steps((levelId) => direction.stories.find((story) => story.levelId === levelId)?.storyShearKN) })),
  ].filter((item) => item.points.length);
  const svg = lineChartSvg({ xLabel: `Cortante de entrepiso V (${format.unit('force')})`, yLabel: 'Nivel', series, yTicks: levelTicks(context), font: context.theme.font });
  return svg ? svgFigure(svg, 'Fuerza cortante por entrepiso') : undefined;
}

/** The design spectrum of E.030, Sa/g against T, for each R of the analysis; the period of each direction marked. */
function spectrumChart(context: ReportContext): Block | undefined {
  const { settings, jobs, theme } = context, modal = reportedEngine(context)?.modal, site = (jobs.structuring ?? jobs.verification ?? jobs.metering)?.data.seismicParameters;
  if (!modal?.modes.length || !site) return undefined;
  const seismic = jobs.analysis!.data.seismic, own = settings.building.seismicParameters;
  const reductions = [...new Set(DIRECTIONS.map((direction) => seismic.directions?.[direction].reductionFactor ?? seismic.reductionFactor))];
  const series: ChartSeries[] = reductions.map((reductionFactor, index) => {
    const spectrum = e030SpectrumFunction({ edition: own.edition, zone: own.zone, soilProfile: own.soilProfile, ...(own.vs30Mps === undefined ? {} : { vs30Mps: own.vs30Mps }), useFactor: site.useFactor, reductionFactor });
    return { name: `Sa/g, R = ${context.format.number(reductionFactor)}`, color: index === 0 ? theme.accent : GREYS.second, points: spectrum.periods.filter((period) => period <= 3).map((period, at) => ({ x: period, y: spectrum.values[at]! })) };
  });
  const fundamental = (direction: Direction) => [...modal.modes].sort((a, b) => (direction === 'x' ? b.massRatioX - a.massRatioX : b.massRatioY - a.massRatioY))[0];
  const marks = DIRECTIONS.flatMap((direction) => { const mode = fundamental(direction); return mode ? [{ x: mode.period, label: `T${direction} = ${context.format.number(mode.period)} s`, color: seriesColor(context, direction), dashed: true }] : []; });
  const svg = lineChartSvg({ xLabel: 'Período T (s)', yLabel: 'Sa/g', series, marks, font: theme.font });
  return svg ? svgFigure(svg, 'Espectro de diseño de la E.030 y períodos fundamentales del edificio') : undefined;
}

const analysis: ReportChapter = {
  id: 'analysis', title: 'Análisis sísmico', available: ({ jobs }) => !!jobs.analysis,
  options: [toggle('cases', 'Casos y combinaciones'), toggle('spectrum', 'Espectro de diseño'), toggle('shears', 'Gráfico de cortantes'), toggle('drifts', 'Gráfico de derivas'),
    toggle('eccentricity', 'Excentricidad accidental'), toggle('static', 'Cálculo manual y comparación con el programa'), toggle('irregularities', 'Verificación de irregularidades'),
    choice('forces', 'Fuerzas elásticas', [{ value: 'design', label: 'De las combinaciones de diseño' }, { value: 'all', label: 'De todos los casos' }, { value: 'none', label: 'Ninguna' }])],
  body: (context, options) => {
    const { format } = context, result = context.jobs.analysis!.data, seismic = result.seismic, e030 = e030Provisions(context.settings.building.seismicParameters.edition);
    const engine = result.engines[0];
    const byDirection = seismic.directions ? [table({ caption: 'Parámetros por dirección', headers: ['Dirección', 'Sistema', 'R', 'T (s)', 'C', 'ZUCS/R', `V (${format.unit('force')})`],
      rows: DIRECTIONS.map((direction) => { const own = seismic.directions![direction]; return [direction.toUpperCase(), structuralSystem(own.system as StructuralSystem)?.label ?? own.system, format.number(own.reductionFactor), format.number(own.periodSeconds), format.number(own.amplificationFactor), format.number(own.coefficient), format.quantity(own.baseShearKN, 'force')]; }) })] : [];
    const scope = engine ? { engine: engine.engine } : {};
    const forces = (caseId: string) => levelColumns(context, appData(context, 'seismic', 'wall-forces', { engine: engine!.engine, caseId }));
    const drifts = driftChecks(context), l = format.unit('length');
    const forced = options.choice('forces') === 'all' ? (reportedEngine(context)?.cases ?? []) : options.choice('forces') === 'design' ? designCombinations(context) : [];
    return [
      ...(options.on('cases') ? casesAndCombinations(context) : []),
      heading(2, 'Fuerza cortante en la base'),
      ...[e030.baseShear, e030.period].map(provision),
      facts([['Z', format.number(seismic.zoneFactor)], ['U', format.number(seismic.useFactor)], ['S', format.number(seismic.soilFactor)],
        ['T', `${format.number(seismic.periodSeconds)} s`], ['C', format.number(seismic.amplificationFactor)], ['R', format.number(seismic.reductionFactor)],
        ['ZUCS/R', format.number(seismic.coefficient)], ['P', quantity(context, seismic.seismicWeightKN, 'force')], ['V', quantity(context, seismic.baseShearKN, 'force')]]),
      ...byDirection,
      options.on('spectrum') ? spectrumChart(context) : undefined,
      ...section('Fuerzas sísmicas', [appTable(context, 'seismic', 'forces', 'Fuerzas y cortantes por nivel', scope),
        appTable(context, 'seismic', 'modal-periods', 'Modos de vibración', scope), appTable(context, 'seismic', 'modal-base-shear', 'Cortante basal dinámico', scope), options.on('shears') ? shearChart(context) : undefined]),
      ...(options.on('eccentricity') ? eccentricityBlocks(context, result) : []),
      ...(options.on('static') ? staticComparisonBlocks(context, result) : []),
      ...section('Distorsión de entrepiso', [...drifts.map(({ caseId, direction, stories }) => table({ caption: `Distorsión de entrepiso en ${direction.toUpperCase()}, ${caseId}`,
        headers: ['Nivel', `h (${l})`, 'Δ/h elástica', 'Factor', 'Δ/h inelástica', 'Límite', 'Estado'],
        rows: stories.map((story) => [story.levelId, format.quantity(story.storyHeight, 'length'), format.drift(story.elastic), format.number(story.factor), format.drift(story.inelastic), format.drift(story.limit), STATUS(story.status)]) })),
      drifts.length && options.on('drifts') ? driftChart(context, drifts) : undefined], [provision(e030.drift)]),
      ...(options.on('irregularities') ? irregularityBlocks(context, reportedEngine(context)?.engine) : []),
      ...section('Fuerzas elásticas en los muros', forced.map((item) => { const own = forces(item.caseId); return own ? shownTable(`Fuerzas elásticas, ${item.caseId}`, own.data, own.groups) : undefined; })),
    ];
  },
};

const shear: ReportChapter = {
  id: 'shear', title: 'Verificación de corte', available: ({ jobs }) => !!jobs['local-shear'],
  body: (context) => {
    const result = context.jobs['local-shear']!.data;
    const local = localShearTable(result.summary, { format: context.format }).data({ added: ['me', 'pg', 'alpha'], hidden: ['engine'] }, { asShown: true });
    return [
      ...section('Control de fisuración', perLevel(context, (levelId) => `Control de fisuración del nivel ${levelId}, caso que gobierna`, local.rows.length ? local : undefined), [provision(PROVISIONS.cracking), provision(PROVISIONS.diagonal)]),
      ...section('Resistencia al corte del edificio', [byCase(context, 'Resistencia al corte por entrepiso', appData(context, 'moderate', 'global-shear', {}, ['level', 'case']))], [provision(PROVISIONS.building)]),
      ...section('Fuerzas del sismo severo', perLevel(context, (levelId) => `Fuerzas del sismo severo y agrietamiento del nivel ${levelId}`, appData(context, 'moderate', 'cracking', {}, ['level', 'case'])), [provision(PROVISIONS.severe), provision(PROVISIONS.upper)]),
    ];
  },
};

/**
 * The bar schedule of the confinements as they go to Revit: each element's bars and hoops by size and cut length, by
 * level; and what is bought of each size in commercial bars of 9 m, with what is left of them.
 */
function barSchedule(context: ReportContext): readonly Block[] {
  const { settings, jobs, numbers } = context;
  const schedule = rebarSchedule(bimModel(settings, jobs.confinement?.data.elements ?? []));
  if (!schedule.lines.length) return [];
  const fixed = fixedNumbers(numbers);
  const kind = (line: ScheduleLine) => line.kind === 'tie' ? 'Estribo' : 'Longitudinal';
  const totals = schedule.stock.reduce((sum, line) => ({ bars: sum.bars + line.stockBars, weight: sum.weight + line.weight }), { bars: 0, weight: 0 });
  return [
    heading(2, 'Despiece del acero'),
    blockedTable({ caption: 'Despiece del acero de los confinamientos, por nivel', headers: ['Nivel', 'Elemento', 'Barra', 'Tipo', 'Cant.', 'Corte (m)', 'Total (m)', 'Peso (kg)'],
      rows: schedule.lines.map((line) => [line.level, line.element, line.bar, kind(line), String(line.count), fixed(line.cutLength, 2), fixed(line.totalLength, 2), fixed(line.weight, 1)]) },
      0, (level) => `Nivel ${level}`),
    table({ caption: 'Varillas comerciales de 9 m por diámetro', headers: ['Barra', 'Piezas', 'Varillas de 9 m', 'Longitud usada (m)', 'Desperdicio (%)', 'Peso (kg)'],
      rows: [...schedule.stock.map((line) => [line.bar, String(line.pieces), String(line.stockBars), fixed(line.used, 1), fixed(100 * line.waste, 1), fixed(line.weight, 0)]),
        ['Total', '', String(totals.bars), '', '', fixed(totals.weight, 0)]] }),
  ];
}

/** How the steps of the designs are shown: in the units of the project, sections and their steel in cm and cm². */
function shownSteps(context: ReportContext): Shown {
  const own = measures(context), measure = (unit: StepUnit) => unit === 'number' ? undefined : unit;
  return {
    value: (value, unit) => unit === 'number' && Number.isInteger(value) ? String(value) : own.shown(value, measure(unit)),
    raw: (value, unit) => own.raw(value, measure(unit)),
    unit: (unit) => own.unit(measure(unit)),
  };
}
/** What each value of a confinement procedure measures, to bring it from the units of the designs to those of the model. */
const STEP_DIMENSION: Readonly<Partial<Record<StepUnit, ConsistentDimension>>> = { force: 'force', moment: 'moment', length: 'length', stress: 'stress', area: 'area', cm: 'length', cm2: 'area', MPa: 'stress' };
const CONFINEMENT_UNITS = new Map<string, StepUnit>([...[...CRACKED_COLUMN, ...UNCRACKED_COLUMN, ...SOLERA(true)].map((step) => [step.id, step.unit] as const),
  ['fc', 'stress'], ['fy', 'stress'], ['fyt', 'stress'], ['mu', 'number'], ['tn', 'cm'], ['t', 'cm'], ['d', 'cm'], ['Av', 'cm2']]);
function modelProcedure(procedure: ConfinementProcedure): Record<string, number> {
  return Object.fromEntries(Object.entries(procedure.values).flatMap(([id, value]) => {
    if (value === undefined) return [];
    const dimension = STEP_DIMENSION[CONFINEMENT_UNITS.get(id) ?? 'number'];
    return [[id, dimension ? fromDesign(value, dimension) : value]];
  }));
}
/**
 * A value against its limit as a check reads it, «As = 2,85 cm² ≥ As requerida = 2,10 cm²», and whether it holds; with
 * both, unrounded in the unit shown, by a symbol of each (`As`, `As.req`), for a sheet to check it again.
 */
function compared(name: string, own: number, relation: '≥' | '≤', limit: number, limitName: string, shown: Shown, unit: StepUnit, symbols: readonly [string, string]): ProcedureCheck {
  const holds = relation === '≥' ? own >= limit * (1 - 1e-9) : own <= limit * (1 + 1e-9);
  const show = (value: number) => `${shown.value(value, unit)} ${shown.unit(unit)}`.trim(), side = (symbol: string, value: number) => ({ symbol, value: shown.raw(value, unit), unit: shown.unit(unit) });
  return { text: `${name} = ${show(own)} ${relation} ${limitName} = ${show(limit)}`, verdict: holds ? 'Cumple' : 'No cumple',
    compare: { left: side(symbols[0], own), relation, right: side(symbols[1], limit) } };
}
/** How much of what is placed an element's design takes, the most of its checks: what makes it the one that governs. */
function takenShare(values: Readonly<Record<string, number>>): number {
  const share = (need: number | undefined, own: number | undefined) => need !== undefined && own ? need / own : 0;
  const spacing = Math.min(...['s1', 's2', 's3', 's4'].map((id) => values[id] ?? Infinity));
  return Math.max(share(values.AsReq, values.As), share(values.AsMin, values.As), share(values.AnReq, values.An), share(Math.max(values.Acf ?? 0, values.AcMin ?? 0), values.Ac),
    Number.isFinite(spacing) ? share(values.s, spacing) : 0);
}
/** The designs a procedure kind reports: columns or soleras, of walls that crack or not. */
const CONFINEMENT_KINDS = [
  { regime: 'cracked', kind: 'column', steps: CRACKED_COLUMN, name: 'columnas de muros agrietados', reference: 'E.070 Tabla 11 y 27.3' },
  { regime: 'uncracked', kind: 'column', steps: UNCRACKED_COLUMN, name: 'columnas de muros no agrietados', reference: 'E.070 Tabla 11 y 27.4' },
  { regime: 'cracked', kind: 'solera', steps: SOLERA(true), name: 'soleras de muros agrietados', reference: 'E.070 27.3 b)' },
  { regime: 'uncracked', kind: 'solera', steps: SOLERA(false), name: 'soleras de muros no agrietados', reference: 'E.070 27.4' },
] as const;
const capital = (text: string) => `${text[0]!.toUpperCase()}${text.slice(1)}`;

/**
 * E.070 27.3–27.4 as A. San Bartolomé sets them out: what every design shares, once; then for columns and soleras of
 * walls that crack and that do not, the steps numbered with their formulas, a table of each storey and direction with
 * a row per step and a column per element, and the one that governs worked out against its limits.
 */
function confinementProcedures(context: ReportContext, options: ChapterSettings): readonly Block[] {
  const { jobs, settings } = context, shown = shownSteps(context), plan = planOf(jobs);
  const records = jobs.confinement!.data.elements.filter((record) => record.procedure && record.status !== 'INCOMPLETE');
  if (!records.length) return [];
  const values = new Map(records.map((record) => [record, modelProcedure(record.procedure!)]));
  const direction = (wall: string) => plan?.walls.find((item) => sameTag(item.tag, wall))?.direction;
  const cm = (value: number) => `${shown.value(value, 'cm')} cm`, area = (value: number) => `${shown.value(value, 'cm2')} cm²`;
  const stress = (value: number) => `${shown.value(value, 'stress')} ${shown.unit('stress')}`;
  const all = [...values.values()], first = all[0]!, friction = all.find((own) => own.mu !== undefined)?.mu;
  const thicknesses = [...new Set(all.flatMap((own) => own.t === undefined ? [] : [shown.value(own.t, 'cm')]))];
  const ties = [...new Set(records.flatMap((record) => { const own = values.get(record)!; return record.cage && own.Av !== undefined ? [`${record.cage.tie}, Av = ${area(own.Av)}`] : []; }))];
  const parameters = facts([
    ['f′c', stress(first.fc!)], ['fy', stress(first.fy!)],
    ...(first.fyt !== undefined && first.fyt !== first.fy ? [['fy de los estribos', stress(first.fyt)] as const] : []),
    ...(thicknesses.length ? [['t, espesor efectivo', `${thicknesses.join('; ')} cm`] as const] : []),
    ...(friction !== undefined ? [['μ, coeficiente de fricción', `${figures(context, friction)}, ${friction >= 1 ? 'junta rayada' : 'junta sin tratamiento'}`] as const] : []),
    ...(ties.length ? [['Estribos', ties.join('; ')] as const] : []),
    ['Recubrimiento', cm(confinementCriteria(settings).cover)],
  ]);
  const levels = levelOrder(settings), edgeFirst = (record: ConfinementElementRecord) => record.procedure!.position === 'interior' ? 1 : 0;
  const order = (a: ConfinementElementRecord, b: ConfinementElementRecord) => natural(a.wallId, b.wallId) || edgeFirst(a) - edgeFirst(b);
  const label = (record: ConfinementElementRecord) => record.procedure!.kind === 'solera' ? 'Solera' : record.procedure!.position === 'interior' ? 'Internas' : 'Extremas';
  const column = (record: ConfinementElementRecord): ElementColumn => ({ group: record.wallId, label: label(record), position: record.procedure!.position ?? 'edge',
    values: { ...values.get(record)!, ...(record.section ? { section: sectionSize(record.section) } : {}), ...(record.detail ? { bars: barsText(record.detail.bars) } : {}) } });
  const parts = CONFINEMENT_KINDS.flatMap((kind) => {
    const own = records.filter((record) => record.procedure!.kind === kind.kind && record.procedure!.regime === kind.regime);
    if (!own.length) return [];
    const tables = levels.flatMap((levelId) => DIRECTIONS.flatMap((way) => {
      const here = own.filter((record) => record.levelId === levelId && direction(record.wallId) === way).sort(order);
      return here.length ? transposedTables(`${capital(kind.name)} en ${way.toUpperCase()} del nivel ${levelId}`, kind.steps, here.map(column), shown) : [];
    }));
    const governing = [...own].sort((a, b) => takenShare(values.get(b)!) - takenShare(values.get(a)!))[0]!, worked = values.get(governing)!;
    const steel = [compared('As', worked.As!, '≥', worked.AsReq!, 'As requerida', shown, 'cm2', ['As', 'As.req']), compared('As', worked.As!, '≥', worked.AsMin!, 'As mín', shown, 'cm2', ['As', 'As.min'])];
    const checks = kind.kind === 'solera' ? steel : [...steel, compared('An', worked.An!, '≥', worked.AnReq!, 'An requerida', shown, 'cm2', ['An', 'An.req']),
      compared('Ac', worked.Ac!, '≥', Math.max(worked.Acf ?? 0, worked.AcMin!), worked.Acf !== undefined ? 'máx(Acf, 15 t)' : '15 t', shown, 'cm2', ['Ac', 'Ac.min']),
      ...(worked.s !== undefined && worked.s1 !== undefined ? [compared('s', worked.s, '≤', Math.min(worked.s1, worked.s2!, worked.s3!, worked.s4!), 'mín(s1, s2, s3, s4)', shown, 'cm', ['s', 's.max'])] : [])];
    const name = `muro ${governing.wallId} del nivel ${governing.levelId}, ${label(governing).toLowerCase()}, caso ${governing.procedure!.caseId}`;
    return [heading(2, `Diseño de ${kind.name}`), sequenceTable(`Secuencia del diseño de ${kind.name} (${kind.reference})`, kind.steps), ...tables,
      ...(options.on('worked') ? [workedExample(`${kind.reference}: desarrollo del elemento que gobierna, ${name}`, kind.steps, worked, shown, governing.procedure!.position ?? 'edge', checks)] : [])];
  });
  return parts.length ? [heading(2, 'Parámetros comunes'), parameters, ...parts] : [];
}

const confinement: ReportChapter = {
  id: 'confinement', title: 'Diseño de confinamientos', available: ({ jobs }) => !!jobs.confinement,
  options: [toggle('provisions', 'Disposiciones de la norma'), toggle('worked', 'Desarrollo del elemento que gobierna'), toggle('schedule', 'Despiece del acero')],
  body: (context, options) => {
    const levels = [...new Set(context.jobs.confinement!.data.elements.map((element) => element.levelId))];
    return [
      ...(options.on('provisions') ? [provision(PROVISIONS.columns), provision(PROVISIONS.common)] : []),
      ...confinementProcedures(context, options),
      ...levels.flatMap((levelId) => section(`Resumen de ${levelId}`, [appTable(context, 'confinement', 'elements', `Elementos de confinamiento de ${levelId}`, { levelId })])),
      ...(options.on('schedule') ? barSchedule(context) : []),
    ];
  },
};

/**
 * What the program found of some steps of a procedure against the same steps worked by hand from their expressions, as
 * the .ict works them again, with the difference in percent.
 */
function handComparison(context: ReportContext, caption: string, steps: readonly SequenceStep[], values: Readonly<Record<string, number>>, ids: readonly string[], shown: Shown): Block {
  const byHand = workedByHand(steps, values, 'edge'), unit = (step: SequenceStep) => shown.unit(step.unit) ? ` (${shown.unit(step.unit)})` : '';
  const rows = steps.filter((step) => ids.includes(step.id) && values[step.id] !== undefined && byHand[step.id] !== undefined).map((step) => {
    const program = values[step.id]!, hand = byHand[step.id]!;
    return [`${steps.indexOf(step) + 1}) ${step.symbol}${unit(step)}`, shown.value(program, step.unit), shown.value(hand, step.unit), difference(context, program, hand)];
  });
  return table({ caption, headers: ['Paso', 'Programa', 'Cálculo manual', 'Diferencia (%)'], rows });
}

/** The steps the columns of the table of footings show, by column; and the soil's data its formulas read. */
const FOOTING_COLUMNS = [undefined, 'PD', 'PL', 'L', 'Bg', 'B', 'service', undefined, undefined, undefined];
const SOIL: readonly (readonly [string, string, StepUnit])[] = [['qa', 'σt', 'stress'], ['gamma', 'γ', 'volumetricWeight'], ['Df', 'Df', 'length']];
/** The foundations of the first storey's walls, each as its design kept it worked out. */
const footings = (jobs: JobRecords) => (jobs.confinement?.data.elements ?? []).filter((record) => record.kind === 'footing' && record.footingProcedure);

/**
 * The strip footings in the same order as the confinements: the soil's data once, the steps numbered, a row for each
 * wall with its widths and pressures, and the footing that governs worked out against the allowable pressures.
 */
const foundation: ReportChapter = {
  id: 'foundation', title: 'Cimentación', available: ({ jobs }) => footings(jobs).length > 0,
  options: [toggle('worked', 'Desarrollo del cimiento que gobierna'), toggle('compare', 'Comparación con el cálculo manual')],
  body: (context, options) => {
    const shown = shownSteps(context), records = footings(context.jobs).sort((a, b) => natural(a.wallId, b.wallId));
    const show = (value: number | undefined, unit: StepUnit) => value === undefined || !Number.isFinite(value) ? '' : shown.value(value, unit);
    const withUnit = (value: number, unit: StepUnit) => `${shown.value(value, unit)} ${shown.unit(unit)}`.trim();
    const first = records[0]!.footingProcedure!.values, detail = records[0]!.foundation;
    const kind = (value: 'plain' | 'reinforced' | undefined) => value === 'reinforced' ? 'concreto armado' : 'concreto simple';
    const rows = records.map((record) => { const own = record.footingProcedure!, values = own.values;
      return [record.wallId, show(values.PD, 'force'), show(values.PL, 'force'), show(values.L, 'length'), show(values.Bg, 'length'), show(values.B, 'length'),
        show(values.service, 'stress'), own.caseId ?? '', show(values.seismic, 'stress'), STATUS(record.status === 'VERIFIED' ? 'pass' : 'fail')]; });
    const u = (unit: StepUnit) => ` (${shown.unit(unit)})`;
    const soil: Record<string, number> = Object.fromEntries(SOIL.map(([id]) => [id, first[id as keyof typeof first] as number]));
    // The footing that comes nearest its allowable pressure, in service or with earthquake.
    const share = (record: ConfinementElementRecord) => { const values = record.footingProcedure!.values; return Math.max(values.service / values.qa, (values.seismic ?? 0) / values.qs); };
    const governing = [...records].sort((a, b) => share(b) - share(a))[0]!, worked = governing.footingProcedure!;
    const checks = [compared('σ', worked.values.service, '≤', worked.values.qa, 'σt', shown, 'stress', ['σ', 'σ_t']),
      ...(worked.values.seismic !== undefined ? [compared('σe', worked.values.seismic, '≤', worked.values.qs, 'σs', shown, 'stress', ['σ_e', 'σ_s'])] : [])];
    const numeric = Object.fromEntries(Object.entries(worked.values).filter(([, value]) => typeof value === 'number')) as Record<string, number>;
    return [
      heading(2, 'Parámetros del suelo y de la cimentación'),
      facts([['σt, presión admisible', withUnit(first.qa, 'stress')], ['σs, presión admisible con sismo', withUnit(first.qs, 'stress')], ['Df, profundidad de cimentación', withUnit(first.Df, 'length')],
        ['γ, peso específico del relleno', withUnit(first.gamma, 'volumetricWeight')],
        ['Cimiento', `${kind(detail?.footing.kind)}, altura ${withUnit(first.thickness, 'cm')}`], ['Sobrecimiento', `${kind(detail?.plinth.kind)}, ${shown.value(first.plinthWidth, 'cm')} × ${shown.value(first.plinthHeight, 'cm')} cm`]]),
      heading(2, 'Diseño del cimiento corrido'),
      sequenceTable('Secuencia del diseño del cimiento corrido (E.050 5.11, 22, 23.3 y 28)', FOOTING),
      table({ caption: 'Anchos y presiones de cada cimiento', headers: ['Muro', `PD${u('force')}`, `PL${u('force')}`, `L${u('length')}`, `B grav.${u('length')}`, `B${u('length')}`, `σ${u('stress')}`, 'Caso', `σe${u('stress')}`, 'Estado'], rows,
        // For a spreadsheet: B grav. and σ worked from the row and from the soil's data, in rows of their own over the table.
        exact: records.map((record) => rowExactCells(FOOTING, record.footingProcedure!.values as Readonly<Record<string, number | undefined>>, FOOTING_COLUMNS, soil, shown)),
        data: SOIL.map(([id, symbol, unit]) => ({ name: id, label: `${symbol} (${shown.unit(unit)})`, values: [null, shown.raw(soil[id]!, unit)] })) }),
      ...footingStructureTable(records, shown),
      ...(options.on('worked') ? [workedExample(`E.050: desarrollo del cimiento que gobierna, muro ${governing.wallId}${worked.caseId ? `, caso ${worked.caseId}` : ''}${worked.strip ? `, cimiento corrido de ${worked.strip.join(', ')}` : ''}`,
        FOOTING, numeric, shown, 'edge', checks)] : []),
      ...(options.on('compare') ? [handComparison(context, `Cimiento del muro ${governing.wallId}: programa y cálculo manual`, FOOTING, numeric, ['Bg', 'service', 'seismic'], shown)] : []),
      table({ caption: 'Cimentación adoptada por muro', headers: ['Muro', 'Cimentación'], rows: records.map((record) => [record.wallId, record.summary ?? '']) }),
    ];
  },
};

/**
 * The footings as concrete, under the factored pressure that governs each, over its wall's length: d, the moment at the
 * critical section and the steel it asks against the least, the bars placed, and the shear at d from the wall.
 */
function footingStructureTable(records: readonly ConfinementElementRecord[], shown: Shown): Block[] {
  const designed = records.filter((record) => record.footingProcedure?.structure);
  if (!designed.length) return [];
  const u = (unit: StepUnit) => ` (${shown.unit(unit)})`, plain = designed.some((record) => record.footingProcedure!.structure!.kind === 'plain');
  const show = (value: number | undefined, unit: StepUnit) => value === undefined || !Number.isFinite(value) ? '' : shown.value(value, unit);
  const rows = designed.map((record) => {
    const own = record.footingProcedure!.structure!, reinforced = own.kind === 'reinforced';
    const flexure = reinforced ? own.requiredArea !== undefined && own.providedArea! >= Math.max(own.requiredArea, own.minimumArea!) * (1 - 1e-9) : own.moment <= own.momentCapacity! * (1 + 1e-9);
    const bars = reinforced && own.spacing ? `Ø ${Number(modelValueIn(own.barDiameter!, 'length', 'mm').toFixed(1))} mm @ ${shown.value(own.spacing, 'cm')} cm` : reinforced ? '' : 'Concreto simple';
    return [record.wallId, own.caseId ?? own.combination, show(own.pressure, 'stress'), show(own.depth, 'cm'), show(own.moment, 'moment'),
      ...(plain ? [show(own.momentCapacity, 'moment')] : []), show(own.requiredArea, 'cm2'), show(own.minimumArea, 'cm2'), bars, show(own.providedArea, 'cm2'),
      show(own.shear, 'force'), show(own.shearCapacity, 'force'), STATUS(flexure && own.shear <= own.shearCapacity * (1 + 1e-9) ? 'pass' : 'fail')];
  });
  return [table({ caption: 'Flexión y cortante de cada cimiento', headers: ['Muro', 'Caso', `qu${u('stress')}`, `d${u('cm')}`, `Mu${u('moment')}`, ...(plain ? [`φMn${u('moment')}`] : []),
    `As req.${u('cm2')}`, `As mín.${u('cm2')}`, 'Armado', `As col.${u('cm2')}`, `Vu${u('force')}`, `φVc${u('force')}`, 'Estado'], rows })];
}

/** The slab panels step 8 designed with their design worked out; a panel the same on several levels, once with them all. */
function designedSlabs(jobs: JobRecords): { record: ConfinementElementRecord; levels: string[] }[] {
  const merged = new Map<string, { record: ConfinementElementRecord; levels: string[] }>();
  for (const record of jobs.confinement?.data.elements ?? []) {
    if (record.kind !== 'slab' || !record.slabProcedure) continue;
    const key = `${record.wallId}|${record.label}|${record.status}|${JSON.stringify(record.slabProcedure)}`, own = merged.get(key);
    if (own) own.levels.push(record.levelId); else merged.set(key, { record, levels: [record.levelId] });
  }
  return [...merged.values()].sort((a, b) => natural(a.record.wallId, b.record.wallId));
}

/**
 * The slabs in the order of the confinements: their materials once, the steps numbered with the article of E.060 each
 * applies, a column for each panel, and the panel that comes nearest its strength worked out.
 */
const slabs: ReportChapter = {
  id: 'slabs', title: 'Diseño de losas', available: ({ jobs }) => designedSlabs(jobs).length > 0,
  options: [toggle('worked', 'Desarrollo del paño que gobierna')],
  body: (context, options) => {
    const shown = shownSteps(context), { value } = measures(context), panels = designedSlabs(context.jobs), settings = slabsOf(context.settings);
    let materials: ReturnType<typeof slabMaterials> | undefined;
    try { materials = slabMaterials(context.settings); } catch { materials = undefined; }
    const ribbed = panels.some(({ record }) => record.slab?.kind === 'ribbed');
    const withUnit = (amount: number, unit: StepUnit) => `${shown.value(amount, unit)} ${shown.unit(unit)}`.trim();
    const kinds = [{ kind: 'one-way', title: 'Losas en una dirección', steps: SLAB_ONE_WAY }, { kind: 'two-way', title: 'Losas macizas en dos direcciones', steps: SLAB_TWO_WAY }] as const;
    const status: SequenceStep = { id: 'status', symbol: 'Estado', unit: 'number', formula: '', meaning: '' };
    return [
      heading(2, 'Materiales y sección'),
      facts([...(materials ? [['f′c', value(materials.concreteStrength, 'MPa')], ['fy', value(materials.steelYield, 'MPa')]] as const : []), ['Recubrimiento', value(settings.cover, 'cm')],
        ...(ribbed ? [['Ancho de vigueta', value(settings.ribWidth, 'cm')], ['Separación de viguetas', value(settings.ribSpacing, 'cm')], ['Losa superior', value(settings.topping, 'cm')]] as const : [])]),
      ...kinds.flatMap(({ kind, title, steps }) => {
        const own = panels.filter(({ record }) => record.slabProcedure!.kind === kind);
        if (!own.length) return [];
        // A step worked out only where its formula, worked by hand, gives what the design found: the moment by analysis
        // (8.3.1) where 8.3.4 does not apply, the strength of a rib whose block passes into its web, by their values.
        const stepsOf = (values: SlabProcedure['values']) => {
          const byHand = workedByHand(steps, values, 'edge'), holds = (step: SequenceStep) => { const own = values[step.id as keyof typeof values], hand = byHand[step.id];
            return own !== undefined && hand !== undefined && Math.abs(hand - own) <= 1e-6 * Math.max(1, Math.abs(own)); };
          return steps.map((step) => !step.expression || holds(step) ? step : { id: step.id, symbol: step.symbol, unit: step.unit, meaning: step.meaning,
            formula: step.id === 'Mu' ? 'Mu (por análisis, E.060 8.3.1)' : step.formula.replace(/ = [^≥]*/, '') });
        };
        const columns: ElementColumn[] = own.map(({ record, levels }) => ({ group: record.label ?? '', label: `${record.wallId} (${levels.join(', ')})`,
          values: { ...record.slabProcedure!.values, status: STATUS(record.status === 'VERIFIED' ? 'pass' : 'fail') } }));
        const share = ({ record }: (typeof own)[number]) => { const values = record.slabProcedure!.values; return Math.max(values.Mu / values.phiMn, values.Vu / values.phiVc, values.phiMnNeg ? values.MuNeg / values.phiMnNeg : 0); };
        const governing = [...own].sort((a, b) => share(b) - share(a))[0]!, values = governing.record.slabProcedure!.values;
        const checks = [compared('φMn', values.phiMn, '≥', values.Mu, 'Mu', shown, 'moment', ['φMn', 'Mu']), compared('φVc', values.phiVc, '≥', values.Vu, 'Vu', shown, 'force', ['φVc', 'Vu']),
          ...(values.phiMnNeg !== undefined ? [compared('φMn⁻', values.phiMnNeg, '≥', values.MuNeg, 'Mu⁻', shown, 'moment', ['φMn.neg', 'Mu.neg'])] : [])];
        return [
          heading(2, title),
          sequenceTable(`Secuencia del diseño de ${kind === 'one-way' ? 'losas en una dirección (E.060 8.3.4, 8.11, 9 y 10)' : 'losas en dos direcciones (E.060 13.7)'}`, steps),
          ...transposedTables('Diseño de cada paño', [...steps, status], columns, shown),
          ...(options.on('worked') ? [workedExample(`E.060: desarrollo del paño ${governing.record.wallId}, ${governing.record.label ?? ''}, niveles ${governing.levels.join(', ')}`, stepsOf(values), { ...values }, shown, 'edge', checks)] : []),
        ];
      }),
    ];
  },
};

/** Step 9 as the project is now: the roof's parapets, the sills built apart and the stair box; what lacks for them, nothing. */
function roofChecks(context: Pick<ReportContext, 'settings' | 'jobs'>) {
  try {
    const input = projectVerificationInput(context.settings), analysis = context.jobs.analysis?.data;
    return { parapets: parapetChecks(context.settings, input), sills: sillChecks(context.settings, input), stairs: analysis ? stairBoxChecks(context.settings, input, analysis) : [],
      concreteWeight: input.specificWeights.concrete };
  } catch { return { parapets: [], sills: [], stairs: [], concreteWeight: 0 }; }
}
/** Whether a non-bearing wall of the project is braced by columnetas, designed in concrete. */
function hasColumnetas(context: Pick<ReportContext, 'settings' | 'jobs'>): boolean {
  const { parapets, sills } = roofChecks(context);
  return [...parapets, ...sills].some((item) => item.columneta);
}

/**
 * E.070 29, 31.3 and 26.4 for the non-bearing walls and what stands on the roof, worked as San Bartolomé's chapter 12:
 * each formula, its values with their units and its result against the limit; the columnetas bracing them by E.060.
 */
const complementary: ReportChapter = {
  id: 'complementary', title: 'Verificaciones complementarias', available: (context) => { const own = roofChecks(context); return own.parapets.length + own.sills.length + own.stairs.length > 0; },
  body: (context) => {
    const { parapets, sills, stairs, concreteWeight } = roofChecks(context), { value } = measures(context);
    const step = (label: string, symbol: string, expression: string, quantities: Readonly<Record<string, Quantity>>, result: number, measure: Quantity[1]) =>
      liveStep(context, label, symbol, expression, quantities, result, measure);
    const megapascal = (amount: number) => modelValueFrom(amount, 'stress', 'MPa');
    /** A columneta as a member of concrete: its load, Mu and Vu as it is held, and φMn and φVc against them. */
    const columnetaBlock = (item: ParapetCheck) => {
      const own = item.columneta;
      if (!own) return [];
      const { z, u, c1 } = item.factors, held = item.support === 'columns-solera', fc = megapascal(own.fc), fy = megapascal(own.fy);
      const a = own.tensionSteel * own.fy / (0.85 * own.fc * own.width), load = own.masonryLoad + own.ownLoad;
      const values: Record<string, Quantity> = { w: [item.load, 'areaLoad'], b_t: [own.tributary, 'length'], Z: [z, undefined], U: [u, undefined], C_1: [c1, undefined],
        γ_c: [concreteWeight, 'volumetricWeight'], e: [item.grossThickness, 'length'], b: [own.width, 'cm'], q_m: [own.masonryLoad, 'lineLoad'], q_c: [own.ownLoad, 'lineLoad'],
        q: [load, 'lineLoad'], h: [item.height, 'length'], A_s: [own.tensionSteel, 'cm2'], fy: [fy, 'MPa'], fc: [fc, 'MPa'], d: [own.effectiveDepth, 'cm'], a: [a, 'cm'] };
      const vc = `φVc = 0.85 × 0.17 √f′c b d = ${value(own.shearCapacity, 'force')} ≥ Vu = ${value(own.shear, 'force')}`;
      return [procedure(`Columneta de ${item.name}, ${held ? 'arriostrada por la solera' : 'en voladizo'}: E.070 18.2 y 29.10; E.060 9.3.2.1, 9.3.2.3 y 11.3.1.1`, [
        step('Carga de la albañilería arriostrada', 'q_m', '{w} × {b_t}', values, own.masonryLoad, 'lineLoad'),
        step('Carga sísmica propia', 'q_c', '0.8 × {Z} × {U} × {C_1} × {γ_c} × {e} × {b}', values, own.ownLoad, 'lineLoad'),
        step('Carga sobre la columneta', 'q', '{q_m} + {q_c}', values, load, 'lineLoad'),
        step('Momento último', 'M_u', held ? '{q} × {h}² / 8' : '{q} × {h}² / 2', values, own.moment, 'moment'),
        step('Cortante último', 'V_u', held ? '{q} × {h} / 2' : '{q} × {h}', values, own.shear, 'force'),
        step('Profundidad del bloque de compresión', 'a', '{A_s} × {fy} / (0.85 × {fc} × {b})', values, a, 'cm'),
        step('Momento resistente, φ = 0.90', 'φMn', '0.9 × {A_s} × {fy} × ({d} − {a} / 2)', values, own.flexuralCapacity, 'moment'),
      ], [ruleCheck(`φMn = ${value(own.flexuralCapacity, 'moment')} ≥ Mu = ${value(own.moment, 'moment')}`, own.flexure.status, sides(context, 'moment', ['φMn', own.flexuralCapacity], '≥', ['M_u', own.moment])),
        ruleCheck(vc, own.shearResult.status, sides(context, 'force', ['φVc', own.shearCapacity], '≥', ['V_u', own.shear]))])];
    };
    const outOfPlaneBlocks = (items: readonly ParapetCheck[]) => items.flatMap((item) => {
      const { z, u, c1, gamma, ratio } = item.factors;
      const values: Record<string, Quantity> = { Z: [z, undefined], U: [u, undefined], C_1: [c1, undefined], γ: [gamma, 'volumetricWeight'], e: [item.grossThickness, 'length'],
        m: [item.coefficient, undefined], a: [item.span, 'length'], t: [item.thickness, 'length'], w: [item.load, 'areaLoad'], M_s: [item.moment, 'plateMoment'] };
      const limit = measurement(item.result.limit, 'stress'), levels = item.levels?.length ? ` - ${item.levels.join(', ')}` : '';
      return [procedure(`${item.name}${levels}: E.070 29.6, 29.7 y Tabla 12, b/a = ${figures(context, ratio)}`, [
        step('Carga sísmica perpendicular al plano', 'w', '0.8 × {Z} × {U} × {C_1} × {γ} × {e}', values, item.load, 'areaLoad'),
        step('Momento flector por unidad de longitud', 'M_s', '{m} × {w} × {a}²', values, item.moment, 'plateMoment'),
        step('Esfuerzo de tracción por flexión', 'f_m', '6 × {M_s} / {t}²', values, megapascal(item.stress), 'stress'),
      ], limit === undefined ? [] : [ruleCheck(`fm = ${value(megapascal(item.stress), 'stress')} ≤ f′t = ${value(limit, 'stress')}`, item.result.status,
        sides(context, 'stress', ['f_m', megapascal(item.stress)], '≤', ["f'_t", limit]))]), ...columnetaBlock(item)];
    });
    const braced = (items: readonly ParapetCheck[]) => items.some((item) => item.columneta) ? [provision(PROVISIONS.bracing)] : [];
    const parapetBlocks = outOfPlaneBlocks(parapets), sillBlocks = outOfPlaneBlocks(sills);
    const stairBlocks = stairs.map((item) => {
      const f = item.factors;
      const values: Record<string, Quantity> = { F_i: [f.floorForce, 'force'], P_i: [f.floorWeight, 'force'], C_1: [f.c1, undefined], P_e: [item.weight, 'force'],
        Z: [f.z, undefined], U: [f.u, undefined], S: [f.s, undefined] };
      return procedure(`Dirección ${item.direction.toUpperCase()}: E.030 57.2 y 58, E.070 26.4`, [
        step('Fuerza sísmica sobre la caja de escalera', 'F', '{F_i} / {P_i} × {C_1} × {P_e}', values, f.calculated, 'force'),
        step('Fuerza mínima', 'F_mín', '0.5 × {Z} × {U} × {S} × {P_e}', values, f.minimum, 'force'),
      ], [ruleCheck(`ΣVm = ${value(item.capacity, 'force')} (${item.walls} muros) ≥ F = ${value(item.force, 'force')}`, item.result.status,
        sides(context, 'force', ['V_m.sum', item.capacity], '≥', ['F_E', item.force]))]);
    });
    return [
      ...(parapetBlocks.length ? [heading(2, 'Parapetos fuera del plano'), provision(PROVISIONS.outOfPlane), provision(PROVISIONS.nonBearingTension), ...braced(parapets), ...parapetBlocks,
        appTable(context, 'complementary', 'parapets', 'Parapetos ante cargas perpendiculares a su plano')] : []),
      ...(sillBlocks.length ? [heading(2, 'Alféizares aislados'), provision(PROVISIONS.outOfPlane), provision(PROVISIONS.nonBearingTension), ...braced(sills), ...sillBlocks,
        appTable(context, 'complementary', 'sills', 'Alféizares aislados ante cargas perpendiculares a su plano')] : []),
      ...(stairBlocks.length ? [heading(2, 'Caja de escalera en la azotea'), provision(PROVISIONS.building), ...stairBlocks,
        appTable(context, 'complementary', 'stair-box', 'Caja de escalera ante la fuerza sísmica de la azotea')] : []),
    ];
  },
};

const timeHistory: ReportChapter = {
  id: 'time-history', title: 'Anexo: análisis tiempo-historia', available: ({ jobs }) => !!jobs['time-history'],
  body: (context) => {
    const sheets = timeHistorySheets(context.jobs['time-history']!.data, context.units, context.settings.timeHistory?.pairs ?? []);
    const cell = (value: string | number | null) => typeof value === 'number' ? context.format.number(value) : value ?? '';
    return [provision(e030Provisions(context.settings.building.seismicParameters.edition).timeHistory), ...sheets.map((sheet) => table({ caption: sheet.name, headers: sheet.headers, rows: sheet.rows.map((row) => row.map(cell)) }))];
  },
};

/** Each check of the report, one row each: what it checks, its reference, how many of what it checks meet it, and whether it is met. */
function verificationRows(context: ReportContext): string[][] {
    const { jobs } = context, e030 = e030Provisions(context.settings.building.seismicParameters.edition);
    const code = ({ code: own, clause }: { code: string; clause: string }) => `${own.replace('RNE ', '')} ${clause}`;
    // What it checks, how many of them meet it, unless what it found says more.
    const row = (check: string, reference: string, statuses: readonly (RuleStatus | undefined)[], what: string, detail?: string): string[] | undefined => {
      const decided = statuses.filter((status): status is RuleStatus => status !== undefined);
      if (!decided.length) return undefined;
      const failing = decided.filter((status) => status === 'fail').length;
      return [check, reference, detail ?? `${decided.length - failing} de ${decided.length} ${what} cumplen`, STATUS(failing ? 'fail' : 'pass')];
    };
    const density = (direction: Direction) => { const own = jobs.structuring?.data.density.find((item) => item.direction === direction);
      return own && row(`Densidad de muros en ${direction.toUpperCase()}`, code(PROVISIONS.density), [own.result.status], '',
        own.result.demand && own.result.limit ? `ΣLt/Ap = ${context.format.percent(own.result.demand.value)}, mínima ${context.format.percent(own.result.limit.value)}` : undefined); };
    const drifts = jobs.analysis ? driftChecks(context) : [];
    const shear = jobs['local-shear']?.data;
    const rows = [
      row('Espesor efectivo', code(PROVISIONS.thickness), (jobs.structuring?.data.thickness ?? []).map((item) => item.result.status), 'muros'),
      ...DIRECTIONS.map(density),
      row('Esfuerzo axial', code(PROVISIONS.axial), (jobs.verification?.data.axial ?? []).map((item) => item.result.status), 'muros'),
      ...drifts.map((item) => row(`Distorsión de entrepiso en ${item.direction.toUpperCase()}, ${item.caseId}`, code(e030.drift), item.stories.map((story) => story.status), 'entrepisos')),
      row('Control de fisuración', code(PROVISIONS.cracking), (shear?.summary ?? []).map((item) => item.result.status), 'muros por entrepiso'),
      row('Resistencia al corte del edificio', code(PROVISIONS.building), (shear?.global?.summary ?? []).map((item) => item.result.status), 'entrepisos por dirección'),
      row('Diseño de confinamientos', code(PROVISIONS.columns), (jobs.confinement?.data.elements ?? []).map((item) => item.status === 'VERIFIED' ? 'pass' : 'fail'), 'elementos'),
    ].filter((item): item is string[] => !!item);
    return rows;
}
const verified = ({ jobs }: Pick<ReportContext, 'jobs'>) => !!(jobs.structuring || jobs.verification || jobs.analysis || jobs['local-shear'] || jobs.confinement);

const summary: ReportChapter = {
  id: 'summary', title: 'Resumen de verificaciones', available: verified,
  body: (context) => {
    const rows = verificationRows(context);
    return rows.length ? [table({ caption: 'Resumen de verificaciones', headers: ['Verificación', 'Referencia', 'Resultado', 'Estado'], rows })] : [];
  },
};

/** What the engineer writes of the report, each a part of it as APA has it; one left empty is not reported. */
export const REPORT_TEXTS = [
  { id: 'abstract', title: 'Resumen' }, { id: 'introduction', title: 'Introducción' }, { id: 'purpose', title: 'Propósito' }, { id: 'discussion', title: 'Discusión' },
] as const;
export type ReportTextId = (typeof REPORT_TEXTS)[number]['id'];
const textOf = (settings: ProjectSettings, id: ReportTextId) => settings.calculationReport?.texts?.[id]?.trim() ?? '';
/** A part the engineer wrote, its paragraphs as written, apart where a blank line parts them. */
const written = (id: ReportTextId): ReportChapter => ({
  id, title: REPORT_TEXTS.find((item) => item.id === id)!.title, available: ({ settings }) => !!textOf(settings, id),
  body: ({ settings }) => textOf(settings, id).split(/\n\s*\n/).map((text) => text.replace(/\s*\n\s*/g, ' ').trim()).filter(Boolean).map(paragraph),
});

/** Each step of the calculation the report has, what it is and what it applies, in the order of the workflow. */
function calculationSteps(context: ReportContext): string[][] {
  const code = ({ code: own, clause }: { code: string; clause: string }) => `${own.replace('RNE ', '')} ${clause}`.trim();
  const e030 = e030Provisions(context.settings.building.seismicParameters.edition);
  const steps: Readonly<Record<string, readonly [string, string]>> = {
    geometry: ['Importación y dibujo de la geometría del plano', ''],
    structuring: ['Espesor efectivo y densidad de muros', `${code(PROVISIONS.thickness)}; ${code(PROVISIONS.density)}`],
    metering: ['Metrado de cargas y peso sísmico', `E.020; ${code(e030.weight)}`],
    axial: ['Esfuerzo axial de servicio de los muros', code(PROVISIONS.axial)],
    model: ['Modelo estructural de los muros', ''],
    analysis: ['Análisis sísmico', `${code(e030.baseShear)}; ${code(e030.drift)}`],
    shear: ['Control de fisuración, resistencia al corte del edificio y fuerzas del sismo severo', `${code(PROVISIONS.cracking)}; ${code(PROVISIONS.building)}; ${code(PROVISIONS.severe)}`],
    confinement: ['Diseño de los elementos de confinamiento', code(PROVISIONS.columns)],
    foundation: ['Diseño de la cimentación', 'E.050'],
    slabs: ['Diseño de losas', 'E.060 8.3.4, 13.7'],
    complementary: ['Verificaciones complementarias', code(PROVISIONS.outOfPlane)],
    'time-history': ['Análisis tiempo-historia', code(e030.timeHistory)],
  };
  return REPORT_CHAPTERS.filter((chapter) => steps[chapter.id] && chapter.available(context)).map((chapter, n) => [`${n + 1}`, steps[chapter.id]![0], steps[chapter.id]![1]]);
}
/** Whether the confinements were set out as San Bartolomé does: when any design kept its procedure. */
const sanBartolome = ({ jobs }: Pick<ReportContext, 'jobs'>) => !!jobs.confinement?.data.elements.some((record) => record.procedure);

/** How the report was worked: the codes, the analysis and its programs, and the steps in their order; only facts of the project. */
const methodology: ReportChapter = {
  id: 'methodology', title: 'Metodología', available: verified,
  body: (context) => {
    const { settings, jobs } = context, seismic = settings.seismic as ProjectSettings['seismic'] & { method?: string };
    const engines = [...new Set((jobs.analysis?.data.engines ?? []).map((item) => ENGINE_LABELS[item.engine] ?? item.engine))];
    const steps = calculationSteps(context);
    return [
      heading(2, 'Normas aplicadas'),
      facts(appliedCodes(context)),
      heading(2, 'Análisis y programas'),
      facts([['Método del análisis sísmico', seismic.method === 'modal-spectral' ? 'Modal espectral' : 'Estático'], ['Programa', 'ALBA'],
        ...(engines.length ? [['Motores de análisis', engines.join(', ')] as [string, string]] : []),
        ...(sanBartolome(context) ? [['Secuencia del diseño de confinamientos', 'San Bartolomé (2006)'] as [string, string]] : [])]),
      ...(steps.length ? [heading(2, 'Secuencia de cálculo'), table({ caption: 'Pasos del cálculo', headers: ['N°', 'Paso', 'Referencia'], rows: steps })] : []),
    ];
  },
};

/** What the checks found, each as a sentence: what it checks, by which provision, how many meet it and whether it holds. */
const conclusions: ReportChapter = {
  id: 'conclusions', title: 'Conclusiones', available: verified,
  body: (context) => verificationRows(context).map(([check, reference, result, status]) => paragraph(`${check}, según ${reference}: ${result}; ${status!.toLowerCase()}.`)),
};

/**
 * The works the report applies, in APA 7: each code of the RNE in the edition it was worked with, and San Bartolomé's
 * example where its sequence sets out the confinements; by author, then year and title.
 */
const references: ReportChapter = {
  id: 'references', title: 'Referencias', available: verified,
  body: (context) => {
    const codes = appliedCodes(context).flatMap(([code, title]) => {
      const own = /^RNE (E\.\d{3}):(\d{4})$/.exec(code);
      return own ? [{ year: own[2]!, text: `Ministerio de Vivienda, Construcción y Saneamiento. (${own[2]}). Norma ${own[1]} ${title}. Reglamento Nacional de Edificaciones.` }] : [];
    }).sort((a, b) => a.year.localeCompare(b.year) || a.text.localeCompare(b.text, 'es'));
    return [...codes.map((item) => paragraph(item.text)),
      ...(sanBartolome(context) ? [paragraph('San Bartolomé, Á. (2006). Ejemplo de aplicación de la Norma E.070 en el diseño de un edificio de albañilería confinada. Pontificia Universidad Católica del Perú.')] : [])];
  },
};

/**
 * As APA has a report: its abstract, introduction and purpose, how it was worked, the calculations and their results,
 * their discussion and conclusions, its references; an annex after them.
 */
export const REPORT_CHAPTERS: readonly ReportChapter[] = [written('abstract'), written('introduction'), written('purpose'), methodology,
  general, geometry, structuring, metering, axial, model, analysis, shear, confinement, foundation, slabs, complementary, summary,
  written('discussion'), conclusions, references, timeHistory];
export type ReportChapterId = (typeof REPORT_CHAPTERS)[number]['id'];

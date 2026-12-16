import { sectionId, type CageSpecification, type DesignConfiguration, type ReinforcementLayout, type SectionCandidate, type SectionShape, type VerificationCheck, type VerificationReport } from '@rolandoauqui99/masonry-design';
import { MASONRY_UI_UNITS, type MasonryBatchResponse, type MasonryDesignRequest, type MasonryDesignResponse } from '../../shared/masonry-contracts.js';
import { atWidth, type ConfinementTask } from './confinementPlan.js';
import type { ConfinementElementRecord } from './ProjectDocument.js';
import { confinementDetail, sectionSize as sizeText } from './confinementDetail.js';
import { cageOf, cageOutOfFrame, commonColumns, commonSection, missingDesigns, elementKey, inFrame, sectionInFrame, type CageFrame, type CommonColumn, type ConfinementEdit } from './confinementCage.js';
import { layoutAnchorage, lapLength, rneDesignParameters, RneE070RulesAdapter, type ConfinementBasis } from '@app-alba/masonry-design-integration';
import { designFrom, designIn } from './designUnits.js';
import { checkLabel } from './confinementChecks.js';
/** The coefficients of the codes in the units the designs run in. */
const DESIGN_PARAMETERS = rneDesignParameters(MASONRY_UI_UNITS);
/** The E.070 rules the designs are verified by: what works a design's procedure out, as it was verified. */
const E070_RULES = new RneE070RulesAdapter(DESIGN_PARAMETERS);

type Base = Pick<ConfinementElementRecord, 'id' | 'kind' | 'wallId' | 'levelId' | 'label' | 'columns' | 'place' | 'lintel' | 'walls'>;
const baseOf = (task: ConfinementTask): Base => ({ id: task.id, kind: task.kind, wallId: task.wallId, levelId: task.levelId, label: task.label, ...(task.columns ? { columns: task.columns } : {}), ...(task.place ? { place: task.place } : {}),
  ...(task.lintel ? { lintel: task.lintel } : {}), ...(task.walls ? { walls: task.walls } : {}) });
const sectionOf = (section: SectionShape): SectionCandidate => ({ ...section, id: sectionId(section) });


/** How the bars of a solution are anchored at each end, and their lap where they continue from below. */
function anchorageOf(configuration: DesignConfiguration, section: SectionShape, layout: ReinforcementLayout) {
  // Only of a design run with its materials and anchorage: nothing to say of one kept without them.
  if (!layout.bars.length || !configuration.materials || !configuration.context?.anchorage) return undefined;
  const bars = layoutAnchorage(configuration, { ...section, id: 'detail' }, layout, DESIGN_PARAMETERS);
  return { bars, ...(configuration.context.anchorage.lapSplices ? { lap: lapLength(layout) } : {}) };
}

/** The verified parts of a solution, as kept: its summary, size and the cage and detail to draw and edit it. */
function solved(configuration: DesignConfiguration | undefined, section: SectionShape, layout: ReinforcementLayout, bases?: readonly ConfinementBasis[]) {
  const bars = layout.bars, names = [...new Set(bars.map((bar) => bar.catalogId))].join('/');
  const procedure = configuration && bases?.length ? E070_RULES.procedure(configuration, section, layout, bases) : undefined;
  return {
    summary: `${sizeText(section)} ${bars.length} ${names} estribo ${layout.stirrup.catalogId}`,
    section: { width: section.width, depth: section.depth, ...(section.joined?.length ? { joined: section.joined } : {}) }, steelArea: bars.reduce((total, bar) => total + bar.area, 0),
    ...(bars.length ? { cage: cageOf(layout) } : {}),
    ...(procedure ? { procedure } : {}),
    ...(configuration ? { detail: confinementDetail(section, layout, configuration.demands.element.length, configuration.context.cover, anchorageOf(configuration, section, layout)) } : {}),
  };
}

/** The checks a verification failed, by what they check, for the record's message. */
/** The checks of the hoops' spacing: lengths, the actual gap against the most the norm allows. */
const SPACINGS: ReadonlySet<string> = new Set(['ties.first', 'ties.start', 'ties.middle', 'ties.end', 'ties.ends']);
const centimetres = (value: number) => designIn(value, 'cm').toFixed(1);
/** What failed, in Spanish; a spacing with how much it is and how much it may be. */
const failure = (item: VerificationCheck) => SPACINGS.has(item.id) && item.demand !== null && item.capacity !== null
  ? `${checkLabel(item)}: ${centimetres(item.demand)} cm, máximo ${centimetres(item.capacity)} cm` : checkLabel(item);

export function failedChecks(report: VerificationReport): string {
  // Without shear friction (a storey above that does not crack, E.070 8.6.4) the vertical steel holds the tension alone.
  const frictionless = !report.checks.some((item) => item.id.startsWith('column.shear'));
  const text = (item: VerificationCheck) => frictionless && item.id.startsWith('column.steel') ? 'Refuerzo vertical: tracción' : failure(item);
  return [...new Set(report.checks.filter((item) => item.mandatory && item.status !== 'PASS' && item.status !== 'NOT_APPLICABLE').map(text))].join('; ');
}

/** What a design gave: section, bars and stirrup of the first alternative, and how large it is. */
export function designOutcome(task: ConfinementTask, response: MasonryDesignResponse): ConfinementElementRecord {
  const base = baseOf(task);
  if (!response.ok) return { ...base, status: 'INCOMPLETE', message: response.message };
  if (response.data.mode === 'cage') {
    const { report, section, layout } = response.data;
    return { ...base, status: report.status, manual: true, ...solved(task.configuration, section, layout, task.bases), ...(report.status === 'VERIFIED' ? {} : { message: failedChecks(report) }) };
  }
  if (response.data.mode !== 'automatic') return { ...base, status: 'INCOMPLETE', message: 'Diseño no automático.' };
  const best = response.data.result.alternatives[0];
  if (!best) return { ...base, status: 'REJECTED', message: response.data.result.diagnostics[0] ?? 'Ninguna alternativa cumple.' };
  return { ...base, status: 'VERIFIED', ...solved(task.configuration, best.section, best.reinforcement, task.bases) };
}

/** The request that verifies a section and cage set by hand for an element, as its wall sees it. */
export function cageRequest(configuration: DesignConfiguration, edit: ConfinementEdit): MasonryDesignRequest {
  return { mode: 'cage', units: MASONRY_UI_UNITS, configuration, section: sectionOf(edit.section), cage: edit.cage };
}

/** What designs a task: its search, or the verification of what the engineer set for its element. */
const request = (task: ConfinementTask, edit: ConfinementEdit | undefined): MasonryDesignRequest =>
  edit ? cageRequest(task.configuration!, edit) : { mode: 'automatic', units: MASONRY_UI_UNITS, configuration: task.configuration! };

/** Every variant of one element designed again: by the edit given, or searched when there is none. */
export async function redesignElement(frames: readonly CageFrame[], edit: ConfinementEdit | undefined, run: (requests: readonly MasonryDesignRequest[]) => Promise<MasonryBatchResponse>): Promise<ConfinementElementRecord[]> {
  // Searched, it is tried wider as a whole run is; set by hand, it is only verified.
  if (!edit) return designWidening(frames.map(({ task }) => task), {}, run);
  const response = await run(frames.map(({ task }) => request(task, edit)));
  if (!response.ok) throw new Error(response.message);
  return frames.map(({ task }, n) => response.data[n] ? designOutcome(task, response.data[n]!) : cancelled(task));
}

/** A common column designed again: by the edit given, or searched on its common section, an L or a T as one. */
export async function redesignCommon(common: CommonColumn, edit: ConfinementEdit | undefined, run: Run, joint?: JointSection): Promise<ConfinementElementRecord> {
  return (await designCommons([common], edit ? { [common.key]: edit } : {}, run, joint))[0]!;
}

/** Whether walls cross at a column, rather than run on in line: only then can it be an L or a T. */
const crossing = (common: CommonColumn) => common.frames.some((frame) => frame.turned);
/** An L where every wall ends at the column, a T where one runs on past it, a cross where two do. */
function shapeOf(common: CommonColumn): 'L' | 'T' | '+' {
  const through = new Set(common.frames.filter((frame) => elementKey(frame.task.id).endsWith('/interior')).map((frame) => frame.task.wallId)).size;
  return through === 0 ? 'L' : through === 1 ? 'T' : '+';
}

type Run = (requests: readonly MasonryDesignRequest[]) => Promise<MasonryBatchResponse>;
type Section = ConfinementEdit['section'];
/**
 * Of a column where walls cross, the section it is designed with as one element, an L, a T or a cross, in the frame of
 * its first wall; none to design it as a rectangle.
 */
export type JointSection = (common: CommonColumn) => SectionShape | undefined;
/** One wall's search on a section fixed beforehand: only its steel is chosen. */
function fixedSearch(frame: CageFrame, section: Section): MasonryDesignRequest {
  const configuration = frame.task.configuration!;
  return { mode: 'automatic', units: MASONRY_UI_UNITS, configuration: { ...configuration, constraints: { ...configuration.constraints, sections: { mode: 'fixed', section: sectionInFrame(section, frame) } } } };
}
/** Bars of a cage, its four corners counted once. */
const barCount = (cage: CageSpecification) => 2 * cage.widthBars + 2 * Math.max(cage.depthBars - 2, 0);

interface Candidates { cages: CageSpecification[]; diagnostic?: string }
/**
 * The cages a common column may take on its section: those each wall's search found there, the lightest first, then
 * their envelope (most bars on each face, the larger bar and hoop at the closer spacing) as the last resort.
 */
function cageCandidates(common: CommonColumn, searches: readonly (MasonryDesignResponse | undefined)[]): Candidates {
  const catalog = common.frames[0]!.task.configuration!.catalog.bars, bar = (id: string) => catalog.find((item) => item.id === id);
  const found = new Map<string, CageSpecification>(), byWall: CageSpecification[][] = [];
  let diagnostic: string | undefined;
  searches.forEach((response, n) => {
    const frame = common.frames[n]!;
    if (!response?.ok || response.data.mode !== 'automatic') { diagnostic ??= response && !response.ok ? response.message : 'Cancelado.'; return; }
    const { alternatives, diagnostics } = response.data.result;
    if (!alternatives.length) diagnostic ??= `${frame.task.wallId}: ${diagnostics[0] ?? 'ninguna alternativa cumple'}`;
    const own = alternatives.map((alternative) => cageOutOfFrame(cageOf(alternative.reinforcement), frame));
    for (const cage of own) found.set(JSON.stringify(cage), cage);
    byWall.push(own);
  });
  const steel = (cage: CageSpecification) => barCount(cage) * (bar(cage.bar)?.area ?? 0) + (cage.joined ?? []).reduce((total, face) => total + barCount({ ...cage, ...face }) * (bar(cage.bar)?.area ?? 0), 0);
  const larger = (a: string, b: string) => (bar(b)?.diameter ?? 0) > (bar(a)?.diameter ?? 0) ? b : a;
  const both = (all: CageSpecification, cage: CageSpecification): CageSpecification => ({ ...all, bar: larger(all.bar, cage.bar), tie: larger(all.tie, cage.tie), widthBars: Math.max(all.widthBars, cage.widthBars),
    depthBars: Math.max(all.depthBars, cage.depthBars), endSpacing: Math.min(all.endSpacing, cage.endSpacing), middleSpacing: Math.min(all.middleSpacing, cage.middleSpacing),
    ...(all.joined ? { joined: all.joined.map((face, n) => ({ widthBars: Math.max(face.widthBars, cage.joined?.[n]?.widthBars ?? 0), depthBars: Math.max(face.depthBars, cage.joined?.[n]?.depthBars ?? 0) })) } : {}) });
  // The lightest vertical steel first, and with it the thinner hoop, the one bent most easily on site.
  const lightest = (list: readonly CageSpecification[]) => [...list].sort((a, b) => steel(a) - steel(b) || (bar(a.tie)?.diameter ?? 0) - (bar(b.tie)?.diameter ?? 0));
  // The walls' own designs, then all of them at once; then, where that is too much, what one wall asks with what
  // another does: the bars one needs with the hoops the other needs.
  const cages = lightest([...found.values()]);
  if (cages.length > 1) {
    const top = cages.reduce(both);
    if (!found.has(JSON.stringify(top))) { found.set(JSON.stringify(top), top); cages.push(top); }
    const pairs = new Map<string, CageSpecification>();
    for (const [n, own] of byWall.entries()) for (const other of byWall.slice(n + 1)) for (const a of own) for (const b of other) {
      const pair = both(a, b), key = JSON.stringify(pair);
      if (!found.has(key)) pairs.set(key, pair);
    }
    cages.push(...lightest([...pairs.values()]));
  }
  return { cages, ...(diagnostic ? { diagnostic } : {}) };
}

/**
 * The element common to walls that meet at a column, designed as one (E.070 26.1 a): its section, along each
 * direction, the larger any wall's own design asks, or, where walls cross, the L, the T or the cross the joint gives;
 * its cage, the lightest that holds for every wall it serves, each seeing it from its own rectangle. One set by hand
 * is verified instead.
 */
async function designCommons(all: readonly CommonColumn[], edits: Readonly<Record<string, ConfinementEdit>>, run: Run, joint?: JointSection): Promise<ConfinementElementRecord[]> {
  const sectionFor = (common: CommonColumn) => (joint && crossing(common) ? joint(common) : undefined) ?? commonSection(common);
  const planned = all.map((common) => { const edit = edits[common.key]; return { common, edit, section: edit?.section ?? sectionFor(common) }; });
  const searched = planned.filter((item) => !item.edit && item.section);
  const searches = searched.length ? await run(searched.flatMap(({ common, section }) => common.frames.map((frame) => fixedSearch(frame, section!)))) : { ok: true as const, data: [] };
  if (!searches.ok) throw new Error(searches.message);
  let at = 0;
  const candidates = planned.map((item): typeof item & Candidates => {
    if (item.edit) return { ...item, cages: [item.edit.cage] };
    if (!item.section) return { ...item, cages: [] };
    return { ...item, ...cageCandidates(item.common, item.common.frames.map(() => searches.data[at++])) };
  });
  // The lightest cage first, for every column at once; a column tries its next one only while none has held.
  const outcomes = new Map<string, ConfinementElementRecord>();
  for (let round = 0; ; round++) {
    const pending = candidates.filter(({ common, section, cages }) => section && round < cages.length && outcomes.get(common.key)?.status !== 'VERIFIED');
    if (!pending.length) break;
    const verified = await run(pending.flatMap(({ common, section, cages }) => commonRequests(common, { section: section!, cage: cages[round]! })));
    if (!verified.ok) throw new Error(verified.message);
    at = 0;
    for (const { common, edit, section, cages } of pending) outcomes.set(common.key, commonOutcome(common, { section: section!, cage: cages[round]! }, common.frames.map(() => verified.data[at++]), !!edit));
  }
  return candidates.map(({ common, section, diagnostic }) => !section ? incompleteCommon(common)
    : outcomes.get(common.key) ?? { ...incompleteCommon(common, section), status: 'REJECTED', section, message: `Ningún armado cumple en ${sizeText(section)} para todos sus muros${diagnostic ? `: ${diagnostic}` : '.'}` });
}

/** An L where every wall ends at the column, a T where one runs on past it, a cross where two do; none for a rectangle. */
const shapeFor = (common: CommonColumn, section: Section | undefined) => section?.joined?.length ? { shape: shapeOf(common) } : {};
/** DEPURACIÓN, provisional: which of its walls keeps a common column waiting, and why. */
const missingMessage = (common: CommonColumn) => { const missing = missingDesigns(common); return missing.length ? `Falta el diseño verificado de ${missing.join('; ')}.` : 'Falta el diseño verificado de alguno de sus muros.'; };
const incompleteCommon = (common: CommonColumn, section?: Section): ConfinementElementRecord => ({ id: common.key, kind: 'common-column', wallId: common.walls[0]!, walls: common.walls, ...shapeFor(common, section),
  levelId: common.levelId, label: `Columna ${common.column}`, columns: [common.column], status: 'INCOMPLETE', message: missingMessage(common) });

/** The requests that verify a common column for every wall it serves. */
export function commonRequests(common: CommonColumn, edit: ConfinementEdit): MasonryDesignRequest[] {
  return common.frames.map((frame) => cageRequest(frame.task.configuration!, inFrame(edit, frame)));
}

/**
 * The record of a column common to several walls: verified only when it holds for each of them. It is kept in the
 * frame of the first wall, as the element is edited.
 */
export function commonOutcome(common: CommonColumn, edit: ConfinementEdit, responses: readonly (MasonryDesignResponse | undefined)[], manual: boolean): ConfinementElementRecord {
  const walls = common.walls;
  const turned = [...new Set(common.frames.filter((frame) => frame.turned).map((frame) => frame.task.wallId))];
  const base = { id: common.key, kind: 'common-column', wallId: walls[0]!, walls, ...(turned.length ? { turned } : {}), ...shapeFor(common, edit.section), levelId: common.levelId, label: `Columna ${common.column}`, columns: [common.column], ...(manual ? { manual: true } : {}) };
  const failed = responses.flatMap((response, n) => {
    const wall = common.frames[n]!.task.wallId;
    if (!response) return [{ wall, status: 'INCOMPLETE' as const, text: 'Cancelado.' }];
    if (!response.ok) return [{ wall, status: 'INCOMPLETE' as const, text: response.message }];
    if (response.data.mode !== 'cage' || response.data.report.status === 'VERIFIED') return [];
    return [{ wall, status: response.data.report.status, text: failedChecks(response.data.report) }];
  });
  // Laid out as the first wall sees it, as the record is kept.
  const own = Math.max(0, common.frames.findIndex((frame) => !frame.turned && !frame.part)), first = responses[own];
  const layout = first?.ok && first.data.mode === 'cage' ? first.data.layout : undefined;
  const status = failed.some((item) => item.status === 'INCOMPLETE') ? 'INCOMPLETE' : failed.length ? 'REJECTED' : 'VERIFIED';
  return { ...base, status, ...(layout ? solved(common.frames[own]!.task.configuration, edit.section, layout, common.frames[own]!.task.bases) : {}), ...(failed.length ? { message: failed.map((item) => `${item.wall}: ${item.text}`).join(' | ') } : {}) };
}

const cancelled = (task: ConfinementTask): ConfinementElementRecord => ({ ...baseOf(task), status: 'INCOMPLETE', message: 'Cancelado.' });

/**
 * Each element designed at the width it is drawn; one the search finds nothing for, tried a step wider at a time, all
 * its variants together, so that it keeps one width: only the elements that need it are searched again. A design wider
 * than drawn says so, for the model to be drawn as it.
 */
async function designWidening(ready: readonly ConfinementTask[], edits: Readonly<Record<string, ConfinementEdit>>, run: Run): Promise<ConfinementElementRecord[]> {
  const response = await run(ready.map((task) => request(task, edits[elementKey(task.id)])));
  if (!response.ok) throw new Error(response.message);
  const records = ready.map((task, n) => response.data[n] ? designOutcome(task, response.data[n]!) : cancelled(task));
  const key = (task: ConfinementTask) => elementKey(task.id);
  for (let round = 0; ; round++) {
    const failing = new Set(ready.filter((task, n) => !edits[key(task)] && records[n]!.status === 'REJECTED' && round < (task.widths?.length ?? 0)).map(key));
    if (!failing.size) break;
    const indexes = ready.flatMap((task, n) => failing.has(key(task)) ? [n] : []);
    const wider = await run(indexes.map((n) => ({ mode: 'automatic', units: MASONRY_UI_UNITS, configuration: atWidth(ready[n]!.configuration!, ready[n]!.widths![round]!) })));
    if (!wider.ok) throw new Error(wider.message);
    const tried = new Map(indexes.map((n, k) => [n, wider.data[k] ? designOutcome(ready[n]!, wider.data[k]!) : cancelled(ready[n]!)] as const));
    for (const element of failing) {
      const own = indexes.filter((n) => key(ready[n]!) === element);
      // Taken only when it holds for every variant; else the next width, and the last reason why not.
      if (own.every((n) => tried.get(n)!.status === 'VERIFIED')) own.forEach((n) => { records[n] = tried.get(n)!; });
      else own.forEach((n) => { if (records[n]!.status !== 'VERIFIED') records[n] = tried.get(n)!; });
    }
  }
  return records.map((record, n) => {
    const task = ready[n]!, drawn = task.drawnWidth, width = record.section?.width;
    if (record.status === 'REJECTED' && task.widths?.length && !edits[key(task)]) return { ...record, message: `Ni con ${task.widths.at(-1)} mm de ancho hay solución. ${record.message ?? ''}`.trim() };
    if (record.status !== 'VERIFIED' || !drawn || !width || width <= drawn) return record;
    return { ...record, note: task.kind === 'solera' ? `Necesita ${width} mm de ancho y el muro tiene ${drawn}: sobresale de él.`
      : `Necesita ${width} mm de ancho y está dibujada con ${drawn}: dibújala así y vuelve a analizar.` };
  });
}

/**
 * A solera with the room its bars have in its end columns as those were designed, their depth along the wall less the
 * cover, in place of the size they were drawn with; as it was where its wall's end columns have no verified design.
 */
function anchoredInEndColumns(task: ConfinementTask, records: readonly ConfinementElementRecord[]): ConfinementTask {
  const configuration = task.configuration!, end = records.find((record) => record.id === `${task.levelId}/${task.wallId}/edge` && record.status === 'VERIFIED');
  const depth = end?.detail?.section.depth ?? end?.section?.depth;
  if (depth === undefined || !(depth > 0)) return task;
  const room = depth - configuration.context.cover;
  return { ...task, configuration: { ...configuration, context: { ...configuration.context, anchorage: { ...configuration.context.anchorage, startAvailable: room, endAvailable: room } } } };
}

/** E.070 27.4.e: the least hoop of a wall that does not crack, ¼". */
const QUARTER_INCH = designFrom(6.35, 'mm');
/**
 * A first-storey column whose design the storeys above take: its hoops of ¼" or more, the least those storeys ask
 * where their walls do not crack (E.070 27.4.e), so that one design holds in all of them.
 */
const forEveryStorey = (task: ConfinementTask): ConfinementTask => task.configuration?.context.story === 1 ? quarterInchTies(task) : task;
/** A column searched only with hoops of ¼" or more, as the first storey takes them. */
const quarterInchTies = (task: ConfinementTask): ConfinementTask => {
  const configuration = task.configuration;
  if (!configuration || task.kind !== 'column') return task;
  const bars = configuration.catalog.bars.map((bar) => ({ ...bar, transverse: bar.transverse && bar.diameter >= QUARTER_INCH * (1 - 1e-9) }));
  return { ...task, configuration: { ...configuration, catalog: { ...configuration.catalog, bars } } };
};

/** One storey of an element that the first storey's design is built in: how that design is verified there. */
interface Storey { ids: readonly string[]; requests(edit: ConfinementEdit): MasonryDesignRequest[]; outcome(edit: ConfinementEdit, responses: readonly (MasonryDesignResponse | undefined)[]): ConfinementElementRecord[] }
/** An element built the same in every storey, with the designs it may take, the lightest first. */
interface Rising { key: string; storeys: readonly Storey[]; candidates: readonly ConfinementEdit[] }
/** The design of each column task, verified as set and kept as found, not as set by hand. */
const taskStorey = (tasks: readonly ConfinementTask[]): Storey => ({
  ids: tasks.map((task) => task.id),
  requests: (edit) => tasks.map((task) => cageRequest(task.configuration!, edit)),
  outcome: (_edit, responses) => tasks.map((task, n) => { if (!responses[n]) return cancelled(task); const { manual: _manual, ...record } = designOutcome(task, responses[n]!); return record; }),
});
const commonStorey = (common: CommonColumn): Storey => ({
  ids: [common.key], requests: (edit) => commonRequests(common, edit), outcome: (edit, responses) => [commonOutcome(common, edit, responses, false)],
});
type Catalog = DesignConfiguration['catalog']['bars'];
/** The vertical steel of a cage, by the areas of its catalog. */
const steelOf = (cage: CageSpecification, catalog: Catalog) => {
  const area = catalog.find((bar) => bar.id === cage.bar)?.area ?? 0;
  return area * (barCount(cage) + (cage.joined ?? []).reduce((total, face) => total + barCount({ ...cage, ...face }), 0));
};
/**
 * Two designs of one element as one: the larger section, the larger bar and hoop, the most bars on each face and the
 * closer hoops; none where their sections are joined differently.
 */
function enveloping(a: ConfinementEdit, b: ConfinementEdit, catalog: Catalog): ConfinementEdit | undefined {
  if (JSON.stringify(a.section.joined ?? []) !== JSON.stringify(b.section.joined ?? [])) return undefined;
  const diameter = (id: string) => catalog.find((bar) => bar.id === id)?.diameter ?? 0, larger = (x: string, y: string) => diameter(y) > diameter(x) ? y : x;
  const [x, y] = [a.cage, b.cage];
  return {
    section: { ...a.section, width: Math.max(a.section.width, b.section.width), depth: Math.max(a.section.depth, b.section.depth) },
    cage: { ...x, bar: larger(x.bar, y.bar), tie: larger(x.tie, y.tie), widthBars: Math.max(x.widthBars, y.widthBars), depthBars: Math.max(x.depthBars, y.depthBars),
      endSpacing: Math.min(x.endSpacing, y.endSpacing), middleSpacing: Math.min(x.middleSpacing, y.middleSpacing),
      ...(x.joined ? { joined: x.joined.map((face, n) => ({ widthBars: Math.max(face.widthBars, y.joined?.[n]?.widthBars ?? 0), depthBars: Math.max(face.depthBars, y.joined?.[n]?.depthBars ?? 0) })) } : {}) },
  };
}
/**
 * The designs an element may take in every storey, once each, the lightest first: what each storey that asks more
 * designs on its own, and that with the first storey's design taken in, its section and hoops kept where they govern.
 */
const candidatesOf = (built: ConfinementEdit | undefined, records: readonly ConfinementElementRecord[], catalog: Catalog): ConfinementEdit[] => {
  const found = new Map<string, ConfinementEdit>();
  for (const record of records) if (record.status === 'VERIFIED' && record.section && record.cage) {
    const own = { section: record.section, cage: record.cage }, both = built && enveloping(built, own, catalog);
    for (const edit of both ? [both, own] : [own]) found.set(JSON.stringify(edit), edit);
  }
  return [...found.values()].sort((a, b) => steelOf(a.cage, catalog) - steelOf(b.cage, catalog));
};
/**
 * Of the designs an element may take, the lightest that holds in every storey it is built in, the records of each
 * storey with it; none for an element no design holds in all of them.
 */
async function everywhere(elements: readonly Rising[], run: Run): Promise<Map<string, ConfinementElementRecord[]>> {
  const held = new Map<string, ConfinementElementRecord[]>();
  for (let round = 0; ; round++) {
    const pending = elements.filter((element) => round < element.candidates.length && !held.has(element.key));
    if (!pending.length) return held;
    const response = await run(pending.flatMap((element) => element.storeys.flatMap((storey) => storey.requests(element.candidates[round]!))));
    if (!response.ok) throw new Error(response.message);
    let at = 0;
    for (const element of pending) {
      const edit = element.candidates[round]!;
      const records = element.storeys.flatMap((storey) => { const count = storey.requests(edit).length, own = response.data.slice(at, at + count); at += count; return storey.outcome(edit, own); });
      if (records.every((record) => record.status === 'VERIFIED')) held.set(element.key, records);
    }
  }
}
/** Records with those of the same id replaced. */
const replaced = (records: readonly ConfinementElementRecord[], by: readonly ConfinementElementRecord[]) => records.map((record) => by.find((item) => item.id === record.id) ?? record);

/** Whether a task is a column above the first storey. */
const upperColumn = (task: ConfinementTask) => task.kind === 'column' && (task.configuration?.context.story ?? 1) > 1;
/** The levels of the first storey among the tasks: where the columns are designed that the storeys above take. */
const firstLevels = (tasks: readonly ConfinementTask[]) => new Set(tasks.filter((task) => task.configuration?.context.story === 1).map((task) => task.levelId));
/** Of the verified designs of one element, the heaviest: what each of its variants must hold. */
const heaviest = (records: readonly ConfinementElementRecord[]) =>
  records.filter((record) => record.status === 'VERIFIED' && record.section && record.cage).sort((a, b) => (b.steelArea ?? 0) - (a.steelArea ?? 0))[0];
/** A design taken from the first storey: kept as found, not as set by hand, and saying where it comes from. */
const asFirst = (record: ConfinementElementRecord, from: string): ConfinementElementRecord => {
  const { manual: _manual, ...own } = record;
  return { ...own, note: record.status === 'VERIFIED' ? `Armado del primer piso (${from}).` : `El armado del primer piso (${from}) no cumple aquí.` };
};

/**
 * One run of the confinement design. Each element is designed for its own wall alone, as E.070 26.1 a asks; one set
 * by hand is verified instead of searched. Then every column where walls meet is designed as one element for all of
 * them, or the one set for it by hand is verified for each. With `asFirstStorey`, a column above the first storey,
 * and a common one too, is not searched: it takes the design of the same column in the first storey, as is built on
 * site, verified for its own storey, and says so where that design does not hold there.
 */
export async function runConfinement(given: readonly ConfinementTask[], everyTask: readonly ConfinementTask[], kept: readonly ConfinementElementRecord[],
  edits: Readonly<Record<string, ConfinementEdit>>, run: (requests: readonly MasonryDesignRequest[]) => Promise<MasonryBatchResponse>, joint?: JointSection,
  asFirstStorey = false): Promise<ConfinementElementRecord[]> {
  // The first storey's columns, the common ones among them, designed to hold in every storey above as well.
  const tasks = asFirstStorey ? given.map(forEveryStorey) : given, allTasks = asFirstStorey ? everyTask.map(forEveryStorey) : everyTask;
  const ready = tasks.filter((task) => task.configuration), first = firstLevels(allTasks), firstLevel = [...first][0];
  // The columns and lintels first; then the soleras, anchored in the end columns as they were designed (E.070 20.5).
  // A batch is sent only when there is something in it.
  const batch = (part: readonly ConfinementTask[], own = edits) => part.length ? designWidening(part, own, run) : Promise.resolve([]);
  const inherits = (task: ConfinementTask) => asFirstStorey && upperColumn(task) && !edits[elementKey(task.id)];
  const below = await batch(ready.filter((task) => task.kind !== 'solera' && !inherits(task)));
  // Above the first storey, each column with the design of its wall's column there, verified for its own storey.
  // The designs of this run before those kept from an earlier one, of the same element.
  const current = <T extends { id: string }>(fresh: readonly T[], old: readonly T[]) => [...fresh, ...old.filter((record) => !fresh.some((own) => own.id === record.id))];
  const upper = ready.filter(inherits), source = new Map<string, string>(), inherited: Record<string, ConfinementEdit> = { ...edits };
  const fromOf = (task: ConfinementTask) => { const [, wall, position] = task.id.split('/'); return `${firstLevel}/${wall}/${position}`; };
  for (const task of upper) {
    const design = heaviest(current(below, kept).filter((record) => elementKey(record.id) === fromOf(task)));
    if (design) { inherited[elementKey(task.id)] = { section: design.section!, cage: design.cage! }; source.set(elementKey(task.id), firstLevel!); }
  }
  let above = (await batch(upper, inherited)).map((record) => source.has(elementKey(record.id)) ? asFirst(record, source.get(elementKey(record.id))!) : record);
  let lowest = below;
  // Above, E.070 8.6.4 takes the storey's own moment, without the ½ Vm1 h of the first storey, and may ask more steel
  // than the design the column is built with: then it takes, in every storey, the lightest design that holds in all,
  // among those its storeys ask on their own. Only where its first storey is designed in this run.
  const takers = upper.filter((task) => source.has(elementKey(task.id)));
  const short = [...new Set(takers.filter((task) => above.find((record) => record.id === task.id)?.status !== 'VERIFIED').map(fromOf))]
    .filter((from) => ready.some((task) => first.has(task.levelId) && elementKey(task.id) === from));
  if (short.length) {
    const asking = takers.filter((task) => short.includes(fromOf(task)) && above.find((record) => record.id === task.id)?.status !== 'VERIFIED');
    const own = await designWidening(asking.map(quarterInchTies), {}, run);
    const held = await everywhere(short.map((from): Rising => ({
      key: from,
      storeys: [taskStorey(ready.filter((task) => first.has(task.levelId) && elementKey(task.id) === from)), taskStorey(takers.filter((task) => fromOf(task) === from))],
      candidates: (() => { const taker = takers.find((task) => fromOf(task) === from)!;
        return candidatesOf(inherited[elementKey(taker.id)], own.filter((record) => asking.some((task) => task.id === record.id && fromOf(task) === from)), taker.configuration!.catalog.bars); })(),
    })), run);
    const all = [...held.values()].flat();
    lowest = replaced(below, all);
    above = replaced(above, all.filter((record) => !first.has(record.levelId)).map((record) => asFirst(record, firstLevel!)));
  }
  const before = [...lowest, ...above];
  const soleras = ready.filter((task) => task.kind === 'solera').map((task) => anchoredInEndColumns(task, current(before, kept)));
  const designed = [...before, ...await batch(soleras)];
  const missing = tasks.filter((task) => !task.configuration).map((task): ConfinementElementRecord => ({ ...baseOf(task), status: 'INCOMPLETE', message: task.missing! }));
  // Columns met by a wall of this run, with the designs of walls outside it as they were kept.
  const fresh = new Set(designed.map((record) => record.id));
  const records = [...kept.filter((record) => !fresh.has(record.id)), ...designed];
  const commons = commonColumns(allTasks, records).filter((common) => common.frames.some((frame) => fresh.has(frame.task.id)));
  if (!asFirstStorey) return [...designed, ...missing, ...await designCommons(commons, edits, run, joint)];
  // The common columns of the first storey first; those above take theirs, as the same column of the plan, where it
  // joins the same walls.
  const lower = await designCommons(commons.filter((common) => first.has(common.levelId)), edits, run, joint);
  const known = current(lower, kept.filter((record) => record.kind === 'common-column'));
  const commonEdits: Record<string, ConfinementEdit> = { ...edits }, commonSource = new Map<string, ConfinementElementRecord>();
  for (const common of commons.filter((item) => !first.has(item.levelId) && !edits[item.key])) {
    const design = heaviest(known.filter((record) => first.has(record.levelId) && record.columns?.includes(common.column) && (record.walls ?? []).join() === common.walls.join()));
    if (design) { commonEdits[common.key] = { section: design.section!, cage: design.cage! }; commonSource.set(common.key, design); }
  }
  let higher = (await designCommons(commons.filter((common) => !first.has(common.levelId)), commonEdits, run, joint))
    .map((record) => commonSource.has(record.id) ? asFirst(record, commonSource.get(record.id)!.levelId) : record);
  let lowerCommons = lower;
  // The same where walls meet: the lightest design that holds in every storey the common column is built in.
  const fromCommon = (common: CommonColumn) => commonSource.get(common.key)?.id;
  const takersOf = commons.filter((common) => !first.has(common.levelId) && commonSource.has(common.key));
  const failing = takersOf.filter((common) => higher.find((record) => record.id === common.key)?.status !== 'VERIFIED');
  const shortCommons = [...new Set(failing.map(fromCommon))].flatMap((key) => { const base = commons.find((common) => common.key === key && first.has(common.levelId)); return base ? [base] : []; });
  if (shortCommons.length) {
    const asking = failing.filter((common) => shortCommons.some((base) => base.key === fromCommon(common)));
    const own = await designCommons(asking.map((common) => ({ ...common, frames: common.frames.map((frame) => ({ ...frame, task: quarterInchTies(frame.task) })) })), {}, run, joint);
    const held = await everywhere(shortCommons.map((base): Rising => ({
      key: base.key,
      storeys: [commonStorey(base), ...takersOf.filter((common) => fromCommon(common) === base.key).map(commonStorey)],
      candidates: candidatesOf(commonEdits[asking.find((common) => fromCommon(common) === base.key)!.key], own.filter((record) => asking.some((common) => common.key === record.id && fromCommon(common) === base.key)),
        base.frames[0]!.task.configuration!.catalog.bars),
    })), run);
    const all = [...held.values()].flat();
    lowerCommons = replaced(lower, all);
    higher = replaced(higher, all.filter((record) => !first.has(record.levelId)).map((record) => asFirst(record, commonSource.get(record.id)!.levelId)));
  }
  return [...designed, ...missing, ...lowerCommons, ...higher];
}

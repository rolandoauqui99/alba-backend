import { E060OneWaySlab2009, E060TwoWaySlab2009, type OneWaySlabDesign, type ProvidedBars, type RuleResult, type SlabBar, type TwoWayFlexure, type TwoWaySlabDesign } from '@app-alba/peru-rne';
import { slabRegimeResolver, type SlabPanelRegime } from '@app-alba/analysis-core/analysis/tributary/SlabPanelAssignments';
import { resolveBuildingAreaLoads } from '@app-alba/structural-core/metering/BuildingAreaLoads';
import { assignedMaterial } from '@app-alba/structural-core/materials/MaterialCatalog';
import { MODEL_UNITS } from '../../../shared/units.js';
import { builtLength, toDesign } from '../designUnits.js';
import type { ConfinementElementRecord, ProjectSettings } from '../ProjectDocument.js';
import { planPanels } from '../slabPanels.js';
import { slabHoles } from '../openings.js';
import { analyseRibbedOpening } from './ribbedOpenings.js';
import { ribbedBlocks } from './ribbedBlocks.js';
import { slabContinuity, slabStrips, type Axis, type PanelContinuity, type SlabStrip } from './slabContinuity.js';
import { slabMaterials, slabsOf, type SlabMaterials, type SlabSettings } from './slabSettings.js';
import { RIBBED_SIZES, SOLID_SIZES, ribbedWeight, stripSpans, supportWidth } from './slabSizing.js';

/** The slab settings with what the catalogs make of them. */
type Slabs = Omit<SlabSettings, 'bars'> & SlabMaterials;

/** The rules work in the project's own units: nothing is converted. */
const oneWay = new E060OneWaySlab2009(MODEL_UNITS.units);
const twoWay = new E060TwoWaySlab2009(MODEL_UNITS.units);

/** Bars as the detail keeps them, in the units of the designs: one or two per rib, or at a spacing per strip. */
export interface SlabBars { diameter: number; count?: number; spacing?: number }
/** A slab panel as designed, in the units of the designs. */
/** An opening of a ribbed panel as analysed, in the units of the designs: across the panel the ribs that frame it, their bars, and its cross ribs. */
export interface SlabOpeningDetail {
  ribs: readonly [number, number];
  /** The rib more of each doubled rib, where it is across the panel. */
  twins?: readonly [number, number];
  edge: { positive?: SlabBars; negative: readonly [SlabBars | undefined, SlabBars | undefined] };
  bands: readonly { at: number; width: number; bars?: SlabBars }[];
}
/** One direction of a two-way panel: its bars below, above at each edge, and how far those above run in from it (12.12). */
export interface TwoWayDirectionDetail { positive?: SlabBars; negative: readonly [SlabBars | undefined, SlabBars | undefined]; reach?: readonly [number, number] }
export type SlabDetail =
  | { kind: 'ribbed' | 'solid'; axis: Axis; height: number; ribWidth?: number; ribSpacing?: number; topping?: number; positive?: SlabBars; negative: readonly [SlabBars | undefined, SlabBars | undefined];
    widening: readonly [{ kind: 'alternate' | 'full'; length: number } | undefined, { kind: 'alternate' | 'full'; length: number } | undefined]; temperature: SlabBars;
    /** How far the bars above each support run into this panel from its face (E.060 12.12). */
    negativeReach?: readonly [number | undefined, number | undefined];
    /** Its openings as analysed: the ribs at their sides, doubled, with their bars, and the bands of solid slab at their ends. */
    openings?: readonly SlabOpeningDetail[];
    /** A ribbed panel's blocks, net (Norma Técnica de Metrados OE.2.3.9.2.4), and their length along the ribs. */
    blocks?: number; blockLength?: number }
  | { kind: 'two-way'; height: number; short: Axis;
    a: TwoWayDirectionDetail; b: TwoWayDirectionDetail;
    corners?: { count: number; reach: number; bars?: SlabBars } };

/**
 * A panel's design worked step by step, in the units of the model (kN, m), as the rules of E.060 found it: its loads,
 * its positive moment and the greater negative one, its steel against the least and the most, its strength, its shear
 * and its thickness against Tabla 9.1. One way, of its own span in its strip; two ways, by 13.7, the short direction A's
 * steel. α, the coefficient of 8.3.4 the moment was found with, where it was.
 */
export interface SlabProcedure {
  kind: 'one-way' | 'two-way';
  values: { D: number; L: number; wu: number; Mu: number; MuNeg: number; d: number; AsReq?: number; AsMin: number; AsMax?: number; As?: number; phiMn: number; Vu: number; phiVc: number; h: number; hmin: number;
    /** Of the support with the greater negative moment: its steel required, least and placed, and its strength (one way). */
    AsNegReq?: number; AsNegMin?: number; AsNeg?: number; phiMnNeg?: number;
    b?: number; ln?: number; alpha?: number; AsT?: number; sT?: number; A?: number; B?: number; m?: number; Mb?: number; MbNeg?: number; AsB?: number; phiMnB?: number;
    /** f′c and fy; a, the depth of the compression block of the steel placed over the width b (10.2.7). */
    fc: number; fy: number; a?: number };
}
/** The coefficient a moment was found with, wu·ln²/M, where it is one of 8.3.4's: a whole number. */
const coefficientOf = (load: number, span: number, moment: number) => { const own = load * span ** 2 / moment; return Number.isFinite(own) && Math.abs(own - Math.round(own)) < 1e-6 ? Math.round(own) : undefined; };
/** The depth of the compression block of a steel over a width (10.2.7). */
const block = (steel: number | undefined, fc: number, fy: number, width: number) => steel === undefined ? {} : { a: steel * fy / (0.85 * fc * width) };
function oneWayProcedure(design: OneWaySlabDesign, i: number, span: { clear: number; dead: number; live: number }, height: number, fc: number, fy: number): SlabProcedure {
  const own = design.spans[i]!, positive = own.positive, load = design.load[i]!, alpha = design.method === 'coefficients' ? coefficientOf(load, span.clear, positive.moment) : undefined;
  const shear = own.shear.start.shear >= own.shear.end.shear ? own.shear.start : own.shear.end, b = load / (1.4 * span.dead + 1.7 * span.live);
  const support = design.supports[i]!.moment >= design.supports[i + 1]!.moment ? design.supports[i]! : design.supports[i + 1]!;
  return { kind: 'one-way', values: { fc, fy, D: span.dead, L: span.live, b, wu: load, ln: span.clear, ...(alpha ? { alpha } : {}), Mu: positive.moment, ...block(positive.bars?.area, fc, fy, b),
    MuNeg: Math.max(design.supports[i]!.moment, design.supports[i + 1]!.moment), d: positive.depth, ...(positive.required === undefined ? {} : { AsReq: positive.required }), AsMin: positive.minimum, AsMax: positive.maximum,
    ...(positive.bars ? { As: positive.bars.area } : {}), phiMn: positive.capacity,
    ...(support.required === undefined ? {} : { AsNegReq: support.required }), AsNegMin: support.minimum, ...(support.bars ? { AsNeg: support.bars.area } : {}), phiMnNeg: support.capacity,
    Vu: shear.shear, phiVc: shear.capacity, h: height, hmin: own.minimumHeight,
    AsT: design.temperature.required, sT: design.temperature.spacing } };
}
function twoWayProcedure(design: TwoWaySlabDesign, input: { clear: { a: number; b: number }; dead: number; live: number; height: number; fc: number; fy: number }): SlabProcedure {
  const { a, b } = design, most = (items: readonly { moment: number }[]) => Math.max(...items.map((item) => item.moment)), { fc, fy } = input;
  // Per metre of strip, as 13.7 works it.
  const strip = MODEL_UNITS.fromSI(1, 'length');
  return { kind: 'two-way', values: { fc, fy, b: strip, ...block(a.positive.bars?.area, fc, fy, strip), D: input.dead, L: input.live, wu: 1.4 * input.dead + 1.7 * input.live, A: input.clear.a, B: input.clear.b, m: design.ratio, Mu: a.positive.moment, MuNeg: most(a.negative),
    Mb: b.positive.moment, MbNeg: most(b.negative), d: a.positive.depth, ...(a.positive.required === undefined ? {} : { AsReq: a.positive.required }), AsMin: a.positive.minimum,
    ...(a.positive.bars ? { As: a.positive.bars.area } : {}), phiMn: a.positive.capacity, ...(b.positive.bars ? { AsB: b.positive.bars.area } : {}), phiMnB: b.positive.capacity,
    Vu: design.shear.shear, phiVc: design.shear.capacity, h: input.height, hmin: design.minimumHeight } };
}

/** E.060 13.4.1: what a panel with an opening lacks, and what its acceptance by the engineer is taken as. */
const OPENING_PENDING = 'Abertura: E.060 13.4.1 pide demostrar por análisis su resistencia y sus deflexiones.';
const OPENING_ANALYSED = 'Abertura: viguetas dobles a sus costados y vigueta transversal maciza en sus extremos, por análisis (E.060 8.3.1 y 13.4.1).';
const OPENING_ACCEPTED = 'Abertura aceptada por el proyectista (E.060 13.4.1); el refuerzo interrumpido se repone a sus costados (13.4.2 como criterio).';
const bar = (diameter: number): SlabBar => ({ diameter, area: Math.PI * diameter ** 2 / 4 });
// A bar's diameter as the catalog has it, not rounded; spacings and lengths to the millimetre, as built.
const kept = (provided: ProvidedBars | undefined): SlabBars | undefined => provided && { diameter: toDesign(provided.bar.diameter, 'length'), ...(provided.count ? { count: provided.count } : {}), ...(provided.spacing ? { spacing: builtLength(provided.spacing) } : {}) };
const failing = (checks: readonly RuleResult[]) => [...new Set(checks.filter((check) => check.status === 'fail').map((check) => `${check.title} (${check.code} ${check.clause})`))];

/** What the slabs of a level carry: the live load, and the dead load per area besides their own weight. */
interface LevelLoads { levelIds: string[]; roof: boolean; live: number; extra: number }
/**
 * The loads of each level: E.020's live load of the typical floor, or the roof's on the last level; and the weights per
 * area laid on the slabs (finishes, partitions), the roof's own on the last level. Levels that carry the same are designed once.
 */
function levelLoads(settings: ProjectSettings): LevelLoads[] {
  const { building } = settings, levels = building.levels, last = levels.length - 1;
  const items = resolveBuildingAreaLoads({ levels: levels as never, areaWeights: building.areaWeights ?? [] }, building.roof?.areaWeights ?? []);
  const groups: LevelLoads[] = [];
  levels.forEach((level, index) => {
    const roof = index === last, live = roof && building.roof?.liveLoadPerArea !== undefined ? building.roof.liveLoadPerArea : building.typicalFloor.liveLoadPerArea;
    const extra = items.filter((item) => item.enabled !== false && item.levels?.includes(level.id) && item.surfaces.includes('internal-tributary') && !item.targets).reduce((sum, item) => sum + item.weightPerArea, 0);
    const same = groups.find((group) => group.roof === roof && group.live === live && group.extra === extra);
    if (same) same.levelIds.push(level.id); else groups.push({ levelIds: [level.id], roof, live, extra });
  });
  return groups;
}

interface Panel { continuity: PanelContinuity; regime: SlabPanelRegime; height: number }
/** A designed panel, in a level group: its detail and checks, or why it has none. */
interface PanelResult { panel: Panel; label: string; detail?: SlabDetail; checks: readonly RuleResult[]; message?: string; note?: string; height?: number; procedure?: SlabProcedure }

/**
 * A strip of one-way panels: their spans between supports, centre to centre by the support between them and, at its ends,
 * by the walls' usual width; their dead load their own weight, set per panel, and the level's; one section, the thinnest
 * of them, for all. A panel that does not fill its rectangle is designed by its longest span.
 */
function designStrip(strip: SlabStrip, panels: ReadonlyMap<string, Panel>, kind: 'ribbed' | 'solid', loads: LevelLoads, slabs: Slabs, support: number, concreteWeight: number, holesOf: (id: string) => readonly (readonly { x: number; y: number }[])[],
  thicker?: number): PanelResult[] {
  // `thicker`: the strip tried at a thickness its panels do not have yet, with the own weight it would have.
  const members = strip.spans.map((span) => panels.get(span.id)!), height = thicker ?? Math.min(...members.map((panel) => panel.height));
  const centre = stripSpans(strip, support);
  const spans = strip.spans.map((span, i) => {
    const panel = members[i]!, own = thicker !== undefined ? (kind === 'ribbed' ? ribbedWeight(thicker) : concreteWeight * thicker)
      : panel.regime.type === 'unidirectional' ? panel.regime.selfWeightPerArea : concreteWeight * panel.height;
    return { clear: span.to - span.from, span: centre[i]!, dead: own + loads.extra, live: loads.live };
  });
  const section = kind === 'ribbed' ? { kind, height, cover: slabs.cover, topping: slabs.topping, ribWidth: slabs.ribWidth, ribSpacing: slabs.ribSpacing } : { kind, height, cover: slabs.cover };
  const input = { section, spans, ends: { start: 'beam' as const, end: 'beam' as const }, concreteStrength: slabs.concreteStrength, yieldStrength: slabs.steelYield,
    bars: slabs.bars.map((item) => bar(item.diameter)), temperatureBar: bar(slabs.temperature.diameter), fragile: slabs.fragile, roof: loads.roof, sustainedLive: slabs.sustainedLive };
  const { design, checks: own } = oneWay.design(input);
  const thinner = thicker === undefined && members.some((panel) => panel.height > height), panel = members[strip.own]!;
  // A ribbed panel's openings by analysis, all of them or none (13.4.1 then left to the engineer).
  const holes = kind === 'ribbed' ? holesOf(panel.continuity.box.id) : [];
  const analysed = holes.map((hole) => analyseRibbedOpening(hole, panel.continuity.box, strip.axis, { input, own: strip.own }, { dead: spans[strip.own]!.dead, live: spans[strip.own]!.live },
    { concreteStrength: slabs.concreteStrength, yieldStrength: slabs.steelYield, bars: input.bars, cover: slabs.cover }, concreteWeight));
  const openings = holes.length && analysed.every(Boolean) ? analysed.map((item) => openingDetail(item!.opening, strip.own)) : undefined;
  const checks = openings ? [...own, ...analysed.flatMap((item) => item!.checks)] : own;
  const base = stripDetail(design, strip.own, kind, strip.axis, height, slabs), withOpenings = base.kind !== 'two-way' && openings ? { ...base, openings } : base;
  // An aligerado's blocks, net: where its ribs, its widened ends and its openings leave room for them.
  const span = design.spans[strip.own]!, widened = (side: 'start' | 'end') => { const item = span.shear[side].widening; return item && { kind: item.kind, length: item.length }; };
  const detail = kind === 'ribbed' && withOpenings.kind !== 'two-way' ? { ...withOpenings, blocks: ribbedBlocks({ box: panel.continuity.box, axis: strip.axis, ribSpacing: slabs.ribSpacing, ribWidth: slabs.ribWidth,
    blockLength: slabs.blockLength, widening: [widened('start'), widened('end')], holes,
    ...(openings ? { openings: analysed.map((item) => ({ twins: item!.opening.twins, bands: item!.opening.bands.map(({ at, width }) => ({ at, width })) })) } : {}) }), blockLength: builtLength(slabs.blockLength) } : withOpenings;
  return members.flatMap((item, i) => i !== strip.own ? [] : [{ panel: item, label: kind === 'ribbed' ? 'Aligerado' : 'Losa maciza en una dirección', checks, detail, height, procedure: oneWayProcedure(design, strip.own, spans[strip.own]!, height, slabs.concreteStrength, slabs.steelYield),
    ...(thinner || !panel.continuity.box.rectangular ? { note: [thinner ? `Diseñado con ${Math.round(height * 100)} cm, el menor espesor de su franja.` : '', panel.continuity.box.rectangular ? '' : 'Paño irregular: se diseñó con su luz mayor.'].filter(Boolean).join(' ') } : {}) }]);
}
/** An analysed opening as the detail keeps it. */
function openingDetail(opening: import('./ribbedOpenings.js').RibbedOpening, i: number): SlabOpeningDetail {
  const { spans, supports } = opening.edge;
  return {
    ribs: [builtLength(opening.ribs[0]), builtLength(opening.ribs[1])], twins: [builtLength(opening.twins[0]), builtLength(opening.twins[1])],
    edge: { ...(spans[i]!.positive.bars ? { positive: kept(spans[i]!.positive.bars)! } : {}),
      negative: [supports[i]!.moment > 0 ? kept(supports[i]!.bars) : undefined, supports[i + 1]!.moment > 0 ? kept(supports[i + 1]!.bars) : undefined] },
    bands: opening.bands.map((item) => ({ at: builtLength(item.at), width: builtLength(item.width), ...(item.design.bars ? { bars: { diameter: toDesign(item.design.bars.bar.diameter, 'length'), count: item.design.bars.count } } : {}) })),
  };
}
function stripDetail(design: OneWaySlabDesign, i: number, kind: 'ribbed' | 'solid', axis: Axis, height: number, slabs: Slabs): SlabDetail {
  const span = design.spans[i]!, ends = [design.supports[i]!, design.supports[i + 1]!] as const;
  const widening = (side: 'start' | 'end') => { const item = span.shear[side].widening; return item && { kind: item.kind, length: builtLength(item.length) }; };
  const ribs = kind === 'ribbed' ? { ribWidth: builtLength(slabs.ribWidth), ribSpacing: builtLength(slabs.ribSpacing), topping: builtLength(slabs.topping) } : {};
  return { kind, axis, height: builtLength(height), ...ribs, ...(span.positive.bars ? { positive: kept(span.positive.bars)! } : {}),
    negative: [ends[0].moment > 0 ? kept(ends[0].bars) : undefined, ends[1].moment > 0 ? kept(ends[1].bars) : undefined],
    widening: [widening('start'), widening('end')],
    negativeReach: [ends[0].extension?.after === undefined ? undefined : builtLength(ends[0].extension.after), ends[1].extension?.before === undefined ? undefined : builtLength(ends[1].extension.before)],
    temperature: { diameter: toDesign(design.temperature.bar.diameter, 'length'), spacing: builtLength(design.temperature.spacing) } };
}

/** A two-way panel by the coefficients of 13.7: its short span A, its long one B, and which of its edges go on into other panels. */
function designTwoWay(panel: Panel, byId: ReadonlyMap<string, Panel>, loads: LevelLoads, slabs: Slabs, support: number, concreteWeight: number, thicker?: number): PanelResult {
  const { continuity } = panel, label = 'Losa maciza en dos direcciones', height = thicker ?? panel.height;
  if (!continuity.box.rectangular) return { panel, label, checks: [], message: 'Paño irregular: el método de coeficientes (E.060 13.7.1.2) pide paños rectangulares.' };
  const short: Axis = continuity.span.x <= continuity.span.y ? 'x' : 'y', long: Axis = short === 'x' ? 'y' : 'x';
  const gap = (side: 'x-' | 'x+' | 'y-' | 'y+') => continuity.neighbours[side][0]?.gap ?? support;
  const centre = (axis: Axis) => continuity.span[axis] + (gap(`${axis}-`) + gap(`${axis}+`)) / 2;
  // The long edges run along the long span and bound the short one.
  const edges = (axis: Axis) => [continuity.continuous[`${axis}-`], continuity.continuous[`${axis}+`]] as const;
  const adjacent = (['x', 'y'] as const).flatMap((axis) => [...continuity.neighbours[`${axis}-`], ...continuity.neighbours[`${axis}+`]].flatMap((neighbour) => {
    const other = byId.get(neighbour.id);
    return other ? [{ direction: axis === short ? 'a' as const : 'b' as const, span: other.continuity.span[axis] + support }] : [];
  }));
  const clear = { a: continuity.span[short], b: continuity.span[long] }, dead = concreteWeight * height + loads.extra;
  const { design, checks } = twoWay.design({ clear, span: { a: centre(short), b: centre(long) },
    continuous: { long: edges(short), short: edges(long) }, height, cover: slabs.cover, dead, live: loads.live,
    adjacent, concreteStrength: slabs.concreteStrength, yieldStrength: slabs.steelYield, bars: slabs.bars.map((item) => bar(item.diameter)) });
  return { panel, label, checks, height, detail: twoWayDetail(design, height, short), procedure: twoWayProcedure(design, { clear, dead, live: loads.live, height, fc: slabs.concreteStrength, fy: slabs.steelYield }) };
}
function twoWayDetail(design: TwoWaySlabDesign, height: number, short: Axis): SlabDetail {
  const direction = (item: TwoWaySlabDesign['a']): TwoWayDirectionDetail => ({ ...(item.positive.bars ? { positive: kept(item.positive.bars)! } : {}), negative: item.negative.map((edge: TwoWayFlexure) => kept(edge.bars)) as [SlabBars | undefined, SlabBars | undefined],
    reach: [builtLength(item.extension[0]), builtLength(item.extension[1])] });
  return { kind: 'two-way', height: builtLength(height), short, a: direction(design.a), b: direction(design.b),
    ...(design.corners.count ? { corners: { count: design.corners.count, reach: builtLength(design.corners.reach), ...(design.corners.reinforcement?.bars ? { bars: kept(design.corners.reinforcement.bars)! } : {}) } } : {}) };
}

/** Whether a design fails by its deflection or its thickness (E.060 9.6), and only where no other reason stops it. */
const deflecting = (result: PanelResult) => !result.message && result.checks.some((check) => check.status === 'fail' && check.clause.startsWith('9.6'));
/**
 * A design that fails by its deflection, tried at the next usual thicknesses: the first that holds, saying what it
 * needs; as it was where none does.
 */
function thickerWhereDeflecting(result: PanelResult, sizes: readonly number[], at: (height: number) => PanelResult): PanelResult {
  if (!deflecting(result)) return result;
  const from = result.height ?? result.panel.height;
  for (const height of sizes.filter((size) => size > from + 1e-9)) {
    const tried = at(height);
    if (!tried.message && !failing(tried.checks).length) return { ...tried, note: [tried.note, `Necesita ${Math.round(height * 100)} cm de espesor y tiene ${Math.round(from * 100)}: cámbialo con Predimensionar losas y vuelve a analizar.`].filter(Boolean).join(' ') };
  }
  return result;
}

/**
 * The slabs of every level by E.060 (2009), each panel as it is set: one way as an aligerado, its ribs running on over
 * the panels beside it that span the same way; two ways as a solid slab by the coefficients of 13.7, or, where its spans
 * are more than twice apart (13.7.1.2), one way across its short span as a solid strip. One record per panel and level.
 */
export function slabRecords(settings: ProjectSettings): ConfinementElementRecord[] {
  const outlines = planPanels(settings);
  if (!outlines.length) return [];
  const floor = settings.building.typicalFloor, resolve = slabRegimeResolver(floor.slab as SlabPanelRegime, floor.slabAssignments ?? []);
  const slabs: Slabs = { ...slabsOf(settings), ...slabMaterials(settings) }, support = supportWidth(settings), concreteWeight = assignedMaterial(settings.materials, 'concrete').specificWeight;
  const continuity = slabContinuity(outlines.map(({ id, label, points }) => ({ id, label, points })));
  const panels = new Map(continuity.map((item): [string, Panel] => { const regime = resolve(item.box.id); return [item.box.id, { continuity: item, regime, height: regime.thickness ?? settings.building.slabThickness }]; }));
  // One way: the aligerados by the way they span; two-way panels too long for 13.7 across their short span.
  const ribbed = new Map<string, Axis>(), solid = new Map<string, Axis>();
  for (const [id, panel] of panels) {
    if (panel.regime.type === 'unidirectional') (panel.regime.construction === 'solid' ? solid : ribbed).set(id, panel.regime.spanDirection);
    else { const { x, y } = panel.continuity.span; if (Math.max(x, y) > 2 * Math.min(x, y)) solid.set(id, x <= y ? 'x' : 'y'); }
  }
  return levelLoads(settings).flatMap((loads) => {
    const results = [
      ...(['ribbed', 'solid'] as const).flatMap((kind) => slabStrips(continuity, kind === 'ribbed' ? ribbed : solid).flatMap((strip) => {
        const design = (thicker?: number) => designStrip(strip, panels, kind, loads, slabs, support, concreteWeight, (id) => slabHoles(settings, id), thicker);
        return design().map((result) => thickerWhereDeflecting(result, kind === 'ribbed' ? RIBBED_SIZES.map((size) => size.height) : SOLID_SIZES, (height) => design(height)[0]!));
      })),
      ...[...panels.values()].filter((panel) => panel.regime.type === 'bidirectional' && !solid.has(panel.continuity.box.id))
        .map((panel) => thickerWhereDeflecting(designTwoWay(panel, panels, loads, slabs, support, concreteWeight), SOLID_SIZES, (height) => designTwoWay(panel, panels, loads, slabs, support, concreteWeight, height))),
    ];
    return loads.levelIds.flatMap((levelId) => results.map(({ panel, label, detail, checks, message, note, height, procedure }): ConfinementElementRecord => {
      const fails = message ? [message] : failing(checks), name = panel.continuity.box.label, id = panel.continuity.box.id;
      const base = { id: `${levelId}/slab/${id}`, kind: 'slab', wallId: name, levelId, label: `${label} ${Math.round((height ?? panel.height) * 100)} cm`, ...(procedure ? { slabProcedure: procedure } : {}) };
      // E.060 13.4.1: an opening only where analysis shows the slab holds; neither 13.7 nor 8.3.3 take one into account.
      // Analysed where it can be (a ribbed panel's rectangular openings); otherwise its acceptance is the engineer's.
      const opening = slabHoles(settings, id).length > 0, analysed = opening && detail?.kind !== 'two-way' && !!detail?.openings;
      const accepted = opening && !analysed && (slabs.acceptedOpenings ?? []).includes(id);
      if (opening && !analysed && !accepted) return { ...base, status: 'INCOMPLETE', message: OPENING_PENDING };
      const notes = [note, analysed ? OPENING_ANALYSED : accepted ? OPENING_ACCEPTED : undefined].filter(Boolean).join(' ');
      return { ...base, status: !detail || fails.length ? 'REJECTED' : 'VERIFIED',
        ...(detail ? { slab: detail } : {}), ...(fails.length ? { message: fails.join('; ').replace(/^./, (c) => c.toUpperCase()) + (message ? '' : '.') } : {}), ...(notes ? { note: notes } : {}) };
    }));
  });
}

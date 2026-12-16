import { sectionParts } from '@rolandoauqui99/masonry-design';
import type { BimBarType, BimBeam, BimColumn, BimRebar, Point2, Point3 } from '../../../shared/bim.js';
import { confinementLayout, confinementPlanOf, confinementTypes, inPlan, soleraBand, type PlacedColumn } from '../confinementLayout.js';
import { modelDetail, type ModelConfinementDetail } from '../designUnits.js';
import { modelValueFrom } from '../../../shared/units.js';
import { hoopsOf } from '../hoopGeometry.js';
import { piecesBetween } from './clearSpans.js';
import type { ConfinementElementRecord, ProjectSettings } from '../ProjectDocument.js';

/**
 * The designs of step 8 as the BIM model takes them: each column at its designed section and place, an L or a T as
 * one rectangle per part that overlap; each solera and lintel at its designed section; and the bars and hoops of each.
 * Only what holds is built: a design that fails is left as the plan draws it, without reinforcement. Every length in
 * the units of the model: each design read through `modelDetail`, once.
 */

/** Of a hoop's runs, gaps within this of each other are one spacing: the design spreads hoops evenly within a zone. */
const SAME_GAP = modelValueFrom(1, 'length', 'mm');
const ALIGNED = 1e-6;
/** E.060 7.2.1: bars up to 1" are bent round 6 db, larger ones 8 db; 7.2.2: stirrups and ties up to 5/8", 4 db. */
const ONE_INCH = modelValueFrom(25.4, 'length', 'mm'), FIVE_EIGHTHS = modelValueFrom(15.9, 'length', 'mm');
const barBend = (diameter: number) => (diameter <= ONE_INCH ? 6 : 8) * diameter;
const tieBend = (diameter: number) => (diameter <= FIVE_EIGHTHS ? 4 : barBend(diameter) / diameter) * diameter;
/** A bar size as the model takes it, bent as E.060 7.2 bends it, by its name and diameter in metres. */
export const barTypeOf = (name: string, diameter: number): BimBarType => ({ name, diameter, bend: barBend(diameter), tieBend: tieBend(diameter) });

/** A column of the plan as designed: one rectangle per part of its section, in metres, with its detail. */
export interface DesignedColumnParts { parts: readonly { at: Point2; size: { x: number; y: number } }[]; placed: PlacedColumn; detail: ModelConfinementDetail }
/** A solera or a lintel as designed: its axis across where the design sets it, its section and detail. */
export interface DesignedBeam { start?: Point2; end?: Point2; width: number; depth: number; detail: ModelConfinementDetail }
export interface ConfinementBim {
  /** By the level and the name of the column in the plan. */
  columns: ReadonlyMap<string, DesignedColumnParts>;
  /** By the level and the wall of a solera. */
  soleras: ReadonlyMap<string, DesignedBeam>;
  /** By the level and the name of the lintel in the plan. */
  lintels: ReadonlyMap<string, DesignedBeam>;
}
export const designKey = (levelId: string, name: string) => `${levelId}/${name}`;

/** Where the designs that hold stand in the plan. */
export function confinementBim(settings: ProjectSettings, records: readonly ConfinementElementRecord[]): ConfinementBim {
  const plan = confinementPlanOf(settings), types = confinementTypes(records), holds = (record: ConfinementElementRecord) => record.status === 'VERIFIED' && !!record.detail;
  const columns = new Map<string, DesignedColumnParts>(), soleras = new Map<string, DesignedBeam>(), lintels = new Map<string, DesignedBeam>();
  for (const levelId of new Set(records.map((record) => record.levelId))) {
    const layout = confinementLayout(plan, records.filter((record) => record.levelId === levelId), types);
    for (const column of layout.columns) {
      const placed = column.placed, detail = column.record.detail && modelDetail(column.record.detail);
      if (!placed || !detail || !holds(column.record)) continue;
      const alongX = Math.abs(Math.abs(placed.axis.x) - 1) < ALIGNED;
      if (!alongX && Math.abs(Math.abs(placed.axis.y) - 1) >= ALIGNED) continue;
      // Of an L or a T, each part where it stands; its depth runs along the column's wall, its width across.
      const parts = sectionParts(detail.section).map((part) => ({ at: inPlan(placed, part.x, part.y), size: alongX ? { x: part.depth, y: part.width } : { x: part.width, y: part.depth } }));
      columns.set(designKey(levelId, column.name), { parts, placed, detail });
    }
    for (const solera of layout.soleras) {
      const detail = solera.record.detail && modelDetail(solera.record.detail), wall = plan.walls.find((item) => item.name === solera.wallId);
      if (!detail || !wall || !holds(solera.record)) continue;
      // Its band, from the wall's outer face inward: the axis through its middle, from end to end of the wall.
      const [a, b, c, d] = soleraBand(plan, wall, detail.section.width), mid = (p: Point2, q: Point2) => ({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 });
      soleras.set(designKey(levelId, solera.wallId), { start: mid(a!, d!), end: mid(b!, c!), width: detail.section.width, depth: detail.section.depth, detail });
    }
    for (const lintel of layout.lintels) {
      const detail = lintel.record.detail && modelDetail(lintel.record.detail);
      if (detail && holds(lintel.record)) lintels.set(designKey(levelId, lintel.name), { width: detail.section.width, depth: detail.section.depth, detail });
    }
  }
  return { columns, soleras, lintels };
}

/** The runs of equal spacing of hoops at the positions given: where each begins, how many and how far apart. */
export function hoopRuns(positions: readonly number[]): { from: number; count: number; spacing: number }[] {
  const sorted = [...positions].sort((a, b) => a - b), runs: { from: number; count: number; spacing: number }[] = [];
  for (const position of sorted) {
    const last = runs.at(-1), gap = last ? position - (last.from + (last.count - 1) * last.spacing) : 0;
    if (last && (last.count === 1 || Math.abs(gap - last.spacing) <= SAME_GAP)) {
      // A run's spacing is the mean of its gaps, so that its last hoop lands where the design put it.
      last.spacing = last.count === 1 ? gap : (position - last.from) / last.count; last.count += 1;
    } else runs.push({ from: position, count: 1, spacing: 0 });
  }
  return runs;
}

/** The bar sizes of the details, each bent as E.060 7.2 asks. */
export function barTypesOf(details: readonly ModelConfinementDetail[]): BimBarType[] {
  const sizes = new Map<string, number>();
  for (const detail of details) {
    for (const bar of detail.bars) sizes.set(bar.catalogId, bar.diameter);
    sizes.set(detail.stirrup.catalogId, detail.stirrup.diameter);
  }
  return [...sizes].map(([name, diameter]) => ({ name, diameter, bend: barBend(diameter), tieBend: tieBend(diameter) }));
}

const hooksOf = (stirrup: ModelConfinementDetail['stirrup']) => ({ angle: stirrup.hookDegrees ?? 135, tail: stirrup.hookTail ?? 0 });
/** A closed hoop from the corners of its centreline, from the corner its hooks close at, the last of them, round to it. */
const closedFrom = <T>(corners: readonly T[]) => corners.length ? [corners.at(-1)!, ...corners] : [];
const sets = (id: string, positions: readonly number[], hoop: (at: number) => readonly Point3[], normal: Point3, stirrup: ModelConfinementDetail['stirrup'], host: BimRebar['host']): BimRebar[] =>
  hoopRuns(positions).map((run, n) => ({ id: `${id}:${n}`, host, style: 'tie', bar: stirrup.catalogId, path: hoop(run.from), normal, hooks: hooksOf(stirrup),
    ...(run.count > 1 ? { repeat: { count: run.count, spacing: run.spacing } } : {}) }));

/** E.060 7.1.2: the straight extension past the bend of a standard 90° hook, 12 db. */
const HOOK_TAIL = 12;

/**
 * How far a column's verticals run in its storey: from `start` to `end`, each end with a standard 90° hook or straight;
 * its hoops measured from `bottom`, the floor of the storey, as the design measures them.
 */
export interface ColumnBarSpan { bottom: number; start: number; end: number; hookStart: boolean; hookEnd: boolean }

/** A bar as a path: straight from `a` to `b`, with a 90° hook of 12 db at either end, bent towards `inward`. */
export function hookedPath(a: Point3, b: Point3, inward: Point3, diameter: number, hookStart: boolean, hookEnd: boolean): Point3[] {
  const tail = HOOK_TAIL * diameter, past = (p: Point3) => ({ x: p.x + inward.x * tail, y: p.y + inward.y * tail, z: p.z + inward.z * tail });
  return [...(hookStart ? [past(a)] : []), a, b, ...(hookEnd ? [past(b)] : [])];
}

/**
 * The bars and hoops of a column, of one rectangle or of several, in its storey: each bar upright where the design put
 * it, in the part it lies in, over the span its anchorage and its laps give it, hooked towards the middle of the
 * column where it ends hooked (E.070 11.9: in the footing or the solera); each part's hoops in runs of equal spacing.
 */
export function columnRebars(parts: readonly BimColumn[], design: DesignedColumnParts, span: ColumnBarSpan): BimRebar[] {
  const { placed, detail } = design, shapes = sectionParts(detail.section);
  const inside = (x: number, y: number) => Math.max(0, shapes.findIndex((part) => Math.abs(x - part.x) <= part.width / 2 && Math.abs(y - part.y) <= part.depth / 2));
  const bars = detail.bars.flatMap((bar, n): BimRebar[] => {
    const host = parts[inside(bar.x, bar.y)], at = inPlan(placed, bar.x, bar.y);
    if (!host) return [];
    // Hooked towards the middle of the column: the plane of the bar and its hook is upright through both.
    const towards = { x: placed.middle.x - at.x, y: placed.middle.y - at.y }, reach = Math.hypot(towards.x, towards.y);
    const inward = reach > 1e-9 ? { x: towards.x / reach, y: towards.y / reach, z: 0 } : { x: placed.across.x, y: placed.across.y, z: 0 };
    const path = hookedPath({ ...at, z: span.start }, { ...at, z: span.end }, inward, bar.diameter, span.hookStart, span.hookEnd);
    return [{ id: `${parts[0]!.id}/bar:${n}`, host: { kind: 'column', id: host.id }, style: 'bar', bar: bar.catalogId, path, normal: { x: inward.y, y: -inward.x, z: 0 } }];
  });
  const bottom = span.bottom;
  const hoops = hoopsOf(detail.stirrup).flatMap((hoop, n) => {
    const host = parts[n];
    if (!host) return [];
    const corners = closedFrom(hoop.centerline.map((corner) => inPlan(placed, corner.x, corner.y)));
    return sets(`${parts[0]!.id}/hoop:${n}`, detail.stirrup.positions, (z) => corners.map((p) => ({ ...p, z: bottom + z })), { x: 0, y: 0, z: 1 }, detail.stirrup, { kind: 'column', id: host.id });
  });
  return [...bars, ...hoops];
}

/** A beam as Revit keeps it among the columns of its level: one piece per clear span, the first with its own id. */
export const beamPieces = (beam: BimBeam, columns: readonly BimColumn[]) => piecesBetween(beam, beam.width, columns).map(({ item, offset }) => ({ beam: item, offset }));

/** The commercial length of a bar: 9 m. */
export const STOCK_LENGTH = modelValueFrom(9, 'length', 'm');
/** E.070 11.5: a lap of 45 diameters of the bar. */
const LAP = 45;

/** Where a beam runs: its points along its axis, x across it and y up from its middle. */
function beamFrame(beam: BimBeam) {
  const dx = beam.end.x - beam.start.x, dy = beam.end.y - beam.start.y, length = Math.hypot(dx, dy);
  const axis = { x: dx / (length || 1), y: dy / (length || 1) }, across = { x: -axis.y, y: axis.x }, middle = beam.top - beam.depth / 2;
  const at = (along: number, x: number, y: number): Point3 => ({ x: beam.start.x + axis.x * along + across.x * x, y: beam.start.y + axis.y * along + across.y * x, z: middle + y });
  return { length, axis, across, at };
}

/** How a run of bar is lapped, where other than a solera's: its lap, and how far from each end of a span a lap keeps, or that it may lie anywhere. */
export interface LapRule { lap: number; keepOut?: number; anywhere?: boolean }

/**
 * Where a run of bar from `from` to `to` along a beam is lapped so that no piece is longer than a commercial bar, its
 * hooks counted: each lap 45 db (E.070 11.5), centred in the middle third of a clear span (`spans`), never in the
 * confined zones by the columns; the lap of every other bar a span back, or a lap and a half back within the span, so
 * that not every bar is lapped at one section. Under a `rule`, the lap it gives, kept that far from the ends of each
 * span besides, or anywhere in it. The pieces as [start, end] along the beam.
 */
export function lappedPieces(from: number, to: number, diameter: number, hooks: { start: boolean; end: boolean }, spans: readonly { from: number; to: number }[], stagger: boolean, rule?: LapRule): [number, number][] {
  const tail = HOOK_TAIL * diameter, lap = rule?.lap ?? LAP * diameter;
  const margin = (length: number) => rule?.anywhere ? 0 : Math.max(length / 3, rule?.keepOut ?? 0);
  const windows = spans.map(({ from: a, to: b }) => ({ from: a + margin(b - a), to: b - margin(b - a) })).filter((window) => window.to > window.from);
  const pieces: [number, number][] = [];
  let start = from, hookAtStart = hooks.start;
  for (let guard = 0; guard < 100; guard++) {
    const room = STOCK_LENGTH - (hookAtStart ? tail : 0);
    if (to - start + (hooks.end ? tail : 0) <= room + 1e-9) { pieces.push([start, to]); break; }
    // The farthest a lap may be centred and the piece still be a bar long; a span back for every other bar.
    const reach = start + room - lap / 2;
    const fitting = windows.filter((window) => window.from <= reach && window.to - lap / 2 > start + lap);
    const window = fitting.at(-1);
    let centre = window ? Math.min(window.to, reach) : reach;
    // Every other bar a lap and a half back in the same span, or, where the span is too short for it, a span back.
    if (stagger && window) centre = centre - 1.5 * lap >= window.from ? centre - 1.5 * lap : fitting.length > 1 ? Math.min(fitting.at(-2)!.to, reach) : centre;
    pieces.push([start, centre + lap / 2]);
    start = centre - lap / 2; hookAtStart = false;
  }
  return pieces;
}

/**
 * The bars of a solera or a lintel, each continuous along it as built, through the columns between its spans, each
 * piece of a lapped bar hosted by the span its middle falls in (Revit warns of a bar wholly outside its host), a bar of
 * one piece by the first span: at each end on into what it rests on as its anchorage asks, straight as far as ld or as far as
 * there is room with a 90° hook bent towards the middle of its depth (E.070 20.5); lapped where it is longer than a
 * commercial bar (`lappedPieces`).
 */
export function beamBars(beam: BimBeam, detail: ModelConfinementDetail, host: string, spans: readonly { from: number; to: number; id?: string }[]): BimRebar[] {
  const { length, across, at } = beamFrame(beam);
  if (!(length > 0) || !spans.length) return [];
  const first = spans[0]!.from, last = spans.at(-1)!.to;
  // The span a point along the beam falls in, or the nearest one, past the ends and in the columns between.
  /**
   * The span one of a piece's ends lies in, its end first: Revit (2024) warns «Rebar is placed completely outside of its host» of a bar that runs through its host and
 * beyond it at both ends in some cases even when its host holds its middle; it never did, in trials, of one with an
 * end inside its host.
   */
  // A bar of one piece, its ends in the supports beyond the spans, by the longest span: the one Revit, in trials, never
  // warned of, where the first, or the one nearest its middle, it did.
  const longest = spans.length > 1 && spans.every((span) => span.id) ? spans.reduce((best, span) => span.to - span.from > best.to - best.from ? span : best).id : undefined;
  const holding = (a: number, b: number) => spans.find((span) => b >= span.from && b <= span.to)?.id ?? spans.find((span) => a >= span.from && a <= span.to)?.id;
  const hostAt = (along: number) => {
    const distance = (span: (typeof spans)[number]) => along < span.from ? span.from - along : along > span.to ? along - span.to : 0;
    return spans.reduce((best, span) => distance(span) < distance(best) ? span : best, spans[0]!).id ?? host;
  };
  return detail.bars.flatMap((bar, n): BimRebar[] => {
    const anchorage = detail.anchorage?.[n];
    // Into the support: as far as ld straight, or to the room there with its hook.
    const into = (side: 'start' | 'end') => !anchorage ? 0 : anchorage[side].kind === 'hook' ? anchorage[side].available : Math.min(anchorage.ld, anchorage[side].available);
    const hooks = { start: anchorage?.start.kind === 'hook', end: anchorage?.end.kind === 'hook' };
    const inward = { x: 0, y: 0, z: bar.y > 0 ? -1 : 1 };
    const pieces = lappedPieces(first - into('start'), last + into('end'), bar.diameter, hooks, spans, n % 2 === 1);
    return pieces.map(([a, b], k) => ({
      id: `${host}/bar:${n}${pieces.length > 1 ? `:${k}` : ''}`, host: { kind: 'beam', id: pieces.length > 1 ? holding(a, b) ?? hostAt((a + b) / 2) : longest ?? host }, style: 'bar', bar: bar.catalogId,
      path: hookedPath(at(a, bar.x, bar.y), at(b, bar.x, bar.y), inward, bar.diameter, k === 0 && hooks.start, k === pieces.length - 1 && hooks.end),
      normal: { x: across.x, y: across.y, z: 0 },
    }));
  });
}

/** The hoops of a piece of a solera or a lintel that starts `offset` along it: those that fall in it, upright in runs of equal spacing. */
export function beamHoops(piece: BimBeam, detail: ModelConfinementDetail, offset: number): BimRebar[] {
  const { length, axis, at } = beamFrame(piece);
  if (!(length > 0)) return [];
  const corners = closedFrom(detail.stirrup.centerline);
  // A hoop wholly in the piece: its bar's half thickness in from either end.
  const margin = detail.stirrup.diameter / 2, within = detail.stirrup.positions.map((position) => position - offset).filter((position) => position >= margin && position <= length - margin);
  return sets(`${piece.id}/hoop`, within, (along) => corners.map((corner) => at(along, corner.x, corner.y)), { x: axis.x, y: axis.y, z: 0 }, detail.stirrup, { kind: 'beam', id: piece.id });
}

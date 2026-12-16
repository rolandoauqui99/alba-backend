import type { StairLoadItem, StairSegment, StairSupport } from '@app-alba/analysis-core';
import { assignedMaterial } from '@app-alba/structural-core/materials/MaterialCatalog';
import type { BuildingVerificationInput } from '../../shared/contracts.js';
import { modelValueFrom } from '../../shared/units.js';
import type { EditorTransaction } from './editor/ProjectEditor.js';
import { planObjects, type PlanObject } from './geometry.js';
import type { ProjectSettings } from './ProjectDocument.js';
import { edgeCoordinate, firstHit, insideOutline, flightOnEdge, flightShifted, landingBounds, landingOutline, landingPoint, riserCount, runFrame, runOutline, treadCount, treadLines, type LandingEdge, type LandingShape, type Point, type StairHit, type StairObstacle, type StairRun } from './stairGeometry.js';

/** A flight of a stair as drawn, and the supports the engineer chose for its ends; absent, the ones found. */
export interface ProjectStairRun extends StairRun { supports?: { start?: string; end?: string } }

/**
 * A stair of the building, as drawn in plan: its flights one after the other, joined by landings, all as wide; its
 * waist (garganta), riser and tread; its finishes and live load per plan area; and the storeys whose supports carry
 * it, absent, all but the roof. Model units.
 */
export interface ProjectStair {
  id: string;
  name: string;
  width: number;
  waist: number;
  riser: number;
  tread: number;
  finishes: number;
  live: number;
  levels?: readonly string[];
  /** Part of the structure, its flights bars of the model (San Bartolomé, 2006, §7.4); false, only its weight (a stair isolated by joints). Absent, part of it. */
  structural?: boolean;
  runs: readonly ProjectStairRun[];
  /**
   * How deep each landing is past the flight before it, landing by landing (after the first flight, the second...);
   * null or absent, up to the wall or beam behind it, or as deep as the stair is wide where none is.
   */
  landings?: readonly (StairLandingSetting | null)[];
}
export type StairType = Pick<ProjectStair, 'width' | 'waist' | 'riser' | 'tread' | 'finishes' | 'live'>;
/**
 * A landing as the engineer sets it, in the frame of the flight before it: how deep past its end, and its sides across
 * it (to its left, positive), each absent its own.
 */
export interface StairLandingSetting { depth?: number; from?: number; to?: number }

/** E.020 Tabla 1, Viviendas: corredores y escaleras, 2,0 kPa; the rest, a stair to begin with. */
export const NEW_STAIR: StairType = {
  width: modelValueFrom(1.2, 'length', 'm'), waist: modelValueFrom(0.15, 'length', 'm'),
  riser: modelValueFrom(0.175, 'length', 'm'), tread: modelValueFrom(0.25, 'length', 'm'),
  finishes: modelValueFrom(1, 'areaLoad', 'kN/m2'), live: modelValueFrom(2, 'areaLoad', 'kN/m2'),
};
/** How far behind a flight's end its support is looked for: past its landing, not across the building. */
const SUPPORT_REACH = modelValueFrom(3, 'length', 'm');
/** Of a landing as deep as the engineer set it: how far past its edge its support may still be met. */
const LANDING_TOLERANCE = modelValueFrom(0.02, 'length', 'm');
/** The depth the engineer set for the landing after a flight, where one is. */
const landingDepth = (stair: ProjectStair, run: number): number | undefined => stair.landings?.[run]?.depth;
/** How far past a flight's end its support is looked for: its landing's depth where it is set, else the reach. */
const reachAfter = (stair: ProjectStair, run: number) => { const depth = landingDepth(stair, run); return depth === undefined ? SUPPORT_REACH : depth + LANDING_TOLERANCE; };
const TINY = 1e-6;

export const stairsOf = (settings: Pick<ProjectSettings, 'stairs'>): readonly ProjectStair[] => (settings.stairs ?? []).filter((stair) => Array.isArray(stair.runs) && stair.runs.length > 0);
/** The type the next stair is drawn with: the last one's, or a new stair's. */
export const stairType = (settings: Pick<ProjectSettings, 'stairs'>): StairType => {
  const last = stairsOf(settings).at(-1);
  return last ? { width: last.width, waist: last.waist, riser: last.riser, tread: last.tread, finishes: last.finishes, live: last.live } : NEW_STAIR;
};

/** What a stair can rest on: the walls and beams of the plan. */
export function stairSupports(settings: ProjectSettings): readonly PlanObject[] {
  return planObjects(settings).filter((item) => !item.excluded && SUPPORT_CATEGORIES.includes(item.category));
}
/**
 * What a stair rests on: walls, beams and lintels (San Bartolomé, 2006: X7 and the central beam of axis A); and, at a
 * floor where none of them is, the slab of it.
 */
const SUPPORT_CATEGORIES: readonly string[] = ['wall', 'beam', 'lintel', 'slab'];

/** The height of the storeys, between the first two levels; undefined where the levels do not say it. */
function storeyHeight(settings: ProjectSettings): number | undefined {
  const [first, second] = settings.building.levels;
  const height = first && second && first.elevation !== undefined && second.elevation !== undefined ? second.elevation - first.elevation : undefined;
  return height && height > 0 ? height : undefined;
}
/** The risers a storey asks of a stair: its height over the riser. */
export function risersNeeded(settings: ProjectSettings, riser: number): number | undefined {
  const height = storeyHeight(settings);
  return height && riser > 0 ? Math.round(height / riser) : undefined;
}

// ---- Editing: each a transaction, undone at once; the stairs are loads, their edits the metering's.

const withStairs = (base: ProjectSettings, stairs: readonly ProjectStair[]): ProjectSettings => {
  const { stairs: _previous, ...rest } = base;
  return stairs.length ? { ...rest, stairs } : rest;
};
// A stair is loads, and, part of the structure, the model too: every edit asks both again.
const save = (base: ProjectSettings, stairs: readonly ProjectStair[]): EditorTransaction => ({ base, next: withStairs(base, stairs), sections: ['loads', 'modeling'] });
const existing = (base: ProjectSettings, id: string) => {
  const stair = stairsOf(base).find((item) => item.id === id);
  if (!stair) throw new Error('La escalera ya no existe.');
  return stair;
};

/** A stair drawn flight by flight, of the type of the last one, named after it: E-1, E-2... */
export function prepareStair(base: ProjectSettings, runs: readonly StairRun[]): EditorTransaction {
  if (!runs.length) throw new Error('Dibuja al menos un tramo.');
  runs.forEach((run) => runFrame(run));
  const taken = new Set(stairsOf(base).map((stair) => stair.name));
  let n = 1;
  while (taken.has(`E-${n}`)) n++;
  const stair: ProjectStair = { id: `stair-${Date.now().toString(36)}-${n}`, name: `E-${n}`, ...stairType(base), runs: runs.map(({ start, end }) => ({ start, end })) };
  return save(base, [...stairsOf(base), stair]);
}

export function prepareStairUpdate(base: ProjectSettings, id: string, patch: Partial<Omit<ProjectStair, 'id' | 'runs'>>): EditorTransaction {
  existing(base, id);
  return save(base, stairsOf(base).map((stair) => stair.id === id ? { ...stair, ...patch } : stair));
}

export function prepareStairMove(base: ProjectSettings, id: string, delta: Point): EditorTransaction {
  existing(base, id);
  const shift = (p: Point) => ({ x: p.x + delta.x, y: p.y + delta.y });
  return save(base, stairsOf(base).map((stair) => stair.id !== id ? stair : { ...stair, runs: stair.runs.map((run) => ({ ...run, start: shift(run.start), end: shift(run.end) })) }));
}

/**
 * A flight's end dragged to `point`: its end, as long as whole treads from its start; its start, as many treads before
 * its end. It keeps its direction, and its supports are looked for again.
 */
export function stairRunEdited(stair: ProjectStair, run: number, side: 'start' | 'end', point: Point): ProjectStair {
  const item = stair.runs[run];
  if (!item) throw new Error('El tramo ya no existe.');
  const { u } = runFrame(item), anchor = side === 'end' ? item.start : item.end;
  // Along its own axis only: the flight keeps its direction, and at least one tread.
  const along = (point.x - anchor.x) * u.x + (point.y - anchor.y) * u.y, sign = side === 'end' ? 1 : -1;
  const treads = Math.max(1, Math.round(Math.max(0, sign * along) / stair.tread));
  const moved = { x: anchor.x + sign * u.x * treads * stair.tread, y: anchor.y + sign * u.y * treads * stair.tread };
  return { ...stair, runs: stair.runs.map((other, k) => k !== run ? other : { ...other, [side]: moved }) };
}

export function prepareStairRunEdit(base: ProjectSettings, id: string, run: number, side: 'start' | 'end', point: Point): EditorTransaction {
  const stair = existing(base, id);
  return save(base, stairsOf(base).map((item) => item.id === id ? stairRunEdited(stair, run, side, point) : item));
}

export function prepareStairRemove(base: ProjectSettings, id: string): EditorTransaction {
  existing(base, id);
  return save(base, stairsOf(base).filter((stair) => stair.id !== id));
}

/** A flight's support at one end, chosen; undefined goes back to the one found. */
export function prepareRunSupport(base: ProjectSettings, id: string, run: number, side: 'start' | 'end', support: string | undefined): EditorTransaction {
  existing(base, id);
  return save(base, stairsOf(base).map((stair) => stair.id !== id ? stair : { ...stair, runs: stair.runs.map((item, k) => {
    if (k !== run) return item;
    const { [side]: _previous, ...rest } = item.supports ?? {}, supports = support ? { ...rest, [side]: support } : rest;
    const { supports: _old, ...plain } = item;
    return Object.keys(supports).length ? { ...plain, supports } : plain;
  }) }));
}

// ---- The strips: how the flights carry their load to the walls and beams.

const dot = (a: Point, b: Point) => a.x * b.x + a.y * b.y;
/** How the way up turns from one flight to the next: straight on (1), a quarter (an L, 0) or back (a U, −1). */
const turnOf = (a: StairRun, b: StairRun) => dot(runFrame(a).u, runFrame(b).u);
const straight = (turn: number) => turn > 0.5, back = (turn: number) => turn < -0.5;

/** What an end of a strip rests on, where it meets it and how far past its riser; on the slab, said. */
export type StairEnd = StairHit & { on?: 'slab' };

/**
 * A strip of a stair, simply supported between the wall, beam or lintel behind its first riser and the one past its
 * last (at a floor where none is, its slab): flights straight on, one after the other, a chain; where the way up
 * turns, another strip starts.
 */
export interface StairStrip {
  runs: readonly number[];
  start?: StairEnd;
  end?: StairEnd;
  /** Of its start, what the strip before it already carries: the corner of an L. */
  covered: number;
}

/** The strips of a stair, each with what carries its ends, chosen or found; `found` leaves the choices aside. */
export function stairStrips(supports: readonly PlanObject[], stair: ProjectStair, found = false): StairStrip[] {
  const obstacles: StairObstacle[] = supports.filter((item) => item.category !== 'slab').map((item) => ({ id: item.handle, points: item.points }));
  const slabs: StairObstacle[] = supports.filter((item) => item.category === 'slab').map((item) => ({ id: item.handle, points: item.points }));
  const only = (list: StairObstacle[], id: string | undefined) => !found && id ? list.filter((item) => item.id === id) : list;
  /** At a floor where nothing else carries it, the slab: the one it stands on, else the edge of one ahead of it. */
  const onSlab = (point: Point, direction: Point, id: string | undefined): StairEnd | undefined => {
    const here = only(slabs, id).find((slab) => insideOutline(point, slab.points));
    if (here) return { id: here.id, point, distance: 0, on: 'slab' };
    const hit = firstHit(point, direction, only(slabs, id), SUPPORT_REACH);
    return hit ? { ...hit, on: 'slab' } : undefined;
  };
  const chains: number[][] = [];
  stair.runs.forEach((run, k) => { if (k && straight(turnOf(stair.runs[k - 1]!, run))) chains.at(-1)!.push(k); else chains.push([k]); });
  const strips: StairStrip[] = [];
  chains.forEach((chain, c) => {
    const first = stair.runs[chain[0]!]!, last = stair.runs[chain.at(-1)!]!, uf = runFrame(first).u, ul = runFrame(last).u, top = c === chains.length - 1;
    const end = firstHit(last.end, ul, only(obstacles, last.supports?.end), !top ? reachAfter(stair, chain.at(-1)!) : SUPPORT_REACH)
      ?? (top ? onSlab(last.end, ul, last.supports?.end) : undefined);
    const before = c ? stair.runs[chains[c - 1]!.at(-1)!]! : undefined;
    const corner = before && !back(turnOf(before, first)), covered = corner ? stair.width : 0;
    // After a turn, a flight with nothing behind it rests on the landing, which the strip before it carries to its support.
    const backwards = { x: -uf.x, y: -uf.y }, behind = firstHit(first.start, backwards, only(obstacles, first.supports?.start), chain[0]! > 0 ? reachAfter(stair, chain[0]! - 1) : SUPPORT_REACH)
      ?? (c === 0 ? onSlab(first.start, backwards, first.supports?.start) : undefined), landing = strips.at(-1)?.end;
    const start = behind ?? (before && landing && !first.supports?.start ? { ...landing, distance: covered } : undefined);
    strips.push({ runs: chain, ...(start ? { start } : {}), ...(end ? { end } : {}), covered });
  });
  return strips;
}

/** A strip from support to support: the landing behind it, its flights and the landings between them, the one past it. */
export function stripSegments(stair: ProjectStair, strip: StairStrip & Required<Pick<StairStrip, 'start' | 'end'>>): StairSegment[] {
  const segments: StairSegment[] = [], landing = (run: number) => { if (run > TINY) segments.push({ kind: 'landing', run }); };
  landing(strip.start.distance - strip.covered);
  strip.runs.forEach((k, n) => {
    const run = stair.runs[k]!;
    segments.push({ kind: 'flight', run: runFrame(run).length, riser: stair.riser, tread: stair.tread });
    const next = strip.runs[n + 1];
    if (next !== undefined) landing(dot({ x: stair.runs[next]!.start.x - run.end.x, y: stair.runs[next]!.start.y - run.end.y }, runFrame(run).u));
  });
  landing(strip.end.distance);
  return segments;
}

/**
 * Of each end of a stair's strips, what it rests on as the metering and the model take it: the support found or
 * chosen, its kind, whether it is at a floor (under its storey, at its first riser; over it, at its last), and the
 * direction across the strip there, along which its width lies on a lintel or the slab.
 */
interface StripEnd { hit: StairEnd; kind: 'wall' | 'beam' | 'lintel' | 'slab'; floor?: 'under' | 'over'; across: Point }
interface StripEnds { strip: StairStrip; start?: StripEnd; end?: StripEnd }
function stripEnds(supports: readonly PlanObject[], stair: ProjectStair): StripEnds[] {
  const kinds = new Map(supports.map((item) => [item.handle, item.category as StripEnd['kind']]));
  const strips = stairStrips(supports, stair);
  return strips.map((strip, s) => {
    const end = (hit: StairEnd | undefined, run: StairRun, floor: StripEnd['floor']): StripEnd | undefined =>
      hit ? { hit, kind: hit.on === 'slab' ? 'slab' : kinds.get(hit.id) ?? 'wall', ...(floor ? { floor } : {}), across: runFrame(run).n } : undefined;
    const start = end(strip.start, stair.runs[strip.runs[0]!]!, s === 0 ? 'under' : undefined);
    const last = end(strip.end, stair.runs[strip.runs.at(-1)!]!, s === strips.length - 1 ? 'over' : undefined);
    return { strip, ...(start ? { start } : {}), ...(last ? { end: last } : {}) };
  });
}

/** Why a stair cannot be metered: an end on nothing, or on a lintel where it is not at a floor. */
function stairLoadProblem(ends: readonly StripEnds[], stair: ProjectStair): string | undefined {
  if (ends.some((item) => !item.start || !item.end)) return `Escalera ${stair.name}: un tramo no tiene apoyo en un extremo.`;
  if (ends.some((item) => [item.start!, item.end!].some((end) => end.kind === 'lintel' && !end.floor))) return `Escalera ${stair.name}: un dintel la sostiene solo a la altura de un piso.`;
  return undefined;
}

/** A strip's end as the metering takes it: on a wall or a beam, its own; on a lintel or the slab, along its width; at the floor under its storey, that floor's. */
function loadSupport(end: StripEnd, at?: Point): StairSupport {
  return { handle: end.hit.id, at: at ?? end.hit.point, ...(end.kind === 'slab' ? { on: 'slab' as const } : {}),
    ...(end.kind === 'wall' ? {} : { across: end.across }), ...(end.floor === 'under' && end.kind !== 'wall' ? { below: true } : {}) };
}

/**
 * The stairs as the metering takes them: each strip between the supports at its two ends, where it meets them, the
 * concrete of the project, on its storeys; and, where the way up turns back (a U), the landing between the flights on
 * the wall behind it. An end at the floor under its storey (its first riser) on a beam, a lintel or the slab is that
 * floor's: under the first storey, the ground's. A stair with an end on nothing is not sent.
 */
export function stairInputs(settings: ProjectSettings): Pick<BuildingVerificationInput, 'stairs'> {
  const stairs = stairsOf(settings);
  if (!stairs.length) return {};
  const supports = stairSupports(settings), unitWeight = assignedMaterial(settings.materials, 'concrete').specificWeight;
  const items = stairs.flatMap((stair) => {
    const ends = stripEnds(supports, stair);
    if (stairLoadProblem(ends, stair)) return [];
    const several = ends.length > 1, shapes = landingShapes(supports, stair), { levels } = stairLevels(settings, stair);
    const load = (name: string, width: number, segments: StairSegment[], start: StairSupport, end: StairSupport): StairLoadItem => ({ name, width, levels,
      strip: { segments, waist: stair.waist, unitWeight, finishes: stair.finishes, live: stair.live }, start, end });
    return ends.flatMap(({ strip, start, end }, s): StairLoadItem[] => {
      const own = load(`Escalera ${stair.name}${several ? ` T${s + 1}` : ''}`, stair.width, stripSegments(stair, strip as StairStrip & Required<Pick<StairStrip, 'start' | 'end'>>),
        loadSupport(start!), loadSupport(end!));
      // What of the landing after it the flights' strips do not take (between the flights of a U, past their sides
      // where it is longer): as deep as it is, carried by the wall or beam behind it, where its middle is.
      const k = strip.runs.at(-1)!, a = stair.runs[k]!, b = stair.runs[k + 1];
      const bounds = b ? landingBounds(a, b, stair.width, shapes[k]) : undefined;
      if (!bounds) return [own];
      const rest = (bounds.to - bounds.from) - (back(turnOf(a, b!)) ? 2 : 1) * stair.width, depth = bounds.far - bounds.near;
      if (!(rest > TINY) || !(depth > TINY)) return [own];
      const support = loadSupport(end!, landingPoint(bounds, strip.end!.distance, (bounds.from + bounds.to) / 2));
      return [own, load(`Escalera ${stair.name} D${s + 1}`, rest, [{ kind: 'landing', run: depth }], support, support)];
    });
  });
  return items.length ? { stairs: items } : {};
}

type ModelSupport = NonNullable<import('../../shared/contracts.js').BuildingProjectSettings['stairs']>[number]['strips'][number]['start'];
type Pair = readonly [ModelSupport, ModelSupport];
/**
 * What a strip's end rests on in the model, in a storey (the first of the building, or another): a wall, in all; a
 * lintel at a floor (San Bartolomé, 2006: the central beam of axis A), the lintel, but under the first storey the
 * ground, as any end there. Elsewhere, on a beam or the slab, the model does not take it: why.
 */
function modelSupport(end: StripEnd, first: boolean): ModelSupport | string {
  if (end.kind === 'wall') return { handle: end.hit.id };
  if (end.floor === 'under' && first) return { ground: true };
  if (end.kind === 'lintel') return { handle: end.hit.id };
  return end.kind === 'slab' ? 'se apoya en la losa' : 'se apoya en una viga';
}

/** The storeys of a stair: those set, else all but the roof; and the first of the building. */
function stairLevels(settings: ProjectSettings, stair: ProjectStair): { levels: readonly string[]; first: string | undefined } {
  const levels = settings.building.levels.map((level) => level.id), belowRoof = levels.slice(0, -1);
  return { levels: stair.levels ?? (belowRoof.length ? belowRoof : levels), first: levels[0] };
}

interface StairModelGroup { levels: string[]; supports: Pair[] }
/**
 * A stair in the model, storey by storey: the storeys whose strips all rest on what the model takes (walls, lintels,
 * the ground), a group of them for each set of supports; the storeys it does not take, with why; or, where it cannot
 * be metered, why.
 */
function stairModel(settings: ProjectSettings, stair: ProjectStair): { groups: StairModelGroup[]; left: { levels: string[]; why: string }[]; problem?: string } {
  const ends = stripEnds(stairSupports(settings), stair), problem = stairLoadProblem(ends, stair);
  if (problem) return { groups: [], left: [], problem };
  const { levels, first } = stairLevels(settings, stair), groups: StairModelGroup[] = [], left: { levels: string[]; why: string }[] = [];
  for (const level of levels) {
    const resolved = ends.map(({ start, end }) => [modelSupport(start!, level === first), modelSupport(end!, level === first)] as const);
    const why = resolved.flat().find((item): item is string => typeof item === 'string');
    if (why) {
      const same = left.find((item) => item.why === why);
      if (same) same.levels.push(level); else left.push({ levels: [level], why });
      continue;
    }
    const supports = resolved as readonly Pair[], key = JSON.stringify(supports), same = groups.find((item) => JSON.stringify(item.supports) === key);
    if (same) same.levels.push(level); else groups.push({ levels: [level], supports: [...supports] });
  }
  return { groups, left };
}

/** Why a stair cannot be metered; or, asked to be in the model, in what storeys it is not and why. */
export function stairModelProblem(settings: ProjectSettings, stair: ProjectStair): string | undefined {
  const model = stairModel(settings, stair);
  if (model.problem) return model.problem;
  if (stair.structural === false || !model.left.length) return undefined;
  const some = model.groups.length > 0, where = model.left.map(({ levels, why }) => `${some ? `en ${levels.join(', ')} ` : ''}${why}`).join('; ');
  return `Escalera ${stair.name}: ${where}; ${some ? `en el modelo solo en ${model.groups.flatMap((group) => group.levels).join(', ')}, en el resto ` : ''}entra solo como carga - un dintel o un muro donde se apoya la lleva al modelo.`;
}

/**
 * The stairs that are part of the structure, as the model takes them: each strip from its support to its other one,
 * through its flights and landings, each point at its height as a share of the storey's, the risers shared evenly;
 * one for each group of its storeys with the same supports. The storeys the model does not take keep only its weight.
 */
export function stairModelInputs(settings: ProjectSettings): NonNullable<import('../../shared/contracts.js').BuildingProjectSettings['stairs']> {
  const supports = stairSupports(settings);
  return stairsOf(settings).filter((stair) => stair.structural !== false).flatMap((stair) => {
    const model = stairModel(settings, stair);
    if (!model.groups.length) return [];
    const risers = stair.runs.map((run) => riserCount(run, stair.tread)), total = risers.reduce((sum, n) => sum + n, 0);
    const below = (k: number) => risers.slice(0, k).reduce((sum, n) => sum + n, 0) / total;
    const points = stairStrips(supports, stair).map((strip) => {
      const first = strip.runs[0]!, last = strip.runs.at(-1)!;
      const runs = strip.runs.flatMap((k) => [{ ...stair.runs[k]!.start, rise: below(k) }, { ...stair.runs[k]!.end, rise: below(k + 1) }]);
      // A flight from the face of its wall, or two in line with no landing between them: the point once, no bar of no length.
      const all = [{ ...strip.start!.point, rise: below(first) }, ...runs, { ...strip.end!.point, rise: below(last + 1) }].map(({ x, y, rise }) => ({ x, y, rise }));
      return all.filter((point, k) => !k || Math.hypot(point.x - all[k - 1]!.x, point.y - all[k - 1]!.y) > TINY || Math.abs(point.rise - all[k - 1]!.rise) > TINY);
    });
    return model.groups.map((group) => ({ id: stair.name, levels: group.levels, width: stair.width, waist: stair.waist,
      strips: points.map((list, s) => ({ start: group.supports[s]![0], end: group.supports[s]![1], points: list })) }));
  });
}

// ---- Drawing: the plan, the 3D blocks and the table of the flights.

/** A stair as the plan draws it: its flights and landings, the nosings, the way up, and where its name goes. */
export interface StairPlan { id: string; name: string; outlines: readonly (readonly Point[])[]; lines: readonly (readonly [Point, Point])[]; path: readonly Point[]; arrow: readonly Point[]; center: Point }

/** The way up a stair goes, flight after flight, along its centre line, with the head of its arrow at the top. */
export function stairPlan(stair: Pick<ProjectStair, 'width' | 'tread'> & { id: string; name: string; runs: readonly StairRun[] }, shapes: readonly (LandingShape | undefined)[] = []): StairPlan {
  const runs = stair.runs, outlines = [...runs.map((run) => runOutline(run, stair.width)), ...runs.slice(1).map((run, k) => landingOutline(runs[k]!, run, stair.width, shapes[k]))];
  const lines = runs.flatMap((run) => treadLines(run, stair.width, stair.tread));
  const path = runs.flatMap((run) => [run.start, run.end]), last = runs.at(-1)!, { u, n } = runFrame(last), head = Math.min(stair.width / 4, runFrame(last).length / 4);
  const arrow = [{ x: last.end.x - u.x * head - n.x * head / 2, y: last.end.y - u.y * head - n.y * head / 2 }, last.end, { x: last.end.x - u.x * head + n.x * head / 2, y: last.end.y - u.y * head + n.y * head / 2 }];
  const first = runs[0]!, f = runFrame(first);
  const center = { x: (first.start.x + first.end.x) / 2 + f.n.x * stair.width / 4, y: (first.start.y + first.end.y) / 2 + f.n.y * stair.width / 4 };
  return { id: stair.id, name: stair.name, outlines, lines, path, arrow, center };
}

/**
 * Of each landing of a stair, its shape: as deep as it is set, else up to the wall or beam it rests on where one is
 * found; its sides as they are set.
 */
function landingShapes(supports: readonly PlanObject[], stair: ProjectStair): (LandingShape | undefined)[] {
  const ends = new Map(stairStrips(supports, stair).map((strip) => [strip.runs.at(-1)!, strip.end?.distance]));
  return stair.runs.slice(0, -1).map((_, k) => {
    const set = stair.landings?.[k] ?? undefined, far = set?.depth ?? ends.get(k);
    return { ...(far === undefined ? {} : { far }), ...(set?.from === undefined ? {} : { from: set.from }), ...(set?.to === undefined ? {} : { to: set.to }) };
  });
}

/** A stair with a landing's depth, or its sides, set; undefined, all of it back to its own (its support and its flights). */
function landingSet(stair: ProjectStair, run: number, patch: Partial<StairLandingSetting> | undefined): ProjectStair {
  if (run < 0 || run >= stair.runs.length - 1) throw new Error('Ese descanso no existe.');
  if (patch?.depth !== undefined && !(Number.isFinite(patch.depth) && patch.depth > 0)) throw new Error('El descanso debe tener profundidad positiva.');
  const merged: StairLandingSetting | undefined = patch ? { ...(stair.landings?.[run] ?? {}), ...patch } : undefined;
  const own: StairLandingSetting | null = merged && (merged.depth !== undefined || merged.from !== undefined || merged.to !== undefined)
    ? { ...(merged.depth === undefined ? {} : { depth: merged.depth }), ...(merged.from === undefined ? {} : { from: merged.from }), ...(merged.to === undefined ? {} : { to: merged.to }) } : null;
  const landings = stair.runs.slice(0, -1).map((_, k) => k === run ? own : stair.landings?.[k] ?? null);
  const { landings: _previous, ...rest } = stair;
  return landings.some((value) => value !== null) ? { ...rest, landings } : rest;
}

export function prepareStairLanding(base: ProjectSettings, id: string, run: number, patch: Partial<StairLandingSetting> | undefined): EditorTransaction {
  const stair = existing(base, id);
  return save(base, stairsOf(base).map((item) => item.id === id ? landingSet(stair, run, patch) : item));
}

/**
 * The landings of a stair where the way turns, as they stand: how deep past the flight before them, how long across,
 * and where the grips that drag each are, its far edge and its two sides; whether the engineer set them. Straight
 * landings, the gap between two flights in line, have none.
 */
export interface StairLandingState { run: number; depth: number; length: number; grips: { far: Point; from: Point; to: Point }; set: boolean }
export function stairLandings(settings: ProjectSettings, stair: ProjectStair): StairLandingState[] {
  const shapes = landingShapes(stairSupports(settings), stair);
  return stair.runs.slice(0, -1).flatMap((run, k) => {
    const bounds = landingBounds(run, stair.runs[k + 1]!, stair.width, shapes[k]);
    if (!bounds) return [];
    const middle = (bounds.from + bounds.to) / 2, mid = (bounds.near + bounds.far) / 2;
    return [{ run: k, depth: bounds.far, length: bounds.to - bounds.from, set: !!stair.landings?.[k],
      grips: { far: landingPoint(bounds, bounds.far, middle), from: landingPoint(bounds, mid, bounds.from), to: landingPoint(bounds, mid, bounds.to) } }];
  });
}

/**
 * A landing's edge dragged to `point`: where a side of one of its flights lies on it, that flight moved across with it,
 * its treads too, as wide as it was, the landing following it, never onto the other flight of a U; else the landing's
 * own edge, its far one at least 5 cm past the flight before it.
 */
function landingEdgeMoved(settings: ProjectSettings, stair: ProjectStair, run: number, edge: LandingEdge, point: Point): ProjectStair {
  const before = stair.runs[run], after = stair.runs[run + 1];
  if (!before || !after) throw new Error('Ese descanso no existe.');
  const bounds = landingBounds(before, after, stair.width, landingShapes(stairSupports(settings), stair)[run]);
  if (!bounds) throw new Error('Ese descanso no gira.');
  const on = flightOnEdge(before, after, stair.width, bounds, edge);
  if (on) {
    const k = run + on.flight, item = stair.runs[k]!, other = stair.runs[run + 1 - on.flight]!, { n } = runFrame(item);
    const across = (p: Point) => (p.x - item.start.x) * n.x + (p.y - item.start.y) * n.y;
    let offset = across(point) - on.side * stair.width / 2;
    if (back(turnOf(before, after))) {
      // Side by side, the flights of a U at most touch.
      const d = across(other.start), away = d > 0 ? -1 : 1;
      if (away * (offset - d) < stair.width) offset = d + away * stair.width;
    }
    const moved = flightShifted(item, offset);
    // The landing's own side there, if it was set, gives way to the flight's.
    const set = stair.landings?.[run], { [edge === 'far' ? 'depth' : edge]: _dropped, ...kept } = set ?? {};
    const landings = set ? stair.runs.slice(0, -1).map((_, j) => j !== run ? stair.landings?.[j] ?? null : Object.keys(kept).length ? kept : null) : stair.landings;
    const { landings: _previous, ...rest } = stair;
    return { ...rest, ...(landings?.some((value) => value !== null) ? { landings } : {}), runs: stair.runs.map((other, j) => j === k ? moved : other) };
  }
  const at = edgeCoordinate(bounds, edge, point);
  return landingSet(stair, run, edge === 'far' ? { depth: Math.max(modelValueFrom(0.05, 'length', 'm'), at) } : { [edge]: at });
}

export function prepareLandingEdge(base: ProjectSettings, id: string, run: number, edge: LandingEdge, point: Point): EditorTransaction {
  const stair = existing(base, id);
  return save(base, stairsOf(base).map((item) => item.id === id ? landingEdgeMoved(base, stair, run, edge, point) : item));
}

/** A landing as long as `length` across, about its middle: each side moved half the difference, a flight's with its flight. */
export function prepareLandingLength(base: ProjectSettings, id: string, run: number, length: number): EditorTransaction {
  let stair = existing(base, id);
  const bounds = stair.runs[run + 1] ? landingBounds(stair.runs[run]!, stair.runs[run + 1]!, stair.width, landingShapes(stairSupports(base), stair)[run]) : undefined;
  if (!bounds || !(length > 0)) throw new Error('Ese descanso no gira.');
  const middle = (bounds.from + bounds.to) / 2, mid = (bounds.near + bounds.far) / 2;
  for (const [edge, at] of [['from', middle - length / 2], ['to', middle + length / 2]] as const) stair = landingEdgeMoved(base, stair, run, edge, landingPoint(bounds, mid, at));
  const done = stair;
  return save(base, stairsOf(base).map((item) => item.id === id ? done : item));
}

/** The stairs in plan, each landing up to the wall or beam it rests on, as its strips are metered. */
export function stairPlans(settings: ProjectSettings): StairPlan[] {
  const supports = stairSupports(settings);
  return stairsOf(settings).map((stair) => stairPlan(stair, landingShapes(supports, stair)));
}

/** The outline around a whole stair: what a selection window takes it by, and what it is moved by. */
export function stairOutline(plan: StairPlan): Point[] {
  const points = plan.outlines.flat(), xs = points.map((p) => p.x), ys = points.map((p) => p.y);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  return [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
}

/** A block of a stair in 3D: a step, or a landing, its plan and from what height to what height in the storey. */
export interface StairBlock {
  points: readonly Point[]; bottom: number; height: number;
  /** The flight's waist: a slab inclined from its start to its end, its heights from the storey's floor. */
  waist?: { start: Point & { z: number }; end: Point & { z: number }; width: number; thickness: number };
}

/**
 * A stair in its storey, from its floor to the next: each step a block a riser high on the one before, under each
 * flight its waist, the inclined slab the steps stand on, as thick as the garganta below their inner corners; each
 * landing at the height its flight reaches, as thick as the waist. The risers share the storey's height evenly.
 */
export function stairBlocks(settings: ProjectSettings, stair: ProjectStair, height: number): StairBlock[] {
  const supports = stairSupports(settings), shapes = landingShapes(supports, stair);
  const risers = stair.runs.reduce((sum, run) => sum + riserCount(run, stair.tread), 0), rise = height > 0 && risers ? height / risers : stair.riser;
  const blocks: StairBlock[] = [], waists: StairBlock[] = [];
  let level = 0;
  stair.runs.forEach((run, k) => {
    const { u, n, length } = runFrame(run), count = treadCount(run, stair.tread), h = stair.width / 2;
    // The slab under the steps: its top along their inner corners, from the start up a riser each tread; its middle half
    // its thickness below, square to it.
    const slope = Math.atan2(rise, length / count), drop = stair.waist / 2 / Math.cos(slope);
    waists.push({ points: runOutline(run, stair.width), bottom: level, height: 0,
      waist: { start: { ...run.start, z: level - drop }, end: { ...run.end, z: level + count * rise - drop }, width: stair.width, thickness: stair.waist } });
    for (let step = 0; step < count; step++) {
      const a = { x: run.start.x + u.x * length * step / count, y: run.start.y + u.y * length * step / count }, b = { x: a.x + u.x * length / count, y: a.y + u.y * length / count };
      blocks.push({ points: [{ x: a.x - n.x * h, y: a.y - n.y * h }, { x: b.x - n.x * h, y: b.y - n.y * h }, { x: b.x + n.x * h, y: b.y + n.y * h }, { x: a.x + n.x * h, y: a.y + n.y * h }], bottom: level + step * rise, height: rise });
    }
    level += (count + 1) * rise;
    const next = stair.runs[k + 1];
    if (next) blocks.push({ points: landingOutline(run, next, stair.width, shapes[k]), bottom: level - stair.waist, height: stair.waist });
  });
  // The waists after the steps and landings, these in the order they are climbed.
  return [...blocks, ...waists];
}

/** A flight as the dialog lists it: its risers and length, and what carries each end where a strip ends there. */
export interface RunSummary { risers: number; length: number; start?: StairHit; end?: StairHit; startFound?: StairHit; endFound?: StairHit; startOpen: boolean; endOpen: boolean }
export function runSummaries(settings: ProjectSettings, stair: ProjectStair): RunSummary[] {
  const supports = stairSupports(settings), strips = stairStrips(supports, stair), found = stairStrips(supports, stair, true);
  return stair.runs.map((run, k) => {
    const s = strips.findIndex((strip) => strip.runs.includes(k)), strip = strips[s]!, auto = found[s]!;
    const startOpen = strip.runs[0] === k, endOpen = strip.runs.at(-1) === k;
    return { risers: riserCount(run, stair.tread), length: runFrame(run).length, startOpen, endOpen,
      ...(startOpen && strip.start ? { start: strip.start } : {}), ...(endOpen && strip.end ? { end: strip.end } : {}),
      ...(startOpen && auto.start ? { startFound: auto.start } : {}), ...(endOpen && auto.end ? { endFound: auto.end } : {}) };
  });
}

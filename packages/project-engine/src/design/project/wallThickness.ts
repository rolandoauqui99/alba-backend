import { isFaceExposed, type GeometryEntity } from '@app-alba/editor-core';
import type { PlanEdits, RectangleMeasure } from '@app-alba/analysis-core/geometry/ProjectGeometry';
import { slabPanelId } from '@app-alba/analysis-core/analysis/tributary/SlabPanelAssignments';
import { contourGeometry } from './editor/GeometryAdapter.js';
import { measured, planObjects, withObjectEdit, type PlanObject } from './geometry.js';
import { objectGrips, resizedThickness, type FixedSide } from './objectEditing.js';

/** A wall changes its thickness keeping one of its faces: its axis moves, never both faces at once. */
export type WallFace = Exclude<FixedSide, 'center'>;
import { behaviorOf } from './planCatalog.js';
import type { ProjectSettings } from './ProjectDocument.js';

type Point = { x: number; y: number };

/** Contact the model accepts between elements, in metres. */
const CONTACT = 0.02;
/** A column and a wall this close are one width: a column 2 cm wider is a wider column. */
const SAME_WIDTH = 0.005;
const dot = (point: Point, direction: Point) => point.x * direction.x + point.y * direction.y;
const span = (object: Pick<PlanObject, 'points'>, direction: Point) => { const along = object.points.map((point) => dot(point, direction)); return { min: Math.min(...along), max: Math.max(...along) }; };
const standing = (settings: ProjectSettings) => planObjects(settings).filter((object) => !object.excluded);

/** The wall about which everything else is decided. */
function wallIn(settings: ProjectSettings, handle: string): { wall: PlanObject; measure: RectangleMeasure } {
  const wall = planObjects(settings).find((object) => object.handle === handle);
  const measure = wall && measured(wall);
  if (!wall || wall.category !== 'wall' || !measure) throw new Error('Solo se ajusta el espesor de un muro rectangular.');
  return { wall, measure };
}

/** The face on the silhouette, if only one of them is. */
function silhouetteSide(settings: ProjectSettings, handle: string): WallFace | undefined {
  const { measure } = wallIn(settings, handle);
  const others: GeometryEntity[] = standing(settings).filter((object) => object.handle !== handle && object.category !== 'reference')
    .map((object) => ({ id: object.handle, category: object.category, layer: object.layer, points: object.points, closed: object.closed }));
  const { center, axis, normal, length, thickness } = measure;
  const face = (sign: 1 | -1) => {
    const middle = { x: center.x + normal.x * sign * thickness / 2, y: center.y + normal.y * sign * thickness / 2 };
    return [{ x: middle.x - axis.x * length / 2, y: middle.y - axis.y * length / 2 }, { x: middle.x + axis.x * length / 2, y: middle.y + axis.y * length / 2 }] as const;
  };
  const upper = isFaceExposed(face(1), normal, others);
  const lower = isFaceExposed(face(-1), { x: -normal.x, y: -normal.y }, others);
  return upper === lower ? undefined : upper ? 'end' : 'start';
}

/** How many walls end on this one from each side of it. A wall running through says nothing. */
function arrivals(settings: ProjectSettings, handle: string): { above: number; below: number } {
  const { wall, measure: { axis, normal } } = wallIn(settings, handle);
  const band = span(wall, normal), along = span(wall, axis);
  let above = 0, below = 0;
  for (const other of standing(settings).filter((object) => object.category === 'wall' && object.handle !== handle)) {
    const measure = measured(other);
    if (!measure || Math.abs(dot(measure.axis, normal)) < 0.99) continue;
    const lengthwise = span(other, axis), middle = (lengthwise.min + lengthwise.max) / 2;
    if (middle < along.min - CONTACT || middle > along.max + CONTACT) continue;
    const across = span(other, normal);
    const beyondUpper = across.max > band.max + CONTACT, beyondLower = across.min < band.min - CONTACT;
    if (beyondUpper && !beyondLower && across.min <= band.max + CONTACT) above += 1;
    if (beyondLower && !beyondUpper && across.max >= band.min - CONTACT) below += 1;
  }
  return { above, below };
}

/**
 * The walls in line with this one: the same band, joined end to end directly or through a lintel, a sill
 * or a column. They must keep their faces together, so they decide as one.
 */
function wallLine(settings: ProjectSettings, handle: string): readonly PlanObject[] {
  const { wall, measure: { axis, normal } } = wallIn(settings, handle);
  const inLine = standing(settings).filter((object) => {
    if (object.category === 'column') return true;
    if (object.category !== 'wall' && object.category !== 'lintel' && object.category !== 'sill') return false;
    const measure = measured(object);
    return !!measure && Math.abs(dot(measure.axis, axis)) >= 0.99;
  });
  const joined = (a: PlanObject, b: PlanObject) => {
    const first = span(a, normal), second = span(b, normal), along = span(a, axis), other = span(b, axis);
    const shared = Math.min(first.max, second.max) - Math.max(first.min, second.min);
    return shared > 0.5 * Math.min(first.max - first.min, second.max - second.min) && other.min <= along.max + CONTACT && along.min <= other.max + CONTACT;
  };
  const reached = new Map([[wall.handle, wall]]), pending = [wall];
  while (pending.length) {
    const current = pending.pop()!;
    for (const object of inLine) if (!reached.has(object.handle) && joined(current, object)) { reached.set(object.handle, object); pending.push(object); }
  }
  return [...reached.values()].filter((object) => object.category === 'wall' && !!measured(object));
}

/** The face on the silhouette that the walls of a line agree on, for the wall asked about; none if they differ. */
function silhouetteOfLine(settings: ProjectSettings, handle: string): WallFace | undefined {
  const { measure: { normal } } = wallIn(settings, handle);
  const signs = new Set(wallLine(settings, handle).flatMap((object) => {
    const side = silhouetteSide(settings, object.handle);
    if (!side) return [];
    const same = dot(measured(object)!.normal, normal) > 0;
    return [(side === 'end') === same ? 1 : -1];
  }));
  return signs.size !== 1 ? undefined : signs.has(1) ? 'end' : 'start';
}

/**
 * The face opposite most of the walls that end on a line, for the wall asked about. Growing towards them
 * keeps their ends on the wall and their lengths as they are. Even numbers keep the lower or left face,
 * the same for the whole line.
 */
function arrivalSideOfLine(settings: ProjectSettings, handle: string): WallFace {
  const { measure: { normal } } = wallIn(settings, handle);
  let balance = 0;
  for (const object of wallLine(settings, handle)) {
    const { above, below } = arrivals(settings, object.handle);
    balance += (dot(measured(object)!.normal, normal) > 0 ? 1 : -1) * (above - below);
  }
  if (balance === 0) return normal.x + normal.y > 0 ? 'start' : 'end';
  return balance > 0 ? 'start' : 'end';
}

/** The face of a wall that must not move: the one on the silhouette, or else the one away from most of the walls that end on its line. */
export function defaultFixedSide(settings: ProjectSettings, handle: string): WallFace {
  return silhouetteOfLine(settings, handle) ?? arrivalSideOfLine(settings, handle);
}

export interface WallThicknessChange {
  planEdits: PlanEdits;
  /** Names of what followed the wall. */
  /** Walls running through this one to the face that moved: the only ones that change length. */
  walls: readonly string[];
  columns: readonly string[];
  lintels: readonly string[];
  slabs: readonly string[];
  /** Names of what could not follow it, and stays as it was. */
  skipped: readonly string[];
}

/**
 * The one exception to no wall changing its length: a wall that runs through this one to its far face
 * keeps ending on that face, wherever it goes. One that only meets it stays.
 */
function withThroughWalls(settings: ProjectSettings, handle: string, previous: { min: number; max: number }, band: { min: number; max: number }, along: { min: number; max: number }, normal: Point, axis: Point, names: string[], skipped: string[]): ProjectSettings {
  let current = settings;
  for (const other of standing(settings).filter((object) => object.category === 'wall' && object.handle !== handle)) {
    const measure = measured(other);
    if (!measure || Math.abs(dot(measure.axis, normal)) < 0.99) continue;
    const lengthwise = span(other, axis), middle = (lengthwise.min + lengthwise.max) / 2;
    if (middle < along.min - CONTACT || middle > along.max + CONTACT) continue;
    const across = span(other, normal);
    // It comes from the side that stays and reaches the face that moved.
    const low = Math.abs(band.min - previous.min) > 1e-9 && Math.abs(across.min - previous.min) <= CONTACT && across.max > previous.max - CONTACT;
    const high = Math.abs(band.max - previous.max) > 1e-9 && Math.abs(across.max - previous.max) <= CONTACT && across.min < previous.min + CONTACT;
    if (!low && !high) continue;
    const from = low ? across.min : across.max, to = low ? band.min : band.max;
    const points = other.points.map((point) => Math.abs(dot(point, normal) - from) <= CONTACT ? { x: point.x + normal.x * (to - from), y: point.y + normal.y * (to - from) } : point);
    try { current = { ...current, planEdits: contourGeometry(current, other.handle, points) }; names.push(other.name); } catch { skipped.push(other.name); }
  }
  return current;
}

/**
 * A column in the element or at its end, as wide as it, goes with it, both ways, though it keeps covering
 * any other wall of that direction it holds. A wider one keeps its size while it still covers the element.
 */
function withColumns(settings: ProjectSettings, handle: string, band: { min: number; max: number }, previous: { min: number; max: number }, along: { min: number; max: number }, normal: Point, axis: Point, names: string[], skipped: string[]): ProjectSettings {
  let current = settings;
  const others = standing(settings).filter((object) => {
    const measure = object.category === 'wall' && object.handle !== handle ? measured(object) : undefined;
    return !!measure && Math.abs(dot(measure.axis, axis)) >= 0.99;
  }).map((object) => ({ across: span(object, normal), lengthwise: span(object, axis) }));
  for (const column of standing(settings).filter((object) => object.category === 'column')) {
    const across = span(column, normal), lengthwise = span(column, axis);
    if (lengthwise.max < along.min - CONTACT || lengthwise.min > along.max + CONTACT || across.max <= previous.min + CONTACT || across.min >= previous.max - CONTACT) continue;
    const flush = Math.abs(across.min - previous.min) <= SAME_WIDTH && Math.abs(across.max - previous.max) <= SAME_WIDTH;
    const held = others.filter((other) => other.lengthwise.max >= lengthwise.min - CONTACT && other.lengthwise.min <= lengthwise.max + CONTACT && other.across.max > across.min + CONTACT && other.across.min < across.max - CONTACT).map((other) => other.across);
    // Moved as far as the wall's faces: what was slightly off a face stays so, and comes back exactly.
    const min = flush ? Math.min(across.min + band.min - previous.min, ...held.map(({ min: low }) => low)) : Math.min(across.min, band.min);
    const max = flush ? Math.max(across.max + band.max - previous.max, ...held.map(({ max: high }) => high)) : Math.max(across.max, band.max);
    if (Math.abs(min - across.min) < 1e-9 && Math.abs(max - across.max) < 1e-9) continue;
    const points = column.points.map((point) => {
      const at = dot(point, normal);
      const shift = Math.abs(at - across.min) < 1e-9 ? min - across.min : Math.abs(at - across.max) < 1e-9 ? max - across.max : 0;
      return { x: point.x + normal.x * shift, y: point.y + normal.y * shift };
    });
    try { current = { ...current, planEdits: contourGeometry(current, column.handle, points) }; names.push(column.name); } catch { skipped.push(column.name); }
  }
  return current;
}

/** Where the long faces of an element were and are, and how far it goes along them. */
interface MovedFaces { moved: readonly { from: number; to: number }[]; along: { min: number; max: number }; axis: Point; normal: Point }
function movedFaces(before: Pick<PlanObject, 'points'>, after: Pick<PlanObject, 'points'>, axis: Point, normal: Point): MovedFaces {
  const previous = span(before, normal), band = span(after, normal);
  return { moved: [{ from: previous.min, to: band.min }, { from: previous.max, to: band.max }].filter(({ from, to }) => Math.abs(from - to) > 1e-9), along: span(before, axis), axis, normal };
}

/** A lintel that took another thickness, for the columns at its ends to follow once its length is settled. */
interface ResizedLintel { handle: string; previous: { min: number; max: number }; band: { min: number; max: number }; axis: Point; normal: Point }

/**
 * How far something on a face that moved goes: as far as the face did, keeping any small gap; caught
 * inside the wall, to the face. Undefined when it is not on a face that moved.
 */
function shiftOnFace(at: number, moved: MovedFaces['moved']): number | undefined {
  const face = moved.find(({ from, to }) => at >= Math.min(from, to) - CONTACT && at <= Math.max(from, to) + CONTACT);
  return face && (Math.abs(at - face.from) <= CONTACT ? face.to - face.from : face.to - at);
}

/**
 * A lintel in line with the wall that changed, connected to it, takes the band of that wall: its faces go
 * where the wall's are. A wall across it says nothing, it only moves the end of the lintel.
 */
function withLintels(settings: ProjectSettings, before: ProjectSettings, handle: string, wallAxis: Point, wallNormal: Point, names: string[], skipped: string[], faces: MovedFaces[], resized: ResizedLintel[]): ProjectSettings {
  let current = settings;
  const { wall } = wallIn(before, handle), wallBefore = span(wall, wallNormal), band = span(wallIn(settings, handle).wall, wallNormal);
  const box = { x: span(wall, { x: 1, y: 0 }), y: span(wall, { x: 0, y: 1 }) };
  const touches = ({ x, y }: Point) => x >= box.x.min - CONTACT && x <= box.x.max + CONTACT && y >= box.y.min - CONTACT && y <= box.y.max + CONTACT;
  for (const lintel of standing(settings).filter((object) => object.category === 'lintel' || object.category === 'sill')) {
    const measure = measured(lintel);
    if (!measure || Math.abs(dot(measure.axis, wallAxis)) < 0.99) continue;
    const { start, end } = objectGrips(measure);
    if (!touches(start) && !touches(end)) continue;
    const previous = span(lintel, wallNormal);
    // A face already on the wall's moves as far as it did, so what was slightly off stays so and comes back exactly.
    const target = {
      min: Math.abs(previous.min - wallBefore.min) <= SAME_WIDTH ? previous.min + band.min - wallBefore.min : band.min,
      max: Math.abs(previous.max - wallBefore.max) <= SAME_WIDTH ? previous.max + band.max - wallBefore.max : band.max,
    };
    if (Math.abs(previous.min - target.min) < 1e-9 && Math.abs(previous.max - target.max) < 1e-9) continue;
    if (!behaviorOf(lintel.category)?.fits(measure.length, target.max - target.min)) { skipped.push(lintel.name); continue; }
    const points = lintel.points.map((point) => {
      const at = dot(point, wallNormal), shift = at - previous.min < previous.max - at ? target.min - previous.min : target.max - previous.max;
      return { x: point.x + wallNormal.x * shift, y: point.y + wallNormal.y * shift };
    });
    try { current = { ...current, planEdits: contourGeometry(current, lintel.handle, points) }; } catch { skipped.push(lintel.name); continue; }
    names.push(lintel.name);
    const widened = planObjects(current).find((object) => object.handle === lintel.handle);
    if (!widened) continue;
    faces.push(movedFaces(lintel, widened, wallAxis, wallNormal));
    resized.push({ handle: lintel.handle, previous, band: target, axis: wallAxis, normal: wallNormal });
  }
  return current;
}

/** Steps that meet leave repeated points and points along a straight side; a contour keeps neither. */
function withoutRedundantPoints(points: readonly Point[]): readonly Point[] {
  const same = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y) < 1e-4;
  const distinct = points.filter((point, index) => !same(point, points[(index + 1) % points.length]!));
  return distinct.filter((point, index) => {
    const before = distinct[(index + distinct.length - 1) % distinct.length]!, after = distinct[(index + 1) % distinct.length]!;
    const cross = (point.x - before.x) * (after.y - point.y) - (point.y - before.y) * (after.x - point.x);
    return Math.abs(cross) > 1e-4 * Math.hypot(after.x - before.x, after.y - before.y);
  });
}

/**
 * The contour of a slab with the sides on a face that moved following it, only as far as the wall goes:
 * beyond the wall the slab stays on what it rested on, so it takes a step instead of leaving its neighbours.
 */
export function slabContourFollowingFace(points: readonly Point[], moved: readonly { from: number; to: number }[], along: { min: number; max: number }, axis: Point, normal: Point): readonly Point[] | undefined {
  const count = points.length;
  const lengthwise = (first: Point, second: Point) => { const dx = second.x - first.x, dy = second.y - first.y, size = Math.hypot(dx, dy); return size > 0 && Math.abs(dot({ x: dx / size, y: dy / size }, axis)) >= 0.99; };
  const shifts = new Map<number, number>();
  const steps = new Map<number, { enter?: number; exit?: number; shift: number }>();
  points.forEach((first, index) => {
    const second = points[(index + 1) % count]!;
    if (!lengthwise(first, second)) return;
    const at = (dot(first, normal) + dot(second, normal)) / 2;
    const shift = shiftOnFace(at, moved);
    if (shift === undefined || Math.abs(shift) < 1e-9) return;
    const start = dot(first, axis), end = dot(second, axis), low = Math.max(Math.min(start, end), along.min), high = Math.min(Math.max(start, end), along.max);
    if (high - low <= CONTACT) return;
    const [near, far] = start < end ? [low, high] : [high, low];
    const startCovered = Math.abs(near - start) <= CONTACT, endCovered = Math.abs(far - end) <= CONTACT;
    if (startCovered) shifts.set(index, shift);
    if (endCovered) shifts.set((index + 1) % count, shift);
    steps.set(index, { ...(startCovered ? {} : { enter: near }), ...(endCovered ? {} : { exit: far }), shift });
  });
  if (!steps.size) return undefined;
  const across = (point: Point, shift: number) => ({ x: point.x + normal.x * shift, y: point.y + normal.y * shift });
  // A side that goes on past the face stays where it is, so where they meet there is a step, not a slant.
  const staysAlong = (index: number) => !steps.has(index) && lengthwise(points[index]!, points[(index + 1) % count]!);
  return withoutRedundantPoints(points.flatMap((point, index) => {
    const second = points[(index + 1) % count]!, step = steps.get(index);
    const on = (value: number) => { const t = (value - dot(point, axis)) / (dot(second, axis) - dot(point, axis)); return { x: point.x + (second.x - point.x) * t, y: point.y + (second.y - point.y) * t }; };
    const shift = shifts.get(index);
    return [...(shift !== undefined && staysAlong((index + count - 1) % count) ? [point] : []),
      across(point, shift ?? 0),
      ...(shift !== undefined && staysAlong(index) ? [point] : []),
      ...(step?.enter === undefined ? [] : [on(step.enter), across(on(step.enter), step.shift)]),
      ...(step?.exit === undefined ? [] : [across(on(step.exit), step.shift), on(step.exit)])];
  }));
}

/**
 * A wall across that ends on a face that moved away from it would be left short: it reaches the face in its new place.
 * One the face moved into ends inside the element, and stays as it is.
 */
function withArrivingWalls(settings: ProjectSettings, own: string, { moved, along, axis, normal }: MovedFaces, names: string[], skipped: string[]): ProjectSettings {
  let current = settings;
  for (const other of standing(settings).filter((object) => object.category === 'wall' && object.handle !== own)) {
    const measure = measured(other);
    if (!measure || Math.abs(dot(measure.axis, normal)) < 0.99) continue;
    const lengthwise = span(other, axis), middle = (lengthwise.min + lengthwise.max) / 2;
    if (middle < along.min - CONTACT || middle > along.max + CONTACT) continue;
    const across = span(other, normal);
    for (const { from, to } of moved) {
      // Its end on the face, the rest of it beyond: towards greater or lesser values across.
      const side = Math.abs(across.min - from) <= CONTACT ? 1 : Math.abs(across.max - from) <= CONTACT ? -1 : 0;
      if (!side || (to - from) * side >= 0) continue;
      const end = side > 0 ? across.min : across.max;
      const points = other.points.map((point) => Math.abs(dot(point, normal) - end) <= CONTACT ? { x: point.x + normal.x * (to - end), y: point.y + normal.y * (to - end) } : point);
      try { current = { ...current, planEdits: contourGeometry(current, other.handle, points) }; names.push(other.name); } catch { skipped.push(other.name); }
      break;
    }
  }
  return current;
}

/** A drawn slab that ended on a face that moved ends on the face in its new place. */
function withSlabs(settings: ProjectSettings, { moved, along, axis, normal }: MovedFaces, names: string[], skipped: string[]): ProjectSettings {
  let current = settings;
  const deleted = new Set(settings.deletedSlabPanels ?? []);
  for (const slab of standing(settings).filter((object) => object.category === 'slab' && object.closed && object.points.length >= 3 && !deleted.has(slabPanelId(object.points)))) {
    const points = slabContourFollowingFace(slab.points, moved, along, axis, normal);
    if (!points) continue;
    try { current = { ...current, planEdits: contourGeometry(current, slab.handle, points) }; names.push(slab.name); } catch { skipped.push(slab.name); }
  }
  return current;
}

/** A lintel or sill across the wall spans up to it: the end on a face that moved goes with it, so its length follows. */
function withSpans(settings: ProjectSettings, { moved, along, axis, normal }: MovedFaces, names: string[], skipped: string[]): ProjectSettings {
  let current = settings;
  for (const member of standing(settings).filter((object) => object.category === 'lintel' || object.category === 'sill')) {
    const measure = measured(member);
    if (!measure || Math.abs(dot(measure.axis, normal)) < 0.99) continue;
    const lengthwise = span(member, axis), middle = (lengthwise.min + lengthwise.max) / 2;
    if (middle < along.min - CONTACT || middle > along.max + CONTACT) continue;
    const ends = span(member, normal);
    const low = shiftOnFace(ends.min, moved) ?? 0, high = shiftOnFace(ends.max, moved) ?? 0;
    if (Math.abs(low) < 1e-9 && Math.abs(high) < 1e-9) continue;
    if (ends.max + high - (ends.min + low) <= CONTACT) { skipped.push(member.name); continue; }
    const points = member.points.map((point) => {
      const at = dot(point, normal), shift = at - ends.min < ends.max - at ? low : high;
      return { x: point.x + normal.x * shift, y: point.y + normal.y * shift };
    });
    try { current = { ...current, planEdits: contourGeometry(current, member.handle, points) }; names.push(member.name); } catch { skipped.push(member.name); }
  }
  return current;
}

/**
 * A wall takes a new thickness, about the side given, with what depends on it. A wall across it keeps its
 * length where it can: it ends inside the thicker one. One left short by a face that moved away from it
 * reaches it again, and one running through to the face that moved goes with that face.
 * Lintels and sills are not walls: those spanning up to the face change their length with it.
 */
export function withWallThickness(settings: ProjectSettings, handle: string, thickness: number, fixed: WallFace, connected = true): WallThicknessChange {
  const { wall, measure } = wallIn(settings, handle);
  const edit = resizedThickness(wall.edit, measure, thickness, fixed, behaviorOf('wall')?.fits);
  if (edit === wall.edit) throw new Error(`${wall.name}: espesor incompatible con su longitud.`);
  const walls: string[] = [], columns: string[] = [], lintels: string[] = [], slabs: string[] = [], skipped: string[] = [];
  let current: ProjectSettings = { ...settings, planEdits: withObjectEdit(settings.planEdits, edit) };
  if (connected) {
    const { axis, normal } = measure;
    const previous = span(wall, normal), along = span(wall, axis);
    const band = span(wallIn(current, handle).wall, normal);
    current = withThroughWalls(current, handle, previous, band, along, normal, axis, walls, skipped);
    current = withColumns(current, handle, band, previous, along, normal, axis, columns, skipped);
    // A slab keeps clear of everything that grew: the wall, and the lintels that took its thickness.
    const faces = [movedFaces(wall, wallIn(current, handle).wall, axis, normal)];
    const resized: ResizedLintel[] = [];
    current = withLintels(current, settings, handle, axis, normal, lintels, skipped, faces, resized);
    faces.forEach((face, index) => {
      current = withArrivingWalls(current, index === 0 ? handle : resized[index - 1]!.handle, face, walls, skipped);
    });
    for (const face of faces) {
      current = withSlabs(current, face, slabs, skipped);
      current = withSpans(current, face, lintels, skipped);
    }
    for (const lintel of resized) {
      const now = planObjects(current).find((object) => object.handle === lintel.handle);
      if (now) current = withColumns(current, lintel.handle, lintel.band, lintel.previous, span(now, lintel.axis), lintel.normal, lintel.axis, columns, skipped);
    }
  }
  return { planEdits: current.planEdits, walls: [...new Set(walls)], columns: [...new Set(columns)], lintels: [...new Set(lintels)], slabs: [...new Set(slabs)], skipped };
}

/** One line on what followed the wall; undefined when nothing did. */
export function wallThicknessSummary(name: string, { walls = [], columns, lintels, slabs, skipped }: Pick<WallThicknessChange, 'columns' | 'lintels' | 'slabs' | 'skipped'> & Partial<Pick<WallThicknessChange, 'walls'>>): string | undefined {
  const count = (items: readonly string[], one: string, many: string) => items.length ? `${items.length} ${items.length === 1 ? one : many}` : undefined;
  const parts = [count(walls, 'muro transversal', 'muros transversales'), count(columns, 'columna', 'columnas'), count(lintels, 'dintel o alféizar', 'dinteles o alféizares'), count(slabs, 'losa', 'losas')].filter(Boolean);
  const done = parts.length ? `${name}: se ajustó ${parts.join(', ')}.` : undefined;
  const left = skipped.length ? `No se pudo ajustar ${skipped.join(', ')}.` : undefined;
  return [done, left].filter(Boolean).join(' ') || undefined;
}

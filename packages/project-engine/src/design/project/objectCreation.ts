import type { CreatedObject } from '@app-alba/analysis-core/geometry/ProjectGeometry';
import type { Creation } from './objectBehaviors.js';
import { snapped, snappedShift } from './objectEditing.js';
import type { PlanObject } from './geometry.js';

type Point = { x: number; y: number };
/** Coordinates of the other elements, which what is being drawn snaps to. */
export interface SnapLines { xs: readonly number[]; ys: readonly number[] }

/** Where the clicks of a straight piece lie: on its axis, or on its left or right face in the direction drawn. */
export type DrawLocation = 'center' | 'left' | 'right';
/** A straight piece along X or Y: its ends along it, in the order drawn, and its band across. */
export interface Span { along: 'x' | 'y'; start: number; end: number; low: number; high: number }
/** What the pointer is about to create. Values in metres. A straight piece also keeps its span, and `end`: where the
 * clicks ended, for the next piece of a chain to start there. */
export interface Draft { role: string; points: readonly Point[]; length: number; end?: Point; span?: Span }

const spanBox = ({ along, start, end, low, high }: Span): Point[] => along === 'x'
  ? box(Math.min(start, end), low, Math.max(start, end), high) : box(low, Math.min(start, end), high, Math.max(start, end));
const withSpan = (draft: Draft, span: Span): Draft => ({ ...draft, span, length: Math.abs(span.end - span.start), points: spanBox(span) });

const box = (x0: number, y0: number, x1: number, y1: number): Point[] => [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];

/** Most repeated size among the existing objects of a category; undefined when there are none. */
function typicalSize(objects: readonly PlanObject[], category: string): { width: number; height: number } | undefined {
  const uses = new Map<string, { width: number; height: number; count: number }>();
  for (const object of objects) {
    if (object.category !== category) continue;
    const xs = object.points.map((point) => point.x);
    const ys = object.points.map((point) => point.y);
    const width = Math.max(...xs) - Math.min(...xs);
    const height = Math.max(...ys) - Math.min(...ys);
    const key = `${width.toFixed(4)}|${height.toFixed(4)}`;
    uses.set(key, { width, height, count: (uses.get(key)?.count ?? 0) + 1 });
  }
  return [...uses.values()].sort((a, b) => b.count - a.count)[0];
}

/** A new object takes the size already in use, or else the one its type starts with. */
export function creationSize(creation: Creation, category: string, objects: readonly PlanObject[]): { width: number; height: number } {
  const typical = typicalSize(objects, creation.sizeFrom ?? category);
  if (creation.method === 'point') return typical ?? { width: creation.size, height: creation.size };
  const thickness = typical ? Math.min(typical.width, typical.height) : creation.size;
  return { width: thickness, height: thickness };
}

/** Middle of a piece whose faces line up with what is near, or else whose lower face is on the grid. */
const lined = (middle: number, size: number, candidates: readonly number[], reach: number) =>
  snappedShift(middle - size / 2, [0, size], candidates, reach) + size / 2;

/** A straight piece from a first point towards the pointer, along X or Y; a face lines up with what is near. */
export function segmentDraft(creation: Extract<Creation, { method: 'segment' }>, first: Point, pointer: Point, thickness: number, lines: SnapLines, reach: number, exact: { first?: boolean; pointer?: boolean; length?: number } = {}, location: DrawLocation = 'center'): Draft {
  const half = thickness / 2;
  // The body lies right of the clicks drawn on its left face, and left of them on its right face.
  const offset = (forward: boolean, leftIsPositive: boolean) => location === 'center' ? 0
    : (location === 'left' ? -half : half) * (forward === leftIsPositive ? 1 : -1);
  const startOf = (value: number, candidates: readonly number[]) => exact.first ? value : snapped(value, candidates, reach);
  // A typed distance starts at the same aligned point as the two-click draft.
  const endOf = (value: number, firstValue: number, start: number, candidates: readonly number[]) => {
    if (exact.length !== undefined) return start + Math.sign(value - firstValue) * exact.length;
    return exact.pointer ? value : snapped(value, candidates, reach);
  };
  const sideOf = (value: number, candidates: readonly number[]) => exact.first ? value : lined(value, thickness, candidates, reach);
  if (Math.abs(pointer.x - first.x) >= Math.abs(pointer.y - first.y)) {
    const start = startOf(first.x, lines.xs);
    const end = endOf(pointer.x, first.x, start, lines.xs);
    const y = sideOf(first.y, lines.ys), middle = y + offset(end >= start, true);
    return withSpan({ role: creation.role('x'), length: 0, points: [], end: { x: end, y } }, { along: 'x', start, end, low: middle - half, high: middle + half });
  }
  const start = startOf(first.y, lines.ys);
  const end = endOf(pointer.y, first.y, start, lines.ys);
  const x = sideOf(first.x, lines.xs), middle = x + offset(end >= start, false);
  return withSpan({ role: creation.role('y'), length: 0, points: [], end: { x, y: end } }, { along: 'y', start, end, low: middle - half, high: middle + half });
}

/**
 * The next piece of a chain at a corner, as masonry is laid: the one before keeps the length it was drawn with, and the
 * next lies flush with its end and starts from its face away from the turn, across its thickness, keeping its own
 * length from there. Pieces in line are left as they are.
 */
export function buttedPiece(previous: Draft, next: Draft): Draft {
  const a = previous.span, b = next.span;
  if (!a || !b || a.along === b.along) return next;
  const thickness = b.high - b.low, length = Math.abs(b.end - b.start);
  const [low, high] = a.end >= a.start ? [a.end - thickness, a.end] : [a.end, a.end + thickness];
  const start = b.end >= b.start ? a.low : a.high;
  return withSpan(next, { ...b, low, high, start, end: start + (b.end >= b.start ? length : -length) });
}

/** The way back to where a chain began: straight when in line, else square, turning first from the last piece's way. */
export function closingPath(from: Point, to: Point, along: 'x' | 'y' | undefined): Point[] {
  const corner = along === 'x' ? { x: from.x, y: to.y } : { x: to.x, y: from.y };
  const apart = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y) > 1e-9;
  return apart(corner, from) && apart(corner, to) ? [from, corner, to] : [from, to];
}

/** A chain laid piece after piece; a closed one has its last piece run on across the first, as each turn does. */
export function joinedChain(drafts: readonly Draft[], closed = false): Draft[] {
  const pieces = [...drafts];
  for (let index = 1; index < pieces.length; index++) pieces[index] = buttedPiece(pieces[index - 1]!, pieces[index]!);
  const last = pieces.at(-1)?.span, first = pieces[0]?.span;
  if (closed && pieces.length > 2 && last && first && last.along !== first.along) {
    pieces[pieces.length - 1] = withSpan(pieces.at(-1)!, { ...last, end: last.end >= last.start ? first.high : first.low });
  }
  return pieces;
}

/** A piece centred on the pointer; its faces line up with what is near. */
export function pointDraft(creation: Extract<Creation, { method: 'point' }>, pointer: Point, size: { width: number; height: number }, lines: SnapLines, reach: number, exact = false): Draft {
  const x = exact ? pointer.x : lined(pointer.x, size.width, lines.xs, reach);
  const y = exact ? pointer.y : lined(pointer.y, size.height, lines.ys, reach);
  return { role: creation.role, length: Math.max(size.width, size.height), points: box(x - size.width / 2, y - size.height / 2, x + size.width / 2, y + size.height / 2) };
}

/** The object a draft becomes, with a name of its type that is free. */
export function newObject(draft: Draft, creation: Creation, category: string, objects: readonly Pick<PlanObject, 'category' | 'name'>[], created: readonly CreatedObject[]): CreatedObject {
  const names = new Set(objects.filter((object) => object.category === category).map((object) => object.name.toUpperCase()));
  let number = 1;
  while (names.has(`${creation.prefix}${number}`.toUpperCase())) number += 1;
  const used = created.map((object) => Number(object.handle.replace('app-', ''))).filter(Number.isFinite);
  return { handle: `app-${Math.max(0, ...used) + 1}`, role: draft.role, name: `${creation.prefix}${number}`, points: draft.points };
}

/** Several new objects at once, each with a free name and handle of its own. */
export function newObjects(drafts: readonly Draft[], creation: Creation, category: string, objects: readonly Pick<PlanObject, 'category' | 'name'>[], created: readonly CreatedObject[]): CreatedObject[] {
  const made: CreatedObject[] = [];
  for (const draft of drafts) made.push(newObject(draft, creation, category, [...objects, ...made.map(({ name }) => ({ category, name }))], [...created, ...made]));
  return made;
}

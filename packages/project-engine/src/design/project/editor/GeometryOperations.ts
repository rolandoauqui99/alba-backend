import { Transform2D, validateEntity, type EntityRef, type GeometryEntity, type Point } from '@app-alba/editor-core';
import { planObjects } from '../geometry.js';
import { behaviorOf } from '../planDefinitions.js';
import { objectCenter } from '../references/structuralGrids.js';
import type { InputSection, ProjectSettings } from '../ProjectDocument.js';
import { changeGeometry, copiedGeometry, editorEntities, transformedGeometry } from './GeometryAdapter.js';
import { prepareGeometryCopy } from './GeometryCopy.js';
import type { EditorTransaction } from './ProjectEditor.js';

/** The infinite line of an edge, an axis or the axis of a member: what an element reaches, or aligns with. */
export interface ReferenceLine { a: Point; b: Point }

const EPSILON = 1e-7;
const minus = (a: Point, b: Point) => ({ x: a.x - b.x, y: a.y - b.y });
const dot = (a: Point, b: Point) => a.x * b.x + a.y * b.y;
const unit = (v: Point) => { const length = Math.hypot(v.x, v.y); if (length < EPSILON) throw new Error('Geometría sin longitud.'); return { x: v.x / length, y: v.y / length }; };

/** Where the line from `from` along `direction` meets the reference; undefined when parallel. */
function onLine(from: Point, direction: Point, line: ReferenceLine): Point | undefined {
  const v = unit(minus(line.b, line.a)), cross = direction.x * v.y - direction.y * v.x;
  if (Math.abs(cross) < EPSILON) return undefined;
  const offset = minus(line.a, from), t = (offset.x * v.y - offset.y * v.x) / cross;
  return { x: from.x + t * direction.x, y: from.y + t * direction.y };
}

/** A member drawn as a rectangle: its axis, and the vertices at each of its two ends. */
function memberShape(points: readonly Point[]) {
  if (points.length !== 4) return undefined;
  const sides = points.map((point, index) => minus(points[(index + 1) % 4]!, point)), lengths = sides.map((side) => Math.hypot(side.x, side.y));
  const longest = lengths[0]! >= lengths[1]! ? 0 : 1;
  if (Math.abs(dot(sides[0]!, sides[1]!)) > 1e-6 * lengths[0]! * lengths[1]!) return undefined;
  const axis = unit(sides[longest]!), center = { x: points.reduce((sum, p) => sum + p.x, 0) / 4, y: points.reduce((sum, p) => sum + p.y, 0) / 4 };
  const along = points.map((point) => dot(minus(point, center), axis));
  return { axis, center, along, length: lengths[longest]!, width: lengths[longest === 0 ? 1 : 0]! };
}

export type ReachMode = 'trim' | 'extend' | 'any';

/** The contour with the end nearest `near` taken to the line, each corner along the member, so an end meets an oblique line in a mitre. */
export function reachedContour(entity: Pick<GeometryEntity, 'points' | 'closed'>, near: Point, line: ReferenceLine, mode: ReachMode): Point[] {
  const refuse = (message: string): never => { throw new Error(message); };
  if (!entity.closed) {
    if (entity.points.length < 2) refuse('La entidad no tiene extremos.');
    const atStart = Math.hypot(near.x - entity.points[0]!.x, near.y - entity.points[0]!.y) <= Math.hypot(near.x - entity.points.at(-1)!.x, near.y - entity.points.at(-1)!.y);
    const end = atStart ? entity.points[0]! : entity.points.at(-1)!, previous = atStart ? entity.points[1]! : entity.points.at(-2)!, direction = unit(minus(end, previous));
    const hit = onLine(end, direction, line) ?? refuse('La entidad es paralela a la referencia.');
    const gain = dot(minus(hit, end), direction);
    if (mode === 'trim' && gain >= 0) refuse('La referencia no recorta esta entidad.');
    if (mode === 'extend' && gain <= 0) refuse('La referencia no alarga esta entidad.');
    if (dot(minus(hit, previous), direction) <= EPSILON) refuse('El resultado dejaría la entidad sin longitud.');
    const points = [...entity.points];
    points[atStart ? 0 : points.length - 1] = hit;
    return points;
  }
  const shape = memberShape(entity.points) ?? refuse('Solo se recortan o alargan elementos rectangulares y líneas.');
  const side = dot(minus(near, shape.center), shape.axis) >= 0 ? 1 : -1;
  const moved = entity.points.map((point, index) => {
    if (Math.sign(shape.along[index]!) !== side) return point;
    return onLine(point, shape.axis, line) ?? refuse('El elemento es paralelo a la referencia.');
  });
  const across = moved.map((point) => dot(minus(point, shape.center), shape.axis));
  const reach = side * Math.max(...across.map((value, index) => Math.sign(shape.along[index]!) === side ? side * value : -Infinity));
  const gain = side * (reach - side * shape.length / 2);
  if (mode === 'trim' && gain >= 0) refuse('La referencia no recorta este elemento.');
  if (mode === 'extend' && gain <= 0) refuse('La referencia no alarga este elemento.');
  // No corner may go past the opposite end.
  moved.forEach((_, index) => { if (Math.sign(shape.along[index]!) === side && side * across[index]! <= -shape.length / 2 + EPSILON) refuse('El resultado dejaría el elemento sin longitud.'); });
  return moved;
}

function assertFits(settings: ProjectSettings, handle: string, points: readonly Point[]): void {
  const object = planObjects(settings).find((item) => item.handle === handle)!, behavior = behaviorOf(object.category), shape = memberShape(points);
  if (behavior && shape && !behavior.fits(shape.length, shape.width)) throw new Error(`${object.name}: las dimensiones resultantes no son compatibles.`);
}

const geometryOnly = (base: ProjectSettings, planEdits: ProjectSettings['planEdits']): EditorTransaction => ({ base, next: { ...base, planEdits }, sections: ['geometry'] });

function reachEdits(settings: ProjectSettings, handle: string, near: Point, line: ReferenceLine, mode: ReachMode): ProjectSettings['planEdits'] {
  return changeGeometry(settings, [handle], (entity) => {
    const next = { ...entity, points: reachedContour(entity, near, line, mode) };
    validateEntity(next);
    assertFits(settings, handle, next.points);
    return next;
  });
}

/** Trim or extend: the end of the element nearest where it was picked, to the reference. */
export function prepareReach(base: ProjectSettings, handle: string, near: Point, line: ReferenceLine, mode: ReachMode): EditorTransaction {
  return geometryOnly(base, reachEdits(base, handle, near, line, mode));
}

/** The axis of an element as a reference line: a member's centre line, a line's own segment nearest the point. */
function axisOf(entity: GeometryEntity, near: Point): ReferenceLine {
  if (entity.closed) {
    const shape = memberShape(entity.points);
    if (!shape) throw new Error('Solo se resuelven esquinas de elementos rectangulares y líneas.');
    return { a: shape.center, b: { x: shape.center.x + shape.axis.x, y: shape.center.y + shape.axis.y } };
  }
  const atStart = Math.hypot(near.x - entity.points[0]!.x, near.y - entity.points[0]!.y) <= Math.hypot(near.x - entity.points.at(-1)!.x, near.y - entity.points.at(-1)!.y);
  return atStart ? { a: entity.points[0]!, b: entity.points[1]! } : { a: entity.points.at(-2)!, b: entity.points.at(-1)! };
}

/** Corner: each element to the axis of the other, by the ends nearest where they were picked. */
export function prepareCorner(base: ProjectSettings, first: { handle: string; near: Point }, second: { handle: string; near: Point }): EditorTransaction {
  if (first.handle === second.handle) throw new Error('Elige dos elementos distintos.');
  const entities = editorEntities(base), of = (handle: string) => entities.find((entity) => entity.id === handle) ?? (() => { throw new Error('Elemento no disponible.'); })();
  const lineA = axisOf(of(first.handle), first.near), lineB = axisOf(of(second.handle), second.near);
  const moved = { ...base, planEdits: reachEdits(base, first.handle, first.near, lineB, 'any') };
  return geometryOnly(base, reachEdits(moved, second.handle, second.near, lineA, 'any'));
}

/** Each edge moved to its left by `distance`, the corners where the moved edges cross. */
export function offsetContour(points: readonly Point[], closed: boolean, distance: number): Point[] {
  const count = points.length, edges = closed ? count : count - 1, normals = Array.from({ length: edges }, (_, index) => { const d = unit(minus(points[(index + 1) % count]!, points[index]!)); return { x: -d.y, y: d.x }; });
  const lineOf = (index: number): ReferenceLine => { const n = normals[index]!, a = points[index]!, b = points[(index + 1) % count]!; return { a: { x: a.x + n.x * distance, y: a.y + n.y * distance }, b: { x: b.x + n.x * distance, y: b.y + n.y * distance } }; };
  return points.map((_, index) => {
    if (!closed && index === 0) return lineOf(0).a;
    if (!closed && index === count - 1) return lineOf(edges - 1).b;
    const incoming = lineOf((index - 1 + edges) % edges), outgoing = lineOf(index % edges);
    return onLine(incoming.a, unit(minus(incoming.b, incoming.a)), outgoing) ?? incoming.b;
  });
}

/** A parallel copy on the side of `side`: a member is translated, whole; a line or contour of reference is offset edge by edge. */
export function prepareOffset(base: ProjectSettings, handle: string, distance: number, side: Point): EditorTransaction {
  if (!(distance > 0) || !Number.isFinite(distance)) throw new Error('El desfase debe ser una distancia positiva.');
  const object = planObjects(base).find((item) => item.handle === handle && !item.excluded);
  if (!object) throw new Error('Elemento no disponible.');
  const shape = object.closed ? memberShape(object.points) : undefined;
  if (shape && object.role !== 'reference') {
    const normal = { x: -shape.axis.y, y: shape.axis.x }, sign = dot(minus(side, shape.center), normal) >= 0 ? 1 : -1;
    return prepareGeometryCopy(base, [{ kind: 'object', id: handle }], Transform2D.translation(normal.x * sign * distance, normal.y * sign * distance));
  }
  if (object.role !== 'reference') throw new Error('El desfase admite elementos rectangulares, líneas, polilíneas y contornos de referencia.');
  const left = offsetContour(object.points, object.closed, distance), right = offsetContour(object.points, object.closed, -distance);
  const distanceTo = (points: readonly Point[]) => Math.min(...points.map((point) => Math.hypot(point.x - side.x, point.y - side.y)));
  const points = distanceTo(left) <= distanceTo(right) ? left : right;
  validateEntity({ id: 'offset', category: object.category, layer: object.layer, closed: object.closed, points });
  const copied = copiedGeometry(base, [handle], Transform2D.translation(0, 0)), created = copied.created.at(-1)!;
  return geometryOnly(base, { ...copied, created: [...copied.created.slice(0, -1), { ...created, points }] });
}

/** Moves objects, square to the line, until their centre, or the face nearest it, lies on it. */
export function prepareAlign(base: ProjectSettings, handles: readonly string[], line: ReferenceLine, target: 'center' | 'face'): EditorTransaction {
  const direction = unit(minus(line.b, line.a)), normal = { x: -direction.y, y: direction.x }, signed = (point: Point) => dot(minus(point, line.a), normal);
  let planEdits = base.planEdits, settings = base;
  for (const handle of handles) {
    const object = planObjects(settings).find((item) => item.handle === handle && !item.excluded);
    if (!object) throw new Error('Elemento no disponible.');
    const distances = object.points.map(signed), nearest = distances.reduce((best, value) => Math.abs(value) < Math.abs(best) ? value : best);
    const offset = target === 'center' ? signed(objectCenter(object)) : nearest;
    if (Math.abs(offset) < EPSILON) continue;
    planEdits = transformedGeometry(settings, [handle], Transform2D.translation(-normal.x * offset, -normal.y * offset));
    settings = { ...settings, planEdits };
  }
  if (planEdits === base.planEdits) throw new Error('Ya está alineado.');
  return geometryOnly(base, planEdits);
}

export type ArraySpec =
  | { kind: 'linear'; count: number; dx: number; dy: number }
  | { kind: 'rectangular'; countX: number; countY: number; dx: number; dy: number }
  | { kind: 'polar'; count: number; angle: number; center: Point };

/** Copies of the selection, one transaction: the originals stay, each copy keeps the properties of its source. */
export function prepareArray(base: ProjectSettings, refs: readonly EntityRef[], spec: ArraySpec): EditorTransaction {
  const counts = spec.kind === 'rectangular' ? [spec.countX, spec.countY] : [spec.count];
  if (counts.some((count) => !Number.isInteger(count) || count < 1)) throw new Error('La cantidad de elementos debe ser un entero positivo.');
  const transforms: Transform2D[] = [];
  if (spec.kind === 'linear') for (let i = 1; i < spec.count; i++) transforms.push(Transform2D.translation(i * spec.dx, i * spec.dy));
  if (spec.kind === 'rectangular') for (let i = 0; i < spec.countX; i++) for (let j = 0; j < spec.countY; j++) if (i || j) transforms.push(Transform2D.translation(i * spec.dx, j * spec.dy));
  if (spec.kind === 'polar') for (let i = 1; i < spec.count; i++) transforms.push(Transform2D.rotation(i * spec.angle * Math.PI / 180 / spec.count, spec.center));
  if (!transforms.length) throw new Error('La matriz no genera ninguna copia.');
  if (spec.kind !== 'polar' && spec.dx === 0 && spec.dy === 0) throw new Error('Indica una separación.');
  let next = base; const sections = new Set<InputSection>();
  for (const transform of transforms) { const transaction = prepareGeometryCopy(next, refs, transform); next = transaction.next; transaction.sections.forEach((section) => sections.add(section)); }
  return { base, next, sections: [...sections] };
}

/** Which objects a selection may reach: by category, by the kind of their material. Empty lists let everything through. */
export interface SelectionFilter { categories?: readonly string[]; materials?: readonly string[]; levels?: readonly string[] }

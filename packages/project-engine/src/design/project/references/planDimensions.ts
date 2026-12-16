import { Transform2D, type Point } from '@app-alba/editor-core';
import { transformedGeometry } from '../editor/GeometryAdapter.js';
import type { EditorTransaction } from '../editor/ProjectEditor.js';
import { planObjects } from '../geometry.js';
import type { ProjectSettings } from '../ProjectDocument.js';
import { footOnGrid, objectCenter, gridIntersection, gridNormal, gridsOf, signedDistance, type StructuralGrid } from './structuralGrids.js';

/** What a dimension measures from: always a reference to the model, a fixed point only where none was reached. */
export type DimensionRef =
  | { kind: 'point'; x: number; y: number }
  | { kind: 'vertex'; handle: string; index: number }
  | { kind: 'center'; handle: string }
  | { kind: 'grid'; id: string }
  | { kind: 'grid-end'; id: string; end: 'start' | 'end' }
  | { kind: 'grid-cross'; a: string; b: string };

export type DimensionKind = 'horizontal' | 'vertical' | 'aligned' | 'angular';

export interface PlanDimension {
  id: string;
  kind: DimensionKind;
  a: DimensionRef;
  b: DimensionRef;
  /** The apex of an angular dimension. */
  vertex?: DimensionRef;
  /** Distance of the dimension line from the measured points. */
  offset: number;
}

const near = (a: Point, b: Point, tolerance: number) => Math.hypot(a.x - b.x, a.y - b.y) <= tolerance;

function resolve(settings: ProjectSettings, ref: DimensionRef): Point | undefined {
  const grids = new Map(gridsOf(settings).map((grid) => [grid.id, grid]));
  switch (ref.kind) {
    case 'point': return { x: ref.x, y: ref.y };
    case 'vertex': return planObjects(settings).find((item) => item.handle === ref.handle && !item.excluded)?.points[ref.index];
    case 'center': return planObjects(settings).find((item) => item.handle === ref.handle && !item.excluded)?.points && objectCenter(planObjects(settings).find((item) => item.handle === ref.handle && !item.excluded)!);
    case 'grid': { const grid = grids.get(ref.id); return grid && { x: (grid.start.x + grid.end.x) / 2, y: (grid.start.y + grid.end.y) / 2 }; }
    case 'grid-end': return grids.get(ref.id)?.[ref.end];
    case 'grid-cross': { const a = grids.get(ref.a), b = grids.get(ref.b); return a && b ? gridIntersection(a, b) : undefined; }
  }
}

export interface DimensionDrawing {
  value: number;
  unit: 'length' | 'angle';
  /** The measured points and where the dimension line runs between them. */
  from: Point; to: Point; lineFrom: Point; lineTo: Point; text: Point;
  /** The apex and radius of an angular dimension. */
  apex?: Point;
}

/** The dimension as it stands now; undefined when a reference it measures from no longer exists. */
export function dimensionDrawing(settings: ProjectSettings, dimension: PlanDimension): DimensionDrawing | undefined {
  let a = resolve(settings, dimension.a), b = resolve(settings, dimension.b);
  if (!a || !b) return undefined;
  if (dimension.kind === 'angular') {
    const apex = dimension.vertex && resolve(settings, dimension.vertex);
    if (!apex) return undefined;
    const first = Math.atan2(a.y - apex.y, a.x - apex.x), second = Math.atan2(b.y - apex.y, b.x - apex.x);
    let sweep = Math.abs(second - first); if (sweep > Math.PI) sweep = 2 * Math.PI - sweep;
    const bisector = Math.atan2(Math.sin(first) + Math.sin(second), Math.cos(first) + Math.cos(second)), radius = dimension.offset;
    const on = (angle: number) => ({ x: apex.x + radius * Math.cos(angle), y: apex.y + radius * Math.sin(angle) });
    return { value: sweep * 180 / Math.PI, unit: 'angle', from: a, to: b, lineFrom: on(first), lineTo: on(second), text: on(bisector), apex };
  }
  // Two axes are measured square to each other: the second point is the foot of the first on it.
  const grids = new Map(gridsOf(settings).map((grid) => [grid.id, grid]));
  if (dimension.a.kind === 'grid' && dimension.b.kind === 'grid') b = footOnGrid(grids.get(dimension.b.id)!, a);
  else if (dimension.b.kind === 'grid') b = footOnGrid(grids.get(dimension.b.id)!, a);
  else if (dimension.a.kind === 'grid') a = footOnGrid(grids.get(dimension.a.id)!, b);
  const offset = dimension.offset;
  if (dimension.kind === 'horizontal') {
    const y = Math.max(a.y, b.y) + offset, lineFrom = { x: a.x, y }, lineTo = { x: b.x, y };
    return { value: Math.abs(b.x - a.x), unit: 'length', from: a, to: b, lineFrom, lineTo, text: { x: (a.x + b.x) / 2, y } };
  }
  if (dimension.kind === 'vertical') {
    const x = Math.max(a.x, b.x) + offset, lineFrom = { x, y: a.y }, lineTo = { x, y: b.y };
    return { value: Math.abs(b.y - a.y), unit: 'length', from: a, to: b, lineFrom, lineTo, text: { x, y: (a.y + b.y) / 2 } };
  }
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  if (!(length > 1e-9)) return undefined;
  const normal = { x: -(b.y - a.y) / length, y: (b.x - a.x) / length };
  const lineFrom = { x: a.x + normal.x * offset, y: a.y + normal.y * offset }, lineTo = { x: b.x + normal.x * offset, y: b.y + normal.y * offset };
  return { value: length, unit: 'length', from: a, to: b, lineFrom, lineTo, text: { x: (lineFrom.x + lineTo.x) / 2, y: (lineFrom.y + lineTo.y) / 2 } };
}

/**
 * What of the model a picked point is: a corner or centre of an object, the end or crossing of axes, a point of an axis.
 * Only what nothing claims stays a fixed point.
 */
export function referenceAt(settings: ProjectSettings, point: Point, tolerance: number): DimensionRef {
  const grids = gridsOf(settings).filter((grid) => !grid.hidden);
  for (let i = 0; i < grids.length; i++) for (let j = i + 1; j < grids.length; j++) {
    const cross = gridIntersection(grids[i]!, grids[j]!);
    if (cross && near(cross, point, tolerance)) return { kind: 'grid-cross', a: grids[i]!.id, b: grids[j]!.id };
  }
  for (const object of planObjects(settings).filter((item) => !item.excluded)) {
    const index = object.points.findIndex((vertex) => near(vertex, point, tolerance));
    if (index >= 0) return { kind: 'vertex', handle: object.handle, index };
    if (near(objectCenter(object), point, tolerance)) return { kind: 'center', handle: object.handle };
  }
  for (const grid of grids) {
    if (near(grid.start, point, tolerance)) return { kind: 'grid-end', id: grid.id, end: 'start' };
    if (near(grid.end, point, tolerance)) return { kind: 'grid-end', id: grid.id, end: 'end' };
    if (Math.abs(signedDistance(grid, point)) <= tolerance) return { kind: 'grid', id: grid.id };
  }
  return { kind: 'point', x: point.x, y: point.y };
}

export function prepareDimensionAdd(base: ProjectSettings, dimension: Omit<PlanDimension, 'id'>, id: string = crypto.randomUUID()): EditorTransaction {
  const created: PlanDimension = { ...dimension, id };
  if (!dimensionDrawing(base, created)) throw new Error('La cota no tiene puntos válidos que medir.');
  return { base, next: { ...base, dimensions: [...(base.dimensions ?? []), created] }, sections: ['references'] };
}

export function prepareDimensionRemove(base: ProjectSettings, id: string): EditorTransaction {
  const remaining = (base.dimensions ?? []).filter((item) => item.id !== id), { dimensions: _previous, ...rest } = base;
  return { base, next: (remaining.length ? { ...rest, dimensions: remaining } : rest) as ProjectSettings, sections: ['references'] };
}

/** What a selected object shows around it. Changing a value moves the object; it is the distance, not a label. */
export interface TemporaryDimension {
  id: string;
  from: Point;
  to: Point;
  value: number;
  target: string;
  /** Unit vector from the object to what it is measured to: the object moves along it. */
  toward: Point;
}

const box = (points: readonly Point[]) => ({ x0: Math.min(...points.map((p) => p.x)), x1: Math.max(...points.map((p) => p.x)), y0: Math.min(...points.map((p) => p.y)), y1: Math.max(...points.map((p) => p.y)) });

/** Horizontal distances only: to the nearest neighbour and axis on the left and on the right. */
export function temporaryDimensions(settings: ProjectSettings, handle: string): TemporaryDimension[] {
  const objects = planObjects(settings).filter((item) => !item.excluded && item.category !== 'slab');
  const object = objects.find((item) => item.handle === handle);
  if (!object) return [];
  const own = box(object.points), result: TemporaryDimension[] = [], center = objectCenter(object);
  // The nearest neighbour on each side, face to face, among those that stand across from this one.
  const midY = (own.y0 + own.y1) / 2;
  const sides = [
    { id: 'x+', toward: { x: 1, y: 0 }, start: { x: own.x1, y: midY }, gap: (b: ReturnType<typeof box>) => b.x0 - own.x1, end: (gap: number) => ({ x: own.x1 + gap, y: midY }) },
    { id: 'x-', toward: { x: -1, y: 0 }, start: { x: own.x0, y: midY }, gap: (b: ReturnType<typeof box>) => own.x0 - b.x1, end: (gap: number) => ({ x: own.x0 - gap, y: midY }) },
  ];
  for (const side of sides) {
    let best: { gap: number; name: string } | undefined;
    for (const other of objects) {
      if (other.handle === handle) continue;
      const b = box(other.points);
      if (!(b.y1 > own.y0 && b.y0 < own.y1)) continue;
      const gap = side.gap(b);
      if (gap > 1e-6 && (!best || gap < best.gap)) best = { gap, name: other.name };
    }
    if (best) result.push({ id: `object:${side.id}`, from: side.start, to: side.end(best.gap), value: best.gap, target: best.name, toward: side.toward });
  }
  // The nearest axis of each family on each side, from the object's centre, square to the axis.
  const nearest = new Map<string, { grid: StructuralGrid; distance: number }>();
  for (const grid of gridsOf(settings).filter((item) => !item.hidden)) {
    const distance = signedDistance(grid, center), normal = gridNormal(grid);
    if (Math.abs(distance) < 1e-6) continue;
    // The family is the direction the object would have to go, whichever way the axis was drawn.
    const way = { x: -normal.x * Math.sign(distance), y: -normal.y * Math.sign(distance) };
    if (Math.abs(way.y) > Math.abs(way.x)) continue;
    const key = `${way.x.toFixed(4)}:${way.y.toFixed(4)}`, kept = nearest.get(key);
    if (!kept || Math.abs(distance) < kept.distance) nearest.set(key, { grid, distance: Math.abs(distance) });
  }
  for (const { grid, distance } of nearest.values()) {
    const to = footOnGrid(grid, center), toward = { x: (to.x - center.x) / distance, y: (to.y - center.y) / distance };
    result.push({ id: `grid:${grid.id}`, from: center, to, value: distance, target: `Eje ${grid.label}`, toward });
  }
  return result;
}

/** Typing a value moves the object along the dimension until it measures that: a real edit, undoable like any other. */
export function prepareTemporaryDimensionEdit(base: ProjectSettings, handle: string, dimension: TemporaryDimension, value: number): EditorTransaction {
  if (!Number.isFinite(value) || value < 0) throw new Error('La distancia debe ser un número no negativo.');
  const move = dimension.value - value;
  return { base, next: { ...base, planEdits: transformedGeometry(base, [handle], Transform2D.translation(dimension.toward.x * move, dimension.toward.y * move)) }, sections: ['geometry'] };
}

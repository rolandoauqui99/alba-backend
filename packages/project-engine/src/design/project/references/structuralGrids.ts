import { Transform2D, type GeometryEntity, type Point } from '@app-alba/editor-core';
import { transformedGeometry } from '../editor/GeometryAdapter.js';
import type { EditorTransaction } from '../editor/ProjectEditor.js';
import { contourCentroid } from '../contourCentroid.js';
import { planObjects } from '../geometry.js';
import type { InputSection, ProjectSettings } from '../ProjectDocument.js';

/** A structural axis of the building: a reference of its own, not a line of the drawing. Model coordinates. */
export interface StructuralGrid {
  id: string;
  label: string;
  start: Point;
  end: Point;
  hidden?: boolean;
  locked?: boolean;
}

/**
 * An explicit relation: this object keeps its distance to this axis. Only these move with an axis; an object that
 * merely lies near one does not.
 */
export interface GridConstraint {
  handle: string;
  gridId: string;
  /** Signed distance from the axis to the object's centre, along the axis's normal. */
  offset: number;
}

const EPSILON = 1e-6;


/** Where an object stands: the centroid of its contour. */
export const objectCenter = (object: { points: readonly Point[]; closed: boolean }): Point => contourCentroid(object.points, object.closed) ?? object.points[0]!;

export const gridsOf = (settings: ProjectSettings): readonly StructuralGrid[] => settings.grids ?? [];

export function gridAxis(grid: Pick<StructuralGrid, 'start' | 'end'>): Point {
  const dx = grid.end.x - grid.start.x, dy = grid.end.y - grid.start.y, length = Math.hypot(dx, dy);
  if (!(length > EPSILON)) throw new Error('El eje necesita dos puntos distintos.');
  return { x: dx / length, y: dy / length };
}
/** The side of the axis positive distances lie on: the axis turned 90° counterclockwise. */
export function gridNormal(grid: Pick<StructuralGrid, 'start' | 'end'>): Point { const axis = gridAxis(grid); return { x: -axis.y, y: axis.x }; }
export function signedDistance(grid: Pick<StructuralGrid, 'start' | 'end'>, point: Point): number {
  const normal = gridNormal(grid);
  return (point.x - grid.start.x) * normal.x + (point.y - grid.start.y) * normal.y;
}
export function footOnGrid(grid: Pick<StructuralGrid, 'start' | 'end'>, point: Point): Point {
  const normal = gridNormal(grid), distance = signedDistance(grid, point);
  return { x: point.x - distance * normal.x, y: point.y - distance * normal.y };
}
/** Where two axes cross, on their infinite lines; undefined when parallel. */
export function gridIntersection(a: Pick<StructuralGrid, 'start' | 'end'>, b: Pick<StructuralGrid, 'start' | 'end'>): Point | undefined {
  const u = gridAxis(a), v = gridAxis(b), cross = u.x * v.y - u.y * v.x;
  if (Math.abs(cross) < EPSILON) return undefined;
  const t = ((b.start.x - a.start.x) * v.y - (b.start.y - a.start.y) * v.x) / cross;
  return { x: a.start.x + t * u.x, y: a.start.y + t * u.y };
}

export const gridEntityId = (id: string): string => `grid:${id}`;

/** Axes as geometry to snap to: endpoints, midpoints, perpendiculars and the crossings with everything else. */
export function gridEntities(settings: ProjectSettings): GeometryEntity[] {
  return gridsOf(settings).filter((grid) => !grid.hidden).map((grid) => ({ id: gridEntityId(grid.id), category: 'grid', layer: 'EJES', points: [grid.start, grid.end], closed: false }));
}

/** Lines along Y are numbered, lines along X lettered, each continuing its own series. */
export function nextGridLabel(grids: readonly StructuralGrid[], grid: Pick<StructuralGrid, 'start' | 'end'>): string {
  const axis = gridAxis(grid), used = new Set(grids.map((item) => item.label.toUpperCase()));
  if (Math.abs(axis.y) >= Math.abs(axis.x)) { let n = 1; while (used.has(String(n))) n++; return String(n); }
  for (let n = 0; ; n++) {
    const label = n < 26 ? String.fromCharCode(65 + n) : String.fromCharCode(65 + Math.floor(n / 26) - 1) + String.fromCharCode(65 + n % 26);
    if (!used.has(label)) return label;
  }
}

function assertLabel(grids: readonly StructuralGrid[], label: string, id?: string): void {
  if (!/^[\p{L}\p{N}'.-]{1,8}$/u.test(label.trim())) throw new Error('El identificador del eje debe ser alfanumérico (hasta 8 caracteres).');
  if (grids.some((grid) => grid.id !== id && grid.label.toUpperCase() === label.trim().toUpperCase())) throw new Error(`Ya existe el eje ${label.trim()}.`);
}

const transaction = (base: ProjectSettings, next: ProjectSettings, sections: readonly InputSection[]): EditorTransaction => ({ base, next, sections });
const withGrids = (settings: ProjectSettings, grids: readonly StructuralGrid[]): ProjectSettings => {
  const { grids: _previous, ...rest } = settings;
  return grids.length ? { ...rest, grids } : rest;
};

export function prepareGridAdd(base: ProjectSettings, grid: Omit<StructuralGrid, 'id' | 'label'> & { label?: string }, id: string = crypto.randomUUID()): EditorTransaction {
  gridAxis(grid);
  const grids = gridsOf(base), label = grid.label?.trim() || nextGridLabel(grids, grid);
  assertLabel(grids, label);
  return transaction(base, withGrids(base, [...grids, { ...grid, id, label }]), ['references']);
}

/**
 * A rectilinear system at once: axes along Y at the X positions, axes along X at the Y positions, reaching past the
 * last by `overrun`; or past the extent given, as that of the building they belong to.
 */
export function prepareGridSystem(base: ProjectSettings, xs: readonly { label?: string; at: number }[], ys: readonly { label?: string; at: number }[], overrun = 1, extent?: { min: Point; max: Point }): EditorTransaction {
  if (xs.length + ys.length === 0) throw new Error('Indica al menos una posición de eje.');
  const positions = [...xs.map((item) => item.at), ...ys.map((item) => item.at)];
  if (positions.some((at) => !Number.isFinite(at))) throw new Error('Las posiciones de los ejes deben ser números.');
  const span = (items: readonly { at: number }[], from?: number, to?: number) => from !== undefined && to !== undefined ? [from - overrun, to + overrun] as const
    : items.length ? [Math.min(...items.map((item) => item.at)) - overrun, Math.max(...items.map((item) => item.at)) + overrun] as const : [-overrun, overrun] as const;
  const [x0, x1] = span(xs, extent?.min.x, extent?.max.x), [y0, y1] = span(ys, extent?.min.y, extent?.max.y);
  let next = base;
  for (const item of xs) next = prepareGridAdd(next, { ...(item.label ? { label: item.label } : {}), start: { x: item.at, y: y0 }, end: { x: item.at, y: y1 } }).next;
  for (const item of ys) next = prepareGridAdd(next, { ...(item.label ? { label: item.label } : {}), start: { x: x0, y: item.at }, end: { x: x1, y: item.at } }).next;
  return transaction(base, next, ['references']);
}

/** The objects tied to an axis follow its displacement along its normal, and no other object moves. */
function followGrid(settings: ProjectSettings, before: StructuralGrid, after: StructuralGrid): ProjectSettings {
  const tied = (settings.gridConstraints ?? []).filter((constraint) => constraint.gridId === before.id);
  let next = settings;
  for (const constraint of tied) {
    const object = planObjects(next).find((item) => item.handle === constraint.handle && !item.excluded);
    if (!object) continue;
    const normal = gridNormal(after), footAfter = footOnGrid(after, objectCenter(object));
    const target = { x: footAfter.x + normal.x * constraint.offset, y: footAfter.y + normal.y * constraint.offset };
    const dx = target.x - objectCenter(object).x, dy = target.y - objectCenter(object).y;
    if (Math.hypot(dx, dy) > EPSILON) next = { ...next, planEdits: transformedGeometry(next, [object.handle], Transform2D.translation(dx, dy)) };
  }
  return next;
}

export function prepareGridUpdate(base: ProjectSettings, id: string, patch: Partial<Omit<StructuralGrid, 'id'>>): EditorTransaction {
  const grids = gridsOf(base), current = grids.find((grid) => grid.id === id);
  if (!current) throw new Error('El eje ya no existe.');
  const moves = patch.start !== undefined || patch.end !== undefined;
  if (current.locked && moves) throw new Error(`El eje ${current.label} está bloqueado.`);
  const updated: StructuralGrid = { ...current, ...patch };
  gridAxis(updated);
  if (patch.label !== undefined) { assertLabel(grids, patch.label, id); updated.label = patch.label.trim(); }
  const replaced = withGrids(base, grids.map((grid) => grid.id === id ? updated : grid));
  const next = moves ? followGrid(replaced, current, updated) : replaced;
  return transaction(base, next, next.planEdits !== base.planEdits ? ['references', 'geometry'] : ['references']);
}

/** The same axis carried along its normal. */
export function offsetGrid(grid: StructuralGrid, distance: number): StructuralGrid {
  const normal = gridNormal(grid), shift = (point: Point) => ({ x: point.x + normal.x * distance, y: point.y + normal.y * distance });
  return { ...grid, start: shift(grid.start), end: shift(grid.end) };
}

/** Moves the axis along its normal, the way it is dragged or a distance typed. */
export function prepareGridOffset(base: ProjectSettings, id: string, distance: number): EditorTransaction {
  const grid = gridsOf(base).find((item) => item.id === id);
  if (!grid) throw new Error('El eje ya no existe.');
  const moved = offsetGrid(grid, distance);
  return prepareGridUpdate(base, id, { start: moved.start, end: moved.end });
}

/** Moves the axis as it stands; only what is tied to it follows, and nothing if any of that is on a locked layer. */
export function prepareGridTranslation(base: ProjectSettings, id: string, delta: Point, lockedLayers: readonly string[] = []): EditorTransaction {
  const grid = gridsOf(base).find((item) => item.id === id);
  if (!grid) throw new Error('El eje ya no existe.');
  const tied = new Set((base.gridConstraints ?? []).filter((constraint) => constraint.gridId === id).map((constraint) => constraint.handle));
  const blocked = planObjects(base).find((object) => tied.has(object.handle) && !object.excluded && lockedLayers.includes(object.layer));
  if (blocked) throw new Error(`${blocked.name} está vinculado al eje ${grid.label} y su capa está bloqueada.`);
  const shift = (point: Point) => ({ x: point.x + delta.x, y: point.y + delta.y });
  return prepareGridUpdate(base, id, { start: shift(grid.start), end: shift(grid.end) });
}

export type GridEnd = 'start' | 'end';

/**
 * The axis with one end taken to where a point falls along it: the line stays where it is, only its reach changes.
 * Undefined past the other end, which would turn the axis over and the side its relations are measured from.
 */
export function stretchedGrid(grid: StructuralGrid, end: GridEnd, point: Point): StructuralGrid | undefined {
  const fixed = end === 'end' ? grid.start : grid.end, axis = gridAxis(grid), way = end === 'end' ? 1 : -1;
  const reach = ((point.x - fixed.x) * axis.x + (point.y - fixed.y) * axis.y) * way;
  return reach > EPSILON ? { ...grid, [end]: { x: fixed.x + axis.x * way * reach, y: fixed.y + axis.y * way * reach } } : undefined;
}

export function prepareGridStretch(base: ProjectSettings, id: string, end: GridEnd, point: Point): EditorTransaction {
  const grid = gridsOf(base).find((item) => item.id === id);
  if (!grid) throw new Error('El eje ya no existe.');
  const stretched = stretchedGrid(grid, end, point);
  if (!stretched) throw new Error('El extremo del eje no puede pasar al otro lado.');
  return prepareGridUpdate(base, id, { [end]: stretched[end] });
}

/** The axis goes, and with it its relations and the dimensions that measured from it. */
export function prepareGridRemove(base: ProjectSettings, id: string): EditorTransaction {
  const grids = gridsOf(base), grid = grids.find((item) => item.id === id);
  if (!grid) throw new Error('El eje ya no existe.');
  if (grid.locked) throw new Error(`El eje ${grid.label} está bloqueado.`);
  const constraints = (base.gridConstraints ?? []).filter((item) => item.gridId !== id);
  const refersTo = (ref: import('./planDimensions.js').DimensionRef) => (ref.kind === 'grid' || ref.kind === 'grid-end') ? ref.id === id : ref.kind === 'grid-cross' ? ref.a === id || ref.b === id : false;
  const dimensions = (base.dimensions ?? []).filter((item) => ![item.a, item.b, ...(item.vertex ? [item.vertex] : [])].some(refersTo));
  const { gridConstraints: _constraints, dimensions: _dimensions, ...rest } = withGrids(base, grids.filter((item) => item.id !== id));
  return transaction(base, { ...rest, ...(constraints.length ? { gridConstraints: constraints } : {}), ...(dimensions.length ? { dimensions } : {}) } as ProjectSettings, ['references']);
}

/** Ties an object to an axis at the distance it stands now; it replaces a previous relation with the same axis. */
export function prepareGridConstraint(base: ProjectSettings, handle: string, gridId: string): EditorTransaction {
  const grid = gridsOf(base).find((item) => item.id === gridId), object = planObjects(base).find((item) => item.handle === handle && !item.excluded);
  if (!grid || !object) throw new Error('El objeto o el eje ya no existen.');
  const others = (base.gridConstraints ?? []).filter((item) => !(item.handle === handle && item.gridId === gridId));
  return transaction(base, { ...base, gridConstraints: [...others, { handle, gridId, offset: signedDistance(grid, objectCenter(object)) }] }, ['references']);
}

export function prepareGridRelease(base: ProjectSettings, handle: string, gridId: string): EditorTransaction {
  const remaining = (base.gridConstraints ?? []).filter((item) => !(item.handle === handle && item.gridId === gridId));
  const { gridConstraints: _previous, ...rest } = base;
  return transaction(base, (remaining.length ? { ...rest, gridConstraints: remaining } : rest) as ProjectSettings, ['references']);
}

/** Relations no longer true: the object or axis is gone, or the object was moved off its distance. Said, never repaired silently. */
export function gridConstraintProblems(settings: ProjectSettings): { handle: string; gridId: string; message: string }[] {
  const grids = new Map(gridsOf(settings).map((grid) => [grid.id, grid])), objects = new Map(planObjects(settings).filter((item) => !item.excluded).map((item) => [item.handle, item]));
  return (settings.gridConstraints ?? []).flatMap((constraint) => {
    const grid = grids.get(constraint.gridId), object = objects.get(constraint.handle);
    if (!grid) return [{ ...constraint, message: `Relación con un eje que ya no existe (objeto ${object?.name ?? constraint.handle}).` }];
    if (!object) return [{ ...constraint, message: `El objeto vinculado al eje ${grid.label} ya no existe.` }];
    return Math.abs(signedDistance(grid, objectCenter(object)) - constraint.offset) > 1e-4
      ? [{ ...constraint, message: `${object.name} dejó de estar a su distancia del eje ${grid.label}.` }] : [];
  });
}

import type { ObjectEdit, RectangleMeasure } from '@app-alba/analysis-core/geometry/ProjectGeometry';

/** What stays in place while an object changes: its middle or one of its two ends or faces. */
export type FixedSide = 'center' | 'start' | 'end';

/** Whether a pair of dimensions suits the type of object; see ObjectBehavior. */
export type Fits = (length: number, thickness: number) => boolean;
const positive: Fits = (length, thickness) => length > 0 && thickness > 0;

/** Going back to the imported tag leaves no name to remember. */
export function renamedObject(edit: ObjectEdit, name: string): ObjectEdit {
  const { name: _previous, ...rest } = edit;
  return name.trim() === edit.key.trim() ? rest : { ...rest, name: name.trim() };
}

/** All values in metres, in drawing coordinates. */
export function movedObject(edit: ObjectEdit, dx: number, dy: number): ObjectEdit {
  return { ...edit, moveX: (edit.moveX ?? 0) + dx, moveY: (edit.moveY ?? 0) + dy };
}

const shift = (fixed: FixedSide, before: number, after: number) => fixed === 'start' ? (after - before) / 2 : fixed === 'end' ? (before - after) / 2 : 0;

/** A dimension changed about one side, expressed as the dimension plus its shift. */
export function anchoredEdit(edit: ObjectEdit, measure: RectangleMeasure | undefined, lengthSide: FixedSide = 'center', thicknessSide: FixedSide = 'center'): ObjectEdit {
  if (!measure) return edit;
  const along = edit.length === undefined ? 0 : shift(lengthSide, measure.length, edit.length);
  const across = edit.thickness === undefined ? 0 : shift(thicknessSide, measure.thickness, edit.thickness);
  return along || across ? movedObject(edit, measure.axis.x * along + measure.normal.x * across, measure.axis.y * along + measure.normal.y * across) : edit;
}

export function resizedLength(edit: ObjectEdit, measure: RectangleMeasure, length: number, fixed: FixedSide, fits: Fits = positive): ObjectEdit {
  if (!fits(length, measure.thickness)) return edit;
  const along = shift(fixed, measure.length, length);
  return { ...movedObject(edit, measure.axis.x * along, measure.axis.y * along), length };
}

export function resizedThickness(edit: ObjectEdit, measure: RectangleMeasure, thickness: number, fixed: FixedSide, fits: Fits = positive): ObjectEdit {
  if (!fits(measure.length, thickness)) return edit;
  const across = shift(fixed, measure.thickness, thickness);
  return { ...movedObject(edit, measure.normal.x * across, measure.normal.y * across), thickness };
}

/** Ends of the axis and middles of its faces. */
export function objectGrips({ center, axis, normal, length, thickness }: RectangleMeasure) {
  const at = (along: number, across: number) => ({ x: center.x + axis.x * along + normal.x * across, y: center.y + axis.y * along + normal.y * across });
  return {
    start: at(-length / 2, 0),
    end: at(length / 2, 0),
    lower: at(0, -thickness / 2),
    upper: at(0, thickness / 2),
  };
}

const GRID = 0.01;

/** The nearest candidate within reach, or else the value on a 1 cm grid. */
export function snapped(value: number, candidates: readonly number[], reach: number): number {
  let best: number | undefined;
  for (const candidate of candidates) {
    if (Math.abs(candidate - value) <= reach && (best === undefined || Math.abs(candidate - value) < Math.abs(best - value))) best = candidate;
  }
  return best ?? Math.round(value / GRID) * GRID;
}

/** Displacement that brings one of the given coordinates onto a candidate; on the grid otherwise. */
export function snappedShift(delta: number, coordinates: readonly number[], candidates: readonly number[], reach: number): number {
  let best: number | undefined;
  for (const coordinate of coordinates) {
    for (const candidate of candidates) {
      const needed = candidate - coordinate;
      if (Math.abs(needed - delta) <= reach && (best === undefined || Math.abs(needed - delta) < Math.abs(best - delta))) best = needed;
    }
  }
  return best ?? Math.round(delta / GRID) * GRID;
}

import { Transform2D, type Point } from '@app-alba/editor-core';
import { planObjects } from '../geometry.js';
import { behaviorOf, FRAME_CATEGORIES } from '../planDefinitions.js';
import type { ProjectSettings } from '../ProjectDocument.js';
import { changeGeometry, transformedGeometry } from './GeometryAdapter.js';
import type { EditorTransaction } from './ProjectEditor.js';

/**
 * What a handle dragged in the 3D view does to the plan: the same edits as anywhere else. Across the plan the object
 * moves; upwards only a frame member placed by levels can go, by its offsets.
 */
export function prepare3DMove(base: ProjectSettings, handle: string, delta: { x: number; y: number; z: number }): EditorTransaction {
  const object = planObjects(base).find((item) => item.handle === handle && !item.excluded);
  if (!object) throw new Error('El elemento ya no existe.');
  if (object.category === 'slab') throw new Error('Las losas se editan desde su contorno, en planta.');
  let next = base;
  if (Math.hypot(delta.x, delta.y) > 1e-9) next = { ...next, planEdits: transformedGeometry(next, [handle], Transform2D.translation(delta.x, delta.y)) };
  if (Math.abs(delta.z) > 1e-9) {
    const range = base.objectLevels?.[handle];
    if (!FRAME_CATEGORIES.includes(object.category)) throw new Error(`${object.name}: su elevación la fijan los niveles.`);
    if (!range) throw new Error(`${object.name}: asígnale niveles para poder cambiar su elevación.`);
    next = { ...next, objectLevels: { ...base.objectLevels, [handle]: { ...range, baseOffset: (range.baseOffset ?? 0) + delta.z, topOffset: (range.topOffset ?? 0) + delta.z } } };
  }
  if (next === base) throw new Error('El elemento no se movió.');
  return { base, next, sections: ['geometry'] };
}

/** The corners of a rectangular member at one of its ends. */
function memberEnd(points: readonly Point[], end: 'start' | 'end') {
  const first = Math.hypot(points[1]!.x - points[0]!.x, points[1]!.y - points[0]!.y), second = Math.hypot(points[2]!.x - points[1]!.x, points[2]!.y - points[1]!.y);
  const edge = first >= second ? [points[0]!, points[1]!] as const : [points[1]!, points[2]!] as const, length = Math.max(first, second);
  const axis = { x: (edge[1].x - edge[0].x) / length, y: (edge[1].y - edge[0].y) / length };
  const center = { x: points.reduce((sum, p) => sum + p.x, 0) / 4, y: points.reduce((sum, p) => sum + p.y, 0) / 4 }, sign = end === 'end' ? 1 : -1;
  return { axis, sign, length, thickness: Math.min(first, second), at: (point: Point) => Math.sign((point.x - center.x) * axis.x + (point.y - center.y) * axis.y) === sign, point: { x: center.x + axis.x * sign * length / 2, y: center.y + axis.y * sign * length / 2 } };
}
export const memberEndPoint = (points: readonly Point[], end: 'start' | 'end'): Point => memberEnd(points, end).point;

/** Dragging one end of a member stretches or shortens it along its axis; the other end stays. */
export function prepareEndMove(base: ProjectSettings, handle: string, end: 'start' | 'end', delta: Point): EditorTransaction {
  const object = planObjects(base).find((item) => item.handle === handle && !item.excluded);
  if (!object || object.points.length !== 4) throw new Error('Solo se estiran elementos rectangulares.');
  const shape = memberEnd(object.points, end), along = delta.x * shape.axis.x + delta.y * shape.axis.y, length = shape.length + along * shape.sign;
  if (!(length > 1e-6) || !(behaviorOf(object.category)?.fits(length, shape.thickness) ?? true)) throw new Error(`${object.name}: esa longitud no es válida.`);
  return { base, next: { ...base, planEdits: changeGeometry(base, [handle], (entity) => ({ ...entity, points: entity.points.map((point) => shape.at(point) ? { x: point.x + shape.axis.x * along, y: point.y + shape.axis.y * along } : point) })) }, sections: ['geometry'] };
}

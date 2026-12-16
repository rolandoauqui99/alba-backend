import { measured, type PlanObject } from './geometry.js';

/** Contact accepted between walls, columns and what they meet, in metres. */
export const CONTACT = 0.02;

/** The rectangle of the plan an object fills. */
export interface Box { x0: number; x1: number; y0: number; y1: number }
export const boxOf = (object: Pick<PlanObject, 'points'>): Box => {
  const xs = object.points.map((point) => point.x), ys = object.points.map((point) => point.y);
  return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
};
export const touches = (a: Box, b: Box) => a.x0 <= b.x1 + CONTACT && b.x0 <= a.x1 + CONTACT && a.y0 <= b.y1 + CONTACT && b.y0 <= a.y1 + CONTACT;
/** Whether two walls run square to each other. */
export const perpendicular = (a: PlanObject, b: PlanObject) => Math.abs(measured(a)!.axis.x * measured(b)!.axis.x + measured(a)!.axis.y * measured(b)!.axis.y) < .5;

/**
 * How the walls of a plan meet: directly or through a column they share; and how many walls each meets across it,
 * what E.070 24.6 halves a transverse wall's share by.
 */
export function wallJunctions(walls: readonly PlanObject[], columns: readonly PlanObject[]) {
  const meets = (a: PlanObject, b: PlanObject) => touches(boxOf(a), boxOf(b)) || columns.some((column) => touches(boxOf(column), boxOf(a)) && touches(boxOf(column), boxOf(b)));
  const concurring = new Map(walls.map((other) => [other.handle, walls.filter((wall) => wall.handle !== other.handle && perpendicular(wall, other) && meets(wall, other)).length]));
  /**
   * E.070 24.6: what of a transverse wall works with the wall it meets, 25 % of its length or 6 times its thickness,
   * whichever is greater, and no more than half of it when it meets two walls.
   */
  const tributary = (other: PlanObject, length: number, thickness: number) =>
    Math.min(Math.max(0.25 * length, 6 * thickness), ((concurring.get(other.handle) ?? 0) >= 2 ? 0.5 : 1) * length);
  return { meets, concurring, tributary };
}

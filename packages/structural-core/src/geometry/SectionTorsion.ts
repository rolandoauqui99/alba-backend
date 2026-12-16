import { PolygonTorsionSolver } from '@app-alba/analysis-core';
import type { Point2 } from '../domain/types.js';

const solver = new PolygonTorsionSolver();
const solved = new Map<string, number>();

/**
 * What identifies an outline for J, which does not depend on where it stands: its vertices from its lowest corner, to
 * the nanometre, so that the rounding polygon unions leave does not make one section into many.
 */
const keyOf = (contour: readonly Point2[]): string => {
  const x0 = Math.min(...contour.map((p) => p.x)), y0 = Math.min(...contour.map((p) => p.y));
  return contour.map((p) => `${(p.x - x0).toFixed(9)},${(p.y - y0).toFixed(9)}`).join(';');
};

/** Saint-Venant constant J of an outline, solved once: storeys repeat their sections and every analysis asks again. */
export function sectionTorsionConstant(contour: readonly Point2[], owner: string): number {
  const key = keyOf(contour);
  let constant = solved.get(key);
  if (constant === undefined) {
    try { constant = solver.calculate(contour).value; }
    catch (error) { throw new Error(`${owner}: ${(error as Error).message}`, { cause: error }); }
    solved.set(key, constant);
  }
  return constant;
}

/** Of these outlines, one of each that J is not known for yet: what may be solved elsewhere beforehand. */
export function unsolvedTorsionContours(contours: readonly (readonly Point2[])[]): (readonly Point2[])[] {
  const pending = new Map<string, readonly Point2[]>();
  for (const contour of contours) { const key = keyOf(contour); if (!solved.has(key) && !pending.has(key)) pending.set(key, contour); }
  return [...pending.values()];
}

/** J solved elsewhere, kept as if solved here; an outline without a value is left to be solved, and to fail, here. */
export function rememberTorsionConstants(contours: readonly (readonly Point2[])[], values: readonly (number | undefined)[]): void {
  contours.forEach((contour, n) => { const value = values[n]; if (value !== undefined && Number.isFinite(value) && value > 0) solved.set(keyOf(contour), value); });
}

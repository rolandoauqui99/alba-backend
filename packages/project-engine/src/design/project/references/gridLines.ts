import type { StructuralGrid } from './structuralGrids.js';

const EPSILON = 1e-6;

/**
 * The axes a cartesian grid can hold, as ETABS and SAP2000 draw it: those parallel to y by the x they stand at, those
 * parallel to x by their y. Hidden and slanted axes are left out; axes that nearly coincide are joined where the grid is made.
 */
export function orthogonalGridLines(grids: readonly StructuralGrid[]): { x: { at: number; label: string }[]; y: { at: number; label: string }[] } {
  const x: { at: number; label: string }[] = [], y: { at: number; label: string }[] = [];
  for (const grid of grids.filter((item) => !item.hidden)) {
    if (Math.abs(grid.end.x - grid.start.x) <= EPSILON) x.push({ at: grid.start.x, label: grid.label });
    else if (Math.abs(grid.end.y - grid.start.y) <= EPSILON) y.push({ at: grid.start.y, label: grid.label });
  }
  return { x, y };
}

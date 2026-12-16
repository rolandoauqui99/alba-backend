import type { Point } from '@app-alba/editor-core';
import type { EditorTransaction } from '../editor/ProjectEditor.js';
import { planObjects, sameTag } from '../geometry.js';
import type { TransformedSection } from '../../../shared/contracts.js';
import type { ProjectSettings } from '../ProjectDocument.js';
import { gridAxis, gridsOf, objectCenter, prepareGridSystem, type StructuralGrid } from './structuralGrids.js';

/** A wall is along X or Y if its longest side turns from it by no more than this, its cosine. */
const ALIGNED = Math.cos(5 * Math.PI / 180);
/** Axes at a millimetre: what the engineer reads and dimensions to. */
const ROUND = 1e-3;

/** Where a wall's axis runs: across the direction it is not along, at its centre, its length and thickness to weigh it. */
interface WallLine { along: 'x' | 'y'; at: number; length: number; thickness: number }

/** The line of a wall from its longest side: none for a wall neither along X nor along Y. */
function wallLine(points: readonly Point[], center: Point): WallLine | undefined {
  let longest = { length: 0, dx: 0, dy: 0 };
  points.forEach((point, index) => {
    const next = points[(index + 1) % points.length]!, dx = next.x - point.x, dy = next.y - point.y, length = Math.hypot(dx, dy);
    if (length > longest.length) longest = { length, dx, dy };
  });
  if (!(longest.length > 0)) return undefined;
  const xs = points.map((p) => p.x), ys = points.map((p) => p.y), width = Math.max(...xs) - Math.min(...xs), depth = Math.max(...ys) - Math.min(...ys);
  if (Math.abs(longest.dx) / longest.length >= ALIGNED) return { along: 'x', at: center.y, length: longest.length, thickness: depth };
  if (Math.abs(longest.dy) / longest.length >= ALIGNED) return { along: 'y', at: center.x, length: longest.length, thickness: width };
  return undefined;
}

/**
 * The positions of the axes of the walls in one direction: walls whose lines lie closer than a wall's thickness share
 * one, at their mean weighed by their length.
 */
function axisPositions(lines: readonly WallLine[]): number[] {
  const sorted = [...lines].sort((a, b) => a.at - b.at), groups: WallLine[][] = [];
  for (const line of sorted) {
    const group = groups[groups.length - 1], last = group?.[group.length - 1];
    if (group && last && line.at - last.at <= Math.max(line.thickness, last.thickness)) group.push(line); else groups.push([line]);
  }
  return groups.map((group) => Math.round(group.reduce((sum, line) => sum + line.at * line.length, 0) / group.reduce((sum, line) => sum + line.length, 0) / ROUND) * ROUND);
}

/** An axis already there for a position: one parallel to it, closer than the thickness of the walls it would follow. */
function covered(grids: readonly StructuralGrid[], along: 'x' | 'y', at: number, tolerance: number): boolean {
  return grids.some((grid) => {
    const axis = gridAxis(grid), parallel = along === 'x' ? Math.abs(axis.x) >= ALIGNED : Math.abs(axis.y) >= ALIGNED;
    return parallel && Math.abs((along === 'x' ? grid.start.y : grid.start.x) - at) <= tolerance;
  });
}

/**
 * The axes of the building traced from its walls: one along each line of walls in X and in Y, numbered and lettered
 * after those there are. A line that already has its axis keeps it, so tracing again adds only what was missing.
 *
 * Each wall's line runs along its own axis or, with the transformed sections of step 5, through the centroid of its
 * section: across the wall, where its flanges and columns put it. Either way it is weighed by the wall's length and
 * grouped within the wall's thickness, as drawn.
 */
export function prepareWallGrids(base: ProjectSettings, sections?: readonly TransformedSection[]): EditorTransaction {
  const walls = planObjects(base).filter((object) => object.category === 'wall' && !object.excluded && object.closed);
  const lines = walls.flatMap((object) => {
    const line = wallLine(object.points, objectCenter(object));
    if (!line || !sections) return line ? [line] : [];
    // The centroid of its section, where the same wall goes the same way: one for each storey it has one in.
    const own = sections.filter((section) => sameTag(section.tag, object.name) && section.direction === line.along);
    return own.map((section): WallLine => ({ ...line, at: line.along === 'x' ? section.centroid.y : section.centroid.x }));
  });
  if (!lines.length && sections) throw new Error('Ningún muro a lo largo de X o de Y tiene sección transformada: ejecuta el paso 5.');
  if (!lines.length) throw new Error('No hay muros a lo largo de X o de Y de los que trazar ejes.');
  const grids = gridsOf(base), thickness = Math.max(...lines.map((line) => line.thickness));
  const missing = (along: 'x' | 'y') => axisPositions(lines.filter((line) => line.along === along)).filter((at) => !covered(grids, along, at, thickness)).map((at) => ({ at }));
  // Walls along Y stand on the axes at X positions; walls along X, on those at Y positions.
  const xs = missing('y'), ys = missing('x');
  if (!xs.length && !ys.length) throw new Error('Los ejes de todos los muros ya están trazados.');
  const xsOf = walls.flatMap((object) => object.points.map((point) => point.x)), ysOf = walls.flatMap((object) => object.points.map((point) => point.y));
  return prepareGridSystem(base, xs, ys, 1, { min: { x: Math.min(...xsOf), y: Math.min(...ysOf) }, max: { x: Math.max(...xsOf), y: Math.max(...ysOf) } });
}

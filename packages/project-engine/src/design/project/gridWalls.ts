import { planObjects } from './geometry.js';
import type { ProjectSettings } from './ProjectDocument.js';
import type { EditorTransaction } from './editor/ProjectEditor.js';
import { creationSize, newObjects } from './objectCreation.js';
import { behaviorOf, withLayerFor } from './planDefinitions.js';
import { newImmediateError } from './planValidation.js';
import { gridsOf, type StructuralGrid } from './references/structuralGrids.js';

type Point = { x: number; y: number };
/** A wall to be drawn: its role by the direction it runs, and its contour in metres. */
export interface GridWall { role: 'wallsX' | 'wallsY'; points: Point[] }

const NEAR = 1e-9;
const inside = (ring: readonly Point[], p: Point) => {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i]!, b = ring[j]!;
    if ((a.y > p.y) !== (b.y > p.y) && p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x) hit = !hit;
  }
  return hit;
};

/** Where along `a`, from 0 at its start to 1 at its end, the axis `b` crosses it, when it does within both. */
function crossingOn(a: StructuralGrid, b: StructuralGrid): number | undefined {
  const ax = a.end.x - a.start.x, ay = a.end.y - a.start.y, bx = b.end.x - b.start.x, by = b.end.y - b.start.y;
  const denominator = ax * by - ay * bx;
  if (Math.abs(denominator) < NEAR) return undefined;
  const dx = b.start.x - a.start.x, dy = b.start.y - a.start.y;
  const t = (dx * by - dy * bx) / denominator, s = (dx * ay - dy * ax) / denominator;
  return t >= -NEAR && t <= 1 + NEAR && s >= -NEAR && s <= 1 + NEAR ? Math.min(1, Math.max(0, t)) : undefined;
}

/**
 * The walls the chosen axes stand for: along each, one between every two of its consecutive crossings with the other
 * chosen axes, as thick as the walls in use, run on half that past each crossing so that the corners are filled. A
 * stretch a wall already stands on is left out.
 */
export function gridWalls(settings: ProjectSettings, gridIds: readonly string[]): GridWall[] {
  const grids = gridsOf(settings).filter((grid) => gridIds.includes(grid.id));
  const objects = planObjects(settings).filter((object) => !object.excluded);
  const walls = objects.filter((object) => object.category === 'wall').map((object) => object.points);
  const thickness = creationSize(behaviorOf('wall')!.creation!, 'wall', objects).width, half = thickness / 2;
  const made: GridWall[] = [];
  for (const grid of grids) {
    const length = Math.hypot(grid.end.x - grid.start.x, grid.end.y - grid.start.y);
    if (length < NEAR) continue;
    const u = { x: (grid.end.x - grid.start.x) / length, y: (grid.end.y - grid.start.y) / length }, n = { x: -u.y, y: u.x };
    const at = (s: number, c = 0) => ({ x: grid.start.x + u.x * s + n.x * c, y: grid.start.y + u.y * s + n.y * c });
    const stations = [...new Set(grids.flatMap((other) => {
      const t = other === grid ? undefined : crossingOn(grid, other);
      return t === undefined ? [] : [+(t * length).toFixed(9)];
    }))].sort((p, q) => p - q);
    for (let k = 1; k < stations.length; k++) {
      const [s0, s1] = [stations[k - 1]!, stations[k]!];
      if (s1 - s0 <= thickness || walls.some((wall) => inside(wall, at((s0 + s1) / 2)))) continue;
      made.push({ role: Math.abs(u.x) >= Math.abs(u.y) ? 'wallsX' : 'wallsY', points: [at(s0 - half, -half), at(s1 + half, -half), at(s1 + half, half), at(s0 - half, half)] });
    }
  }
  return made;
}

/** Those walls made, in one edit undone at once, each named as the next free wall. */
export function prepareGridWalls(base: ProjectSettings, gridIds: readonly string[]): EditorTransaction {
  const walls = gridWalls(base, gridIds);
  if (!walls.length) throw new Error('Elige al menos dos ejes que se crucen, entre cuyos cruces no haya muros ya.');
  const made = newObjects(walls.map(({ role, points }) => ({ role, points, length: 0 })), behaviorOf('wall')!.creation!, 'wall', planObjects(base), base.planEdits.created);
  const next: ProjectSettings = { ...base, planEdits: { ...base.planEdits, created: [...base.planEdits.created, ...made] },
    building: withLayerFor(withLayerFor(base.building, 'wallsX'), 'wallsY') };
  const refused = newImmediateError(base, next);
  if (refused) throw new Error(refused);
  return { base, next, sections: ['geometry'] };
}

import type { Point2 } from '../domain/types.js';
import { snap } from './Snapping.js';

/**
 * A wall to mesh: its axis in plan, the storeys it stands in, and where along it, from its start, a line of nodes must
 * be besides its ends and where other walls meet it (an edge column's face, a lintel's bearing).
 */
export interface MeshedWall { id: string; start: Point2; end: Point2; levels: readonly string[]; stations?: readonly number[] }
/** A storey: its foot and its head, and where between them a row of nodes must be. */
export interface MeshedLevel { id: string; bottom: number; top: number; rows?: readonly number[] }
/** The largest side a panel is given, and how close two coordinates are to be one. */
export interface WallMeshOptions { target: number; tolerance: number }

export interface WallMeshNode { id: string; x: number; y: number; z: number }
/** A quadrilateral of a wall: its nodes round it, along the wall at its foot, then up and back. */
export interface WallMeshPanel { id: string; wallId: string; levelId: string; nodeIds: readonly [string, string, string, string] }
/** The foot of a wall in a storey: the nodes along it, and the panels just above them. */
export interface WallMeshFoot { wallId: string; levelId: string; nodeIds: readonly string[]; panelIds: readonly string[] }
export interface WallMesh { nodes: readonly WallMeshNode[]; panels: readonly WallMeshPanel[]; feet: readonly WallMeshFoot[] }

/** Breaks in order, those closer than the tolerance as one; each gap between them in equal parts no longer than the target. */
function divided(breaks: readonly number[], { target, tolerance }: WallMeshOptions): number[] {
  const sorted = [...breaks].sort((a, b) => a - b), kept: number[] = [];
  for (const value of sorted) if (!kept.length || value - kept[kept.length - 1]! > tolerance) kept.push(value);
  return kept.flatMap((from, n) => {
    const to = kept[n + 1];
    if (to === undefined) return [from];
    const parts = Math.max(1, Math.ceil((to - from) / target - 1e-9));
    return Array.from({ length: parts }, (_, k) => from + (to - from) * k / parts);
  });
}

/** The key of a point of the mesh: two points closer than the tolerance are one node. */
export const meshKey = (x: number, y: number, z: number, tolerance: number) => `${snap(x, tolerance)}|${snap(y, tolerance)}|${snap(z, tolerance)}`;

const length = (wall: MeshedWall) => Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y);

/**
 * Where along a wall another meets it in plan: at its end against it (a T or an L), or across it (a cross). Parallel
 * walls meet at their ends, which are breaks already. Of any storey: a wall that stands on another's head shares the
 * floor's nodes with it there.
 */
function meeting(wall: MeshedWall, other: MeshedWall, tolerance: number): number | undefined {
  const d = { x: wall.end.x - wall.start.x, y: wall.end.y - wall.start.y }, e = { x: other.end.x - other.start.x, y: other.end.y - other.start.y };
  const denominator = d.x * e.y - d.y * e.x, run = length(wall), across = length(other);
  if (Math.abs(denominator) <= 1e-12 * run * across) return undefined;
  const w = { x: other.start.x - wall.start.x, y: other.start.y - wall.start.y };
  const s = (w.x * e.y - w.y * e.x) / denominator, t = (w.x * d.y - w.y * d.x) / denominator;
  const inside = (value: number, size: number) => value >= -tolerance / size && value <= 1 + tolerance / size;
  return inside(s, run) && inside(t, across) ? Math.min(run, Math.max(0, s * run)) : undefined;
}

/**
 * The walls of a building in quadrilaterals no larger than the target: one line of nodes up every break along each
 * wall, one row across every storey's breaks. Walls that meet share the nodes of the line where they do, and storeys
 * those of their floor between them, so the mesh is one: what one wall carries reaches those it meets.
 */
export function meshWalls(walls: readonly MeshedWall[], levels: readonly MeshedLevel[], options: WallMeshOptions): WallMesh {
  const { target, tolerance } = options;
  if (!(target > 0) || !(tolerance > 0) || tolerance >= target) throw new RangeError('La malla pide un tamaño mayor que la tolerancia, ambos positivos.');
  const byId = new Map(levels.map((level) => [level.id, level]));
  for (const level of levels) if (!(level.top - level.bottom > tolerance)) throw new RangeError(`El nivel ${level.id} no tiene altura.`);
  const rows = new Map(levels.map((level) => [level.id, divided([level.bottom, level.top, ...(level.rows ?? []).filter((z) => z > level.bottom && z < level.top)], options)]));
  const nodes = new Map<string, WallMeshNode>(), panels: WallMeshPanel[] = [], feet: WallMeshFoot[] = [];
  const node = (x: number, y: number, z: number): string => {
    const key = meshKey(x, y, z, tolerance), known = nodes.get(key);
    if (known) return known.id;
    const id = `SHELL:${nodes.size + 1}`;
    nodes.set(key, { id, x: snap(x, tolerance), y: snap(y, tolerance), z: snap(z, tolerance) });
    return id;
  };
  for (const wall of walls) {
    const run = length(wall);
    if (!(run > tolerance)) throw new RangeError(`El muro ${wall.id} no tiene longitud.`);
    const unknown = wall.levels.find((id) => !byId.has(id));
    if (unknown) throw new RangeError(`El muro ${wall.id} está en un nivel que no existe: ${unknown}.`);
    const met = walls.filter((other) => other !== wall).flatMap((other) => { const at = meeting(wall, other, tolerance); return at === undefined ? [] : [at]; });
    const stations = divided([0, run, ...(wall.stations ?? []).filter((s) => s > 0 && s < run), ...met], options);
    const at = (s: number) => ({ x: wall.start.x + (wall.end.x - wall.start.x) * s / run, y: wall.start.y + (wall.end.y - wall.start.y) * s / run });
    for (const levelId of wall.levels) {
      const heights = rows.get(levelId)!, grid = heights.map((z) => stations.map((s) => { const p = at(s); return node(p.x, p.y, z); }));
      const foot: string[] = [];
      for (let j = 0; j + 1 < heights.length; j++) for (let i = 0; i + 1 < stations.length; i++) {
        const id = `SHELL:${wall.id}:${levelId}:${i}:${j}`;
        panels.push({ id, wallId: wall.id, levelId, nodeIds: [grid[j]![i]!, grid[j]![i + 1]!, grid[j + 1]![i + 1]!, grid[j + 1]![i]!] });
        if (j === 0) foot.push(id);
      }
      feet.push({ wallId: wall.id, levelId, nodeIds: grid[0]!, panelIds: foot });
    }
  }
  return { nodes: [...nodes.values()], panels, feet };
}

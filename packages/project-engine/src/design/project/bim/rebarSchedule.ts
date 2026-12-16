import type { BimBarType, BimModel, BimRebar, Point3 } from '../../../shared/bim.js';
import { STOCK_LENGTH } from './confinementBim.js';

/** Steel weighs 7850 kg/m³. */
const STEEL_DENSITY = 7850;

/** One line of the bar schedule: so many bars of one size and one cut length, in one element. */
export interface ScheduleLine {
  element: string;
  level: string;
  bar: string;
  kind: 'bar' | 'tie';
  count: number;
  /** The length each is cut to, along its centreline round its bends and hooks: m. */
  cutLength: number;
  /** All of them: m and kg. */
  totalLength: number;
  weight: number;
}
/** What is bought of one bar size: how many commercial bars its pieces are cut from, and what is left of them. */
export interface StockLine { bar: string; pieces: number; stockBars: number; used: number; waste: number; weight: number }
export interface RebarSchedule { lines: readonly ScheduleLine[]; stock: readonly StockLine[] }

const distance = (a: Point3, b: Point3) => Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
/** The angle a path turns by at a corner: rad. */
function turn(before: Point3, at: Point3, after: Point3): number {
  const u = { x: at.x - before.x, y: at.y - before.y, z: at.z - before.z }, v = { x: after.x - at.x, y: after.y - at.y, z: after.z - at.z };
  const cos = (u.x * v.x + u.y * v.y + u.z * v.z) / (Math.hypot(u.x, u.y, u.z) * Math.hypot(v.x, v.y, v.z));
  return Math.acos(Math.min(1, Math.max(-1, cos)));
}

/**
 * The length a bar is cut to, along its centreline as Revit measures it: its corners bent round the inside diameter of
 * its size, as a bar or as a hoop, each an arc of radius R (to the centreline) in place of its two straight legs
 * (R·θ for 2R·tan θ/2); a hook at each end its arc and its tail, from R before where the leg ends. A hoop closed on
 * itself is bent at all its corners, its hooks at the one it closes at.
 */
export function cutLength(rebar: BimRebar, type: BimBarType | undefined): number {
  const path = rebar.path, along = path.slice(1).reduce((sum, point, n) => sum + distance(path[n]!, point), 0);
  if (!type) return along;
  const radius = ((rebar.style === 'tie' ? type.tieBend : type.bend) + type.diameter) / 2;
  const closed = path.length > 3 && distance(path[0]!, path.at(-1)!) < 1e-9, corners = closed ? path.slice(0, -1) : path;
  const at = closed ? corners.map((_, n) => n) : corners.slice(1, -1).map((_, n) => n + 1);
  const bends = at.reduce((sum, n) => {
    const angle = turn(corners[(n - 1 + corners.length) % corners.length]!, corners[n]!, corners[(n + 1) % corners.length]!);
    return sum + radius * angle - 2 * radius * Math.tan(angle / 2);
  }, 0);
  const hooks = rebar.hooks ? 2 * (radius * rebar.hooks.angle * Math.PI / 180 - radius + rebar.hooks.tail) : 0;
  return along + bends + hooks;
}
/** Its weight per metre, from its diameter: kg/m. */
export const unitWeight = (type: BimBarType | undefined) => type ? STEEL_DENSITY * Math.PI * type.diameter ** 2 / 4 : 0;

/**
 * The pieces of each size packed into commercial bars, the longest first into the first bar it fits (first-fit
 * decreasing): how many bars are bought and how much of them is left. A piece longer than a bar takes bars of its own.
 */
function stockOf(bar: string, pieces: readonly number[], weight: number): StockLine {
  const bins: number[] = [];
  let whole = 0;
  for (const piece of [...pieces].sort((a, b) => b - a)) {
    if (piece > STOCK_LENGTH) { whole += Math.ceil(piece / STOCK_LENGTH); continue; }
    const at = bins.findIndex((left) => left + 1e-9 >= piece);
    if (at >= 0) bins[at] = bins[at]! - piece; else bins.push(STOCK_LENGTH - piece);
  }
  const stockBars = bins.length + whole, used = pieces.reduce((sum, piece) => sum + piece, 0);
  return { bar, pieces: pieces.length, stockBars, used, waste: stockBars ? 1 - used / (stockBars * STOCK_LENGTH) : 0, weight };
}

/**
 * The bar schedule of the model as it goes to Revit: every bar and hoop by the element it is in, its size and the
 * length it is cut to, alike ones counted together, with their total length and weight; and, of each size, the
 * commercial bars of 9 m they are cut from.
 */
export function rebarSchedule(model: BimModel): RebarSchedule {
  const types = new Map(model.barTypes.map((type) => [type.name, type]));
  const elements = new Map<string, { name: string; level: string }>([
    ...model.columns.map((column) => [column.id, { name: column.name, level: column.top }] as const),
    ...model.beams.map((beam) => [beam.id, { name: beam.name, level: beam.level }] as const),
    // The sobrecimientos among the walls, the footings and the slabs by their names, on their levels.
    ...model.walls.map((wall) => [wall.id, { name: wall.name, level: wall.base }] as const),
    ...model.footings.map((footing) => [footing.id, { name: footing.name, level: footing.level }] as const),
    ...model.floors.map((floor) => [floor.id, { name: `Losa ${floor.name}`, level: floor.level }] as const),
  ]);
  const lines = new Map<string, ScheduleLine>(), pieces = new Map<string, number[]>();
  for (const rebar of model.rebars) {
    const element = elements.get(rebar.host.id) ?? { name: rebar.host.id, level: '' };
    const count = rebar.repeat?.count ?? 1, length = cutLength(rebar, types.get(rebar.bar)), rounded = Math.round(length * 100) / 100;
    const key = `${element.level}|${element.name}|${rebar.bar}|${rebar.style}|${rounded}`;
    const line = lines.get(key) ?? { element: element.name, level: element.level, bar: rebar.bar, kind: rebar.style, count: 0, cutLength: rounded, totalLength: 0, weight: 0 };
    line.count += count; line.totalLength += count * length; line.weight += count * length * unitWeight(types.get(rebar.bar));
    lines.set(key, line);
    pieces.set(rebar.bar, [...(pieces.get(rebar.bar) ?? []), ...Array.from({ length: count }, () => length)]);
  }
  const ordered = [...lines.values()].sort((a, b) => a.level.localeCompare(b.level, 'es', { numeric: true }) || a.element.localeCompare(b.element, 'es', { numeric: true }) || (a.kind === b.kind ? 0 : a.kind === 'bar' ? -1 : 1));
  const stock = [...pieces].map(([bar, own]) => stockOf(bar, own, ordered.filter((line) => line.bar === bar).reduce((sum, line) => sum + line.weight, 0)))
    .sort((a, b) => (types.get(a.bar)?.diameter ?? 0) - (types.get(b.bar)?.diameter ?? 0));
  return { lines: ordered, stock };
}

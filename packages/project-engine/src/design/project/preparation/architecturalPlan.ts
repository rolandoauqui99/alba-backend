import type { CadEntity, CadLayer, CadScene } from '../../../shared/cadScene.js';

/** A polygon read from a layer of the architectural plan, in the drawing's unit. */
export interface PlanShape { points: readonly { x: number; y: number }[]; closed: boolean }

/** The layers of the structural plan it is drawn on: those the import of ALBA reads by default, and the partitions apart. */
export const STRUCTURAL_LAYERS = { wallsX: 'MUROS_X', wallsY: 'MUROS_Y', lintels: 'DINTELES', sills: 'ALFEIZARES', partitions: 'TABIQUES' } as const;
const LAYERS: readonly CadLayer[] = [
  { name: STRUCTURAL_LAYERS.wallsX, color: 5 }, { name: STRUCTURAL_LAYERS.wallsY, color: 1 }, { name: STRUCTURAL_LAYERS.lintels, color: 3 },
  { name: STRUCTURAL_LAYERS.sills, color: 4 }, { name: STRUCTURAL_LAYERS.partitions, color: 8 },
];

/** E.070: a load-bearing wall counts in the resistance to horizontal forces from 1,20 m long. */
export const MINIMUM_WALL_LENGTH = 1.2;
/** Lengths this close are the same: half a millimetre, in metres. */
const SAME = 5e-4;

interface Box { minX: number; minY: number; maxX: number; maxY: number }
/** A shape as the rectangle it is, square to the plan's axes; none for any other shape. */
function rectangleOf(shape: PlanShape): Box | undefined {
  const points = shape.points.length > 4 && shape.points[0]!.x === shape.points.at(-1)!.x && shape.points[0]!.y === shape.points.at(-1)!.y ? shape.points.slice(0, -1) : shape.points;
  if (!shape.closed && points.length !== 4) return undefined;
  if (points.length !== 4) return undefined;
  const xs = points.map((p) => p.x), ys = points.map((p) => p.y), box = { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) };
  const tolerance = 1e-6 * Math.max(1, Math.abs(box.maxX), Math.abs(box.maxY));
  const corner = (p: { x: number; y: number }) => (Math.abs(p.x - box.minX) < tolerance || Math.abs(p.x - box.maxX) < tolerance) && (Math.abs(p.y - box.minY) < tolerance || Math.abs(p.y - box.maxY) < tolerance);
  return points.every(corner) && box.maxX - box.minX > tolerance && box.maxY - box.minY > tolerance ? box : undefined;
}

/** What the structural plan was made of, by kind; and what was left out, not being a rectangle. */
export interface StructuralPlanSummary { walls: number; partitions: number; lintels: number; sills: number; skipped: number }

/**
 * The structural plan of an architectural one drawn as rectangles: each piece of wall between its openings a wall of
 * its direction, by its long side, when it is 1,20 m long or more, and a partition otherwise; a door a lintel and a
 * window a sill, where they are. In metres, the drawing's unit times `toMetres`. The columns are left to Completar
 * confinamiento, once it is imported.
 */
export function structuralPlan(plan: { walls: readonly PlanShape[]; doors: readonly PlanShape[]; windows: readonly PlanShape[] }, toMetres: number, minimumLength = MINIMUM_WALL_LENGTH): { scene: CadScene; summary: StructuralPlanSummary } {
  const entities: CadEntity[] = [], seen = new Set<string>(), summary: StructuralPlanSummary = { walls: 0, partitions: 0, lintels: 0, sills: 0, skipped: 0 };
  const metres = (box: Box): Box => ({ minX: box.minX * toMetres, minY: box.minY * toMetres, maxX: box.maxX * toMetres, maxY: box.maxY * toMetres });
  const add = (layer: string, box: Box) => entities.push({ kind: 'polyline', layer, closed: true, points: [{ x: box.minX, y: box.minY }, { x: box.maxX, y: box.minY }, { x: box.maxX, y: box.maxY }, { x: box.minX, y: box.maxY }] });
  // Each rectangle once: one drawn twice is one.
  const once = (kind: string, box: Box) => { const key = `${kind}:${[box.minX, box.minY, box.maxX, box.maxY].map((value) => Math.round(value * 1000)).join(',')}`; if (seen.has(key)) return false; seen.add(key); return true; };
  for (const shape of plan.walls) {
    const drawn = rectangleOf(shape);
    if (!drawn) { summary.skipped += 1; continue; }
    const box = metres(drawn), alongX = box.maxX - box.minX >= box.maxY - box.minY, length = alongX ? box.maxX - box.minX : box.maxY - box.minY;
    if (!once('wall', box)) continue;
    if (length >= minimumLength - SAME) { add(alongX ? STRUCTURAL_LAYERS.wallsX : STRUCTURAL_LAYERS.wallsY, box); summary.walls += 1; }
    else { add(STRUCTURAL_LAYERS.partitions, box); summary.partitions += 1; }
  }
  for (const [shapes, layer, key] of [[plan.doors, STRUCTURAL_LAYERS.lintels, 'lintels'], [plan.windows, STRUCTURAL_LAYERS.sills, 'sills']] as const) for (const shape of shapes) {
    const drawn = rectangleOf(shape);
    if (!drawn) { summary.skipped += 1; continue; }
    const box = metres(drawn);
    if (!once(layer, box)) continue;
    add(layer, box); summary[key] += 1;
  }
  return { scene: { layers: LAYERS, entities }, summary };
}

/** The layers of an architectural plan that hold each kind, by their names: walls, doors and windows. */
export function guessedLayers(layers: readonly string[]): { walls: string[]; doors: string[]; windows: string[] } {
  const has = (name: string, word: RegExp) => word.test(name.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase());
  return { walls: layers.filter((name) => has(name, /MURO|WALL|PARED/)), doors: layers.filter((name) => has(name, /PUERTA|DOOR/)), windows: layers.filter((name) => has(name, /VENTAN|WINDOW/)) };
}

import type { MultiPolygon, Pair } from 'polygon-clipping';
import { PlanarPolygonBoolean } from '@app-alba/analysis-core/analysis/PlanarPolygonBoolean';
import type { DiaphragmMeasures, ReentrantCorner, VerticalElementAlignment, NonParallelElement } from '@app-alba/peru-rne';

export interface PlanPoint { x: number; y: number }
/** A wall of the plan, in metres, and the levels it stands on; omitted, every level. */
export interface PlanWall { tag: string; direction: 'x' | 'y'; points: readonly PlanPoint[]; levelIds?: readonly string[] }

const boolean = new PlanarPolygonBoolean();
const polygon = (points: readonly PlanPoint[]): MultiPolygon => [[points.map((point): Pair => [point.x, point.y])]];
const ringArea = (ring: readonly Pair[]) => Math.abs(ring.reduce((sum, [x, y], index) => { const [nx, ny] = ring[(index + 1) % ring.length]!; return sum + x * ny - nx * y; }, 0)) / 2;
const areaOf = (region: MultiPolygon) => region.reduce((sum, [outer, ...holes]) => sum + ringArea(outer!) - holes.reduce((total, hole) => total + ringArea(hole), 0), 0);

function extentOf(points: readonly Pair[]) {
  const xs = points.map(([x]) => x), ys = points.map(([, y]) => y);
  return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
}

/**
 * Gaps narrower than this are slits of the drawing, where a slab was drawn short of a wall, not openings of the
 * diaphragm (m).
 */
const SLIT_WIDTH = 0.05;

/**
 * The floor as one surface: its walls and the rest of it (slabs, and the lintels and columns the slab runs over)
 * joined, holes where nothing is but the slits the drawing leaves between them.
 */
export function floorRegion(walls: readonly PlanWall[], others: readonly (readonly PlanPoint[])[]): MultiPolygon {
  const parts = [...others, ...walls.map((wall) => wall.points)].filter((points) => points.length >= 3).map(polygon);
  return parts.length ? boolean.closing(boolean.union(...parts), SLIT_WIDTH) : [];
}

/**
 * Lengths a line across the region keeps inside it: the net section there. `axis` is the coordinate the line is
 * fixed at (x for a line along y).
 */
function netLength(region: MultiPolygon, axis: 'x' | 'y', at: number): number {
  const [u, v] = axis === 'x' ? [0, 1] as const : [1, 0] as const;
  const crossings = region.flatMap((rings) => rings.flatMap((ring) => ring.flatMap((point, index) => {
    const next = ring[(index + 1) % ring.length]!;
    // Half-open, so that a vertex on the line counts once.
    if ((point[u] <= at) === (next[u] <= at)) return [];
    return [point[v] + (at - point[u]) / (next[u] - point[u]) * (next[v] - point[v])];
  }))).sort((a, b) => a - b);
  let length = 0;
  for (let index = 0; index + 1 < crossings.length; index += 2) length += crossings[index + 1]! - crossings[index]!;
  return length;
}

/** A re-entrant corner with its outline: the piece of the bounding rectangle the plan leaves out. */
export interface PlanReentrantCorner extends ReentrantCorner { outline: readonly PlanPoint[] }
/** A cut across the floor: the coordinate it is fixed at (x for a line along y) and the share of the full plan dimension it keeps. */
export interface PlanSection { at: number; ratio: number }

/** What Table 12 measures on a floor: its plan dimensions, its re-entrant corners, its openings and its least net sections. */
export interface FloorPlanMeasures {
  /** The floor's surface, each part its outline and then its holes: the openings. */
  floor: readonly (readonly (readonly PlanPoint[])[])[];
  bounds: { minX: number; maxX: number; minY: number; maxY: number };
  dimensions: { x: number; y: number };
  reentrantCorners: readonly PlanReentrantCorner[];
  diaphragm: Omit<DiaphragmMeasures, 'levelId'>;
  /** The least net section along each axis; none where every cut keeps the full dimension. */
  leastSections: Readonly<Partial<Record<'x' | 'y', PlanSection>>>;
}

const points = (ring: readonly Pair[]): PlanPoint[] => ring.map(([x, y]) => ({ x, y }));

export function floorPlanMeasures(region: MultiPolygon): FloorPlanMeasures {
  const outers = region.map(([outer]) => outer!);
  if (!outers.length) throw new Error('La planta no tiene superficie: faltan losas o muros.');
  const box = extentOf(outers.flat()), dimensions = { x: box.maxX - box.minX, y: box.maxY - box.minY };
  // Re-entrant corners: what the plan leaves out of its bounding rectangle, each piece with its two dimensions.
  const filled = boolean.union(...outers.map((outer) => [[outer]] as MultiPolygon));
  const rectangle: MultiPolygon = [[[[box.minX, box.minY], [box.maxX, box.minY], [box.maxX, box.maxY], [box.minX, box.maxY]]]];
  const tolerance = 1e-6 * Math.max(dimensions.x, dimensions.y);
  const reentrantCorners = boolean.difference(rectangle, filled).map(([outer]) => ({ outline: points(outer!), piece: extentOf(outer!) }))
    .map(({ outline, piece }) => ({ x: piece.maxX - piece.minX, y: piece.maxY - piece.minY, outline })).filter((piece) => piece.x > tolerance && piece.y > tolerance);
  const grossArea = areaOf(filled), netArea = areaOf(region);
  // The net section changes linearly between vertices: its least value is next to one of them.
  const leastSection = (axis: 'x' | 'y'): PlanSection | undefined => {
    const [from, to] = axis === 'x' ? [box.minX, box.maxX] : [box.minY, box.maxY], total = axis === 'x' ? dimensions.y : dimensions.x;
    const stations = [...new Set(region.flat(2).map((point) => point[axis === 'x' ? 0 : 1]))].sort((a, b) => a - b);
    const cuts = stations.flatMap((station, index) => [station - tolerance, station + tolerance, ...(index + 1 < stations.length ? [(station + stations[index + 1]!) / 2] : [])])
      .filter((cut) => cut > from + tolerance && cut < to - tolerance);
    return cuts.map((at) => ({ at, ratio: netLength(region, axis, at) / total })).reduce<PlanSection | undefined>((least, cut) => cut.ratio < (least?.ratio ?? 1) ? cut : least, undefined);
  };
  const leastSections = Object.fromEntries((['x', 'y'] as const).flatMap((axis) => { const cut = leastSection(axis); return cut ? [[axis, cut]] : []; }));
  return {
    floor: region.map((rings) => rings.map(points)), bounds: box, dimensions, reentrantCorners, leastSections,
    diaphragm: { grossArea, openingArea: Math.max(0, grossArea - netArea), netSectionRatio: { x: leastSections.x?.ratio ?? 1, y: leastSections.y?.ratio ?? 1 } },
  };
}

/** A wall's axis: the direction of its longest side, its length along it, its thickness across, and its centre. */
export interface WallAxis { angle: number; length: number; thickness: number; center: PlanPoint }

export function wallAxis(points: readonly PlanPoint[]): WallAxis {
  if (points.length < 2) throw new Error('Un muro requiere al menos dos vértices.');
  let angle = 0, longest = -1;
  points.forEach((point, index) => {
    const next = points[(index + 1) % points.length]!, length = Math.hypot(next.x - point.x, next.y - point.y);
    if (length > longest) { longest = length; angle = Math.atan2(next.y - point.y, next.x - point.x); }
  });
  const ux = Math.cos(angle), uy = Math.sin(angle);
  const along = points.map((point) => point.x * ux + point.y * uy), across = points.map((point) => -point.x * uy + point.y * ux);
  const a = (Math.min(...along) + Math.max(...along)) / 2, b = (Math.min(...across) + Math.max(...across)) / 2;
  return { angle, length: Math.max(...along) - Math.min(...along), thickness: Math.max(...across) - Math.min(...across), center: { x: a * ux - b * uy, y: a * uy + b * ux } };
}

/** Angle between a wall's axis and the axis of its direction of analysis, 0° to 90°. */
export function axisAngleDegrees(axis: WallAxis, direction: 'x' | 'y'): number {
  const degrees = Math.abs(axis.angle * 180 / Math.PI) % 180, fromX = Math.min(degrees, 180 - degrees);
  return direction === 'x' ? fromX : 90 - fromX;
}

const onLevel = (wall: PlanWall, levelId: string) => !wall.levelIds || wall.levelIds.includes(levelId);

/** The extent of the lateral system on each level, by direction: the walls standing on it. */
export function lateralSystemExtents(walls: readonly PlanWall[], levelIds: readonly string[]): { levelId: string; x: number; y: number }[] {
  return levelIds.map((levelId) => {
    const points = walls.filter((wall) => onLevel(wall, levelId)).flatMap((wall) => wall.points.map((point): Pair => [point.x, point.y]));
    if (!points.length) return { levelId, x: 0, y: 0 };
    const box = extentOf(points);
    return { levelId, x: box.maxX - box.minX, y: box.maxY - box.minY };
  });
}

/**
 * How each wall above the first level sits on the walls below: the one of its direction that best carries it, its
 * axis shift over the matching dimension (across over thickness, along over length), or a change of orientation
 * when only walls of the other direction are under it. A wall with nothing under it is fully shifted.
 */
export function wallAlignments(walls: readonly PlanWall[], levelIds: readonly string[]): Omit<VerticalElementAlignment, 'shearShare'>[] {
  const axes = new Map(walls.map((wall) => [wall, wallAxis(wall.points)]));
  return levelIds.slice(1).flatMap((levelId, index) => {
    const below = walls.filter((wall) => onLevel(wall, levelIds[index]!));
    return walls.filter((wall) => onLevel(wall, levelId)).map((wall) => {
      const axis = axes.get(wall)!, ux = Math.cos(axis.angle), uy = Math.sin(axis.angle);
      const shift = (other: WallAxis) => {
        const dx = other.center.x - axis.center.x, dy = other.center.y - axis.center.y;
        return Math.max(Math.abs(-dx * uy + dy * ux) / axis.thickness, Math.abs(dx * ux + dy * uy) / axis.length);
      };
      const same = below.filter((other) => other.direction === wall.direction).map((other) => shift(axes.get(other)!));
      const best = Math.min(Infinity, ...same);
      const crossing = below.some((other) => other.direction !== wall.direction && Math.hypot(axes.get(other)!.center.x - axis.center.x, axes.get(other)!.center.y - axis.center.y) < axis.length / 2);
      return { id: wall.tag, levelId, direction: wall.direction, orientationChange: best > 0.25 && crossing, offsetRatio: best };
    });
  });
}

/** Each wall with the angle its axis makes with its direction of analysis, on every level it stands on. */
export function wallAngles(walls: readonly PlanWall[], levelIds: readonly string[]): Omit<NonParallelElement, 'shearShare'>[] {
  return walls.flatMap((wall) => {
    const angleDegrees = axisAngleDegrees(wallAxis(wall.points), wall.direction);
    return levelIds.filter((levelId) => onLevel(wall, levelId)).map((levelId) => ({ id: wall.tag, levelId, direction: wall.direction, angleDegrees }));
  });
}

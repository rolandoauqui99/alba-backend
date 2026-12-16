import type { RawGeometry } from '../../contracts/GeometrySource.js';
import type { Ring } from '../PolygonOps.js';
import { toRing, toSegments, segmentDistance, centroid } from '../geometryMath.js';
type AnalysisDirection = 'x' | 'y';
export interface ResolvedWall { id: string; direction: AnalysisDirection; reference: RawGeometry; sectionPolygon: Ring }

export function resolveEndWalls(
  startFace: { x: number; y: number },
  endFace: { x: number; y: number },
  walls: readonly ResolvedWall[],
  direction: AnalysisDirection,
  lintelWidth: number,
  tolerance: number,
): [ResolvedWall, ResolvedWall] | undefined {
  const start = nearestWallAt(startFace, walls, direction, 'start', tolerance)
    ?? nearestWallAlongLintel(startFace, walls, direction, 'start', lintelWidth, tolerance);
  const remaining = walls.filter((wall) => wall.id !== start?.id);
  const end = nearestWallAt(endFace, remaining, direction, 'end', tolerance)
    ?? nearestWallAlongLintel(endFace, remaining, direction, 'end', lintelWidth, tolerance);
  return start && end ? [start, end] : undefined;
}

function nearestWallAlongLintel(
  point: { x: number; y: number },
  walls: readonly ResolvedWall[],
  direction: AnalysisDirection,
  end: 'start' | 'end',
  lintelWidth: number,
  tolerance: number,
): ResolvedWall | undefined {
  return nearestWallAlongRing(point, walls, direction, end, lintelWidth, tolerance, 'physical')
    ?? nearestWallAlongRing(point, walls, direction, end, lintelWidth, tolerance, 'transformed');
}

function nearestWallAlongRing(
  point: { x: number; y: number },
  walls: readonly ResolvedWall[],
  direction: AnalysisDirection,
  end: 'start' | 'end',
  lintelWidth: number,
  tolerance: number,
  geometry: 'physical' | 'transformed',
): ResolvedWall | undefined {
  const axis = direction === 'x' ? 'x' : 'y';
  const perpendicular = direction === 'x' ? 'y' : 'x';
  return walls.map((wall) => {
    const ring = geometry === 'physical' ? toRing(wall.reference) : wall.sectionPolygon;
    const axisValues = ring.map((vertex) => vertex[axis]);
    const perpendicularValues = ring.map((vertex) => vertex[perpendicular]);
    const axisMin = Math.min(...axisValues);
    const axisMax = Math.max(...axisValues);
    const gap = end === 'start' ? point[axis] - axisMax : axisMin - point[axis];
    const thickness = Math.min(axisMax - axisMin, Math.max(...perpendicularValues) - Math.min(...perpendicularValues));
    const reach = Math.max(lintelWidth, thickness) + tolerance;
    const aligned = point[perpendicular] >= Math.min(...perpendicularValues) - lintelWidth / 2 - tolerance
      && point[perpendicular] <= Math.max(...perpendicularValues) + lintelWidth / 2 + tolerance;
    return { wall, gap, reach, aligned };
  })
    .filter((item) => item.aligned && item.gap >= -tolerance && item.gap <= item.reach)
    .sort((a, b) => compareConnectionCandidates(
      a.gap, b.gap, a.wall, b.wall, direction, point, end, tolerance,
    ))[0]?.wall;
}

function nearestWallAt(point: { x: number; y: number }, walls: readonly ResolvedWall[], direction: AnalysisDirection, end: 'start' | 'end', tolerance: number): ResolvedWall | undefined {
  return nearestWallAtRing(point, walls, direction, end, tolerance, 'physical')
    ?? nearestWallAtRing(point, walls, direction, end, tolerance, 'transformed');
}

function nearestWallAtRing(
  point: { x: number; y: number },
  walls: readonly ResolvedWall[],
  direction: AnalysisDirection,
  end: 'start' | 'end',
  tolerance: number,
  geometry: 'physical' | 'transformed',
): ResolvedWall | undefined {
  const pointSegment = { p1: point, p2: point };
  return walls
    .map((wall) => {
      const ring = geometry === 'physical' ? toRing(wall.reference) : wall.sectionPolygon;
      return {
        wall,
        distance: pointInRing(point, ring)
        ? 0
        : Math.min(...toSegments(ring).map((edge) => segmentDistance(pointSegment, edge))),
      };
    })
    .filter((item) => item.distance <= tolerance)
    .sort((a, b) => compareConnectionCandidates(
      a.distance, b.distance, a.wall, b.wall, direction, point, end, tolerance,
    ))[0]?.wall;
}

/**
 * Of two walls a lintel end reaches alike, the one in its own plane first: a lintel couples the walls of its axis
 * (San Bartolomé, the building as plane frames of walls and beams of one direction), while a wall across it takes it
 * out of its plane, where it is a sheet with no stiffness. Where walls meet at a corner both touch the lintel's face;
 * the wall across is its support only when none of its own direction is there.
 */
function supportDirectionRank(wall: ResolvedWall, lintelDirection: AnalysisDirection, point: { x: number; y: number }, end: 'start' | 'end', tolerance: number): number {
  if (wall.direction !== lintelDirection) return 1;
  // A wall of its own direction carries it only from beyond its end: one the lintel lies over is no support of it.
  const axis = lintelDirection, values = toRing(wall.reference).map((vertex) => vertex[axis]);
  const beyond = end === 'start' ? Math.max(...values) <= point[axis] + tolerance : Math.min(...values) >= point[axis] - tolerance;
  return beyond ? 0 : 2;
}

function compareConnectionCandidates(
  distanceA: number,
  distanceB: number,
  wallA: ResolvedWall,
  wallB: ResolvedWall,
  lintelDirection: AnalysisDirection,
  point: { x: number; y: number },
  end: 'start' | 'end',
  tolerance: number,
): number {
  const distanceDifference = distanceA - distanceB;
  if (Math.abs(distanceDifference) > 1e-9) return distanceDifference;
  return supportDirectionRank(wallA, lintelDirection, point, end, tolerance) - supportDirectionRank(wallB, lintelDirection, point, end, tolerance)
    || wallA.id.localeCompare(wallB.id);
}

function pointInRing(point: { x: number; y: number }, ring: Ring): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i]!; const b = ring[j]!;
    const crosses = (a.y > point.y) !== (b.y > point.y)
      && point.x < (b.x - a.x) * (point.y - a.y) / (b.y - a.y) + a.x;
    if (crosses) inside = !inside;
  }
  return inside;
}

export function lintelFaces(geometry: RawGeometry, direction: AnalysisDirection): { startFace: { x: number; y: number }; endFace: { x: number; y: number } } {
  const ring = toRing(geometry);
  const center = centroid(ring);
  const values = ring.map((point) => direction === 'x' ? point.x : point.y);
  const minimum = Math.min(...values); const maximum = Math.max(...values);
  return direction === 'x'
    ? { startFace: { x: minimum, y: center.y }, endFace: { x: maximum, y: center.y } }
    : { startFace: { x: center.x, y: minimum }, endFace: { x: center.x, y: maximum } };
}



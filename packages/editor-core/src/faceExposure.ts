import { edges, type GeometryEntity, type Point } from './geometry.js';
import { intersection } from './selection.js';

export type Segment = readonly [Point, Point];

const SAMPLES = [0.1, 0.3, 0.5, 0.7, 0.9];

/** Whether anything lies beyond a point in a direction. */
function blocked(origin: Point, outward: Point, others: readonly GeometryEntity[], reach: number): boolean {
  const start = { x: origin.x + outward.x * 1e-6, y: origin.y + outward.y * 1e-6 };
  const end = { x: origin.x + outward.x * reach, y: origin.y + outward.y * reach };
  return others.some((other) => edges(other).some(([a, b]) => !!intersection(start, end, a, b)));
}

/**
 * Whether a face looks onto the void at some point along it. Part of a face being open is enough:
 * the rest of the building does not change what lies beyond that part.
 */
export function isFaceExposed(face: Segment, outward: Point, others: readonly GeometryEntity[]): boolean {
  const points = others.flatMap((other) => other.points);
  const reach = 2 * Math.max(1, ...points.map((point) => Math.hypot(point.x - face[0].x, point.y - face[0].y)));
  return SAMPLES.some((t) => !blocked({ x: face[0].x + (face[1].x - face[0].x) * t, y: face[0].y + (face[1].y - face[0].y) * t }, outward, others, reach));
}

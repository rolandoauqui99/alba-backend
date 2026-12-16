import type { Point2 } from '../domain/types.js';

/** A coordinate to the nearest multiple of the model's tolerance: where two that should meet are made the same. */
export function snap(value: number, tolerance: number): number { return Math.round(value / tolerance) * tolerance; }

export function snappedPoint(point: Point2, tolerance: number): Point2 { return { x: snap(point.x, tolerance), y: snap(point.y, tolerance) }; }

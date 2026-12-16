import type { Point2 } from '../../../shared/bim.js';
import type { Axis } from '../slabs/slabContinuity.js';

/** What of a line along an axis, at a position across it, lies inside a polygon: its stretches, in order. */
export function insideAlong(polygon: readonly Point2[], axis: Axis, across: number): [number, number][] {
  const cross: Axis = axis === 'x' ? 'y' : 'x', hits: number[] = [];
  polygon.forEach((p, i) => {
    const q = polygon[(i + 1) % polygon.length]!;
    // Half-open on each edge, so that a line through a vertex is counted once.
    if ((p[cross] > across) === (q[cross] > across)) return;
    hits.push(p[axis] + (across - p[cross]) / (q[cross] - p[cross]) * (q[axis] - p[axis]));
  });
  hits.sort((a, b) => a - b);
  const stretches: [number, number][] = [];
  for (let i = 0; i + 1 < hits.length; i += 2) stretches.push([hits[i]!, hits[i + 1]!]);
  return stretches;
}

/** A run of bars from `from` to `to` with the stretches of the openings it crosses taken out, `clear` short of each edge. */
export function cutAround(from: number, to: number, openings: readonly [number, number][], clear: number): [number, number][] {
  let pieces: [number, number][] = [[from, to]];
  for (const [a, b] of openings) pieces = pieces.flatMap(([start, end]): [number, number][] => {
    if (b + clear <= start || a - clear >= end) return [[start, end]];
    const left: [number, number] = [start, a - clear], right: [number, number] = [b + clear, end];
    return [left, right].filter(([s, e]) => e - s > 1e-9);
  });
  return pieces;
}

/**
 * A set of parallel bars, `count` of them at `spacing` from `first` across the axis they run along, cut where the
 * openings of the slab are, `clear` short of their edges: runs of bars next to one another that are cut alike, each
 * with its pieces. A set no opening crosses is one run, whole.
 */
export function barRuns(openings: readonly (readonly Point2[])[], axis: Axis, from: number, to: number, first: number, count: number, spacing: number, clear: number) {
  const runs: { first: number; count: number; pieces: [number, number][] }[] = [];
  for (let n = 0; n < count; n++) {
    const at = first + n * spacing, pieces = cutAround(from, to, openings.flatMap((polygon) => insideAlong(polygon, axis, at)), clear);
    const last = runs.at(-1), same = last && last.pieces.length === pieces.length && last.pieces.every(([a, b], k) => Math.abs(a - pieces[k]![0]) < 1e-6 && Math.abs(b - pieces[k]![1]) < 1e-6);
    if (same) last.count += 1; else runs.push({ first: at, count: 1, pieces });
  }
  return runs.filter((run) => run.pieces.length);
}

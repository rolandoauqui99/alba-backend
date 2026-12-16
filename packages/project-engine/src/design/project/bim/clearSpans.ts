import type { BimColumn, Point2 } from '../../../shared/bim.js';

/**
 * What the columns of a level leave of an element that runs along a line: a wall, a solera, a lintel. In practice each
 * is built, and modelled, between the faces of the columns, since Revit does not cut a wall or a beam by a structural
 * column on its own: left whole, it would stand through the column and be measured twice.
 */

/** Shorter than this, metres, what a column leaves of an element is no piece of it. */
export const SHORTEST = 0.01;

/**
 * Where an element `width` wide along a line runs clear of the columns, in metres from its start. A column it only
 * touches, or that stands beside it, cuts nothing.
 */
export function clearSpans(line: { start: Point2; end: Point2 }, width: number, columns: readonly BimColumn[]): [number, number][] {
  const dx = line.end.x - line.start.x, dy = line.end.y - line.start.y, length = Math.hypot(dx, dy);
  if (!(length > 0)) return [];
  const axis = { x: dx / length, y: dy / length }, half = width / 2 - SHORTEST / 10;
  const cuts = columns.flatMap((column): [number, number][] => {
    const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sy]) => ({ x: column.at.x + sx! * column.size.x / 2 - line.start.x, y: column.at.y + sy! * column.size.y / 2 - line.start.y }));
    const along = corners.map((p) => p.x * axis.x + p.y * axis.y), across = corners.map((p) => -p.x * axis.y + p.y * axis.x);
    return Math.min(...across) < half && Math.max(...across) > -half ? [[Math.min(...along), Math.max(...along)]] : [];
  }).sort((a, b) => a[0] - b[0]);
  const spans: [number, number][] = [];
  let from = 0;
  for (const [a, b] of cuts) { if (a > from) spans.push([from, Math.min(a, length)]); from = Math.max(from, b); }
  if (from < length) spans.push([from, length]);
  return spans.filter(([a, b]) => b - a >= SHORTEST);
}

/** An element as built between the columns: one piece per clear span, the first with its own id, and where it starts along it. */
export function piecesBetween<T extends { id: string; start: Point2; end: Point2 }>(item: T, width: number, columns: readonly BimColumn[]): { item: T; offset: number }[] {
  const dx = item.end.x - item.start.x, dy = item.end.y - item.start.y, length = Math.hypot(dx, dy), at = (s: number) => ({ x: item.start.x + dx * s / length, y: item.start.y + dy * s / length });
  return clearSpans(item, width, columns).map(([from, to], n) => ({ item: { ...item, id: n ? `${item.id}#${n}` : item.id, start: at(from), end: at(to) }, offset: from }));
}

/**
 * The plan of a stair, apart from any project: its flights (runs), each the inclined part between its first and last
 * riser along its centre line, and the landings that join one flight to the next. Pure geometry in one unit of length.
 */
export type Point = { x: number; y: number };
/** A flight in plan: from its first riser to its last one, along its centre line, going up. */
export interface StairRun { start: Point; end: Point }

const sub = (a: Point, b: Point): Point => ({ x: a.x - b.x, y: a.y - b.y });
const add = (a: Point, b: Point, k = 1): Point => ({ x: a.x + b.x * k, y: a.y + b.y * k });
const cross = (a: Point, b: Point) => a.x * b.y - a.y * b.x;

/** Of a flight: its direction up, the direction across it (to its left) and its length in plan. */
export function runFrame(run: StairRun): { u: Point; n: Point; length: number } {
  const d = sub(run.end, run.start), length = Math.hypot(d.x, d.y);
  if (!(length > 0)) throw new RangeError('Un tramo de escalera debe tener longitud.');
  const u = { x: d.x / length, y: d.y / length };
  return { u, n: { x: -u.y, y: u.x }, length };
}

/** The steps a flight has: as many treads as fit its length, at least one. */
export const treadCount = (run: StairRun, tread: number) => Math.max(1, Math.round(runFrame(run).length / tread));
/** Its risers: one more than its treads, the last one onto the landing or the floor above. */
export const riserCount = (run: StairRun, tread: number) => treadCount(run, tread) + 1;

/**
 * Where a flight drawn from `start` towards `cursor` ends: as long as whole treads, at least one; orthogonal, along
 * the axis nearest the cursor, unless drawn free.
 */
export function snappedRunEnd(start: Point, cursor: Point, tread: number, orthogonal = true): Point {
  const free = sub(cursor, start), d = orthogonal ? (Math.abs(free.x) >= Math.abs(free.y) ? { x: free.x, y: 0 } : { x: 0, y: free.y }) : free, length = Math.hypot(d.x, d.y);
  if (!(length > 0) || !(tread > 0)) return start;
  const treads = Math.max(1, Math.round(length / tread));
  return add(start, { x: d.x / length, y: d.y / length }, treads * tread);
}

/**
 * Where the next flight starts, clicked at `point` after `previous`: to one side of it (a U or an L), on the line where
 * the previous one ended, as in Revit; straight ahead, where clicked, past the landing between them.
 */
export function alignedRunStart(previous: StairRun, point: Point, width: number): Point {
  const { u, n } = runFrame(previous), d = sub(point, previous.end), along = d.x * u.x + d.y * u.y, across = d.x * n.x + d.y * n.y;
  return Math.abs(across) >= 0.75 * width && along <= width ? add(point, u, -along) : point;
}

/** Where a flight is drawn by: its centre line, or the face on its left or its right as it goes up. */
export type StairLocation = 'center' | 'left' | 'right';
/** The centre line of a flight drawn by one of its faces: half the stair's width across, away from that face. */
export function centredRun(run: StairRun, location: StairLocation, width: number): StairRun {
  if (location === 'center') return run;
  const { n } = runFrame(run), k = (location === 'left' ? -1 : 1) * width / 2;
  return { start: add(run.start, n, k), end: add(run.end, n, k) };
}

/** Its outline, as wide as the stair. */
export function runOutline(run: StairRun, width: number): Point[] {
  const { n } = runFrame(run), h = width / 2;
  return [add(run.start, n, -h), add(run.end, n, -h), add(run.end, n, h), add(run.start, n, h)];
}

/** The nosings between its treads, across it. */
export function treadLines(run: StairRun, width: number, tread: number): [Point, Point][] {
  const { u, n, length } = runFrame(run), count = treadCount(run, tread), h = width / 2;
  return Array.from({ length: count - 1 }, (_, k) => {
    const at = add(run.start, u, length * (k + 1) / count);
    return [add(at, n, -h), add(at, n, h)];
  });
}

function hull(points: readonly Point[]): Point[] {
  const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y), half = (list: Point[]) => {
    const out: Point[] = [];
    for (const p of list) { while (out.length >= 2 && cross(sub(out[out.length - 1]!, out[out.length - 2]!), sub(p, out[out.length - 1]!)) <= 1e-12) out.pop(); out.push(p); }
    return out;
  };
  const lower = half(sorted), upper = half([...sorted].reverse());
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

/**
 * Of a landing where the way turns: how it is set, in the frame of the flight before it (along its way up from its
 * end, and across it, to its left). far, how deep past that end; from and to, its sides across. Each absent, its own.
 */
export interface LandingShape { far?: number; from?: number; to?: number }
/** A landing where the way turns, as it stands: its depth and sides in the frame of the flight before it, that frame, and the sides of its flights. */
export interface LandingBounds { near: number; far: number; from: number; to: number; origin: Point; u: Point; n: Point; flights: { from: number; to: number } }

/**
 * The rectangle of a landing where the way turns, in the frame of the flight before it: an L, the square of its corner,
 * as deep as the stair is wide; a U (ida y vuelta), the platform across both, that deep past the furthest of them. Its
 * depth and its sides as `shape` sets them; its sides never inside its flights, which it receives. A straight landing
 * (the gap between two flights in line) has none.
 */
export function landingBounds(before: StairRun, after: StairRun, width: number, shape: LandingShape = {}): LandingBounds | undefined {
  const a = runOutline(before, width), b = runOutline(after, width), { u, n } = runFrame(before), ub = runFrame(after).u, turn = u.x * ub.x + u.y * ub.y;
  if (turn > 0.5) return undefined;
  const along = (p: Point) => (p.x - before.end.x) * u.x + (p.y - before.end.y) * u.y, across = (p: Point) => (p.x - before.end.x) * n.x + (p.y - before.end.y) * n.y;
  const edges = [a[1]!, a[2]!, b[0]!, b[3]!], quarter = turn >= -0.5;
  const far = shape.far ?? (quarter ? width : Math.max(...edges.map(along)) + width);
  // An L reaches back from its second flight as deep as itself: the corner it turns at.
  const reached = quarter ? [...edges, add(b[0]!, ub, -far), add(b[3]!, ub, -far)] : edges;
  const flights = { from: Math.min(...edges.map(across)), to: Math.max(...edges.map(across)) };
  const from = Math.min(shape.from ?? Math.min(...reached.map(across)), flights.from), to = Math.max(shape.to ?? Math.max(...reached.map(across)), flights.to);
  return { near: Math.min(...edges.map(along)), far, from, to, origin: before.end, u, n, flights };
}

/** An edge of a landing: its far one, or a side across. */
export type LandingEdge = 'far' | 'from' | 'to';
/** Where an edge of a landing is in its frame: along the way up for its far edge, across for its sides. */
export const edgeAt = (bounds: LandingBounds, edge: LandingEdge) => bounds[edge];
/** How far along the way up (far) or across (a side) a point is in a landing's frame. */
export function edgeCoordinate(bounds: Pick<LandingBounds, 'origin' | 'u' | 'n'>, edge: LandingEdge, point: Point): number {
  const d = sub(point, bounds.origin), axis = edge === 'far' ? bounds.u : bounds.n;
  return d.x * axis.x + d.y * axis.y;
}

/**
 * The side of one of a landing's flights (0, the one before it; 1, the one after) that lies on one of its edges, and
 * which of its sides (+1, to its left; −1, to its right): the side that edge drags with it. None where the edge is
 * the landing's own.
 */
export function flightOnEdge(before: StairRun, after: StairRun, width: number, bounds: LandingBounds, edge: LandingEdge): { flight: 0 | 1; side: 1 | -1 } | undefined {
  const axis = edge === 'far' ? bounds.u : bounds.n, at = edgeAt(bounds, edge), tolerance = 1e-3 * width;
  for (const [flight, run] of [[0, before], [1, after]] as const) {
    const { u, n } = runFrame(run);
    // Its sides run along it: they lie on the edge only where it runs across the edge's axis.
    if (Math.abs(u.x * axis.x + u.y * axis.y) > 0.5) continue;
    for (const side of [1, -1] as const) if (Math.abs(edgeCoordinate(bounds, edge, add(run.start, n, side * width / 2)) - at) <= tolerance) return { flight, side };
  }
  return undefined;
}

/** A flight moved across itself (to its left, positive), its treads with it, as wide as it was. */
export function flightShifted<T extends StairRun>(run: T, offset: number): T {
  const { n } = runFrame(run);
  return { ...run, start: add(run.start, n, offset), end: add(run.end, n, offset) };
}

/** A point of a landing's frame: so far along the way up from its flight's end, so far across. */
export const landingPoint = (bounds: Pick<LandingBounds, 'origin' | 'u' | 'n'>, along: number, across: number): Point =>
  add(add(bounds.origin, bounds.u, along), bounds.n, across);

/** The landing between two flights: the rectangle of its bounds where the way turns, the gap between them where it goes on. */
export function landingOutline(before: StairRun, after: StairRun, width: number, shape?: LandingShape): Point[] {
  const bounds = landingBounds(before, after, width, shape);
  if (!bounds) { const a = runOutline(before, width), b = runOutline(after, width); return hull([a[1]!, a[2]!, b[0]!, b[3]!]); }
  return [landingPoint(bounds, bounds.near, bounds.from), landingPoint(bounds, bounds.far, bounds.from), landingPoint(bounds, bounds.far, bounds.to), landingPoint(bounds, bounds.near, bounds.to)];
}

/** Something a stair may rest on: an outline, by id. */
export interface StairObstacle { id: string; points: readonly Point[] }
export interface StairHit { id: string; point: Point; distance: number }

/** What a ray from `origin` along `direction` meets first, within `limit`: the outline, where and how far. */
export function firstHit(origin: Point, direction: Point, obstacles: readonly StairObstacle[], limit: number): StairHit | undefined {
  let best: StairHit | undefined;
  for (const obstacle of obstacles) obstacle.points.forEach((a, k) => {
    const b = obstacle.points[(k + 1) % obstacle.points.length]!, edge = sub(b, a), denominator = cross(direction, edge);
    if (Math.abs(denominator) < 1e-12) return;
    const t = cross(sub(a, origin), edge) / denominator, s = cross(sub(a, origin), direction) / denominator;
    if (t < -1e-9 || t > limit || s < -1e-9 || s > 1 + 1e-9) return;
    if (!best || t < best.distance) best = { id: obstacle.id, point: add(origin, direction, Math.max(0, t)), distance: Math.max(0, t) };
  });
  return best;
}

/** Inside an outline, or on its edges within a hair. */
export function insideOutline(point: Point, outline: readonly Point[], tolerance = 1e-9): boolean {
  let within = false;
  for (let k = 0, j = outline.length - 1; k < outline.length; j = k++) {
    const p = outline[k]!, q = outline[j]!, e = sub(q, p), length2 = e.x * e.x + e.y * e.y;
    if (length2 > 0) {
      const t = Math.max(0, Math.min(1, ((point.x - p.x) * e.x + (point.y - p.y) * e.y) / length2));
      if (Math.hypot(point.x - (p.x + e.x * t), point.y - (p.y + e.y * t)) <= tolerance) return true;
    }
    if ((p.y > point.y) !== (q.y > point.y) && point.x < (q.x - p.x) * (point.y - p.y) / (q.y - p.y) + p.x) within = !within;
  }
  return within;
}

import { edges, measureEntity, type GeometryEntity, type Point } from './geometry.js';
import { intersection } from './selection.js';

/** What a point can be taken from. `close` and `draft` come from the stroke being drawn. */
export type SnapKind = 'close' | 'draft' | 'endpoint' | 'intersection' | 'midpoint' | 'center' | 'perpendicular' | 'nearest' | 'grid' | 'axis';
/** The kinds a user chooses among. */
export const SNAP_KINDS = ['endpoint', 'intersection', 'midpoint', 'center', 'perpendicular', 'nearest', 'grid'] as const satisfies readonly SnapKind[];

export interface SnapSettings {
  enabled: boolean;
  kinds: readonly SnapKind[];
  /** X spacing in geometry units. Legacy square grids use this for both axes. */
  grid: number;
  gridY?: number;
}
export const DEFAULT_SNAP_SETTINGS: SnapSettings = { enabled: true, kinds: ['endpoint', 'intersection', 'midpoint', 'perpendicular', 'nearest'], grid: 1 };

export function gridSpacing(settings: Pick<SnapSettings, 'grid' | 'gridY'>): Point {
  return { x: settings.grid, y: settings.gridY ?? settings.grid };
}

export interface SnapCandidate { point: Point; kind: SnapKind }

/** Lower wins whatever the distance: a corner within reach is what is meant, not a line beside it. */
const RANK: Readonly<Record<SnapKind, number>> = { close: 0, draft: 1, endpoint: 1, intersection: 1, midpoint: 2, center: 3, perpendicular: 4, nearest: 5, grid: 6, axis: 7 };
/** These follow the pointer, so holding one would stop the point from moving. */
const MOVES_WITH_POINTER: ReadonlySet<SnapKind> = new Set<SnapKind>(['perpendicular', 'nearest', 'axis']);

export interface SnapQuery {
  tolerance: number;
  kinds: readonly SnapKind[];
  grid?: number;
  gridY?: number;
  /** Where the stroke comes from, for the perpendicular. */
  from?: Point;
  /** Candidates of the stroke itself. */
  extra?: readonly SnapCandidate[];
}

/** Candidates of a set of geometry, worked out once: a pointer move only compares distances. */
export class SnapIndex {
  private fixed: readonly SnapCandidate[] | undefined;
  private segments: readonly (readonly [Point, Point])[] | undefined;
  constructor(private readonly entities: readonly GeometryEntity[]) {}

  private prepare(): { fixed: readonly SnapCandidate[]; segments: readonly (readonly [Point, Point])[] } {
    if (this.fixed && this.segments) return { fixed: this.fixed, segments: this.segments };
    const fixed: SnapCandidate[] = [], segments: (readonly [Point, Point])[] = [];
    for (const entity of this.entities) {
      if (entity.hidden) continue;
      for (const point of entity.points) fixed.push({ point, kind: 'endpoint' });
      if (entity.closed) {
        // A contour without an area still has its corners and sides.
        try { fixed.push({ point: measureEntity(entity).centroid, kind: 'center' }); } catch { /* no centre to offer */ }
      }
      for (const segment of edges(entity)) {
        segments.push(segment);
        fixed.push({ point: { x: (segment[0].x + segment[1].x) / 2, y: (segment[0].y + segment[1].y) / 2 }, kind: 'midpoint' });
      }
    }
    const boxes = segments.map(([a, b]) => ({ minX: Math.min(a.x, b.x), maxX: Math.max(a.x, b.x), minY: Math.min(a.y, b.y), maxY: Math.max(a.y, b.y) }));
    // Sweep in X: only segments whose boxes overlap are tested, then in the order (i, j) of a full double loop, so the
    // points come out exactly as before.
    const order = boxes.map((_, i) => i).sort((p, q) => boxes[p]!.minX - boxes[q]!.minX);
    const pairs: [number, number][] = [];
    const active: number[] = [];
    for (const i of order) {
      const a = boxes[i]!;
      for (let k = active.length - 1; k >= 0; k--) if (boxes[active[k]!]!.maxX < a.minX) active.splice(k, 1);
      for (const j of active) {
        const b = boxes[j]!;
        if (a.minY > b.maxY || b.minY > a.maxY) continue;
        pairs.push(i < j ? [i, j] : [j, i]);
      }
      active.push(i);
    }
    pairs.sort((p, q) => p[0] - q[0] || p[1] - q[1]);
    for (const [i, j] of pairs) {
      const point = intersection(...segments[i]!, ...segments[j]!);
      if (point) fixed.push({ point, kind: 'intersection' });
    }
    this.fixed = fixed;
    this.segments = segments;
    return { fixed, segments };
  }

  /** Everything within reach, best first, without repeating a place. */
  query(point: Point, query: SnapQuery): readonly SnapCandidate[] {
    const { fixed, segments } = this.prepare();
    const wanted = new Set(query.kinds), found: SnapCandidate[] = [];
    const within = (candidate: Point) => Math.hypot(candidate.x - point.x, candidate.y - point.y) <= query.tolerance;
    const offer = (candidate: SnapCandidate) => { if (within(candidate.point)) found.push(candidate); };
    for (const candidate of query.extra ?? []) offer(candidate);
    for (const candidate of fixed) if (wanted.has(candidate.kind)) offer(candidate);
    if (wanted.has('nearest') || (wanted.has('perpendicular') && query.from)) {
      for (const segment of segments) {
        if (wanted.has('nearest')) offer({ point: closestOnSegment(segment, point), kind: 'nearest' });
        if (query.from && wanted.has('perpendicular')) {
          const foot = perpendicularFoot(segment, query.from);
          if (foot) offer({ point: foot, kind: 'perpendicular' });
        }
      }
    }
    if (wanted.has('grid') && query.grid !== undefined) {
      const { x, y } = gridSpacing({ grid: query.grid, ...(query.gridY !== undefined ? { gridY: query.gridY } : {}) });
      if (Number.isFinite(x) && Number.isFinite(y) && x > 0 && y > 0) {
        offer({ point: { x: Math.round(point.x / x) * x, y: Math.round(point.y / y) * y }, kind: 'grid' });
      }
    }
    if (wanted.has('axis')) { offer({ point: { x: 0, y: point.y }, kind: 'axis' }); offer({ point: { x: point.x, y: 0 }, kind: 'axis' }); }
    const distance = (candidate: SnapCandidate) => Math.hypot(candidate.point.x - point.x, candidate.point.y - point.y);
    found.sort((a, b) => RANK[a.kind] - RANK[b.kind] || distance(a) - distance(b));
    const reach = query.tolerance * 1e-9;
    return found.filter((candidate, index) => !found.slice(0, index).some((earlier) => Math.hypot(earlier.point.x - candidate.point.x, earlier.point.y - candidate.point.y) <= reach));
  }
}

function closestOnSegment([a, b]: readonly [Point, Point], point: Point): Point {
  const u = { x: b.x - a.x, y: b.y - a.y }, squared = u.x * u.x + u.y * u.y;
  const t = squared ? Math.min(1, Math.max(0, ((point.x - a.x) * u.x + (point.y - a.y) * u.y) / squared)) : 0;
  return { x: a.x + t * u.x, y: a.y + t * u.y };
}

function perpendicularFoot([a, b]: readonly [Point, Point], from: Point): Point | undefined {
  const u = { x: b.x - a.x, y: b.y - a.y }, squared = u.x * u.x + u.y * u.y;
  if (!squared) return undefined;
  const t = ((from.x - a.x) * u.x + (from.y - a.y) * u.y) / squared;
  return t < 0 || t > 1 ? undefined : { x: a.x + t * u.x, y: a.y + t * u.y };
}

export interface SnapRequest {
  index: SnapIndex;
  settings: SnapSettings;
  tolerance: number;
  /** How far a point already taken lets the pointer go before it lets go. */
  release: number;
  from?: Point;
  /** Keep the stroke along X or Y from `from`. */
  ortho?: boolean;
  extra?: readonly SnapCandidate[];
  /** Further limit to the kinds, from the tool in use. */
  only?: readonly SnapKind[];
}

export interface SnapResult {
  /** The point a click takes. */
  point: Point;
  /** What it was taken from; absent when the point is free. */
  target?: SnapCandidate;
  ortho: boolean;
  /** Other places within reach, which `cycle` goes through. */
  alternatives: number;
}

/** One pointer over the geometry: holds what it took, so it does not jump between points side by side. */
export class SnapTracker {
  private held: SnapCandidate | undefined;
  private chosen: SnapCandidate | undefined;
  private candidates: readonly SnapCandidate[] = [];

  reset(): void { this.held = undefined; this.chosen = undefined; this.candidates = []; }

  /** The next place within reach, kept until the pointer leaves it. */
  cycle(): void {
    if (this.candidates.length < 2) return;
    const current = this.chosen ?? this.held;
    const index = this.candidates.findIndex((candidate) => current && samePlace(candidate, current));
    this.chosen = this.candidates[(index + 1) % this.candidates.length];
  }

  resolve(raw: Point, request: SnapRequest): SnapResult {
    const ortho = !!(request.ortho && request.from);
    const point = ortho ? alongAxis(raw, request.from!) : raw;
    const finish = (target: SnapCandidate | undefined): SnapResult => ({
      point: target ? (ortho ? projected(target.point, request.from!, point) : target.point) : point,
      ...(target ? { target } : {}),
      ortho,
      alternatives: Math.max(0, this.candidates.length - 1),
    });
    if (!request.settings.enabled) { this.reset(); return finish(undefined); }
    const kinds = request.only ? request.settings.kinds.filter((kind) => request.only!.includes(kind)) : request.settings.kinds;
    this.candidates = request.index.query(point, { tolerance: request.tolerance, kinds, grid: request.settings.grid, ...(request.settings.gridY !== undefined ? { gridY: request.settings.gridY } : {}), ...(request.from ? { from: request.from } : {}), ...(request.extra ? { extra: request.extra } : {}) });
    const reachable = (candidate: SnapCandidate) => Math.hypot(candidate.point.x - point.x, candidate.point.y - point.y) <= request.release;
    if (this.chosen) {
      if (reachable(this.chosen)) return finish(this.chosen);
      this.chosen = undefined;
    }
    const best = this.candidates[0];
    const held = this.held;
    const keeps = held && reachable(held) && !MOVES_WITH_POINTER.has(held.kind) && kinds.concat('close', 'draft').includes(held.kind)
      && (!best || RANK[best.kind] >= RANK[held.kind]);
    if (keeps) return finish(held);
    this.held = best;
    return finish(best);
  }
}

const samePlace = (a: SnapCandidate, b: SnapCandidate) => a.kind === b.kind && Math.abs(a.point.x - b.point.x) < 1e-12 && Math.abs(a.point.y - b.point.y) < 1e-12;
const alongAxis = (point: Point, from: Point): Point => Math.abs(point.x - from.x) >= Math.abs(point.y - from.y) ? { x: point.x, y: from.y } : { x: from.x, y: point.y };
/** A target lines the stroke up with it; the stroke stays on its axis. */
const projected = (target: Point, from: Point, along: Point): Point => along.y === from.y ? { x: target.x, y: from.y } : { x: from.x, y: target.y };

export interface CoordinateContext {
  /** Where the stroke comes from: a bare length or `@` needs it. */
  from?: Point;
  /** Where the pointer is, which gives a bare length its direction. */
  toward?: Point;
  /** Geometry units of one typed length unit. */
  lengthFactor: number;
}

/** What is typed while drawing: `L` along the pointer, `x,y` absolute, `@dx,dy` relative, `@L<angle` in degrees. */
export function parseCoordinate(text: string, { from, toward, lengthFactor }: CoordinateContext): Point | undefined {
  const value = text.trim();
  const number = (part: string | undefined) => { const parsed = part === undefined || part.trim() === '' ? Number.NaN : Number(part); return Number.isFinite(parsed) ? parsed : undefined; };
  const relative = value.startsWith('@');
  const body = relative ? value.slice(1) : value;
  if (relative && !from) return undefined;
  if (body.includes('<')) {
    if (!relative) return undefined;
    const [length, angle] = body.split('<').map(number);
    if (length === undefined || angle === undefined) return undefined;
    return { x: from!.x + length * lengthFactor * Math.cos(angle * Math.PI / 180), y: from!.y + length * lengthFactor * Math.sin(angle * Math.PI / 180) };
  }
  if (/[,;]/.test(body)) {
    const parts = body.split(/[,;]/);
    if (parts.length !== 2) return undefined;
    const x = number(parts[0]), y = number(parts[1]);
    if (x === undefined || y === undefined) return undefined;
    const base = relative ? from! : { x: 0, y: 0 };
    return { x: base.x + x * lengthFactor, y: base.y + y * lengthFactor };
  }
  if (relative) return undefined;
  const length = number(body);
  if (length === undefined || !from || !toward) return undefined;
  const dx = toward.x - from.x, dy = toward.y - from.y, size = Math.hypot(dx, dy);
  if (!size) return undefined;
  return { x: from.x + dx / size * length * lengthFactor, y: from.y + dy / size * length * lengthFactor };
}

export interface SnapOptions {
  tolerance: number;
  grid?: number;
  gridY?: number;
  axes?: boolean;
  intersections?: boolean;
}
/** One point against a set of geometry, without a pointer to follow. */
export function snapPoint(point: Point, entities: readonly GeometryEntity[], options: SnapOptions): Point {
  const kinds: SnapKind[] = ['endpoint', 'midpoint', 'center', ...(options.intersections ? ['intersection' as const] : []), ...(options.grid ? ['grid' as const] : []), ...(options.axes ? ['axis' as const] : [])];
  return new SnapIndex(entities).query(point, { tolerance: options.tolerance, kinds, ...(options.grid ? { grid: options.grid } : {}), ...(options.gridY !== undefined ? { gridY: options.gridY } : {}) })[0]?.point ?? point;
}

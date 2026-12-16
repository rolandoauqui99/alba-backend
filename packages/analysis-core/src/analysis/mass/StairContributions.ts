import { stairStripLoads, type StairStrip } from '../stairs/StairLoads.js';
import type { FloorMassContribution, FloorMassGeometry, TaggedFloorGeometry } from './types.js';

type Point = { x: number; y: number };

/**
 * Where a stair rests: what carries it, by handle, and where on it, in plan. On a wall or a beam, the reaction is its
 * own; on a lintel (San Bartolomé, 2006: the central beam of axis A) or on the slab, it lies along the strip's width,
 * across it (`across`), and each wall that owns a part of the lintel, or of the slab, takes what of that width lies on
 * its part. `below`: an end at the floor under its storey, carried by that floor; under the first, by the ground.
 */
export interface StairSupport {
  handle: string;
  at: Point;
  on?: 'slab';
  across?: Point;
  below?: boolean;
}

/**
 * A stair on the storeys it rests on: its strip of a flight, as wide as it is, between the two supports that carry it.
 * Its dead load and its live load reach each support as the strip's reactions, at the point where it rests: the two
 * weigh as the whole stair, and stand where it does (the lever rule keeps its centre).
 */
export interface StairLoadItem {
  name: string;
  levels?: readonly string[];
  width: number;
  strip: StairStrip;
  start: StairSupport;
  end: StairSupport;
}

/** Of a support: who takes what share of its reaction, and where that share stands. */
interface Share { handle: string; tag: string | null; lintel?: string; fraction: number; at: Point }

/**
 * The weight of the stairs of a storey, on what carries them; the live load by the share the storey's metering takes.
 * `floor`: the ends on this storey's own supports, or (below) those of the storey above that rest on this floor.
 */
export function stairContributions(geometry: FloorMassGeometry, items: readonly StairLoadItem[], liveLoadFactor: number, floor: 'own' | 'below' = 'own'): FloorMassContribution[] {
  const owners = new Map([...geometry.walls, ...(geometry.frames ?? []).filter((frame) => frame.category === 'beam')].map((support) => [support.geometry.handle, support]));
  return items.flatMap((item) => {
    if (!(Number.isFinite(item.width) && item.width > 0)) throw new RangeError(`Escalera ${item.name}: su ancho debe ser positivo.`);
    const loads = stairStripLoads(item.strip);
    return ([['inicio', item.start, loads.start], ['fin', item.end, loads.end]] as const).flatMap(([side, support, reaction]): FloorMassContribution[] => {
      if (!!support.below !== (floor === 'below')) return [];
      return sharesOf(geometry, owners, item, support, side).flatMap((share): FloorMassContribution[] => {
        const width = item.width * share.fraction;
        const common = { itemName: item.name, sourceHandle: share.handle, sourceTag: share.tag, ...(share.lintel ? { lintel: share.lintel } : {}), centroid: share.at, planArea: width * loads.span / 2 };
        return [
          { ...common, kind: 'stair', weight: reaction.dead * width,
            calculation: { formula: 'reaccion_muerta * ancho', factors: [{ name: 'reaccion_muerta', value: reaction.dead, dimension: 'lineLoad' }, { name: 'ancho', value: width, dimension: 'length' }] } },
          { ...common, kind: 'live-load', weight: reaction.live * width * liveLoadFactor,
            calculation: { formula: 'reaccion_viva * ancho * participacion', factors: [{ name: 'reaccion_viva', value: reaction.live, dimension: 'lineLoad' },
              { name: 'ancho', value: width, dimension: 'length' }, { name: 'participacion', value: liveLoadFactor, dimension: 'dimensionless' }] } },
        ];
      });
    });
  });
}

/** Who takes a support's reaction: the wall or beam itself; along a lintel or the slab, each wall by what of the width lies on its part. */
function sharesOf(geometry: FloorMassGeometry, owners: ReadonlyMap<string, TaggedFloorGeometry>, item: StairLoadItem, support: StairSupport, side: string): Share[] {
  if (support.on !== 'slab') {
    const owner = owners.get(support.handle);
    if (owner) return [{ handle: owner.geometry.handle, tag: owner.tag, fraction: 1, at: support.at }];
  }
  const pieces = support.on === 'slab' ? geometry.slabs : geometry.lintels.filter((lintel) => lintel.role !== 'sill' && (lintel.sourceHandle ?? lintel.geometry.handle) === support.handle);
  if (!pieces.length) throw new Error(`Escalera ${item.name}: su apoyo de ${side} no es un muro, una viga, un dintel ni la losa de este nivel.`);
  if (!support.across) throw new Error(`Escalera ${item.name}: a su apoyo de ${side} le falta la dirección de su ancho.`);
  const length = Math.hypot(support.across.x, support.across.y), u = { x: support.across.x / length, y: support.across.y / length }, h = item.width / 2;
  const a = { x: support.at.x - u.x * h, y: support.at.y - u.y * h }, b = { x: support.at.x + u.x * h, y: support.at.y + u.y * h };
  // Each part takes what of the strip's width lies on it, where it lies; a width on the line between two, half each.
  const parts = pieces.map((piece) => ({ piece, ...overlap(a, b, piece.geometry.points) })).filter((part) => part.length > 1e-9 * item.width);
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  if (!(total > 0)) throw new Error(`Escalera ${item.name}: su apoyo de ${side} no cae sobre ${support.on === 'slab' ? 'la losa' : 'el dintel'} de este nivel.`);
  const byOwner = new Map<string, Share>();
  for (const { piece, length: own, middle } of parts) {
    const handle = piece.owner?.handle ?? piece.geometry.handle, fraction = own / total, previous = byOwner.get(handle);
    const sum = (previous?.fraction ?? 0) + fraction;
    const at = previous ? { x: (previous.at.x * previous.fraction + middle.x * fraction) / sum, y: (previous.at.y * previous.fraction + middle.y * fraction) / sum } : middle;
    byOwner.set(handle, { handle, tag: piece.owner?.tag ?? piece.tag, ...(support.on === 'slab' ? {} : { lintel: support.handle }), fraction: sum, at });
  }
  return [...byOwner.values()];
}

/** How much of the segment from a to b lies in a polygon, its edges with it, and the middle of that part. */
export function overlap(a: Point, b: Point, polygon: readonly Point[]): { length: number; middle: Point } {
  const d = { x: b.x - a.x, y: b.y - a.y }, span = Math.hypot(d.x, d.y), at = (t: number) => ({ x: a.x + d.x * t, y: a.y + d.y * t });
  if (!(span > 0) || polygon.length < 3) return { length: 0, middle: a };
  const cuts = [0, 1];
  polygon.forEach((p, k) => {
    const q = polygon[(k + 1) % polygon.length]!, e = { x: q.x - p.x, y: q.y - p.y }, denominator = d.x * e.y - d.y * e.x;
    const w = { x: p.x - a.x, y: p.y - a.y };
    if (Math.abs(denominator) > 1e-15 * span * Math.hypot(e.x, e.y)) {
      const t = (w.x * e.y - w.y * e.x) / denominator, s = (w.x * d.y - w.y * d.x) / denominator;
      if (t > 0 && t < 1 && s >= -1e-12 && s <= 1 + 1e-12) cuts.push(t);
    } else for (const v of [p, q]) {
      // Along the edge: its ends where they fall on the segment.
      const t = ((v.x - a.x) * d.x + (v.y - a.y) * d.y) / (span * span);
      if (t > 0 && t < 1) cuts.push(t);
    }
  });
  cuts.sort((x, y) => x - y);
  let length = 0, mx = 0, my = 0;
  for (let k = 0; k + 1 < cuts.length; k++) {
    const t0 = cuts[k]!, t1 = cuts[k + 1]!;
    if (t1 - t0 <= 1e-12 || !inside(at((t0 + t1) / 2), polygon, 1e-9 * span)) continue;
    const piece = (t1 - t0) * span, middle = at((t0 + t1) / 2);
    length += piece; mx += middle.x * piece; my += middle.y * piece;
  }
  return { length, middle: length > 0 ? { x: mx / length, y: my / length } : a };
}

/** Inside a polygon, or on its edges within `tolerance`. */
function inside(point: Point, polygon: readonly Point[], tolerance: number): boolean {
  let within = false;
  for (let k = 0, j = polygon.length - 1; k < polygon.length; j = k++) {
    const p = polygon[k]!, q = polygon[j]!, e = { x: q.x - p.x, y: q.y - p.y }, length = Math.hypot(e.x, e.y);
    if (length > 0) {
      const t = Math.max(0, Math.min(1, ((point.x - p.x) * e.x + (point.y - p.y) * e.y) / (length * length)));
      if (Math.hypot(point.x - (p.x + e.x * t), point.y - (p.y + e.y * t)) <= tolerance) return true;
    }
    if ((p.y > point.y) !== (q.y > point.y) && point.x < (q.x - p.x) * (point.y - p.y) / (q.y - p.y) + p.x) within = !within;
  }
  return within;
}

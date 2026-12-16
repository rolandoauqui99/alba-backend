import type { BimBeam, BimFloor, Point2 } from './bim.js';

/** Rings sometimes repeat their first point at the end. */
export const openRing = (ring: readonly Point2[]) => ring.length > 3 && ring[0]!.x === ring.at(-1)!.x && ring[0]!.y === ring.at(-1)!.y ? ring.slice(0, -1) : ring;
export const ringArea = (ring: readonly Point2[]) => Math.abs(ring.reduce((sum, p, n) => { const q = ring[(n + 1) % ring.length]!; return sum + p.x * q.y - q.x * p.y; }, 0) / 2);
export const insideRing = (ring: readonly Point2[], p: Point2) => {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const a = ring[i]!, b = ring[j]!; if ((a.y > p.y) !== (b.y > p.y) && p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x) hit = !hit; }
  return hit;
};
/** A slab's area, its holes taken out. */
export const netArea = (floor: BimFloor) => ringArea(openRing(floor.outline)) - floor.holes.reduce((sum, hole) => sum + ringArea(openRing(hole)), 0);

/**
 * The concrete of a slab as the Norma Técnica de Metrados measures it: its net area by its thickness; an aligerado's by
 * its whole height, as if solid, less its blocks (OE.2.3.9.2).
 */
export function slabConcrete(floor: BimFloor): number {
  const ribbed = floor.data?.ribbed;
  return netArea(floor) * (ribbed?.height ?? floor.thickness) - (ribbed && floor.data?.blocks ? floor.data.blocks * ribbed.blockVolume : 0);
}

/** The concrete under an aligerado's topping that is not in its ribs: as a slab of its own, its loops and how thick. */
export interface RibbedFill { loops: Point2[][]; thickness: number }

const dot = (p: Point2, axis: Point2) => p.x * axis.x + p.y * axis.y;
const TOUCH = 1e-3;

/** Whether two convex polygons overlap with some area: no edge of either parts them (separating axes). */
function overlapping(a: readonly Point2[], b: readonly Point2[]): boolean {
  for (const ring of [a, b]) {
    for (let n = 0; n < ring.length; n++) {
      const p = ring[n]!, q = ring[(n + 1) % ring.length]!, normal = { x: q.y - p.y, y: p.x - q.x };
      const project = (points: readonly Point2[]) => points.map((point) => dot(point, normal));
      const [one, two] = [project(a), project(b)];
      if (Math.max(...one) <= Math.min(...two) + 1e-9 || Math.max(...two) <= Math.min(...one) + 1e-9) return false;
    }
  }
  return true;
}

/**
 * Where only whole blocks go, what is left of each bay is cast solid: the concrete of the aligerado less its topping and
 * its ribs. Drawn under the topping between the ribs, at both ends of the bays, as deep into each as it takes: the
 * solid ends by the supports. A bay that would run into what stands there (a column, `around`, convex) or out of the
 * slab is left without, the others the deeper. Undefined for a slab that is not an aligerado or has nothing left over.
 */
export function ribbedFill(floor: BimFloor, beams: readonly BimBeam[], around: readonly (readonly Point2[])[] = []): RibbedFill | undefined {
  const ribbed = floor.data?.ribbed, ribs = beams.filter((beam) => beam.role === 'vigueta' && beam.id.startsWith(`${floor.id}/`));
  if (!ribbed || !ribs.length) return undefined;
  const thickness = ribbed.height - floor.thickness;
  const ribConcrete = ribs.reduce((sum, rib) => sum + rib.width * rib.depth * Math.hypot(rib.end.x - rib.start.x, rib.end.y - rib.start.y), 0);
  const left = slabConcrete(floor) - netArea(floor) * floor.thickness - ribConcrete;
  if (!(thickness > 0) || !(left > 1e-9)) return undefined;
  const first = ribs[0]!, length = Math.hypot(first.end.x - first.start.x, first.end.y - first.start.y);
  const along = { x: (first.end.x - first.start.x) / length, y: (first.end.y - first.start.y) / length }, across = { x: -along.y, y: along.x };
  const outline = openRing(floor.outline), holes = floor.holes.map(openRing);
  const span = outline.map((p) => dot(p, along)), width = outline.map((p) => dot(p, across));
  const from = Math.min(...span), to = Math.max(...span), low = Math.min(...width), high = Math.max(...width);
  const point = (u: number, v: number): Point2 => ({ x: u * along.x + v * across.x, y: u * along.y + v * across.y });
  const inSlab = (p: Point2) => insideRing(outline, p) && !holes.some((hole) => insideRing(hole, p));
  // At each end, the bays between the ribs that reach it, and those at the edges.
  type Bay = { end: number; inward: 1 | -1; a: number; b: number };
  let bays: Bay[] = ([[from, 1], [to, -1]] as const).flatMap(([end, inward]) => {
    const reaching = ribs.filter((rib) => Math.abs((inward > 0 ? Math.min : Math.max)(dot(rib.start, along), dot(rib.end, along)) - end) < TOUCH)
      .map((rib) => ({ at: dot(rib.start, across), half: rib.width / 2 })).sort((x, y) => x.at - y.at);
    const edges = [low, ...reaching.flatMap((rib) => [rib.at - rib.half, rib.at + rib.half]), high];
    return edges.flatMap((a, n) => n % 2 === 0 && edges[n + 1]! - a > TOUCH ? [{ end, inward, a, b: edges[n + 1]! }] : []);
  });
  const loopOf = ({ end, inward, a, b }: Bay, deep: number) => [point(end, a), point(end, b), point(end + inward * deep, b), point(end + inward * deep, a)];
  // In the slab, its corners just within it, and clear of what stands there.
  const fits = (bay: Bay, deep: number) => {
    const inset = loopOf({ ...bay, end: bay.end + bay.inward * TOUCH, a: bay.a + TOUCH, b: bay.b - TOUCH }, Math.max(deep - 2 * TOUCH, deep / 2));
    return inset.every(inSlab) && !holes.some((hole) => hole.some((p) => insideRing(inset, p))) && !around.some((shape) => overlapping(inset, shape));
  };
  for (;;) {
    const bayWidth = bays.reduce((sum, bay) => sum + bay.b - bay.a, 0);
    if (!(bayWidth > 0)) return undefined;
    const deep = Math.min(left / thickness / bayWidth, (to - from) / 2), kept = bays.filter((bay) => fits(bay, deep));
    if (kept.length === bays.length) return { loops: bays.map((bay) => loopOf(bay, deep)), thickness };
    bays = kept;
  }
}

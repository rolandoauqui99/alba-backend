import { PolygonOps } from '@app-alba/analysis-core/analysis/PolygonOps';
import type { BimBeam, BimFloor, BimModel, BimSite, BimWall, Point2 } from '../../../shared/bim.js';
import { insideRing, netArea, openRing, ringArea } from '../../../shared/ribbedSlab.js';

/**
 * The earthworks of a foundation as the Norma Técnica de Metrados (R.D. N° 073-2010-VIVIENDA/VMCS-DNC) measures them:
 * - OE.2.1.2 excavaciones: «largo por ancho por altura de la excavación … siendo la altura medida desde el nivel de fondo
 *   de cimentación del elemento hasta el nivel de terreno»; where a blinding is laid at the bottom of the excavation, the
 *   excavation is that much deeper;
 * - OE.2.1.4.1 relleno con material propio: «el volumen de excavación, menos el volumen de concreto que ocupa el
 *   cimiento»: the footing, the blinding, and the sobrecimientos and columns on it up to the ground;
 * - OE.2.1.6 eliminación de material excedente: what was dug less what fills it back, «afectada por el esponjamiento»;
 * - OE.2.1.5 nivelación interior y apisonado: «el área efectiva por cortar o rellenar comprendida entre los elementos de
 *   fundación»: each room the footings and the foundation beams close between them, to the faces of the sobrecimientos
 *   round it, where the ground is levelled;
 * - OE.2.2.3 solados: their area, «contada hasta 5cm de la cara vertical del elemento estructural» on them.
 * Each footing ring is dug as wide as it is cast against the soil; a foundation beam, where it runs out of the footings.
 */
export interface Earthwork { excavation: number; buried: number; blinding: number; depth: number }

/** Past the vertical faces of what stands on it, the blinding: m. */
export const BLINDING_PAST = 0.05;
/** How finely a beam's axis is followed to tell what of it is out of the footings: m. */
const STEP = 0.005;

const length = (item: { start: Point2; end: Point2 }) => Math.hypot(item.end.x - item.start.x, item.end.y - item.start.y);

/**
 * A ring's area grown by d on every side, its corners mitred: A + P·d + d²·Σ tan(θ/2), θ the turn at each corner,
 * positive where it turns as the ring runs round (out of a convex corner), negative into a re-entrant one.
 */
export function grownArea(ring: readonly Point2[], d: number): number {
  const points = openRing(ring), n = points.length;
  let area = 0, perimeter = 0, corners = 0;
  for (let i = 0; i < n; i++) {
    const a = points[i]!, b = points[(i + 1) % n]!;
    area += a.x * b.y - b.x * a.y; perimeter += Math.hypot(b.x - a.x, b.y - a.y);
  }
  const sense = Math.sign(area);
  for (let i = 0; i < n; i++) {
    const a = points[(i - 1 + n) % n]!, b = points[i]!, c = points[(i + 1) % n]!;
    const turn = Math.atan2((b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x), (b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y)) * sense;
    corners += Math.tan(turn / 2);
  }
  return Math.abs(area) / 2 + perimeter * d + corners * d * d;
}

/** A footing's blinding: its outline grown by 5 cm, its holes shrunk by as much. */
export const blindingArea = (footing: BimFloor) => grownArea(footing.outline, BLINDING_PAST) - footing.holes.reduce((sum, hole) => sum + grownArea(hole, -BLINDING_PAST), 0);

/** How far from a room's side the axis of a sobrecimiento along it may be: past this, it is not the one bounding it. m. */
const SIDE_REACH = 1;
/** How far off parallel a sobrecimiento may run and still be along a side: the sine of the angle. */
const PARALLEL = 0.02;

/**
 * Where a room's sides are, moved out to the faces of the sobrecimientos along them: each side by the distance from it
 * to the face of the sobrecimiento parallel to it on its outer side, overlapping it; a side none runs along, closed
 * by a foundation beam as under a doorway, stays. The room's corners where its moved sides meet.
 */
export function levelledRoom(room: readonly Point2[], plinths: readonly BimWall[]): Point2[] {
  let ring = [...openRing(room)];
  // Counter-clockwise, the outer side of each side is to its right.
  if (ring.reduce((sum, p, i) => { const q = ring[(i + 1) % ring.length]!; return sum + p.x * q.y - q.x * p.y; }, 0) < 0) ring = ring.reverse();
  const n = ring.length, sides = ring.map((a, i) => {
    const b = ring[(i + 1) % n]!, run = Math.hypot(b.x - a.x, b.y - a.y), u = { x: (b.x - a.x) / run, y: (b.y - a.y) / run }, out = { x: u.y, y: -u.x };
    const offsets = plinths.flatMap((wall) => {
      const w = { x: wall.end.x - wall.start.x, y: wall.end.y - wall.start.y }, length = Math.hypot(w.x, w.y);
      if (!(length > 0) || Math.abs(u.x * w.y - u.y * w.x) / length > PARALLEL) return [];
      const middle = { x: (wall.start.x + wall.end.x) / 2, y: (wall.start.y + wall.end.y) / 2 }, gap = (middle.x - a.x) * out.x + (middle.y - a.y) * out.y;
      const along = [wall.start, wall.end].map((p) => (p.x - a.x) * u.x + (p.y - a.y) * u.y), overlap = Math.min(run, Math.max(...along)) - Math.max(0, Math.min(...along));
      return gap > 0 && gap <= SIDE_REACH && overlap > 0 ? [Math.max(0, gap - wall.thickness / 2)] : [];
    });
    const by = offsets.length ? Math.min(...offsets) : 0;
    return { point: { x: a.x + out.x * by, y: a.y + out.y * by }, u };
  });
  // Each corner where the side before it and the side after it, moved, meet.
  return sides.map((side, i) => {
    const before = sides[(i - 1 + n) % n]!, cross = before.u.x * side.u.y - before.u.y * side.u.x;
    if (Math.abs(cross) < 1e-9) return side.point;
    const t = ((side.point.x - before.point.x) * side.u.y - (side.point.y - before.point.y) * side.u.x) / cross;
    return { x: before.point.x + before.u.x * t, y: before.point.y + before.u.y * t };
  });
}

/** Rooms closed by the foundation, each to the faces of the sobrecimientos round it, as levelledRoom has it: m². */
export const levellingArea = (rooms: readonly (readonly Point2[])[], plinths: readonly BimWall[]) => rooms.reduce((sum, room) => sum + Math.abs(ringArea(levelledRoom(room, plinths))), 0);

/** A beam's plan: the rectangle of its width along its axis. */
function beamPlan(beam: BimBeam): Point2[] {
  const run = length(beam), half = beam.width / 2, nx = -(beam.end.y - beam.start.y) / run * half, ny = (beam.end.x - beam.start.x) / run * half;
  return [{ x: beam.start.x + nx, y: beam.start.y + ny }, { x: beam.end.x + nx, y: beam.end.y + ny }, { x: beam.end.x - nx, y: beam.end.y - ny }, { x: beam.start.x - nx, y: beam.start.y - ny }];
}

/** The rooms the foundation closes: the holes of the footings, and those the footings and foundation beams close as one. */
export function foundationRooms(model: BimModel): Point2[][] {
  const beams = model.beams.filter((beam) => beam.role === 'cimentacion' && length(beam) > 0);
  // Each hole of the union of their outlines is a room, and so is each a footing closes on its own: its outline, in
  // the union, covers it.
  const closed = PolygonOps.unionRegions([...model.footings.map((footing) => [...openRing(footing.outline)]), ...beams.map(beamPlan)]).flatMap(({ holes }) => holes);
  return [...closed, ...model.footings.flatMap((footing) => footing.holes)].map((hole) => [...openRing(hole)]).filter((hole) => hole.length >= 3);
}

/** How much of a beam's axis runs out of the footings: m. */
export function outsideLength(beam: BimBeam, footings: readonly BimFloor[]): number {
  const rings = footings.map((footing) => ({ outline: openRing(footing.outline), holes: footing.holes.map(openRing) }));
  const inFooting = (p: Point2) => rings.some((ring) => insideRing(ring.outline, p) && !ring.holes.some((hole) => insideRing(hole, p)));
  const total = length(beam), steps = Math.max(1, Math.ceil(total / STEP));
  let out = 0;
  for (let i = 0; i < steps; i++) {
    const t = (i + 0.5) / steps;
    if (!inFooting({ x: beam.start.x + (beam.end.x - beam.start.x) * t, y: beam.start.y + (beam.end.y - beam.start.y) * t })) out++;
  }
  return total * out / steps;
}

/**
 * The earthworks of each footing and of each foundation beam where it runs out of them: what is dug, the concrete
 * buried in it, the blinding at its bottom and how deep it is. Keyed as the metering keys its elements.
 */
export function earthworks(model: BimModel, site: BimSite): Map<string, Earthwork> {
  const elevation = new Map(model.levels.map((level) => [level.id, level.elevation])), blinding = site.blinding ?? 0, out = new Map<string, Earthwork>();
  const rings = model.footings.map((footing) => ({ footing, outline: openRing(footing.outline), holes: footing.holes.map(openRing) }));
  const ringOf = (p: Point2) => rings.find((ring) => insideRing(ring.outline, p) && !ring.holes.some((hole) => insideRing(hole, p)))?.footing;
  // Below the ground, of what rises from the footing's top: as high as it is buried.
  const buriedOf = (base: number, height: number) => Math.max(0, Math.min(height, site.ground - base));
  const plinths = model.walls.filter((item) => item.role === 'sobrecimiento');
  for (const footing of model.footings) {
    const top = elevation.get(footing.level) ?? 0, bottom = top - footing.thickness, area = netArea(footing), depth = site.ground - bottom + blinding;
    if (!(depth > 0)) continue;
    out.set(`footing:${footing.id}`, { excavation: area * depth, buried: area * (Math.min(footing.thickness, site.ground - bottom) + blinding), blinding: blinding ? blindingArea(footing) : 0, depth });
  }
  // The sobrecimientos and columns standing on each footing, up to the ground.
  const onFooting = (p: Point2, volume: number) => { const footing = ringOf(p), work = footing && out.get(`footing:${footing.id}`); if (work && volume > 0) work.buried += volume; };
  for (const wall of plinths) {
    const base = elevation.get(wall.base) ?? 0;
    onFooting({ x: (wall.start.x + wall.end.x) / 2, y: (wall.start.y + wall.end.y) / 2 }, length(wall) * wall.thickness * buriedOf(base, wall.height));
  }
  for (const column of model.columns) {
    const base = elevation.get(column.base) ?? 0, top = elevation.get(column.top) ?? 0;
    if (!model.footings.some((footing) => footing.level === column.base)) continue;
    onFooting(column.at, column.size.x * column.size.y * buriedOf(base, top - base));
  }
  // A foundation beam out of the footings is dug for on its own, as wide as it is.
  for (const beam of model.beams.filter((item) => item.role === 'cimentacion')) {
    const run = outsideLength(beam, model.footings), bottom = beam.top - beam.depth, depth = site.ground - bottom + blinding;
    if (!(run > 0) || !(depth > 0)) continue;
    out.set(`beam:${beam.id}`, { excavation: run * beam.width * depth, buried: run * beam.width * (Math.min(beam.depth, site.ground - bottom) + blinding), blinding: blinding ? run * (beam.width + 2 * BLINDING_PAST) : 0, depth });
  }
  return out;
}

/** OE.2.1.5: the area levelled within the foundation, each room it closes to the faces of its sobrecimientos. m². */
export const interiorLevelling = (model: BimModel) => levellingArea(foundationRooms(model), model.walls.filter((item) => item.role === 'sobrecimiento'));

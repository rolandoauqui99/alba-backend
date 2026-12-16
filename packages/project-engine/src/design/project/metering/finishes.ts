import { PolygonOps } from '@app-alba/analysis-core/analysis/PolygonOps';
import type { BimColumn, BimModel, Point2 } from '../../../shared/bim.js';
import { insideRing, openRing, ringArea } from '../../../shared/ribbedSlab.js';

/**
 * The finishes of a storey as the Norma Técnica de Metrados (R.D. N° 073-2010-VIVIENDA/VMCS-DNC) measures them, from
 * what the model has of it:
 * - its rooms: the holes the walls, columns and beams of the storey close between them in plan, «las caras laterales sin
 *   revestir de las paredes o vigas que la limitan» (OE.3.3.3), under its slab; as much floor there, «el área comprendida
 *   entre los muros sin revestir» (OE.3.4.1, OE.2.2.9), where a beam spans an opening no wall closes. Rooms under 0.25 m²
 *   are not rooms: the norm leaves holes as small in;
 * - each face of a wall, a column or a beam inside, where it looks under the storey's slab; outside, where it looks out
 *   from under it; none where it is against something else;
 * - walls by their net area, the openings taken out (OE.3.2.1); columns by their free faces from the floor to the slab
 *   (OE.3.2.5); beams by what is seen of them under the slab (OE.3.2.6): their outer side whole, an inner side below the
 *   slab, the soffit where they stand on no wall: a lintel's is the head of its opening's reveal;
 * - the reveals by the perimeter of each opening: a door's with no sill (OE.3.2.11). An opening drawn in a wall by its
 *   own perimeter; one left between two pieces of wall under a lintel, by its head, the lintel's soffit, and by each
 *   side where it is a wall's end: a column's face there is the column's plaster already.
 */
export type Onto = 'room' | 'open' | 'solid';
/** A wall's faces: the net area of each, inside and outside in all; what its left and its right face look onto as it runs. */
export interface WallFinish { face: number; looks: readonly [Onto, Onto]; inside: number; outside: number }
export interface StoreyFinish { level: string; first: boolean; area: number }

/** Rooms smaller than this are holes the norm does not take out: m². */
const SMALLEST_ROOM = 0.25;
/** How far off a face a point is taken to tell what it looks onto: m. */
const PROBE = 0.05;
/** An opening this close to the floor is a door: it has no sill. m. */
const DOOR = 0.01;

const length = (item: { start: Point2; end: Point2 }) => Math.hypot(item.end.x - item.start.x, item.end.y - item.start.y);
/** A member's plan: the rectangle of its width along its axis. */
export function plan(item: { start: Point2; end: Point2 }, width: number): Point2[] {
  const run = length(item), nx = -(item.end.y - item.start.y) / run * width / 2, ny = (item.end.x - item.start.x) / run * width / 2;
  return [{ x: item.start.x + nx, y: item.start.y + ny }, { x: item.end.x + nx, y: item.end.y + ny }, { x: item.end.x - nx, y: item.end.y - ny }, { x: item.start.x - nx, y: item.start.y - ny }];
}
const columnPlan = (column: BimColumn): Point2[] => {
  const { at, size } = column;
  return [{ x: at.x - size.x / 2, y: at.y - size.y / 2 }, { x: at.x + size.x / 2, y: at.y - size.y / 2 }, { x: at.x + size.x / 2, y: at.y + size.y / 2 }, { x: at.x - size.x / 2, y: at.y + size.y / 2 }];
};

/** A storey's plan of what stands in it, and what a point of it is: in a room, in the open, or in something. */
export class StoreyPlan {
  private readonly regions: { outer: Point2[]; holes: Point2[][] }[];
  public constructor(pieces: readonly (readonly Point2[])[]) {
    this.regions = pieces.length ? PolygonOps.unionRegions(pieces.map((piece) => [...piece])).map(({ outer, holes }) => ({ outer: [...openRing(outer)], holes: holes.map((hole) => [...openRing(hole)]) })) : [];
  }
  /** The rooms it closes. */
  public rooms(): Point2[][] { return this.regions.flatMap(({ holes }) => holes).filter((hole) => ringArea(hole) >= SMALLEST_ROOM); }
  public onto(p: Point2): 'room' | 'open' | 'solid' {
    for (const { outer, holes } of this.regions) {
      if (!insideRing(outer, p)) continue;
      const hole = holes.find((ring) => insideRing(ring, p));
      return hole ? (ringArea(hole) >= SMALLEST_ROOM ? 'room' : 'solid') : 'solid';
    }
    return 'open';
  }
}

/** Off the middle of a member, on each of its sides, just past its face: left and right as it runs. */
function sides(item: { start: Point2; end: Point2 }, width: number): [Point2, Point2] {
  const run = length(item), mid = { x: (item.start.x + item.end.x) / 2, y: (item.start.y + item.end.y) / 2 }, off = width / 2 + PROBE;
  const n = { x: -(item.end.y - item.start.y) / run, y: (item.end.x - item.start.x) / run };
  return [{ x: mid.x + n.x * off, y: mid.y + n.y * off }, { x: mid.x - n.x * off, y: mid.y - n.y * off }];
}

/** The storeys of the model: the level each stands on, the one it rises to and how deep the slab over it is. */
export function storeys(model: BimModel) {
  const sorted = [...model.levels].sort((a, b) => a.elevation - b.elevation);
  const slab = (level: string) => Math.max(0, ...model.floors.filter((floor) => floor.level === level).map((floor) => floor.data?.ribbed?.height ?? floor.thickness));
  const bases = new Set(model.walls.filter((wall) => wall.role !== 'sobrecimiento').map((wall) => wall.base));
  return sorted.flatMap((level, n) => {
    const top = sorted[n + 1];
    if (!top || !bases.has(level.id)) return [];
    return [{ base: level.id, top: top.id, height: top.elevation - level.elevation, slab: slab(top.id), first: n === sorted.findIndex((item) => bases.has(item.id)) }];
  });
}

export interface Finishes {
  walls: Map<string, WallFinish & { concrete: boolean; reveals: number }>;
  columns: Map<string, number>;
  beams: Map<string, number>;
  /** The reveals of the openings under each lintel: m. */
  lintels: Map<string, number>;
  rooms: StoreyFinish[];
}

/** The finishes of every storey of the model, each element's by its id and each storey's rooms. */
export function finishes(model: BimModel): Finishes {
  const out: Finishes = { walls: new Map(), columns: new Map(), beams: new Map(), lintels: new Map(), rooms: [] };
  for (const storey of storeys(model)) {
    const walls = model.walls.filter((wall) => wall.base === storey.base && wall.role !== 'sobrecimiento' && length(wall) > 0);
    const columns = model.columns.filter((column) => column.top === storey.top);
    const beams = model.beams.filter((beam) => beam.level === storey.top && (beam.role === 'viga' || beam.role === 'solera' || beam.role === 'dintel') && length(beam) > 0);
    const standing = new StoreyPlan([...walls.map((wall) => plan(wall, wall.thickness)), ...columns.map(columnPlan)]);
    const covered = new StoreyPlan([...walls.map((wall) => plan(wall, wall.thickness)), ...columns.map(columnPlan), ...beams.map((beam) => plan(beam, beam.width))]);
    const underSlab = (p: Point2) => model.floors.some((floor) => floor.level === storey.top && insideRing(openRing(floor.outline), p));
    // What a face looks onto: something against it, the inside under the slab, or the outside.
    const looksOnto = (p: Point2): Onto => standing.onto(p) === 'solid' ? 'solid' : underSlab(p) ? 'room' : 'open';
    for (const wall of walls) {
      const openings = (wall.openings ?? []).map((opening) => ({ width: length(opening), height: opening.top - opening.bottom, door: opening.bottom < DOOR }));
      const face = length(wall) * wall.height - openings.reduce((sum, opening) => sum + opening.width * opening.height, 0);
      const [left, right] = sides(wall, wall.thickness), looks = [looksOnto(left), looksOnto(right)] as const;
      out.walls.set(wall.id, { face, looks, inside: looks.filter((side) => side === 'room').length * face, outside: looks.filter((side) => side === 'open').length * face, concrete: wall.material === 'concrete',
        reveals: openings.reduce((sum, opening) => sum + opening.width + 2 * opening.height + (opening.door ? 0 : opening.width), 0) });
    }
    // A column from the floor to the slab, on each face not against a wall.
    const clear = Math.max(0, storey.height - storey.slab);
    for (const column of columns) {
      const { at, size } = column, faces = [[{ x: at.x + size.x / 2 + PROBE, y: at.y }, size.y], [{ x: at.x - size.x / 2 - PROBE, y: at.y }, size.y], [{ x: at.x, y: at.y + size.y / 2 + PROBE }, size.x], [{ x: at.x, y: at.y - size.y / 2 - PROBE }, size.x]] as const;
      out.columns.set(column.id, faces.reduce((sum, [p, width]) => sum + (looksOnto(p) === 'solid' ? 0 : width * clear), 0));
    }
    // A beam as it is seen under the slab: its outer side whole, an inner one below the slab; its soffit where no wall holds it.
    for (const beam of beams) {
      const run = length(beam), mid = { x: (beam.start.x + beam.end.x) / 2, y: (beam.start.y + beam.end.y) / 2 };
      const faces = sides(beam, beam.width).reduce((sum, p) => { const onto = looksOnto(p); return sum + (onto === 'open' ? beam.depth : onto === 'room' ? Math.max(0, beam.depth - storey.slab) : 0) * run; }, 0);
      const soffit = beam.role === 'viga' && standing.onto(mid) !== 'solid' ? beam.width * run : 0;
      out.beams.set(beam.id, faces + soffit);
    }
    // The openings under the lintels: their heads, and their sides where a wall ends there, from the floor to the lintel.
    const base = model.levels.find((level) => level.id === storey.base)?.elevation ?? 0;
    const inColumn = (p: Point2) => columns.some((column) => Math.abs(p.x - column.at.x) <= column.size.x / 2 && Math.abs(p.y - column.at.y) <= column.size.y / 2);
    for (const lintel of beams.filter((beam) => beam.role === 'dintel')) {
      const run = length(lintel), u = { x: (lintel.end.x - lintel.start.x) / run, y: (lintel.end.y - lintel.start.y) / run }, height = Math.max(0, lintel.top - lintel.depth - base);
      const ends = [{ x: lintel.start.x - u.x * PROBE, y: lintel.start.y - u.y * PROBE }, { x: lintel.end.x + u.x * PROBE, y: lintel.end.y + u.y * PROBE }];
      out.lintels.set(lintel.id, run + ends.filter((p) => standing.onto(p) === 'solid' && !inColumn(p)).length * height);
    }
    const rooms = covered.rooms().filter((room) => underSlab({ x: room.reduce((s, p) => s + p.x, 0) / room.length, y: room.reduce((s, p) => s + p.y, 0) / room.length }));
    out.rooms.push({ level: storey.top, first: storey.first, area: rooms.reduce((sum, room) => sum + ringArea(room), 0) });
  }
  return out;
}


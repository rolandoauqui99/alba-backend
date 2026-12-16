import { PolygonOps } from '@app-alba/analysis-core/analysis/PolygonOps';
import type { Point } from '@app-alba/editor-core';
import { physicalLevels } from '../buildingLevels.js';
import { measured, planObjects, sameTag } from '../geometry.js';
import { isOnLevel } from '../objectLevels.js';
import type { ConfinementElementRecord, ProjectSettings } from '../ProjectDocument.js';
import { floorAboveGroundOf, soilOf } from './soil.js';
import { fromDesign } from '../designUnits.js';

/**
 * Where the foundation designed under each wall of the first storey stands, whatever draws it: the model on screen
 * and the BIM model. In metres, in the plan's own coordinates, heights from the base of the building.
 *
 * - The footing runs the whole wall, under its columns too, as the trench is dug and cast. At an end free of other
 *   walls it runs on by as much as it stands out of the wall on either side; at an end that meets the footing of a wall
 *   across, as far as that footing's outer edge and no farther, so that a T or an L closes without one footing standing
 *   out of the other. Where footings cross they are one: their plan is the union of them all, a ring with its holes
 *   where they close a room.
 * - Its base is at the depth of foundation Df below the natural ground (E.050 26.1), which lies below the finished
 *   floor, the base of the building, by as much as the project sets; its top is its thickness above.
 * - The sobrecimiento stands on it along the wall, centred on its axis, up to the finished floor, where the masonry begins.
 * - A foundation beam runs in the footing of the wall across it ties, along that wall's axis, from where the two meet to
 *   the far end of its longer arm, its base at the base of the footing.
 */

/** Heights to the tenth of a millimetre: sums of metres leave a residue no drawing should carry. */
const tenth = (metres: number) => Math.round(metres * 1e4) / 1e4;
/** The foundation of one wall, as designed. */
export interface WallFoundation {
  wallId: string; levelId: string; record: ConfinementElementRecord; footing: readonly Point[]; plinth: { center: Point; axis: Point; length: number; width: number };
  /** Its footing along the wall's axis, from its centre: where each end is, and whether it meets the footing of a wall across there. */
  along: { from: number; to: number; meets: { start: boolean; end: boolean } };
  /** Which of `footings` it lies in. */
  ring: number;
}
/** A foundation beam, from the joint of the walls it ties to the far end of the wall across, as designed. */
export interface FoundationBeamLayout { id: string; from: string; to: string; start: Point; end: Point; width: number; depth: number; beam: NonNullable<NonNullable<ConfinementElementRecord['foundation']>['beams']>[number] }
export interface FoundationLayout {
  walls: readonly WallFoundation[];
  beams: readonly FoundationBeamLayout[];
  /** The footings as one: each outer ring with the holes it closes. */
  footings: readonly { outline: readonly Point[]; holes: readonly (readonly Point[])[] }[];
  /** Heights from the base of the building: the base of the footing, its top, and the top of the sobrecimiento. */
  bottom: number; top: number; plinthTop: number;
}

const contains = (ring: readonly Point[], point: Point) => {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const a = ring[i]!, b = ring[j]!; if ((a.y > point.y) !== (b.y > point.y) && point.x < (b.x - a.x) * (point.y - a.y) / (b.y - a.y) + a.x) inside = !inside; }
  return inside;
};
const area = (ring: readonly Point[]) => Math.abs(ring.reduce((sum, p, n) => { const q = ring[(n + 1) % ring.length]!; return sum + p.x * q.y - q.x * p.y; }, 0) / 2);
const open = (ring: readonly Point[]) => { const [a, b] = [ring[0]!, ring.at(-1)!]; return ring.length > 3 && a.x === b.x && a.y === b.y ? ring.slice(0, -1) : [...ring]; };

/** The foundations that hold, where they stand; none when nothing was designed or the plan lost their walls. */
export function foundationLayout(settings: ProjectSettings, records: readonly ConfinementElementRecord[]): FoundationLayout | undefined {
  const designed = records.filter((record) => record.kind === 'footing' && record.status === 'VERIFIED' && record.foundation);
  if (!designed.length) return undefined;
  const storeys = physicalLevels(settings), base = storeys.find(({ level }) => level.id === designed[0]!.levelId), soil = soilOf(settings);
  if (!base) return undefined;
  const objects = planObjects(settings).filter((object) => !object.excluded && object.category === 'wall' && isOnLevel(settings, object.handle, base.level.id));
  // Each wall with its footing's width, to know where the footings of walls that meet it end.
  const placed = designed.flatMap((record) => {
    const wall = objects.find((object) => sameTag(object.name, record.wallId)), measure = wall && measured(wall);
    return wall && measure ? [{ record, wall, measure, width: fromDesign(record.foundation!.footing.width, 'length') }] : [];
  });
  const walls = placed.map(({ record, wall, measure, width }): WallFoundation => {
    const { plinth } = record.foundation!, overhang = Math.max(0, (width - measure.thickness) / 2);
    const { center, axis } = measure, across = { x: -axis.y, y: axis.x }, along = (p: Point) => (p.x - center.x) * axis.x + (p.y - center.y) * axis.y;
    // Each end: to the outer edge of the footings across that meet it there, or on by its overhang where none does.
    const end = (side: 1 | -1): { at: number; meets: boolean } => {
      const tip = side * measure.length / 2;
      const meeting = placed.filter((other) => other !== placed.find((item) => item.wall === wall) && Math.abs(other.measure.axis.x * axis.x + other.measure.axis.y * axis.y) < 0.5)
        .map((other) => ({ at: along(other.measure.center), half: other.width / 2, thick: other.measure.thickness / 2, reach: other.measure.length / 2 + other.width / 2, other }))
        .filter(({ at, half, thick, other }) => Math.abs(at - tip) <= Math.max(half, thick) + measure.thickness
          && Math.abs((center.x - other.measure.center.x) * other.measure.axis.x + (center.y - other.measure.center.y) * other.measure.axis.y) <= other.measure.length / 2 + measure.thickness);
      // Never short of the wall itself, where it runs on past the wall across.
      return meeting.length ? { at: side * Math.max(side * tip, ...meeting.map(({ at, half }) => side * at + half)), meets: true } : { at: tip + side * overhang, meets: false };
    };
    const [start, finish] = [end(-1), end(1)], [from, to] = [start.at, finish.at];
    const corner = (s: number, t: number) => ({ x: center.x + axis.x * s + across.x * t, y: center.y + axis.y * s + across.y * t });
    return { wallId: wall.name, levelId: record.levelId, record, footing: [corner(from, -width / 2), corner(to, -width / 2), corner(to, width / 2), corner(from, width / 2)],
      plinth: { center, axis, length: measure.length, width: fromDesign(plinth.width, 'length') }, along: { from, to, meets: { start: start.meets, end: finish.meets } }, ring: 0 };
  });
  if (!walls.length) return undefined;
  // The union of the footings: each piece of it, the larger first, with the holes it closes, the rooms within them.
  const outers = PolygonOps.unionRegions(walls.map((item) => [...item.footing]))
    .map(({ outer, holes }) => ({ outline: open(outer), holes: holes.map(open).filter((hole) => hole.length >= 3) }))
    .filter((piece) => piece.outline.length >= 3).sort((a, b) => area(b.outline) - area(a.outline));
  // Each footing in the ring that holds its middle.
  const ringOf = (point: Point) => Math.max(0, outers.findIndex((outer) => contains(outer.outline, point) && !outer.holes.some((hole) => contains(hole, point))));
  const ringed = walls.map((item) => ({ ...item, ring: ringOf(item.plinth.center) }));
  const thickness = fromDesign(walls[0]!.record.foundation!.footing.thickness, 'length'), plinth = fromDesign(walls[0]!.record.foundation!.plinth.height, 'length');
  const bottom = base.bottom - floorAboveGroundOf(soil) - soil.depth;
  // Each beam along the wall across, from the point where this wall's axis meets it to that wall's farther end.
  const beams = walls.flatMap(({ wallId, record }) => (record.foundation!.beams ?? []).flatMap((beam): FoundationBeamLayout[] => {
    // Where the design put it; or, kept from before it did, along the wall across from the joint to its farther end.
    if (beam.start && beam.end) return [{ id: `${wallId}-${beam.to.replace(/[ ,]+/g, '-')}`, from: wallId, to: beam.to, start: beam.start, end: beam.end, width: fromDesign(beam.width, 'length'), depth: fromDesign(beam.depth, 'length'), beam }];
    const own = objects.find((object) => sameTag(object.name, wallId)), other = objects.find((object) => sameTag(object.name, beam.to));
    const a = own && measured(own), b = other && measured(other);
    if (!a || !b) return [];
    const on = (p: Point) => (p.x - b.center.x) * b.axis.x + (p.y - b.center.y) * b.axis.y, joint = on(a.center), far = joint >= 0 ? -b.length / 2 : b.length / 2;
    const at = (s: number) => ({ x: b.center.x + b.axis.x * s, y: b.center.y + b.axis.y * s });
    return [{ id: `${wallId}-${beam.to}`, from: wallId, to: beam.to, start: at(joint), end: at(far), width: fromDesign(beam.width, 'length'), depth: fromDesign(beam.depth, 'length'), beam }];
  }));
  return { walls: ringed, beams, footings: outers, bottom: tenth(bottom), top: tenth(bottom + thickness), plinthTop: tenth(bottom + thickness + plinth) };
}

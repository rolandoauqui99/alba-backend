import type { HouseLayout, HouseRoom, HouseWall } from './houseLayout.js';
import { HOUSE_NORMS } from './houseNorms.js';

/**
 * The architecture of a generated house, kept beside its structure: the lot, the rooms each storey has and the walls
 * with their doors, windows and openings. Only to look at: no calculation reads it. Its storeys are those of the
 * project by their order (the first, index 0), so that renaming a level does not lose it. In metres, as the plan.
 */
export interface HouseArchitecture {
  /** The lot's outline. */
  lot: readonly { x: number; y: number }[];
  rooms: readonly HouseRoom[];
  walls: readonly HouseWall[];
  /** The stair's tread, along the lot. */
  tread: number;
  /** The house's storeys; a wall of no storeys of its own stands on all of them. */
  floors?: number;
}

/** A wall on a storey: on those it names, or on all the house's. */
export const wallOnFloor = (architecture: Pick<HouseArchitecture, 'floors'>, wall: HouseWall, floor: number): boolean =>
  wall.only ? wall.only.includes(floor) : architecture.floors === undefined || floor < architecture.floors;

export function houseArchitecture(layout: HouseLayout): HouseArchitecture {
  const { lotWidth: w, lotDepth: d } = layout.input;
  return { lot: layout.lot ?? [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: d }, { x: 0, y: d }], rooms: layout.rooms, walls: layout.walls, tread: HOUSE_NORMS.tread, floors: layout.input.floors };
}

type Box = { x0: number; y0: number; x1: number; y1: number };
/** A wall's stretches between its doors, windows and openings. */
export function wallStretches(wall: HouseWall): Box[] {
  const along = wall.direction === 'x' ? [wall.x0, wall.x1] as const : [wall.y0, wall.y1] as const, out: Box[] = [];
  let from = along[0];
  for (const gap of [...[...wall.gaps].sort((a, b) => a.from - b.from), { from: along[1], to: along[1] }]) {
    if (gap.from > from + 1e-9) out.push(wall.direction === 'x' ? { x0: from, x1: gap.from, y0: wall.y0, y1: wall.y1 } : { x0: wall.x0, x1: wall.x1, y0: from, y1: gap.from });
    from = Math.max(from, gap.to);
  }
  return out;
}

/** The architecture moved with the plan, when the origin is moved. */
export function movedArchitecture(architecture: HouseArchitecture, dx: number, dy: number): HouseArchitecture {
  const move = <T extends Box>(item: T): T => ({ ...item, x0: item.x0 + dx, x1: item.x1 + dx, y0: item.y0 + dy, y1: item.y1 + dy });
  return { ...architecture, lot: lotOutline(architecture).map((p) => ({ x: p.x + dx, y: p.y + dy })), rooms: architecture.rooms.map(move),
    walls: architecture.walls.map((wall) => { const offset = wall.direction === 'x' ? dx : dy; return { ...move(wall), gaps: wall.gaps.map((gap) => ({ ...gap, from: gap.from + offset, to: gap.to + offset })) }; }) };
}

/** The lot's outline; saved as a rectangle by the first version, read as its corners. */
export function lotOutline(architecture: HouseArchitecture): readonly { x: number; y: number }[] {
  const lot = architecture.lot as HouseArchitecture['lot'] | Box;
  return !('x0' in lot) ? lot : [{ x: lot.x0, y: lot.y0 }, { x: lot.x1, y: lot.y0 }, { x: lot.x1, y: lot.y1 }, { x: lot.x0, y: lot.y1 }];
}

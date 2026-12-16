import { DEFAULT_CRITERIA, HOUSE_NORMS, ROOM_NAMES, type HouseCriteria } from './houseNorms.js';
import { houseAlternatives, type HouseInput, type HouseLayout, type HouseRoom, type HouseWall } from './houseLayout.js';

export type LotPoint = { x: number; y: number };
type Box = { x0: number; y0: number; x1: number; y1: number };

/** A house on a lot of any shape: its vertices in order, the street along the side from the first to the second. */
export type PolygonHouseInput = Omit<HouseInput, 'lotWidth' | 'lotDepth'> & { lot: readonly LotPoint[] };

const EPS = 1e-6;
const signedArea = (points: readonly LotPoint[]) => points.reduce((sum, p, n) => { const q = points[(n + 1) % points.length]!; return sum + p.x * q.y - q.x * p.y; }, 0) / 2;

/** Proper crossing of two segments, touching at an end or along a line not counted. */
function crosses(a: LotPoint, b: LotPoint, c: LotPoint, d: LotPoint): boolean {
  const side = (p: LotPoint, q: LotPoint, r: LotPoint) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  const d1 = side(c, d, a), d2 = side(c, d, b), d3 = side(a, b, c), d4 = side(a, b, d);
  return ((d1 > EPS && d2 < -EPS) || (d1 < -EPS && d2 > EPS)) && ((d3 > EPS && d4 < -EPS) || (d3 < -EPS && d4 > EPS));
}

/** Why the vertices are not a lot: fewer than three, no area, sides that cross, the street side of no length. */
export function lotProblem(points: readonly LotPoint[]): string | undefined {
  if (points.length < 3) return 'El lote necesita al menos tres vértices.';
  if (points.some((p) => !Number.isFinite(p.x) || !Number.isFinite(p.y))) return 'Hay vértices sin coordenadas.';
  if (Math.hypot(points[1]!.x - points[0]!.x, points[1]!.y - points[0]!.y) < 1) return 'El lado de la calle (del vértice 1 al 2) no tiene longitud.';
  const n = points.length;
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    if (j === i + 1 || (i === 0 && j === n - 1)) continue;
    if (crosses(points[i]!, points[(i + 1) % n]!, points[j]!, points[(j + 1) % n]!)) return 'Los lados del lote se cruzan.';
  }
  if (Math.abs(signedArea(points)) < 1) return 'El lote no tiene área.';
  return undefined;
}

/** Degrees a street may lean off an axis and still be taken along it. */
const NEARLY = 3;

/** The lot in the street's frame, and the way back to the plan as it was traced. */
export interface LotFrame {
  /** The street side on the X axis, from the origin, the lot above it. */
  local: LotPoint[];
  toPlan(point: LotPoint): LotPoint;
  /** The street runs along X or Y as traced: back on the plan the walls go along X and Y still. */
  square: boolean;
  /** Turned a quarter: what runs along X in the street's frame runs along Y on the plan. */
  swapped: boolean;
}

/**
 * The lot in the frame the house is generated in: the street side on the X axis, from the origin, the lot above it.
 * The house is square to its street, so its walls go along X and Y as the analysis takes them.
 */
export function lotFrame(points: readonly LotPoint[]): LotFrame {
  const a = points[0]!, b = points[1]!, length = Math.hypot(b.x - a.x, b.y - a.y);
  let c = (b.x - a.x) / length, s = (b.y - a.y) / length;
  // A street within a few degrees of an axis, as traced by hand, is taken along it: the house then goes along X and Y.
  const square = Math.min(Math.abs(c), Math.abs(s)) < Math.sin(NEARLY * Math.PI / 180);
  if (square) { c = Math.round(c); s = Math.round(s); }
  const round = (value: number) => Math.round(value * 1e6) / 1e6 || 0;
  const rotated = points.map((p) => ({ x: (p.x - a.x) * c + (p.y - a.y) * s, y: -(p.x - a.x) * s + (p.y - a.y) * c }));
  // The lot on the side of the street it lies on: mirrored if it was below.
  const mirror = signedArea(rotated) < 0 ? -1 : 1;
  return {
    local: rotated.map((p) => ({ x: round(p.x), y: round(mirror * p.y) })), square, swapped: square && Math.abs(c) < 0.5,
    toPlan: (q) => { const y = mirror * q.y; return { x: round(a.x + q.x * c - y * s), y: round(a.y + q.x * s + y * c) }; },
  };
}

export const localLot = (points: readonly LotPoint[]): LotPoint[] => lotFrame(points).local;

function inside(polygon: readonly LotPoint[], p: LotPoint): boolean {
  let within = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i]!, b = polygon[j]!;
    // On a side counts as inside.
    const cross = (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
    if (Math.abs(cross) < 1e-9 && p.x >= Math.min(a.x, b.x) - EPS && p.x <= Math.max(a.x, b.x) + EPS && p.y >= Math.min(a.y, b.y) - EPS && p.y <= Math.max(a.y, b.y) + EPS) return true;
    if ((a.y > p.y) !== (b.y > p.y) && p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x) within = !within;
  }
  return within;
}

/** A rectangle within the lot: its corners in it, no vertex of the lot inside it, no side of the lot across it. */
export function boxInside(polygon: readonly LotPoint[], box: Box): boolean {
  const corners = [{ x: box.x0, y: box.y0 }, { x: box.x1, y: box.y0 }, { x: box.x1, y: box.y1 }, { x: box.x0, y: box.y1 }];
  if (!corners.every((corner) => inside(polygon, corner))) return false;
  if (polygon.some((p) => p.x > box.x0 + EPS && p.x < box.x1 - EPS && p.y > box.y0 + EPS && p.y < box.y1 - EPS)) return false;
  return polygon.every((p, n) => { const q = polygon[(n + 1) % polygon.length]!; return corners.every((corner, k) => !crosses(p, q, corner, corners[(k + 1) % 4]!)); });
}

/** A way from the street to a front set back at `y0`, within the lot, 1.50 m wide, somewhere between `x0` and `x1`. */
function reached(polygon: readonly LotPoint[], x0: number, x1: number, y0: number): boolean {
  const way = 1.5;
  for (let u = x0; u + way <= x1 + EPS; u += 0.25) if (boxInside(polygon, { x0: u, x1: u + way, y0: 0, y1: y0 })) return true;
  return false;
}

/**
 * The rectangles of the lot a house can be laid on, square to the street: for each width, the deepest from the street
 * or from where the lot begins to allow it; the largest first. `step`: how finely their sides are tried.
 */
export function lotRectangles(polygon: readonly LotPoint[], least: { width: number; depth: number }, step = 0.25, limit = 6): Box[] {
  const xs = polygon.map((p) => p.x), ys = polygon.map((p) => p.y), minX = Math.min(...xs), maxX = Math.max(...xs), maxY = Math.max(...ys);
  const grid: number[] = [];
  for (let x = minX; x <= maxX + EPS; x += step) grid.push(Math.min(x, maxX));
  for (const x of xs) if (!grid.some((value) => Math.abs(value - x) < EPS)) grid.push(x);
  grid.sort((a, b) => a - b);
  // The street a little off the X axis, as a hand traces it: a front within its lean is still on it.
  const street = Math.max(0, polygon[0]!.y, polygon[1]!.y);
  const starts = [...new Set([0, ...ys.filter((y) => y > EPS && y < maxY - least.depth)])].sort((a, b) => a - b);
  const best = new Map<string, Box>();
  for (let i = 0; i < grid.length; i++) for (let j = i + 1; j < grid.length; j++) {
    const x0 = grid[i]!, x1 = grid[j]!;
    if (x1 - x0 < least.width - EPS) continue;
    for (const y0 of starts) {
      if (!boxInside(polygon, { x0, x1, y0, y1: y0 + least.depth })) continue;
      // Set back from the street, it is reached from it along the lot: a way of 1.50 m at least in front of it.
      if (y0 > street + EPS && !reached(polygon, x0, x1, y0)) continue;
      // Inside for a depth, inside for any less: the deepest found by halves.
      let low = y0 + least.depth, high = maxY;
      if (boxInside(polygon, { x0, x1, y0, y1: high })) low = high;
      else for (let k = 0; k < 24 && high - low > 0.01; k++) { const middle = (low + high) / 2; if (boxInside(polygon, { x0, x1, y0, y1: middle })) low = middle; else high = middle; }
      const box = { x0, x1, y0, y1: Math.floor(low * 100 + EPS) / 100 }, key = (Math.round((x1 - x0) / 0.5) * 0.5).toFixed(1);
      const held = best.get(key), area = (box.x1 - box.x0) * (box.y1 - box.y0);
      if (!held || (held.x1 - held.x0) * (held.y1 - held.y0) < area) best.set(key, box);
      break;
    }
  }
  return [...best.values()].sort((a, b) => (b.x1 - b.x0) * (b.y1 - b.y0) - (a.x1 - a.x0) * (a.y1 - a.y0)).slice(0, limit);
}

/** A layout moved along the plan, with all it holds. */
export function movedLayout(layout: HouseLayout, dx: number, dy: number): HouseLayout {
  const move = <T extends Box>(item: T): T => ({ ...item, x0: item.x0 + dx, x1: item.x1 + dx, y0: item.y0 + dy, y1: item.y1 + dy });
  return {
    ...layout, origin: { x: layout.origin.x + dx, y: layout.origin.y + dy },
    bands: layout.bands.map((band) => ({ ...band, y0: band.y0 + dy, y1: band.y1 + dy })),
    rooms: layout.rooms.map(move), slabs: layout.slabs.map(move),
    walls: layout.walls.map((wall) => { const offset = wall.direction === 'x' ? dx : dy; return { ...move(wall), gaps: wall.gaps.map((gap) => ({ ...gap, from: gap.from + offset, to: gap.to + offset })) }; }),
    axes: { xs: layout.axes.xs.map((x) => x + dx), ys: layout.axes.ys.map((y) => y + dy) },
    ...(layout.lot ? { lot: layout.lot.map((p) => ({ x: p.x + dx, y: p.y + dy })) } : {}),
    ...(layout.stairRuns ? { stairRuns: layout.stairRuns.map(({ start, end }) => ({ start: { x: start.x + dx, y: start.y + dy }, end: { x: end.x + dx, y: end.y + dy } })) } : {}),
    ...(layout.boxFrame ? { boxFrame: { xs: layout.boxFrame.xs.map((x) => x + dx), ys: layout.boxFrame.ys.map((y) => y + dy) } } : {}),
  };
}

/**
 * The alternatives for a lot of any shape: on each of its largest rectangles square to the street, the setbacks kept
 * from the street and from the rectangle's sides, a house as on a rectangular lot, and with the wings the lot has room
 * for beside it; all of them, the best first. Each carries the lot. Where the street runs along X or Y as it was traced,
 * the houses come back to the plan as traced, their walls still along X and Y; else they stay square to the street.
 */
export function polygonHouseAlternatives(input: PolygonHouseInput, criteria?: HouseCriteria, requiredDensity = 0, limit = 6): HouseLayout[] {
  const problem = lotProblem(input.lot);
  if (problem) throw new Error(problem);
  const frame = lotFrame(input.lot), lot = frame.local, { setbacks } = input, { lot: _lot, ...program } = input;
  // No house is narrower than two rooms' walls nor shorter than the core and a band of rooms.
  const least = { width: setbacks.left + setbacks.right + 3.5, depth: setbacks.front + setbacks.rear + 6 };
  const found = new Map<string, HouseLayout>();
  const keep = (layout: HouseLayout) => {
    const held = found.get(layout.id);
    if (!held || held.score.total < layout.score.total || (held.score.total === layout.score.total && held.width < layout.width)) found.set(layout.id, layout);
  };
  for (const box of lotRectangles(lot, least)) {
    const front = Math.max(setbacks.front, box.y0);
    const local: HouseInput = { ...program, lotWidth: box.x1 - box.x0, lotDepth: box.y1, setbacks: { ...setbacks, front } };
    // One of each arrangement: on the rectangle it scores best on, the widest when they tie.
    for (const layout of anySide(local, criteria, requiredDensity, Math.max(limit, 12))) {
      const moved = { ...movedLayout(layout, box.x0, 0), lot };
      keep(moved);
      for (const side of ['left', 'right'] as const) { const winged = withWing(moved, lot, side, criteria ?? DEFAULT_CRITERIA); if (winged) keep(winged); }
    }
  }
  const best = [...found.values()].sort((a, b) => b.score.total - a.score.total).slice(0, limit);
  return frame.square ? best.map((layout) => inPlan(layout, frame, input.lot)) : best;
}

/** The alternatives with the passage along either side, and down the middle: the best of all. */
export function anySide(input: HouseInput, criteria?: HouseCriteria, requiredDensity = 0, limit = 6): HouseLayout[] {
  const found = new Map<string, HouseLayout>();
  for (const passage of ['left', 'right'] as const) for (const layout of houseAlternatives({ ...input, passage }, criteria, requiredDensity, limit)) {
    const held = found.get(layout.id);
    if (!held || held.score.total < layout.score.total) found.set(layout.id, layout);
  }
  return [...found.values()].sort((a, b) => b.score.total - a.score.total).slice(0, limit);
}

/**
 * A house laid out in the street's frame, back on the plan as the lot was traced: a turn of a quarter, a half or three
 * quarters and a shift, mirrored if it was. Its walls along X stay along X or turn to Y as a whole, so the analysis
 * reads them as it would; the bands, used only while it is laid out, are left in the street's frame.
 */
export function inPlan(layout: HouseLayout, frame: LotFrame, outline: readonly LotPoint[]): HouseLayout {
  const map = frame.toPlan;
  const box = <T extends Box>(item: T): T => {
    const p = map({ x: item.x0, y: item.y0 }), q = map({ x: item.x1, y: item.y1 });
    return { ...item, x0: Math.min(p.x, q.x), x1: Math.max(p.x, q.x), y0: Math.min(p.y, q.y), y1: Math.max(p.y, q.y) };
  };
  const walls = layout.walls.map((wall): HouseWall => {
    const direction = frame.swapped ? (wall.direction === 'x' ? 'y' : 'x') : wall.direction;
    const middle = wall.direction === 'x' ? (wall.y0 + wall.y1) / 2 : (wall.x0 + wall.x1) / 2;
    // Along the wall as it lies on the plan now.
    const along = (value: number) => { const p = map(wall.direction === 'x' ? { x: value, y: middle } : { x: middle, y: value }); return direction === 'x' ? p.x : p.y; };
    return { ...box(wall), direction, gaps: wall.gaps.map((gap) => { const a = along(gap.from), b = along(gap.to); return { ...gap, from: Math.min(a, b), to: Math.max(a, b) }; }) };
  });
  const ordered = (values: number[]) => values.sort((a, b) => a - b);
  // A line across X in the street's frame is one across X or across Y on the plan.
  const lines = (axes: { xs: readonly number[]; ys: readonly number[] }) => {
    const fromXs = axes.xs.map((x) => map({ x, y: 0 })), fromYs = axes.ys.map((y) => map({ x: 0, y }));
    return frame.swapped ? { xs: ordered(fromYs.map((p) => p.x)), ys: ordered(fromXs.map((p) => p.y)) } : { xs: ordered(fromXs.map((p) => p.x)), ys: ordered(fromYs.map((p) => p.y)) };
  };
  const body = box({ x0: layout.origin.x, x1: layout.origin.x + layout.width, y0: layout.origin.y, y1: layout.origin.y + layout.depth });
  return {
    ...layout, origin: { x: body.x0, y: body.y0 }, width: body.x1 - body.x0, depth: body.y1 - body.y0,
    rooms: layout.rooms.map(box), slabs: layout.slabs.map(box), walls, axes: lines(layout.axes),
    ...(layout.wings ? { wings: layout.wings.map(lines) } : {}), lot: outline.map(({ x, y }) => ({ x, y })),
    ...(layout.stairRuns ? { stairRuns: layout.stairRuns.map(({ start, end }) => ({ start: map(start), end: map(end) })) } : {}),
    ...(layout.boxFrame ? { boxFrame: lines(layout.boxFrame) } : {}),
  };
}

/** A wing's width is tried in steps of 5 cm. */
const WING_STEP = 0.05;

/**
 * The house with a wing on one side where the lot is wider than it. Beside a run of its bands (not its light wells,
 * whose light it would take), columns of rooms on every storey (a living room on the first, a study above), each room
 * as deep as a room's least at least: so beside a hall or the core it takes the bands around them too. Each room is
 * entered from the house or the column before it, never from the core, and lit from the street, from the lot beside
 * the outermost column or, the last, from the lot behind it (A.020 11.4); a column whose rooms cannot be lit is not
 * added. Undefined where the lot gives no room for one.
 */
export function withWing(layout: HouseLayout, lot: readonly LotPoint[], side: 'left' | 'right', criteria: HouseCriteria): HouseLayout | undefined {
  const { input } = layout, t = input.wall, floors = input.floors, least = criteria.rooms.family.least, widest = criteria.deepest;
  const sign = side === 'right' ? 1 : -1, margin = side === 'left' ? input.setbacks.left : input.setbacks.right;
  const houseEdge = side === 'right' ? layout.origin.x + layout.width : layout.origin.x;
  const bands = layout.bands.map((band, n) => ({ ...band, n }));
  type Band = (typeof bands)[number];
  type Group = { bands: Band[]; y0: number; y1: number };
  // A box from an edge outward, as wide as given, over a range along the lot.
  const span = (edge: number, width: number, y0: number, y1: number) => sign > 0 ? { x0: edge, x1: edge + width, y0, y1 } : { x0: edge - width, x1: edge, y0, y1 };
  // A column of the wing from an edge: its rooms clear, the wall outside them and the setback beyond, all in the lot.
  const fit = (edge: number, from: number, to: number) => {
    let width = Math.floor(widest / WING_STEP) * WING_STEP;
    while (width >= least - 1e-9 && !boxInside(lot, span(edge, width + t + margin, from - t, to + t))) width -= WING_STEP;
    return width >= least - 1e-9 ? Math.round(width / WING_STEP) * WING_STEP : undefined;
  };
  // A run cut into rooms: bands together until as deep as a room's least, each with a band to enter it from.
  const groupsOf = (run: Band[]): Group[] | undefined => {
    const groups: Band[][] = [];
    let current: Band[] = [];
    for (const band of run) {
      current.push(band);
      if (current.at(-1)!.y1 - current[0]!.y0 >= least - 1e-9 && current.some((item) => item.kind !== 'core')) { groups.push(current); current = []; }
    }
    if (current.length) { if (!groups.length) return undefined; groups[groups.length - 1] = [...groups.at(-1)!, ...current]; }
    return groups.map((items) => ({ bands: items, y0: items[0]!.y0, y1: items.at(-1)!.y1 }));
  };
  // Light (A.020 11.4): the street; open lot as deep as a well beside the outermost column; behind the last room.
  const street = (group: Group) => group.bands[0]!.n === 0;
  const besideOpen = (edge: number, width: number, group: Group) => boxInside(lot, span(edge + sign * (width + t), HOUSE_NORMS.lightWell, group.y0, group.y1));
  const behindOpen = (edge: number, width: number, group: Group) => boxInside(lot, span(edge, width + t, group.y1 + t, group.y1 + t + HOUSE_NORMS.lightWell));
  const lit = (edge: number, width: number, groups: Group[], outermost: boolean) => groups.every((group, k) =>
    street(group) || (outermost && besideOpen(edge, width, group)) || (k === groups.length - 1 && behindOpen(edge, width, group)));
  // The first column: the deepest run of adjoining bands, wells apart, that fits and whose rooms are lit.
  let best: { groups: Group[]; width: number } | undefined;
  for (let i = 0; i < bands.length; i++) for (let j = i; j < bands.length; j++) {
    const run = bands.slice(i, j + 1);
    if (run.some((band) => band.kind === 'well')) break;
    const width = fit(houseEdge, run[0]!.y0, run.at(-1)!.y1);
    if (width === undefined) break;
    const groups = groupsOf(run);
    if (!groups || !lit(houseEdge, width, groups, true)) continue;
    if (!best || run.at(-1)!.y1 - run[0]!.y0 > best.groups.at(-1)!.y1 - best.groups[0]!.y0) best = { groups, width };
  }
  if (!best) return undefined;
  const { groups } = best, from = groups[0]!.y0, to = groups.at(-1)!.y1;
  // More columns beside it while they fit and light their rooms, the one before them still lit without its side.
  const columns: { edge: number; width: number }[] = [{ edge: houseEdge, width: best.width }];
  for (;;) {
    const previous = columns.at(-1)!, edge = previous.edge + sign * (previous.width + t), width = fit(edge, from, to);
    if (width === undefined || !lit(previous.edge, previous.width, groups, false) || !lit(edge, width, groups, true)) break;
    columns.push({ edge, width });
  }
  const all = <T,>(kind: T): T[] => Array.from({ length: floors }, () => kind);
  const walls: HouseWall[] = layout.walls.map((wall) => ({ ...wall, gaps: [...wall.gaps] }));
  const sideWall = walls.find((wall) => wall.direction === 'y' && (sign > 0 ? Math.abs(wall.x1 - houseEdge) < 1e-6 : Math.abs(wall.x0 - houseEdge) < 1e-6) && wall.y1 - wall.y0 > layout.depth / 2);
  const last = columns.at(-1)!, outerEdge = last.edge + sign * (last.width + t);
  // Across the whole wing: its ends and the walls between its rooms.
  const across = { x0: Math.min(houseEdge, outerEdge), x1: Math.max(houseEdge, outerEdge) };
  const ends: HouseWall[] = [{ direction: 'x', ...across, y0: from - t, y1: from, gaps: [] }, { direction: 'x', ...across, y0: to, y1: to + t, gaps: [] }];
  const between: HouseWall[] = groups.slice(1).map((group) => ({ direction: 'x', ...across, y0: group.y0 - t, y1: group.y0, gaps: [] }));
  const added: HouseRoom[] = [], slabs = [...layout.slabs], frames: { xs: number[]; ys: number[] }[] = [];
  // A window of a tenth of the room's floor (A.020 12.4).
  const glass = (area: number, room: number) => Math.min(room - 0.6, Math.max(1, Math.round(HOUSE_NORMS.windowShare * area / (HOUSE_NORMS.doorHeight - HOUSE_NORMS.sill) * 20) / 20));
  const door = HOUSE_NORMS.doors.room;
  let entry = sideWall;
  columns.forEach(({ edge, width }, c) => {
    const clear = span(edge, width, 0, 0), wallAt = edge + sign * width, middleX = (clear.x0 + clear.x1) / 2, outermost = c === columns.length - 1;
    const outside: HouseWall = { direction: 'y', x0: Math.min(wallAt, wallAt + sign * t), x1: Math.max(wallAt, wallAt + sign * t), y0: from, y1: to, gaps: [] };
    groups.forEach((group, k) => {
      for (let floor = 0; floor < floors; floor++) {
        const kind = floor === 0 ? 'family' : 'study';
        added.push({ floor, kind, name: ROOM_NAMES[kind], x0: clear.x0, x1: clear.x1, y0: group.y0, y1: group.y1 });
      }
      slabs.push({ x0: clear.x0, x1: clear.x1, y0: group.y0, y1: group.y1 });
      // Its door: from a room or a hall of the house, never from the core; from the column before, at its middle.
      const through = c === 0 ? group.bands.find((band) => band.kind === 'room') ?? group.bands.find((band) => band.kind !== 'core')! : group;
      const middle = (through.y0 + through.y1) / 2, area = width * (group.y1 - group.y0);
      entry?.gaps.push({ from: middle - door / 2, to: middle + door / 2, kinds: all('door' as const) });
      if (street(group)) { const w = glass(area, width); ends[0]!.gaps.push({ from: middleX - w / 2, to: middleX + w / 2, kinds: all('window' as const) }); }
      else if (outermost && besideOpen(edge, width, group)) { const at = (group.y0 + group.y1) / 2, w = glass(area, group.y1 - group.y0); outside.gaps.push({ from: at - w / 2, to: at + w / 2, kinds: all('window' as const) }); }
      else if (k === groups.length - 1) { const w = glass(area, width); ends[1]!.gaps.push({ from: middleX - w / 2, to: middleX + w / 2, kinds: all('window' as const) }); }
    });
    walls.push(outside);
    entry = outside;
    frames.push({ xs: [edge - sign * t / 2, wallAt + sign * t / 2].sort((a, b) => a - b), ys: [from - t / 2, ...groups.slice(1).map((group) => group.y0 - t / 2), to + t / 2] });
  });
  walls.push(...ends, ...between);
  // The house keeps its rooms and gains these: its score a little more for using the lot.
  const wide = columns.reduce((sum, column) => sum + column.width + t, 0);
  const footprint = layout.width * layout.depth + wide * (to - from + 2 * t);
  const length = (wall: HouseWall) => (wall.direction === 'x' ? wall.x1 - wall.x0 : wall.y1 - wall.y0) - wall.gaps.reduce((sum, gap) => sum + (gap.to - gap.from), 0);
  const density = { x: walls.filter((wall) => wall.direction === 'x').reduce((sum, wall) => sum + length(wall) * t, 0) / footprint, y: walls.filter((wall) => wall.direction === 'y').reduce((sum, wall) => sum + length(wall) * t, 0) / footprint };
  const count = columns.length * groups.length;
  return {
    ...layout, id: `${layout.id}+${side}`, wing: side, rooms: [...layout.rooms, ...added], walls, slabs, wings: [...(layout.wings ?? []), ...frames],
    score: { ...layout.score, total: Math.min(100, layout.score.total + 2 * count), density },
    notes: [...layout.notes, `Ala ${side === 'left' ? 'izquierda' : 'derecha'}: ${count} ambiente(s) más por piso.`],
  };
}

/** What sets one alternative apart from another, as the generator's controls change it. */
export interface HouseTraits { passage: HouseLayout['passage']; merged: boolean; wells: number; wing: 'none' | 'left' | 'right'; stair: 'none' | 'straight' | 'u'; roof: 'none' | 'closed' | 'box' }
export const houseTraits = (layout: HouseLayout): HouseTraits => ({
  passage: layout.passage, merged: layout.rooms.some((room) => room.floor === 0 && room.kind === 'livingDining'), wells: layout.score.wells, wing: layout.wing ?? 'none', stair: layout.stairKind ?? 'none', roof: !layout.stairKind ? 'none' : layout.roofBox ? 'box' : 'closed',
});

/**
 * The alternatives with the traits wanted, the best first. One trait changed to a value no alternative has together
 * with the others wanted: the best with that value, and its other traits become the wanted ones.
 */
export function pickHouses(layouts: readonly HouseLayout[], wanted: Partial<HouseTraits>, changed?: keyof HouseTraits): { layouts: HouseLayout[]; wanted: Partial<HouseTraits> } {
  const matches = (target: Partial<HouseTraits>) => layouts.filter((layout) => { const traits = houseTraits(layout); return (Object.keys(target) as (keyof HouseTraits)[]).every((key) => traits[key] === target[key]); });
  const found = matches(wanted);
  if (found.length || !changed) return { layouts: found.length ? found : [...layouts], wanted: found.length ? wanted : {} };
  const best = layouts.find((layout) => houseTraits(layout)[changed] === wanted[changed]);
  if (!best) return { layouts: [...layouts], wanted: {} };
  const next = houseTraits(best);
  return { layouts: matches(next), wanted: next };
}

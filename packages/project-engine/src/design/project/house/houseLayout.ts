import { DEFAULT_CRITERIA, HOUSE_NORMS, ROOM_NAMES, flight, type HouseCriteria, type RoomKind } from './houseNorms.js';

/**
 * Single-family houses on a rectangular lot, generated as alternatives a designer would draw. A passage runs from the
 * street to the back, along one side or down the middle; beside it, bands of rooms from front to back, one room per
 * band on each side of the passage; between the bands a core with the straight stair and a bathroom, and light wells
 * where a room has no facade. The walls are the same on every storey (E.070: load-bearing walls continue down to the
 * foundation); only what each room is used for changes. In metres, the lot's corner at the street on the left at the
 * origin, y going in from the street.
 */

export interface HouseInput {
  lotWidth: number;
  lotDepth: number;
  /** What the urban parameters leave free on each side. */
  setbacks: { front: number; rear: number; left: number; right: number };
  floors: number;
  bedrooms: number;
  bathrooms: number;
  /** Floor to floor. */
  storey: number;
  /** Walls, as thick as drawn. */
  wall: number;
  /** Which side of the lot a passage along one side runs on, seen from the street; a central one is tried as well. */
  passage: 'left' | 'right';
}

export type SpaceKind = RoomKind | 'bath' | 'storage' | 'stair' | 'passage' | 'well' | 'hall';
/** A room of a storey, its clear rectangle between the faces of its walls. */
export interface HouseRoom { floor: number; kind: SpaceKind; name: string; x0: number; y0: number; x1: number; y1: number }
/** What a gap of a wall is on a storey. */
export type GapKind = 'door' | 'window' | 'open';
/** A gap of a wall, from and to along it, and what it is on each storey (index 0 the first). */
export interface HouseGap { from: number; to: number; kinds: readonly GapKind[] }
/** A wall as drawn on every storey: its rectangle and the gaps cut in it, along its length. */
export interface HouseWall {
  direction: 'x' | 'y'; x0: number; y0: number; x1: number; y1: number; gaps: HouseGap[];
  /** The storeys it stands on, by their order; absent, every storey of the house. */
  only?: readonly number[];
}
/** A slab as drawn, clear, and the storeys whose top it is; absent, every storey of the house. */
export interface HouseSlab { x0: number; y0: number; x1: number; y1: number; only?: readonly number[] }

export type BandKind = 'room' | 'core' | 'well' | 'hall';
/** A band across the lot: its kind and its clear extent along it. */
export interface HouseBand { kind: BandKind; y0: number; y1: number }
export type PassageKind = 'left' | 'right' | 'center';
/**
 * The stair between storeys: a single straight flight, or two flights side by side turning on a landing at the back
 * (in U). Either starts and arrives on floor clear of walls, as deep as the stair is wide at least.
 */
export type StairKind = 'straight' | 'u';
/** A flight of the stair as drawn, on its centre line, from its foot up. */
export interface HouseStairRun { start: { x: number; y: number }; end: { x: number; y: number } }

export interface HouseScore {
  /** 0 to 100: higher is better. */
  total: number;
  /** How far the rooms are from their preferred depth, as a share. */
  fit: number;
  wells: number;
  /** Clear yard left behind the house, besides the rear setback. */
  yard: number;
  /** Built area of one storey and the lot's free area, as a share. */
  footprint: number;
  freeShare: number;
  /** Wall density each way, Σ L·t / Ap, as the walls are drawn. */
  density: { x: number; y: number };
}

export interface HouseLayout {
  id: string;
  input: HouseInput;
  passage: PassageKind;
  /** Where the house stands on the lot and its size. */
  origin: { x: number; y: number };
  width: number;
  depth: number;
  bands: readonly HouseBand[];
  rooms: readonly HouseRoom[];
  walls: readonly HouseWall[];
  /** The roofed rectangles, clear, as the slabs are drawn: not the wells nor the stair's opening. */
  slabs: readonly HouseSlab[];
  /** The axes of the frame a concrete house is built on: across and along the lot. */
  axes: { xs: readonly number[]; ys: readonly number[] };
  score: HouseScore;
  /** What the alternative says of itself: what it does not have, what was assumed. */
  notes: readonly string[];
  /** The lot's outline when it is not the rectangle of the input, in the same frame. */
  lot?: readonly { x: number; y: number }[];
  /** The frames of the wings added beside the house on a wider lot, as `axes`: a concrete house is built on them too. */
  wings?: readonly { xs: readonly number[]; ys: readonly number[] }[];
  /** The side its wing is on, if it has one. */
  wing?: 'left' | 'right';
  /** Its stair and its flights, where it has more than one storey. */
  stairKind?: StairKind;
  stairRuns?: readonly HouseStairRun[];
  /** A stair box on the roof, the stair going up to it: a storey more, of the box alone; its frame, as `axes`. */
  roofBox?: boolean;
  boxFrame?: { xs: readonly number[]; ys: readonly number[] };
}

/** Why an arrangement was left out, for the tests. */
export const houseDebug: { reasons?: string[] } = {};
const no = (reason: string): undefined => { houseDebug.reasons?.push(reason); return undefined; };
const round = (value: number, step = 0.05) => Math.ceil(value / step - 1e-9) * step;
const nameOf = (kind: SpaceKind) => kind in ROOM_NAMES ? ROOM_NAMES[kind as RoomKind] : kind === 'bath' ? 'Baño' : kind === 'storage' ? 'Depósito' : kind === 'stair' ? 'Escalera' : kind === 'passage' ? 'Pasadizo' : kind === 'hall' ? 'Hall' : 'Pozo de luz';
/** How deep a well or yard a room asks for its light: kitchens less (A.020 11.4 a, Cuadro 03). */
const lightNeed = (kind: RoomKind | undefined) => kind === undefined ? 0 : kind === 'kitchen' ? HOUSE_NORMS.kitchenLightWell : HOUSE_NORMS.lightWell;

/** The bedrooms of each storey: all on one storey; else on the upper ones, evenly, the top ones taking what is left. */
function bedroomsPerFloor(floors: number, bedrooms: number): number[] {
  if (floors === 1) return [bedrooms];
  const upper = floors - 1, base = Math.floor(bedrooms / upper), extra = bedrooms - base * upper;
  return [0, ...Array.from({ length: upper }, (_, n) => base + (n >= upper - extra ? 1 : 0))];
}

/** The room of each slot (band × side) on each storey; a slot with none is left a study. */
type Uses = (RoomKind | undefined)[][][];

/**
 * What each room band holds on each storey, for `front` bands before the core and `back` after it, `sides` rooms each.
 * - The first storey: the living rooms in front (apart, or `merged` into one room), the kitchen right after the core;
 *   in a one-storey house the bedrooms in the rest. A study for what is left.
 * - Upper storeys: the bedrooms, the first the master, front first.
 */
function uses(floors: number, bedrooms: number, front: number, back: number, sides: number, merged: boolean): Uses | undefined {
  const perFloor = bedroomsPerFloor(floors, bedrooms), bands = front + back;
  const slots = (from: number, to: number) => Array.from({ length: (to - from) * sides }, (_, n) => [from + Math.floor(n / sides), n % sides] as const);
  const table: Uses = Array.from({ length: bands }, () => Array.from({ length: sides }, () => []));
  for (let floor = 0; floor < floors; floor++) {
    const own: (RoomKind | undefined)[][] = Array.from({ length: bands }, () => Array.from({ length: sides }, () => undefined));
    const free = () => [...slots(0, front), ...slots(front, bands)].filter(([band, side]) => !own[band]![side]);
    if (floors === 1 || floor === 0) {
      if (merged || (sides === 1 && front === 1)) own[0]![0] = 'livingDining';
      else if (sides === 2) { own[0]![0] = 'living'; own[0]![1] = 'dining'; } else { own[0]![0] = 'living'; own[front - 1]![0] = 'dining'; }
      if (back < 1) return no('back');
      own[front]![0] = 'kitchen';
    }
    let left = perFloor[floor]!;
    for (const [band, side] of free()) { if (!left) break; own[band]![side] = left === perFloor[floor] && (floor === 1 || floors === 1) ? 'master' : 'bedroom'; left--; }
    if (left) return no('bedrooms');
    own.forEach((band, n) => band.forEach((kind, side) => { table[n]![side]!.push(kind ?? 'study'); }));
  }
  return table;
}

/** Every subset of `count` gaps, the fewest first. */
function subsets(count: number): number[][] {
  const all: number[][] = [];
  for (let mask = 0; mask < 1 << count; mask++) all.push(Array.from({ length: count }, (_, n) => n).filter((n) => mask & (1 << n)));
  return all.sort((a, b) => a.length - b.length);
}

type Sequence = ({ kind: 'room'; use: (RoomKind | undefined)[][] } | { kind: 'core' } | { kind: 'well' } | { kind: 'hall' })[];

/**
 * The house of one arrangement: the bands' depths, as deep as their rooms prefer within the lot, what is left a yard at
 * the back; then its rooms, walls, gaps and slabs. Undefined where it does not fit or a room is left without light.
 */
function build(input: HouseInput, criteria: HouseCriteria, passage: PassageKind, sequence: Sequence, requiredDensity: number, stairKind: StairKind = 'straight', roofBox = false): HouseLayout | undefined {
  const t = input.wall, { setbacks } = input, W = input.lotWidth - setbacks.left - setbacks.right, D = input.lotDepth - setbacks.front - setbacks.rear;
  const clear = HOUSE_NORMS.passage, floors = input.floors, stairs = floors > 1, run = flight(input.storey);
  // The flights: one of all the risers; or two of about half each, the landing between them a riser of the first.
  const landing = HOUSE_NORMS.stairWidth, firstRisers = Math.ceil(run.risers / 2);
  const flights = !stairs ? [] : stairKind === 'u' ? [(firstRisers - 1) * HOUSE_NORMS.tread, (run.risers - firstRisers - 1) * HOUSE_NORMS.tread] : [run.run];
  if (stairs && Math.max(...flights) / HOUSE_NORMS.tread > HOUSE_NORMS.treadsPerFlight + 1e-9) return no('treads');
  // How wide the stair is: a flight, or two side by side.
  const stairSpan = stairs && stairKind === 'u' ? 2 * HOUSE_NORMS.stairWidth : HOUSE_NORMS.stairWidth;
  // The passage between its walls, and the strips of rooms beside it, between the faces of their walls.
  const passageRect = passage === 'left' ? { x0: t, x1: t + clear } : passage === 'right' ? { x0: W - t - clear, x1: W - t } : { x0: (W - clear) / 2, x1: (W + clear) / 2 };
  const strips = passage === 'left' ? [{ x0: passageRect.x1 + t, x1: W - t }] : passage === 'right' ? [{ x0: t, x1: passageRect.x0 - t }] : [{ x0: t, x1: passageRect.x0 - t }, { x0: passageRect.x1 + t, x1: W - t }];
  const narrowest = Math.min(...strips.map((strip) => strip.x1 - strip.x0));
  // The core: along one side, the bathroom by the passage and the stair beyond it; down the middle, the stair on one
  // side, open to the passage it starts and arrives from, the bathroom on the other.
  const stairWidth = HOUSE_NORMS.stairWidth;
  if (passage !== 'center' && stairs && narrowest < stairSpan + t + criteria.bathWidth) return no('core');
  if (stairs && narrowest < stairSpan) return no('core');
  if (narrowest < criteria.bathWidth) return no('core');
  const sideRooms = (band: Sequence[number]) => band.kind === 'room' ? band.use.flatMap((kinds) => kinds.filter((kind): kind is RoomKind => !!kind)) : [];
  for (const band of sequence) for (const kind of sideRooms(band)) if (criteria.rooms[kind].least > narrowest + 1e-9) return no('narrow');
  // Each band's least and preferred clear depth, as deep as the strictest of its rooms asks.
  const need = sequence.map((band) => {
    if (band.kind === 'well') return { least: HOUSE_NORMS.lightWell, preferred: HOUSE_NORMS.lightWell };
    // A hall where the stair starts or arrives: as wide as a passage inside a dwelling (A.020 13).
    if (band.kind === 'hall') return { least: HOUSE_NORMS.passage + 0.1, preferred: HOUSE_NORMS.passage + 0.1 };
    // The core: the longest flight, and clear floor at its foot and at its head (or the landing it turns on).
    if (band.kind === 'core') { const deep = Math.max(0, ...flights) + 2 * landing; return stairs ? { least: deep, preferred: deep } : { least: 1.8, preferred: 1.8 }; }
    const rooms = sideRooms(band).map((kind) => criteria.rooms[kind]);
    return { least: Math.max(...rooms.map((room) => room.least)), preferred: Math.max(...rooms.map((room) => room.preferred)) };
  });
  const walls = t * (sequence.length + 1), least = need.reduce((sum, item) => sum + item.least, 0) + walls;
  if (least > D + 1e-9) return no('depth');
  // The rear rooms' light: the setback and the yard behind them, as deep as their use asks.
  const last = sequence.at(-1)!, lastNeed = Math.max(0, ...sideRooms(last).map(lightNeed));
  const yardFloor = Math.max(0, lastNeed - setbacks.rear);
  let spare = D - least - yardFloor;
  if (spare < -1e-9) return no('yard');
  // Spare depth to the rooms toward their preferred depth, in proportion; then toward the deepest; the rest a yard.
  const depths = need.map((item) => item.least), roomBands = sequence.map((band, n) => band.kind === 'room' ? n : -1).filter((n) => n >= 0);
  for (const target of [(n: number) => Math.min(criteria.deepest, need[n]!.preferred)]) {
    const wanted = roomBands.map((n) => Math.max(0, target(n) - depths[n]!)), total = wanted.reduce((sum, item) => sum + item, 0);
    if (total <= 0 || spare <= 0) continue;
    const share = Math.min(1, spare / total);
    roomBands.forEach((n, k) => { const add = Math.floor(wanted[k]! * share / 0.05 + 1e-9) * 0.05; depths[n] = depths[n]! + add; spare -= add; });
  }
  const depth = depths.reduce((sum, item) => sum + item, 0) + walls, yard = D - depth;
  const bands: HouseBand[] = [];
  let y = t;
  sequence.forEach((band, n) => { bands.push({ kind: band.kind, y0: y, y1: y + depths[n]! }); y += depths[n]! + t; });
  // Light: the first band from the street, the last from the yard and setback behind it, the others from a well beside them.
  const lit = (n: number, kind: RoomKind | undefined) => !kind || n === 0 || (n === bands.length - 1 && setbacks.rear + yard >= lightNeed(kind) - 1e-9)
    || bands[n - 1]?.kind === 'well' || bands[n + 1]?.kind === 'well';
  for (const [n, band] of sequence.entries()) if (band.kind === 'room' && band.use.some((kinds) => kinds.some((kind) => !lit(n, kind)))) return no('light');

  const rooms: HouseRoom[] = [], out: HouseWall[] = [], slabs: HouseSlab[] = [], notes: string[] = [];
  const coreIndex = sequence.findIndex((band) => band.kind === 'core'), coreBand = bands[coreIndex]!;
  // The stair: along one side, on the far side of the strip; down the middle, in the strip on the side asked for.
  const stairStrip = passage === 'center' ? (input.passage === 'left' ? 0 : 1) : 0, stripOf = strips[stairStrip]!;
  const stairRect = !stairs ? undefined : passage === 'left' ? { x0: stripOf.x1 - stairSpan, x1: stripOf.x1 } : passage === 'right' ? { x0: stripOf.x0, x1: stripOf.x0 + stairSpan }
    : stairStrip === 0 ? { x0: stripOf.x1 - stairSpan, x1: stripOf.x1 } : { x0: stripOf.x0, x1: stripOf.x0 + stairSpan };
  // Its flights and the floor around them in the core: clear at the foot and at the head, the stair's opening only
  // over the flights (and the landing they turn on). A straight flight runs between a landing at each end; two
  // flights in U go up along one side and come back along the other, both starting and arriving at the front.
  type Rect = { x0: number; x1: number; y0: number; y1: number };
  const stairParts = ((): { flights: Rect[]; landings: Rect[]; floors: Rect[]; opening: Rect[]; runs: HouseStairRun[] } | undefined => {
    if (!stairRect) return undefined;
    const y0 = coreBand.y0, y1 = coreBand.y1, w = HOUSE_NORMS.stairWidth;
    if (stairKind === 'straight') {
      const flight = { ...stairRect, y0: y0 + landing, y1: y1 - landing }, middle = (stairRect.x0 + stairRect.x1) / 2;
      const foot = { ...stairRect, y0, y1: y0 + landing }, head = { ...stairRect, y0: y1 - landing, y1 };
      return { flights: [flight], landings: [foot, head], floors: [foot, head], opening: [flight], runs: [{ start: { x: middle, y: flight.y0 }, end: { x: middle, y: flight.y1 } }] };
    }
    // Up beside the passage, down along the far side; the turn at the back.
    const nearFirst = passage === 'center' ? stairStrip === 0 : passage === 'right';
    const up = nearFirst ? { x0: stairRect.x1 - w, x1: stairRect.x1 } : { x0: stairRect.x0, x1: stairRect.x0 + w };
    const down = nearFirst ? { x0: stairRect.x0, x1: stairRect.x0 + w } : { x0: stairRect.x1 - w, x1: stairRect.x1 };
    const first = { ...up, y0: y0 + landing, y1: y0 + landing + flights[0]! }, second = { ...down, y0: y1 - landing - flights[1]!, y1: y1 - landing };
    const front = { ...stairRect, y0, y1: y0 + landing }, turn = { ...stairRect, y0: y1 - landing, y1 };
    // The head of the second flight a tread short of the first's: the floor reaches it.
    const reach = second.y0 - (y0 + landing) > 0.01 ? [{ ...down, y0: y0 + landing, y1: second.y0 }] : [];
    return {
      flights: [first, second], landings: [front, ...reach, turn], floors: [front, ...reach], opening: [first, second, turn],
      runs: [{ start: { x: (up.x0 + up.x1) / 2, y: first.y0 }, end: { x: (up.x0 + up.x1) / 2, y: first.y1 } }, { start: { x: (down.x0 + down.x1) / 2, y: second.y1 }, end: { x: (down.x0 + down.x1) / 2, y: second.y0 } }],
    };
  })();
  const bathStrip = passage === 'center' && stairs ? 1 - stairStrip : 0;
  const bathRect = passage === 'center' || !stairRect ? strips[bathStrip]! : passage === 'left' ? { x0: strips[0]!.x0, x1: stairRect.x0 - t } : { x0: stairRect.x1 + t, x1: strips[0]!.x1 };
  // Down the middle, the stair takes its strip whole in the core; what is left beside it, past the stair, is storage.
  const besideStair = passage === 'center' && stairRect ? (stairStrip === 0 ? { x0: stripOf.x0, x1: stairRect.x0 - t } : { x0: stairRect.x1 + t, x1: stripOf.x1 }) : undefined;
  const useStorage = besideStair && besideStair.x1 - besideStair.x0 >= 0.8 ? besideStair : undefined;
  const baths = input.bathrooms, extraBaths = Math.max(0, baths - floors);
  const coreBath = (floor: number) => baths >= floors || floor >= floors - baths;
  // The master's own bathroom where more bathrooms are asked than storeys: in its band, on the side away from the passage.
  const masterAt = (() => { for (const [n, band] of sequence.entries()) if (band.kind === 'room') for (const [side, kinds] of band.use.entries()) if (kinds.includes('master')) return { n, side }; return undefined; })();
  const masterStrip = masterAt ? strips[masterAt.side]! : undefined, awayLeft = masterAt ? (passage === 'right' || (passage === 'center' && masterAt.side === 0)) : false;
  const suite = extraBaths > 0 && masterStrip && (masterStrip.x1 - masterStrip.x0) - criteria.bathWidth - t >= criteria.rooms.master.least
    ? (awayLeft ? { x0: masterStrip.x0, x1: masterStrip.x0 + criteria.bathWidth } : { x0: masterStrip.x1 - criteria.bathWidth, x1: masterStrip.x1 }) : undefined;
  const masterRect = suite && masterStrip ? (awayLeft ? { x0: suite.x1 + t, x1: masterStrip.x1 } : { x0: masterStrip.x0, x1: suite.x0 - t }) : undefined;
  if (extraBaths > 0 && !suite) notes.push('El ancho no da para el baño propio del dormitorio principal: queda un baño por piso.');
  if (extraBaths > 1) notes.push(`${extraBaths - 1} baño(s) de los pedidos no tienen lugar en este esquema.`);
  if (baths < floors) notes.push('Menos baños que pisos: el núcleo del primer piso queda como depósito.');

  for (let floor = 0; floor < floors; floor++) {
    rooms.push({ floor, kind: 'passage', name: nameOf('passage'), ...passageRect, y0: t, y1: depth - t });
    bands.forEach((band, n) => {
      const spec = sequence[n]!;
      if (spec.kind === 'well') { for (const strip of strips) rooms.push({ floor, kind: 'well', name: nameOf('well'), ...strip, y0: band.y0, y1: band.y1 }); return; }
      if (spec.kind === 'hall') { rooms.push({ floor, kind: 'hall', name: nameOf('hall'), ...strips[0]!, y0: band.y0, y1: band.y1 }); return; }
      if (spec.kind === 'core') {
        if (stairParts) {
          for (const part of stairParts.flights) rooms.push({ floor, kind: 'stair', name: nameOf('stair'), ...part });
          for (const part of stairParts.landings) rooms.push({ floor, kind: 'hall', name: 'Descanso', ...part });
        }
        if (useStorage) rooms.push({ floor, kind: 'storage', name: nameOf('storage'), ...useStorage, y0: band.y0, y1: band.y1 });
        const kind = coreBath(floor) ? 'bath' : 'storage';
        rooms.push({ floor, kind, name: nameOf(kind), ...bathRect, y0: band.y0, y1: band.y1 });
        return;
      }
      spec.use.forEach((kinds, side) => {
        const kind = kinds[floor] ?? 'study';
        if (masterAt && n === masterAt.n && side === masterAt.side && kind === 'master' && suite && masterRect)
          rooms.push({ floor, kind, name: nameOf(kind), ...masterRect, y0: band.y0, y1: band.y1 }, { floor, kind: 'bath', name: 'Baño principal', ...suite, y0: band.y0, y1: band.y1 });
        else rooms.push({ floor, kind, name: nameOf(kind), ...strips[side]!, y0: band.y0, y1: band.y1 });
      });
    });
  }

  // Walls: the front and back across the whole width; the sides and the passage's walls between them; across each strip
  // the bands' walls; along it the stair's and the suite's. Their gaps are the same on every storey.
  const all = (kind: GapKind) => Array.from({ length: floors }, () => kind), firstOnly = (first: GapKind, above: GapKind) => Array.from({ length: floors }, (_, floor) => floor ? above : first);
  // The corners on the passage's side are the side wall's: the passage's openings reach its face, and a sill there
  // needs a wall at that end.
  const ownsLeft = passage === 'left', ownsRight = passage === 'right', fromX = ownsLeft ? t : 0, toX = ownsRight ? W - t : W;
  const front: HouseWall = { direction: 'x', x0: fromX, x1: toX, y0: 0, y1: t, gaps: [] }, rear: HouseWall = { direction: 'x', x0: fromX, x1: toX, y0: depth - t, y1: depth, gaps: [] };
  out.push(front, rear, { direction: 'y', x0: 0, x1: t, y0: ownsLeft ? 0 : t, y1: ownsLeft ? depth : depth - t, gaps: [] }, { direction: 'y', x0: W - t, x1: W, y0: ownsRight ? 0 : t, y1: ownsRight ? depth : depth - t, gaps: [] });
  // The passage's walls: one along one side, two down the middle.
  const passageWalls: HouseWall[] = [];
  if (passage !== 'right') passageWalls.push({ direction: 'y', x0: passageRect.x1, x1: passageRect.x1 + t, y0: t, y1: depth - t, gaps: [] });
  if (passage !== 'left') passageWalls.push({ direction: 'y', x0: passageRect.x0 - t, x1: passageRect.x0, y0: t, y1: depth - t, gaps: [] });
  out.push(...passageWalls);
  const wallBeside = (strip: { x0: number; x1: number }) => passageWalls.find((wall) => Math.abs(wall.x0 - strip.x1) < 1e-9 || Math.abs(wall.x1 - strip.x0) < 1e-9)!;
  // The entrance at the front of the passage; above it, a window. At its back, a door to the yard where there is one.
  front.gaps.push({ ...{ from: passageRect.x0, to: passageRect.x1 }, kinds: firstOnly('door', 'window') });
  if (setbacks.rear + yard >= 0.9) rear.gaps.push({ from: passageRect.x0, to: passageRect.x1, kinds: firstOnly('door', 'window') });
  // A window of a tenth of the room's floor (A.020 12.4), between its sill and the head of the doors, in its facade.
  const windowWidth = (width: number, area: number) => Math.min(width - 0.6, Math.max(1.0, round(HOUSE_NORMS.windowShare * area / (HOUSE_NORMS.doorHeight - HOUSE_NORMS.sill))));
  const centred = (width: number, at: { x0: number; x1: number }) => { const middle = (at.x0 + at.x1) / 2; return { from: middle - width / 2, to: middle + width / 2 }; };
  // The bands' walls across each strip, between the passage's wall and the side wall.
  const between = bands.slice(1).map((band) => strips.map((strip) => ({ direction: 'x' as const, x0: strip.x0, x1: strip.x1, y0: band.y0 - t, y1: band.y0, gaps: [] as HouseGap[] })));
  out.push(...between.flat());
  bands.forEach((band, n) => {
    const spec = sequence[n]!;
    strips.forEach((strip, side) => {
      // Each room's door from the passage, near its front; the core's bathroom's, narrower.
      const coreSide = spec.kind === 'core', isStair = coreSide && stairRect && side === stairStrip && passage === 'center';
      if (spec.kind === 'hall') { wallBeside(strip).gaps.push({ from: band.y0, to: band.y1, kinds: all('open') }); return; }
      if (spec.kind !== 'well' && !isStair && !(coreSide && passage !== 'center' && side !== 0)) {
        const width = coreSide ? HOUSE_NORMS.doors.bath : HOUSE_NORMS.doors.room, from = band.y0 + 0.15;
        if (band.y1 - band.y0 >= width + 0.3) wallBeside(strip).gaps.push({ from, to: from + width, kinds: all('door') });
      }
      if (spec.kind !== 'room') return;
      // Its window: to the street, to a well beside it, else to the yard.
      const room = masterAt && n === masterAt.n && side === masterAt.side && masterRect ? masterRect : strip;
      const opening = { ...centred(windowWidth(room.x1 - room.x0, (room.x1 - room.x0) * (band.y1 - band.y0)), room), kinds: all('window') };
      if (n === 0) front.gaps.push(opening);
      else if (bands[n - 1]?.kind === 'well') between[n - 1]![side]!.gaps.push(opening);
      else if (bands[n + 1]?.kind === 'well') between[n]![side]!.gaps.push(opening);
      else if (n === bands.length - 1) rear.gaps.push(opening);
    });
  });
  if (stairRect) {
    if (passage === 'center') {
      // Open to the passage all along: it starts and arrives there.
      wallBeside(stripOf).gaps.push({ from: coreBand.y0, to: coreBand.y1, kinds: all('open') });
      if (useStorage) {
        const at = stairStrip === 0 ? stairRect.x0 - t : stairRect.x1;
        out.push({ direction: 'y', x0: at, x1: at + t, y0: coreBand.y0, y1: coreBand.y1, gaps: [] });
      }
    } else {
      // It is reached from the band before the core; a straight one arrives in the one after, one in U where it starts.
      if (coreIndex > 0) between[coreIndex - 1]![0]!.gaps.push({ from: stairRect.x0, to: stairRect.x1, kinds: all('open') });
      if (stairKind === 'straight' && coreIndex < bands.length - 1) between[coreIndex]![0]!.gaps.push({ from: stairRect.x0, to: stairRect.x1, kinds: all('open') });
      const at = passage === 'left' ? stairRect.x0 - t : stairRect.x1;
      out.push({ direction: 'y', x0: at, x1: at + t, y0: coreBand.y0, y1: coreBand.y1, gaps: [] });
    }
  }
  if (suite && masterAt && masterRect) {
    const band = bands[masterAt.n]!, at = awayLeft ? suite.x1 : suite.x0 - t, from = band.y0 + 0.15;
    out.push({ direction: 'y', x0: at, x1: at + t, y0: band.y0, y1: band.y1, gaps: [{ from, to: from + HOUSE_NORMS.doors.bath, kinds: all('door') }] });
  }

  // Slabs: the passage whole, every room, the core's bathroom and storage; not the wells, nor the stair's opening.
  slabs.push({ ...passageRect, y0: t, y1: depth - t });
  bands.forEach((band, n) => {
    const spec = sequence[n]!;
    if (spec.kind === 'well') return;
    if (spec.kind === 'hall') { slabs.push({ ...strips[0]!, y0: band.y0, y1: band.y1 }); return; }
    if (spec.kind === 'core') {
      slabs.push({ ...bathRect, y0: band.y0, y1: band.y1 });
      if (useStorage) slabs.push({ ...useStorage, y0: band.y0, y1: band.y1 });
      if (stairParts) {
        slabs.push(...stairParts.floors);
        // No stair goes up from the last storey: its roof closed over the opening; with a box, the stair goes on to it.
        if (!roofBox) slabs.push(...stairParts.opening.map((part) => ({ ...part, only: [floors - 1] })));
      }
      return;
    }
    strips.forEach((strip, side) => {
      if (masterAt && n === masterAt.n && side === masterAt.side && suite && masterRect) slabs.push({ ...masterRect, y0: band.y0, y1: band.y1 }, { ...suite, y0: band.y0, y1: band.y1 });
      else slabs.push({ ...strip, y0: band.y0, y1: band.y1 });
    });
  });

  // The stair box on the roof: over the stair and across to the next wall of the house inward (the passage beside it, or
  // the strip up to the passage), on a storey of its own above the house; its walls on the house's below, on the same
  // lines. So wide its walls across the stair are long enough for the roof's seismic force (E.030 art. 57, E.070 26.4),
  // which a box as wide as the stair alone is not. A door to the roof where the stair arrives, in the stretch across.
  let boxFrame: { xs: number[]; ys: number[] } | undefined;
  if (roofBox && stairRect && stairParts) {
    const y0 = coreBand.y0, y1 = coreBand.y1, top = [floors], door = HOUSE_NORMS.doors.room;
    const span = passage === 'center' ? (stairStrip === 0 ? { xa: stairRect.x0 - t, xb: passageRect.x1 + t } : { xa: passageRect.x0 - t, xb: stairRect.x1 + t })
      : passage === 'left' ? { xa: passageRect.x1, xb: stairRect.x1 + t } : { xa: stairRect.x0 - t, xb: passageRect.x0 };
    const { xa, xb } = span, inside = { x0: xa + t, x1: xb - t };
    // The stretch beside the stair, where the door goes.
    const across = stairRect.x0 - inside.x0 > inside.x1 - stairRect.x1 ? { x0: inside.x0, x1: stairRect.x0 } : { x0: stairRect.x1, x1: inside.x1 };
    const doors = Array.from({ length: floors + 1 }, (): GapKind => 'door');
    const front: HouseWall = { direction: 'x', x0: xa, x1: xb, y0: y0 - t, y1: y0, gaps: [], only: top }, back: HouseWall = { direction: 'x', x0: xa, x1: xb, y0: y1, y1: y1 + t, gaps: [], only: top };
    const left: HouseWall = { direction: 'y', x0: xa, x1: inside.x0, y0, y1, gaps: [], only: top }, right: HouseWall = { direction: 'y', x0: inside.x1, x1: xb, y0, y1, gaps: [], only: top };
    // Where the stair arrives: at the back, one straight flight; at the front, two in U. A piece of wall kept at either
    // end of the door, to frame it and carry its lintel.
    const keep = 2 * t + 0.05, along = Math.min(Math.max((across.x0 + across.x1) / 2, xa + keep + door / 2), xb - keep - door / 2);
    (stairKind === 'straight' ? back : front).gaps.push({ from: along - door / 2, to: along + door / 2, kinds: doors });
    out.push(front, back, left, right);
    rooms.push({ floor: floors, kind: 'hall', name: 'Caja de escalera', ...inside, y0, y1 });
    slabs.push({ ...inside, y0, y1, only: top });
    boxFrame = { xs: [xa + t / 2, xb - t / 2], ys: [y0 - t / 2, y1 + t / 2] };
  }

  // The frame's axes: those of the walls along the lot, a span over 5 m halved; those of the bands' walls across it.
  const base = [t / 2, ...passageWalls.map((wall) => (wall.x0 + wall.x1) / 2), W - t / 2].sort((a, b) => a - b), xs: number[] = [];
  for (const [n, x] of base.entries()) { if (n && x - base[n - 1]! > 5) xs.push((x + base[n - 1]!) / 2); xs.push(x); }
  const ys = [t / 2, ...bands.slice(1).map((band) => band.y0 - t / 2), depth - t / 2];

  // Its score: rooms near their preferred depth, few wells, the walls each way against E.070's density.
  const fitTerms = roomBands.map((n) => Math.abs(depths[n]! - need[n]!.preferred) / need[n]!.preferred);
  const fit = fitTerms.length ? fitTerms.reduce((sum, item) => sum + item, 0) / fitTerms.length : 0;
  const length = (wall: HouseWall) => (wall.direction === 'x' ? wall.x1 - wall.x0 : wall.y1 - wall.y0) - wall.gaps.reduce((sum, gap) => sum + (gap.to - gap.from), 0);
  const footprint = W * depth;
  const house = out.filter((wall) => !wall.only);
  const density = { x: house.filter((wall) => wall.direction === 'x').reduce((sum, wall) => sum + length(wall) * t, 0) / footprint,
    y: house.filter((wall) => wall.direction === 'y').reduce((sum, wall) => sum + length(wall) * t, 0) / footprint };
  const wells = sequence.filter((band) => band.kind === 'well').length;
  const short = requiredDensity > 0 ? Math.max(0, 1 - Math.min(density.x, density.y) / requiredDensity) : 0;
  const idle = sequence.reduce((sum, band) => sum + (band.kind === 'room' ? band.use.flat().filter((kind) => kind === 'study').length : 0), 0);
  const total = Math.max(0, Math.round(100 - 60 * fit - 8 * wells - 40 * short - 3 * idle));
  if (short > 0) notes.push(`Densidad de muros por debajo de la mínima de E.070 7.1.2 b (${(requiredDensity * 100).toFixed(1)} %): considera placas o muros de cabeza.`);
  const shift = <T extends { x0: number; x1: number; y0: number; y1: number }>(box: T): T => ({ ...box, x0: box.x0 + setbacks.left, x1: box.x1 + setbacks.left, y0: box.y0 + setbacks.front, y1: box.y1 + setbacks.front });
  const signature = sequence.map((band) => band.kind === 'room' ? band.use.map((kinds) => kinds.join('/')).join('+') : band.kind).join('|') + (stairs ? `|${stairKind}${roofBox ? '|box' : ''}` : '');
  return {
    id: `${passage}:${signature}`, input, passage, origin: { x: setbacks.left, y: setbacks.front }, width: W, depth,
    bands: bands.map((band) => ({ ...band, y0: band.y0 + setbacks.front, y1: band.y1 + setbacks.front })),
    rooms: rooms.map(shift),
    walls: out.map((wall) => ({ ...shift(wall), gaps: wall.gaps.map((gap) => wall.direction === 'x' ? { ...gap, from: gap.from + setbacks.left, to: gap.to + setbacks.left } : { ...gap, from: gap.from + setbacks.front, to: gap.to + setbacks.front }) })),
    slabs: slabs.map(shift),
    axes: { xs: xs.map((x) => x + setbacks.left), ys: ys.map((value) => value + setbacks.front) },
    ...(boxFrame ? { roofBox: true, boxFrame: { xs: boxFrame.xs.map((x) => x + setbacks.left), ys: boxFrame.ys.map((y) => y + setbacks.front) } } : {}),
    ...(stairParts ? { stairKind, stairRuns: stairParts.runs.map(({ start, end }) => ({ start: { x: start.x + setbacks.left, y: start.y + setbacks.front }, end: { x: end.x + setbacks.left, y: end.y + setbacks.front } })) } : {}),
    score: { total, fit, wells, yard, footprint, freeShare: 1 - footprint / (input.lotWidth * input.lotDepth), density },
    notes,
  };
}

/**
 * The alternatives for a house: with the passage along the side asked for and, where the lot is wide enough, down the
 * middle; every split of the bands before and after the core; the fewest light wells that light every room, and those
 * with one more. The best first; none that leaves a room without light or does not fit the lot. `requiredDensity`:
 * E.070's Z·U·S·N / 56, for the walls each way.
 */
export function houseAlternatives(input: HouseInput, criteria: HouseCriteria = DEFAULT_CRITERIA, requiredDensity = 0, limit = 6): HouseLayout[] {
  const found = new Map<string, HouseLayout>(), perFloor = bedroomsPerFloor(input.floors, input.bedrooms);
  for (const passage of [input.passage, 'center'] as const) {
    const sides = passage === 'center' ? 2 : 1;
    // The least room bands each storey asks: on the first, the living rooms and the kitchen; above, its bedrooms (and,
    // along one side, the family rooms the stair needs); a one-storey house, everything.
    const upper = perFloor.slice(1).map((count) => Math.ceil(count / sides));
    const first = input.floors === 1 ? Math.ceil((1 + input.bedrooms) / sides) + (sides === 1 ? 1 : 0) : 2;
    const least = Math.max(2, first, ...upper);
    // Along one side the stair starts and arrives in halls before and after the core, open to the passage; in U it
    // starts and arrives at the front: a hall before the core, none after.
    for (const roofBox of input.floors > 1 ? [false, true] : [false])
    for (const stairKind of input.floors > 1 ? ['straight', 'u'] as const : ['straight'] as const)
    for (let count = least; count <= least + 2; count++) for (let front = 1; front < count; front++) for (const merged of [false, true]) {
      const hallAfter = sides === 1 && input.floors > 1 && stairKind === 'straight', hallBefore = sides === 1 && (input.floors > 2 || (input.floors > 1 && stairKind === 'u'));
      const table = uses(input.floors, input.bedrooms, front, count - front, sides, merged);
      if (!table) continue;
      const base: Sequence = [...table.slice(0, front).map((use) => ({ kind: 'room' as const, use })), ...(hallBefore ? [{ kind: 'hall' as const }] : []), { kind: 'core' as const },
        ...(hallAfter ? [{ kind: 'hall' as const }] : []), ...table.slice(front).map((use) => ({ kind: 'room' as const, use }))];
      let fewest = Infinity;
      for (const set of subsets(base.length - 1)) {
        if (set.length > fewest + 1) break;
        const sequence: Sequence = [];
        base.forEach((band, n) => { sequence.push(band); if (set.includes(n)) sequence.push({ kind: 'well' }); });
        const layout = build(input, criteria, passage, sequence, requiredDensity, stairKind, roofBox);
        if (!layout) continue;
        fewest = Math.min(fewest, set.length);
        if (!found.has(layout.id) || found.get(layout.id)!.score.total < layout.score.total) found.set(layout.id, layout);
      }
    }
  }
  return [...found.values()].sort((a, b) => b.score.total - a.score.total).slice(0, limit);
}

/** E.070 7.1.2 b: the least density of load-bearing walls each way, Z·U·S·N / 56. */
export const requiredWallDensity = (zone: number, use: number, soil: number, floors: number) => zone * use * soil * floors / 56;

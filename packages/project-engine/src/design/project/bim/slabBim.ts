import type { BimBarType, BimBeam, BimFloor, BimRebar, Point2, Point3 } from '../../../shared/bim.js';
import { fromDesign } from '../designUnits.js';
import type { ConfinementElementRecord } from '../ProjectDocument.js';
import type { Axis, PanelContinuity, Side } from '../slabs/slabContinuity.js';
import type { SlabBars, SlabDetail } from '../slabs/slabDesign.js';
import { barTypeOf, hookedPath, lappedPieces } from './confinementBim.js';
import { barName } from './foundationBeamBim.js';
import { barRuns, cutAround, insideAlong } from './slabOpenings.js';

/** E.060 12.11.1: the bars below run on into each support at least 150 mm. */
const INTO_SUPPORT = 0.15;
/**
 * How far the bars above run into a span where a design from before E.060 12.12 was applied does not say: the
 * engineer's criteria and not the norm's, from an interior support a third of the longer clear span beside it, from an
 * outer one a quarter of its own; in a two-way slab a quarter of the clear span they run along.
 */
const INTERIOR = 1 / 3, EXTERIOR = 1 / 4, TWO_WAY = 1 / 4;
/** E.060 7.1.3 (a): the least extension of a 180° hook, 65 mm. */
const HOOK_180_LEAST = 0.065;
/** E.060 7.6.1: the least clear spacing between parallel bars, db and no less than 25 mm. */
const MINIMUM_CLEAR = 0.025;

/** The panels as the design left them, to reinforce: each with its continuity, its floor, its level's top and its record. */
export interface SlabPanelBim { continuity: PanelContinuity; floor: BimFloor; top: number; record: ConfinementElementRecord & { slab: SlabDetail } }

const other = (axis: Axis): Axis => axis === 'x' ? 'y' : 'x';
/** The lap of a bar of that diameter, its spacing to the next and the concrete cast below it. */
export type SlabLap = (diameter: number, spacing: number, concreteBelow: number) => number;

/**
 * The bars of the slabs, each set hosted by its panel's floor, in metres:
 * - one way, the bars of each rib (a rib every spacing across the panel, centred in it), below from support to
 *   support and into each by 150 mm; above at each support, over the support and into the span beside it, hooked down
 *   into an outer support; and the bars across in the topping at their spacing;
 * - two ways, both meshes below, the short direction lowest, from support to support and into each by 150 mm; and
 *   above at each edge, over the support and into the panel.
 * A bar above that goes on over a support into the panel beyond is drawn once, by the panel before it along its axis.
 * A bar longer than a commercial one is lapped by `lap` (E.060 12.15), anywhere along it, every other bar of a set a
 * lap and a half off, so that no more than half of them are spliced at one section. Bars are named as the slabs'
 * catalog names them, by diameter.
 */
export function slabRebars(panels: readonly SlabPanelBim[], names: ReadonlyMap<number, string>, cover: number, lap: SlabLap): { rebars: BimRebar[]; barTypes: BimBarType[]; beams: BimBeam[] } {
  const rebars: BimRebar[] = [], beams: BimBeam[] = [], sizes = new Map<string, number>(), byId = new Map(panels.map((panel) => [panel.continuity.box.id, panel]));
  const named = (diameter: number) => { const name = [...names].find(([size]) => Math.abs(size - diameter) < 1e-4)?.[1] ?? barName(diameter); sizes.set(name, diameter); return name; };
  const metres = (bars: SlabBars) => ({ diameter: fromDesign(bars.diameter, 'length'), count: bars.count, spacing: bars.spacing && fromDesign(bars.spacing, 'length') });
  // The panel across a side that the bars go on into, and the support between them.
  const across = (panel: SlabPanelBim, side: Side, same: (other: SlabPanelBim) => boolean) => {
    const neighbour = panel.continuity.neighbours[side].map((item) => ({ item, other: byId.get(item.id) })).filter(({ other }) => other && same(other)).sort((a, b) => b.item.overlap - a.item.overlap)[0];
    return neighbour && { panel: neighbour.other!, gap: neighbour.item.gap };
  };

  // Whether bars along an axis go on into a panel: a two-way one takes them either way, a one-way one along its own.
  const continues = (axis: Axis) => (candidate: SlabPanelBim) => candidate.record.slab.kind === 'two-way' || candidate.record.slab.axis === axis;
  // How far, by its design (E.060 12.12), the bars above a panel's edge along an axis run into it: `end` 0 its start.
  const reachOf = (candidate: SlabPanelBim, axis: Axis, end: 0 | 1): number | undefined => {
    const slab = candidate.record.slab;
    const value = slab.kind === 'two-way' ? (slab.short === axis ? slab.a : slab.b).reach?.[end] : slab.axis === axis ? slab.negativeReach?.[end] : undefined;
    return value === undefined ? undefined : fromDesign(value, 'length');
  };

  for (const panel of panels) {
    const { continuity: { box }, floor, top, record } = panel, slab = record.slab, host = { kind: 'floor' as const, id: floor.id };
    const height = fromDesign(slab.height, 'length'), id = `losa/${floor.id}`, analysed = slab.kind !== 'two-way' && !!slab.openings?.length;
    const at = (axis: Axis, along: number, side: number, z: number): Point3 => axis === 'x' ? { x: along, y: side, z } : { x: side, y: along, z };
    const normalOf = (axis: Axis): Point3 => axis === 'x' ? { x: 0, y: 1, z: 0 } : { x: 1, y: 0, z: 0 };
    // E.060 7.1.3: a bar above hooked down 90° with 12 db where that fits in the slab's thickness within its covers;
    // where it does not, 180° with 4 db and no less than 65 mm, bent round 6 db (Tabla 7.1), its legs 7 db apart.
    const hooked = (a: Point3, b: Point3, inward: Point3, bar: number, start: boolean, end: boolean): Point3[] => {
      if (inward.z >= 0 || 13 * bar <= height - 2 * cover) return hookedPath(a, b, inward, bar, start, end);
      const drop = 7 * bar, back = Math.max(4 * bar, HOOK_180_LEAST), length = Math.hypot(b.x - a.x, b.y - a.y), ux = (b.x - a.x) / length, uy = (b.y - a.y) / length;
      return [...(start ? [{ x: a.x + ux * back, y: a.y + uy * back, z: a.z - drop }, { x: a.x, y: a.y, z: a.z - drop }] : []), a, b,
        ...(end ? [{ x: b.x, y: b.y, z: b.z - drop }, { x: b.x - ux * back, y: b.y - uy * back, z: b.z - drop }] : [])];
    };
    // A ribbed panel's ribs, as beams under its topping: where they are across it and the pieces each runs in, and how
    // high their top is. A bar below it is in a rib, hosted by the piece of it its middle lies in.
    const ribPieces: { across: number; from: number; to: number; id: string }[] = [];
    let ribTop = Number.NEGATIVE_INFINITY, ribAxis: Axis = 'x', ribWidthOf = 0;
    // The piece of the rib one of a bar's ends lies in, its end first, as Revit asks (see confinementBim's beamBars); the one nearest its middle otherwise.
    const ribHost = (across: number, from: number, to: number): BimRebar['host'] => {
      const near = ribPieces.filter((piece) => Math.abs(piece.across - across) <= ribWidthOf), along = (from + to) / 2;
      const holding = near.find((piece) => to >= piece.from && to <= piece.to) ?? near.find((piece) => from >= piece.from && from <= piece.to);
      if (holding) return { kind: 'beam', id: holding.id };
      // Its ends in the supports, beyond the rib: the rib's longest piece.
      if (near.length) return { kind: 'beam', id: near.reduce((best, piece) => piece.to - piece.from > best.to - best.from ? piece : best).id };
      const pool = near.length ? near : ribPieces, distance = (piece: (typeof ribPieces)[number]) => Math.abs(piece.across - across) + (along < piece.from ? piece.from - along : along > piece.to ? along - piece.to : 0);
      const best = pool.reduce((found, piece) => distance(piece) < distance(found) ? piece : found, pool[0]!);
      return { kind: 'beam', id: best.id };
    };
    // A set of straight or hooked bars along one axis, at positions across it from `first`, `count` of them at `spacing`;
    // `apart` how far a bar is from the next, for its lap. Longer than a commercial bar, the set goes as two, every other
    // bar, each lapped where it must be, the second a lap and a half off the first.
    const set = (key: string, axis: Axis, from: number, to: number, first: number, count: number, spacing: number, z: number, bar: number, hooks: { start: boolean; end: boolean }, apart = spacing, hostAt?: (along: number) => BimRebar['host']) => {
      if (!(to - from > 0) || count < 1) return;
      // Under the topping of a ribbed panel a bar is in a rib (one at a time) or in a band (as `hostAt` says).
      const inRibs = ribPieces.length > 0 && z < ribTop - 1e-9;
      const rule = { lap: lap(bar, apart, z - (top - height)), anywhere: true };
      // One stretch of bars, from `a` to `b`, `many` of them from `start`; hooked only where the set is.
      const draw = (name: string, a0: number, b0: number, start: number, many: number, ends: { start: boolean; end: boolean }, step = spacing) => {
        const whole = lappedPieces(a0, b0, bar, ends, [{ from: a0, to: b0 }], false, rule);
        const push = (suffix: string, from0: number, n: number, every: number, pieces: readonly [number, number][]) => pieces.forEach(([a, b], k) => rebars.push({
          id: `${id}/${name}${suffix}${pieces.length > 1 ? `:${k}` : ''}`, host: hostAt ? hostAt((a + b) / 2) : inRibs && axis === ribAxis ? ribHost(from0, a, b) : host, style: 'bar', bar: named(bar), normal: normalOf(axis),
          path: hooked(at(axis, a, from0, z), at(axis, b, from0, z), { x: 0, y: 0, z: -1 }, bar, k === 0 && ends.start, k === pieces.length - 1 && ends.end),
          ...(n > 1 ? { repeat: { count: n, spacing: every } } : {}) }));
        if (whole.length === 1) { push('', start, many, step, whole); return; }
        push(':par', start, Math.ceil(many / 2), 2 * step, whole);
        if (many > 1) push(':impar', start + step, Math.floor(many / 2), 2 * step, lappedPieces(a0, b0, bar, ends, [{ from: a0, to: b0 }], true, rule));
      };
      // The openings of the slab cut the bars that cross them, a cover short of their edges: alike bars go on as one set.
      const runs = barRuns(floor.holes, axis, from, to, first, count, spacing, cover), whole = runs.length === 1 && runs[0]!.pieces.length === 1;
      runs.forEach((run, r) => run.pieces.forEach(([a, b], k) => draw(whole ? key : `${key}:tramo${r}.${k}`, a, b, run.first, run.count,
        { start: hooks.start && Math.abs(a - from) < 1e-9, end: hooks.end && Math.abs(b - to) < 1e-9 })));
      // What each opening interrupts goes on at its sides, half on each, the odd one on both: parallel, a cover from its edge,
      // at the least clear spacing of 7.6.1 (db, and no less than 25 mm), as long and as hooked as the set.
      const across = other(axis), pitch = bar + Math.max(bar, MINIMUM_CLEAR);
      // An opening analysed has its doubled ribs and its cross ribs instead (E.060 13.4.1).
      if (!analysed) floor.holes.forEach((hole, h) => {
        const positions = Array.from({ length: count }, (_, n) => first + n * spacing);
        const cut = positions.filter((position) => insideAlong(hole, axis, position).some(([a, b]) => b > from && a < to)).length;
        if (!cut) return;
        const side = Math.ceil(cut / 2), low = Math.min(...hole.map((point) => point[across])), high = Math.max(...hole.map((point) => point[across]));
        // In the ribs, under a ribbed panel's topping: into the nearest whole ribs at either side, two to a rib, outwards.
        if (inRibs && axis === ribAxis) {
          const whole = [...new Set(ribPieces.filter((piece) => !floor.holes.some((other) => insideAlong(other, axis, piece.across).length)).map((piece) => piece.across))].sort((a, b) => a - b);
          const half = ribWidthOf / 2 - cover - bar / 2;
          [whole.filter((p) => p < low).reverse(), whole.filter((p) => p > high)].forEach((ribs, t) => Array.from({ length: side }, (_, k) => {
            const rib = ribs[Math.floor(k / 2)];
            if (rib !== undefined) draw(`${key}:abertura${h}:${t ? 'b' : 'a'}${k}`, from, to, rib + (k % 2 ? half : -half), 1, hooks);
          }));
          return;
        }
        draw(`${key}:abertura${h}:a`, from, to, low - cover - bar / 2 - (side - 1) * pitch, side, hooks, pitch);
        draw(`${key}:abertura${h}:b`, from, to, high + cover + bar / 2, side, hooks, pitch);
      });
    };
    // Positions across a width at a spacing, the first half a spacing in, and how many.
    const spread = (min: number, max: number, spacing: number) => { const count = Math.max(1, Math.floor((max - min) / spacing + 1e-9)); return { first: min + (max - min - (count - 1) * spacing) / 2, count }; };

    if (slab.kind === 'two-way') {
      const short = slab.short, long = other(short);
      const lowest = top - height + cover;
      const meshes = [[short, slab.a, 0], [long, slab.b, 1]] as const;
      let below = lowest;
      for (const [axis, direction, n] of meshes) {
        const positive = direction.positive && metres(direction.positive);
        if (positive?.spacing) {
          const { first, count } = spread(box.min[other(axis)], box.max[other(axis)], positive.spacing);
          set(`inferior:${axis}`, axis, box.min[axis] - INTO_SUPPORT, box.max[axis] + INTO_SUPPORT, first, count, positive.spacing, below + positive.diameter / 2, positive.diameter, { start: false, end: false });
          below += positive.diameter;
        }
        // Above at each edge the bars cross: an outer one hooked into its support, a shared one once, over it into the panel beyond.
        direction.negative.forEach((bars, end) => {
          if (!bars?.spacing) return;
          const neg = metres(bars), side = `${axis}${end ? '+' : '-'}` as Side, beyond = across(panel, side, continues(axis));
          if (beyond && end === 0) return;
          const span = box.max[axis] - box.min[axis], reach = reachOf(panel, axis, end as 0 | 1) ?? TWO_WAY * span, z = top - cover - neg.diameter / 2 - n * neg.diameter;
          const face = end ? box.max[axis] : box.min[axis], sign = end ? 1 : -1;
          const there = beyond && (reachOf(beyond.panel, axis, end ? 0 : 1) ?? TWO_WAY * (beyond.panel.continuity.box.max[axis] - beyond.panel.continuity.box.min[axis]));
          const outer = beyond ? face + sign * (beyond.gap + there!) : face + sign * INTO_SUPPORT;
          const { first, count } = spread(box.min[other(axis)], box.max[other(axis)], neg.spacing!);
          const [from, to] = end ? [face - reach, outer] : [outer, face + reach];
          set(`superior:${axis}${end ? '+' : '-'}`, axis, from, to, first, count, neg.spacing!, z, neg.diameter, { start: !beyond && !end, end: !beyond && !!end });
        });
      }
      // E.060 13.3.6: at each outer corner, where two discontinuous edges meet on stiff supports, bars for the largest
      // positive moment out to a fifth of the long span, in two layers parallel to the edges top and bottom (13.3.6.4):
      // above under the bars of the edges, hooked into the supports; below over both meshes, 150 mm into them.
      const corner = slab.corners?.bars?.spacing ? metres(slab.corners.bars) : undefined;
      if (corner?.spacing) {
        const reach = fromDesign(slab.corners!.reach, 'length'), edge = panel.continuity.continuous;
        const aboveEdges = Math.max(0, ...[slab.a, slab.b].flatMap((direction) => direction.negative.map((bars) => bars ? fromDesign(bars.diameter, 'length') : 0)));
        for (const sx of ['x-', 'x+'] as const) for (const sy of ['y-', 'y+'] as const) {
          if (edge[sx] || edge[sy]) continue;
          (['x', 'y'] as const).forEach((axis, layer) => {
            const across = other(axis), sideAlong = axis === 'x' ? sx : sy, sideAcross = axis === 'x' ? sy : sx;
            const face = sideAlong.endsWith('-') ? box.min[axis] : box.max[axis], inward = sideAlong.endsWith('-') ? 1 : -1;
            const [from, to] = inward > 0 ? [face - INTO_SUPPORT, face + reach] : [face - reach, face + INTO_SUPPORT];
            const count = Math.max(1, Math.floor(reach / corner.spacing!)), edgeAcross = sideAcross.endsWith('-') ? box.min[across] : box.max[across];
            const first = sideAcross.endsWith('-') ? edgeAcross + corner.spacing! / 2 : edgeAcross - corner.spacing! / 2 - (count - 1) * corner.spacing!;
            const key = `esquina:${sx}${sy}:${axis}`, hook = { start: inward > 0, end: inward < 0 };
            set(`${key}:superior`, axis, from, to, first, count, corner.spacing!, top - cover - 2 * aboveEdges - corner.diameter * (layer + 0.5), corner.diameter, hook);
            set(`${key}:inferior`, axis, from, to, first, count, corner.spacing!, below + corner.diameter * (layer + 0.5), corner.diameter, { start: false, end: false });
          });
        }
      }
      continue;
    }

    // One way: the ribs across the panel, or a strip of solid slab at its spacing.
    const axis = slab.axis, cross = other(axis), clear = box.max[axis] - box.min[axis];
    const same = continues(axis);
    // A ribbed design from before its ribs were kept is drawn once it is designed again.
    if (slab.kind === 'ribbed' && !(slab.ribSpacing && slab.ribWidth && slab.topping)) continue;
    const ribs = slab.kind === 'ribbed' ? spread(box.min[cross], box.max[cross], fromDesign(slab.ribSpacing!, 'length')) : undefined;
    const ribWidth = slab.kind === 'ribbed' ? fromDesign(slab.ribWidth!, 'length') : 0;
    // In a rib, one bar in its middle or two side by side inside the cover; how far apart, or the ribs' spacing for one.
    const pair = (bars: ReturnType<typeof metres>) => {
      const half = ribWidth / 2 - cover - bars.diameter / 2;
      return (bars.count ?? 1) > 1 ? { offsets: [-half, half], apart: 2 * half } : { offsets: [0], apart: fromDesign(slab.ribSpacing!, 'length') };
    };
    // The ribs as beams: each cut at the openings (as far as the band at an analysed opening's end), widened at an end
    // where its shear asks (alternately: half the blocks beside it, taken as the average; in full: all of them).
    if (slab.kind === 'ribbed') {
      const topping = fromDesign(slab.topping!, 'length'), spacing = fromDesign(slab.ribSpacing!, 'length'), depth = height - topping, band = spacing - ribWidth;
      ribTop = top - topping; ribAxis = axis; ribWidthOf = ribWidth;
      const point = (along: number, at: number): Point2 => axis === 'x' ? { x: along, y: at } : { x: at, y: along };
      const beam = (key: string, at: number, from: number, to: number, width: number) => {
        if (!(to - from > 1e-6)) return;
        const beamId = `${floor.id}/${key}`;
        beams.push({ id: beamId, name: `Viguetas ${floor.name}`, level: floor.level, start: point(from, at), end: point(to, at), top: ribTop, width, depth, role: 'vigueta' });
        ribPieces.push({ across: at, from, to, id: beamId });
      };
      const wide = (kind: 'alternate' | 'full') => kind === 'full' ? spacing : (spacing + ribWidth) / 2;
      Array.from({ length: ribs!.count }, (_, n) => ribs!.first + n * spacing).forEach((at, n) => {
        const stretches = floor.holes.flatMap((hole) => insideAlong(hole, axis, at));
        cutAround(box.min[axis], box.max[axis], stretches, analysed ? band : 0).forEach(([from, to], k) => {
          const [start, end] = slab.widening;
          const a = start && Math.abs(from - box.min[axis]) < 1e-9 ? Math.min(to, from + fromDesign(start.length, 'length')) : from;
          const b = end && Math.abs(to - box.max[axis]) < 1e-9 ? Math.max(a, to - fromDesign(end.length, 'length')) : to;
          if (start && a > from) beam(`vigueta:${n}:${k}:ensanche-inicio`, at, from, a, wide(start.kind));
          beam(`vigueta:${n}:${k}`, at, a, b, ribWidth);
          if (end && b < to) beam(`vigueta:${n}:${k}:ensanche-fin`, at, b, to, wide(end.kind));
        });
      });
    }
    const placed = (bars: ReturnType<typeof metres>) => ribs
      ? { first: ribs.first, count: ribs.count, spacing: fromDesign(slab.ribSpacing!, 'length'), ...pair(bars) }
      : { ...spread(box.min[cross], box.max[cross], bars.spacing!), spacing: bars.spacing!, offsets: [0], apart: bars.spacing! };
    // The bars of ribs, below and above, where `placed` puts them; named after `prefix`.
    const ribBars = (prefix: string, positive: SlabBars | undefined, negatives: readonly (SlabBars | undefined)[], where: (bars: ReturnType<typeof metres>) => ReturnType<typeof placed>) => {
      if (positive) {
        const bars = metres(positive), at = where(bars), z = top - height + cover + bars.diameter / 2;
        // In ribs, each one's bars on their own, in it; across a solid strip, as a set.
        at.offsets.forEach((offset, k) => ribPieces.length
          ? Array.from({ length: at.count }, (_, n) => set(`${prefix}inferior:${k}:${n}`, axis, box.min[axis] - INTO_SUPPORT, box.max[axis] + INTO_SUPPORT, at.first + n * at.spacing + offset, 1, at.spacing, z, bars.diameter, { start: false, end: false }, at.apart))
          : set(`${prefix}inferior:${k}`, axis, box.min[axis] - INTO_SUPPORT, box.max[axis] + INTO_SUPPORT, at.first + offset, at.count, at.spacing, z, bars.diameter, { start: false, end: false }, at.apart));
      }
      negatives.forEach((negative, end) => {
        if (!negative) return;
        const side = `${axis}${end ? '+' : '-'}` as Side, beyond = across(panel, side, same);
        if (beyond && end === 0) return;
        const bars = metres(negative), at = where(bars), face = end ? box.max[axis] : box.min[axis], sign = end ? 1 : -1;
        const beyondClear = beyond ? beyond.panel.continuity.box.max[axis] - beyond.panel.continuity.box.min[axis] : 0;
        const reach = reachOf(panel, axis, end as 0 | 1) ?? (beyond ? INTERIOR * Math.max(clear, beyondClear) : EXTERIOR * clear);
        const there = beyond && (reachOf(beyond.panel, axis, end ? 0 : 1) ?? INTERIOR * Math.max(clear, beyondClear));
        const outer = beyond ? face + sign * (beyond.gap + there!) : face + sign * INTO_SUPPORT;
        const [from, to] = end ? [face - reach, outer] : [outer, face + reach];
        at.offsets.forEach((offset, k) => set(`${prefix}superior:${end ? 'fin' : 'inicio'}:${k}`, axis, from, to, at.first + offset, at.count, at.spacing, top - cover - bars.diameter / 2, bars.diameter, { start: !beyond && !end, end: !beyond && !!end }, at.apart));
      });
    };
    ribBars('', slab.positive, slab.negative, placed);
    // An opening analysed: beside each rib that frames it a rib more, with the bars the doubled rib asks, on the side
    // towards the opening where it fits, away from it where it does not; and at its ends the bands of solid slab, their
    // bars below across the ribs from the far face of one doubled rib to the other's.
    (slab.openings ?? []).forEach((opening, o) => {
      const [low, high] = opening.ribs.map((value) => fromDesign(value, 'length')) as [number, number];
      const hole = floor.holes[o], edgeLow = hole ? Math.min(...hole.map((point) => point[cross])) : high, edgeHigh = hole ? Math.max(...hole.map((point) => point[cross])) : low;
      // Where the design put them; from before it kept them, by the same rule.
      const twins = opening.twins ? opening.twins.map((value) => fromDesign(value, 'length')) : [low + 1.5 * ribWidth + cover <= edgeLow ? low + ribWidth : low - ribWidth, high - 1.5 * ribWidth - cover >= edgeHigh ? high - ribWidth : high + ribWidth];
      // The rib more of each doubled rib, and the bands, as beams.
      const topping = fromDesign(slab.topping!, 'length'), depth = height - topping;
      const point = (along: number, at: number): Point2 => axis === 'x' ? { x: along, y: at } : { x: at, y: along };
      const crossPoint = (along: number, at: number): Point2 => point(along, at);
      twins.forEach((twin, t) => {
        const beamId = `${floor.id}/abertura${o}:vigueta${t}`;
        beams.push({ id: beamId, name: `Viguetas ${floor.name}`, level: floor.level, start: point(box.min[axis], twin), end: point(box.max[axis], twin), top: top - topping, width: ribWidth, depth, role: 'vigueta' });
        ribPieces.push({ across: twin, from: box.min[axis], to: box.max[axis], id: beamId });
      });
      const bandIds = opening.bands.map((band, b) => {
        const beamId = `${floor.id}/abertura${o}:banda${b}`, centre = fromDesign(band.at, 'length');
        beams.push({ id: beamId, name: `Viguetas ${floor.name}`, level: floor.level, start: crossPoint(centre, Math.min(low, twins[0]!) - ribWidth / 2), end: crossPoint(centre, Math.max(high, twins[1]!) + ribWidth / 2),
          top: top - topping, width: fromDesign(band.width, 'length'), depth, role: 'vigueta' });
        return beamId;
      });
      twins.forEach((twin, t) => ribBars(`abertura${o}:vigueta${t}:`, opening.edge.positive, opening.edge.negative,
        (bars) => ({ first: twin, count: 1, spacing: fromDesign(slab.ribSpacing!, 'length'), ...pair(bars) })));
      const outerLow = Math.min(low, twins[0]!) - ribWidth / 2 + cover, outerHigh = Math.max(high, twins[1]!) + ribWidth / 2 - cover;
      opening.bands.forEach((band, b) => {
        if (!band.bars?.count) return;
        const bars = metres(band.bars), centre = fromDesign(band.at, 'length'), width = fromDesign(band.width, 'length'), count = band.bars.count;
        const pitch = count > 1 ? (width - 2 * cover - bars.diameter) / (count - 1) : 0, first = centre - (count > 1 ? (width / 2 - cover - bars.diameter / 2) : 0);
        const below = top - height + cover + bars.diameter / 2 + (slab.positive ? fromDesign(slab.positive.diameter, 'length') : 0);
        set(`abertura${o}:transversal${b}`, cross, outerLow, outerHigh, first, count, pitch || 1, below, bars.diameter, { start: false, end: false }, pitch || 1, () => ({ kind: 'beam', id: bandIds[b]! }));
      });
    });
    // Across: in the topping, or across a solid strip above its bars below, at their spacing along the span.
    const temperature = metres(slab.temperature);
    if (temperature.spacing) {
      const along = spread(box.min[axis], box.max[axis], temperature.spacing);
      // Under the bars above, so as not to cross them at their level.
      const above = Math.max(0, ...slab.negative.map((bars) => bars ? fromDesign(bars.diameter, 'length') : 0));
      const z = slab.kind === 'ribbed' ? top - cover - above - temperature.diameter / 2 : top - height + cover + (slab.positive ? fromDesign(slab.positive.diameter, 'length') : 0) + temperature.diameter / 2;
      set('temperatura', cross, box.min[cross], box.max[cross], along.first, along.count, temperature.spacing, z, temperature.diameter, { start: false, end: false });
    }
  }
  return { rebars, beams, barTypes: [...sizes].map(([name, diameter]) => barTypeOf(name, diameter)) };
}

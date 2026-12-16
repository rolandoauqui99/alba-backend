import { sectionParts, type ReinforcementLayout, type SectionShape } from '@rolandoauqui99/masonry-design';
import { designFrom, designIn } from './designUnits.js';

/** Where an element stands in its wall, in metres from the start of the wall. */
export interface ConfinementPlace {
  wallLength: number;
  clearHeight: number;
  /** Centres of the columns the element stands for; empty for a solera, which runs along the wall. */
  along: readonly number[];
  /** Their size along the wall in the plan, in metres: where they are drawn when nothing was designed. */
  depths?: readonly number[];
}

/** The reinforcement chosen, as the design placed it, in the units of the designs: enough to draw it, nothing to verify it again. */
export interface ConfinementDetail {
  section: SectionShape;
  /** Length of the element: the clear height of a column, the length of a solera. */
  length: number;
  /** Clear cover to the hoop. */
  cover?: number;
  bars: readonly { catalogId: string; diameter: number; x: number; y: number }[];
  /**
   * How each bar, in the order of `bars`, is anchored at the start and the end of the element: straight, or with a
   * standard 90° hook where the room there does not hold ld (E.060 12.2, 12.5); its ld and ldh. Designs kept before
   * anchorage was kept have none.
   */
  anchorage?: readonly { ld: number; ldh: number; start: { kind: 'straight' | 'hook'; available: number }; end: { kind: 'straight' | 'hook'; available: number } }[];
  /** The lap of its vertical bars where they continue from the storey below, 45 db (E.070 11.5); none in the first storey. */
  lap?: number;
  stirrup: {
    catalogId: string;
    diameter: number;
    bendInsideDiameter: number;
    /** The closing hooks: their bend and the straight tail past it. */
    hookDegrees?: number;
    hookTail?: number;
    centerline: readonly { x: number; y: number }[];
    /** Of an L or a T, the hoop of each other rectangle. */
    joined?: readonly (readonly { x: number; y: number }[])[];
    zones: readonly { from: number; to: number; spacing: number }[];
    /** Every hoop, measured from the start of the element. */
    positions: readonly number[];
  };
}

/**
 * Where a column begins along its wall, in the unit given. An end column closes the wall: it is flush with its end,
 * whatever size it was drawn with in the plan. An interior one stands centred where it was drawn.
 */
export function columnStart(along: number, depth: number, wallLength: number, atEnd: boolean): number {
  if (atEnd) return along < wallLength / 2 ? 0 : wallLength - depth;
  return Math.min(Math.max(along - depth / 2, 0), wallLength - depth);
}

/** The detail of a design solution, kept small; with how its bars are anchored and lapped, when the design says. */
export function confinementDetail(section: SectionShape, layout: ReinforcementLayout, length: number, cover?: number,
  anchorage?: { bars: NonNullable<ConfinementDetail['anchorage']>; lap?: number }): ConfinementDetail {
  const { stirrup } = layout;
  return {
    section: { width: section.width, depth: section.depth, ...(section.joined?.length ? { joined: section.joined } : {}) }, length, ...(cover === undefined ? {} : { cover }),
    bars: layout.bars.map(({ catalogId, diameter, x, y }) => ({ catalogId, diameter, x, y })),
    ...(anchorage ? { anchorage: anchorage.bars.map(({ ld, ldh, start, end }) => ({ ld, ldh, start: { kind: start.kind, available: start.available }, end: { kind: end.kind, available: end.available } })) } : {}),
    ...(anchorage?.lap === undefined ? {} : { lap: anchorage.lap }),
    stirrup: { catalogId: stirrup.catalogId, diameter: stirrup.diameter, bendInsideDiameter: stirrup.bendInsideDiameter, hookDegrees: stirrup.hookDegrees, hookTail: stirrup.hookTail, centerline: stirrup.centerline,
      ...(stirrup.joined?.length ? { joined: stirrup.joined } : {}),
      zones: stirrup.zones.map(({ from, to, spacing }) => ({ from, to, spacing })), positions: stirrup.positions },
  };
}

/** A section's overall sizes, written in mm: across by along its first wall, an L or a T by its extent. */
export function sectionSize(section: SectionShape): string {
  const parts = sectionParts(section);
  const extent = (low: (p: (typeof parts)[number]) => number, high: (p: (typeof parts)[number]) => number) => Math.round(designIn(Math.max(...parts.map(high)) - Math.min(...parts.map(low)), 'mm'));
  return `${extent((p) => p.x - p.width / 2, (p) => p.x + p.width / 2)}×${extent((p) => p.y - p.depth / 2, (p) => p.y + p.depth / 2)}`;
}

/** Bars by name and count, as drawn: "4 Ø 3/8"" or "2 Ø 1/2" + 2 Ø 3/8"". */
export function barsText(bars: ConfinementDetail['bars']): string {
  const counts = new Map<string, number>();
  for (const bar of bars) counts.set(bar.catalogId, (counts.get(bar.catalogId) ?? 0) + 1);
  return [...counts].map(([name, count]) => `${count} ${name}`).join(' + ');
}

/** Gaps within this of each other are one spacing. */
const TOLERANCE = designFrom(1, 'mm');
/** A length of a design, written in cm. */
const cm = (value: number) => String(Number(designIn(value, 'cm').toFixed(1)));

/**
 * How hoops are written on a drawing, from one end to the middle, in cm: "1@5, 4@10, r@25".
 * The first is at its distance from the end; then each run of equal spacing; the last run is the rest.
 * Hoops are spread evenly within a zone, so a gap is written as the spacing of its zone, the largest it may be.
 */
export function stirrupNotation(positions: readonly number[], length: number, zones: readonly { from: number; to: number; spacing: number }[] = []): string {
  const half = [...positions].sort((a, b) => a - b).filter((position) => position <= length / 2 + TOLERANCE);
  if (!half.length) return '';
  const runs: { count: number; spacing: number }[] = [{ count: 1, spacing: half[0]! }];
  for (let n = 1; n < half.length; n += 1) {
    const gap = half[n]! - half[n - 1]!, middle = (half[n]! + half[n - 1]!) / 2;
    const zone = zones.find((item) => middle >= item.from - TOLERANCE && middle <= item.to + TOLERANCE);
    const spacing = zone && gap <= zone.spacing + TOLERANCE ? zone.spacing : gap, last = runs.at(-1)!;
    // The first hoop joins the run after it when it sits at that same spacing: "9@5", not "1@5, 8@5".
    if (Math.abs(last.spacing - spacing) <= TOLERANCE) last.count += 1;
    else runs.push({ count: 1, spacing });
  }
  return runs.map((run, n) => `${n > 0 && n === runs.length - 1 ? 'r' : run.count}@${cm(run.spacing)}`).join(', ');
}

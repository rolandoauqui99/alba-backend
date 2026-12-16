import { cutAround, insideAlong } from '../bim/slabOpenings.js';
import { ribPositions } from './ribbedOpenings.js';
import type { Axis, PanelBox } from './slabContinuity.js';

interface Point { x: number; y: number }
/** What of an aligerado takes the place of blocks: its widened ends, its openings, and at an opening analysed its doubled ribs and its bands. */
export interface RibbedLayout {
  box: PanelBox; axis: Axis;
  /** Between rib axes, and of a rib; along the span, of a block. */
  ribSpacing: number; ribWidth: number; blockLength: number;
  widening: readonly [{ kind: 'alternate' | 'full'; length: number } | undefined, { kind: 'alternate' | 'full'; length: number } | undefined];
  holes: readonly (readonly Point[])[];
  openings?: readonly { twins: readonly [number, number]; bands: readonly { at: number; width: number }[] }[];
}

/**
 * The blocks of an aligerado, net, as the Norma Técnica de Metrados counts them (OE.2.3.9.2.4: «la cantidad neta …
 * sin considerar desperdicios»): a row of them in each bay between ribs and in a strip at an edge as wide as a block,
 * each block as wide as the bay and `blockLength` long, as many whole ones as fit along it. None where the slab is
 * solid instead: a widened end (all of them where it is widened in full, every other one where alternately), an
 * opening, the band at an analysed opening's end, a bay a doubled rib takes.
 */
export function ribbedBlocks(layout: RibbedLayout): number {
  const { box, axis, ribSpacing: s, ribWidth: bw, blockLength } = layout, cross: Axis = axis === 'x' ? 'y' : 'x', blockWidth = s - bw;
  if (!(blockWidth > 0 && blockLength > 0)) return 0;
  const ribs = ribPositions(box.min[cross], box.max[cross], s);
  // The rows: each bay between ribs, and the strips at the edges as many rows as fit in them.
  const rows: number[] = ribs.slice(1).map((at, n) => (ribs[n]! + at) / 2);
  const edge = (from: number, to: number) => { const fit = Math.floor((to - from) / blockWidth + 1e-9); return Array.from({ length: fit }, (_, k) => from + blockWidth * (k + 0.5)); };
  rows.push(...edge(box.min[cross], ribs[0]! - bw / 2), ...edge(ribs.at(-1)! + bw / 2, box.max[cross]));
  const twins = (layout.openings ?? []).flatMap((opening) => opening.twins);
  const bands = (layout.openings ?? []).flatMap((opening) => opening.bands);
  const [start, end] = layout.widening, from = box.min[axis], to = box.max[axis];
  const count = (length: number) => Math.floor(length / blockLength + 1e-9);
  let total = 0;
  for (const row of rows) {
    // A doubled rib takes the bay it stands in.
    if (twins.some((twin) => Math.abs(twin - row) < blockWidth / 2)) continue;
    // Where the slab is solid along the row: its openings, and the bands at the ends of the analysed ones that the row runs into.
    const solid = layout.holes.flatMap((hole) => insideAlong(hole, axis, row));
    const banded = solid.length ? bands.map((band): [number, number] => [band.at - band.width / 2, band.at + band.width / 2]) : [];
    const free = cutAround(from, to, [...solid, ...banded], 0);
    for (const [a, b] of free) {
      // A widened end within the stretch: in full, no blocks there; alternately, every other one.
      const startZone = start && Math.abs(a - from) < 1e-9 ? Math.min(b - a, start.length) : 0, endZone = end && Math.abs(b - to) < 1e-9 ? Math.min(b - a - startZone, end.length) : 0;
      const zone = (kind: 'alternate' | 'full' | undefined, length: number) => kind === 'alternate' ? Math.floor(count(length) / 2) : 0;
      total += count(b - a - startZone - endZone) + zone(start?.kind, startZone) + zone(end?.kind, endZone);
    }
  }
  return total;
}

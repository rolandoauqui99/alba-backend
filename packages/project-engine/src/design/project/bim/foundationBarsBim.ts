import type { BimBarType, BimRebar, Point2, Point3 } from '../../../shared/bim.js';
import { fromDesign } from '../designUnits.js';
import type { FoundationLayout, WallFoundation } from '../foundations/foundationLayout.js';
import { plinthFaces } from '../foundations/splices.js';
import { faceBars, stirrupInsets } from './stirrupBars.js';
import { barTypeOf, hookedPath, lappedPieces } from './confinementBim.js';
import { barName, FIRST, hookTail } from './foundationBeamBim.js';

/** The pieces a sobrecimiento is built in between the columns: each with its id and where it runs along the wall. */
export type PlinthPieces = ReadonlyMap<string, readonly { id: string; from: number; to: number }[]>;

/** Where a wall's foundation runs: points along its axis from its centre, across it, and up. */
function frame(wall: WallFoundation) {
  const { center, axis } = wall.plinth, across = { x: -axis.y, y: axis.x };
  return { axis, across, at: (along: number, side: number, z: number): Point3 => ({ x: center.x + axis.x * along + across.x * side, y: center.y + axis.y * along + across.y * side, z }) };
}
/** Lapped pieces of a run with a lap, or the run whole without one (a design from before laps were kept). */
const piecesOf = (from: number, to: number, diameter: number, hooks: { start: boolean; end: boolean }, spans: readonly { from: number; to: number }[], stagger: boolean, rule?: { lap: number; keepOut?: number; anywhere?: boolean }) =>
  rule ? lappedPieces(from, to, diameter, hooks, spans, stagger, rule) : [[from, to] as [number, number]];

/**
 * The bars of a reinforced continuous footing, hosted by the footing it lies in. Across it, at the spacing designed,
 * on the bottom inside its cover, hooked up at both ends where they do not develop straight (E.060 15.6). Along it,
 * laid over those, as many as the spacing of the shrinkage and temperature steel asks (9.7) across its width, from end
 * to end inside the cover, hooked up into the footing across where it meets one, so that they are anchored in it at a T
 * or an L (15.6, 12.5); lapped where longer than a commercial bar, by the Class B lap (12.15), anywhere along the
 * footing, every other bar a lap and a half off. Lengths in metres.
 */
export function footingRebars(layout: FoundationLayout): { rebars: BimRebar[]; barTypes: BimBarType[] } {
  const rebars: BimRebar[] = [], sizes = new Map<string, number>();
  for (const wall of layout.walls) {
    const footing = wall.record.foundation!.footing;
    if (footing.kind !== 'reinforced' || !footing.bar || !footing.longitudinalSpacing) continue;
    const width = fromDesign(footing.width, 'length'), cover = fromDesign(footing.cover, 'length'), bar = fromDesign(footing.bar.diameter, 'length');
    const spacing = fromDesign(footing.bar.spacing, 'length'), along = fromDesign(footing.longitudinalSpacing, 'length'), lap = footing.lap && fromDesign(footing.lap, 'length');
    const { axis, across, at } = frame(wall), { from, to, meets } = wall.along, host = { kind: 'footing' as const, id: `cimiento#${wall.ring}` };
    const name = barName(bar), up = { x: 0, y: 0, z: 1 };
    sizes.set(name, bar);
    if (!(spacing > 0) || !(to - from > 2 * cover) || !(width > 2 * cover)) continue;
    // Across: the first inside the cover from the footing's start, repeated along it at the spacing designed; every bar
    // its cover clear of the faces, its axis half a bar further in.
    const inset = cover + bar / 2, low = layout.bottom + inset, count = Math.floor((to - from - 2 * inset) / spacing + 1e-9) + 1, hooked = !!footing.bar.hooked;
    rebars.push({ id: `cimiento/${wall.wallId}/transversal`, host, style: 'bar', bar: name, normal: { x: axis.x, y: axis.y, z: 0 },
      path: hookedPath(at(from + inset, -width / 2 + inset, low), at(from + inset, width / 2 - inset, low), up, bar, hooked, hooked), ...(count > 1 ? { repeat: { count, spacing } } : {}) });
    // Along: over those across, spread evenly within the cover at no more than the spacing designed.
    const z = low + bar, span = width - 2 * cover - bar, bars = Math.max(2, Math.ceil(span / along - 1e-9) + 1);
    for (let n = 0; n < bars; n++) {
      const side = -span / 2 + span * n / (bars - 1), hooks = { start: meets.start, end: meets.end };
      const pieces = piecesOf(from + inset, to - inset, bar, hooks, [{ from: from + inset, to: to - inset }], n % 2 === 1, lap ? { lap, anywhere: true } : undefined);
      pieces.forEach(([a, b], k) => rebars.push({ id: `cimiento/${wall.wallId}/longitudinal:${n}${pieces.length > 1 ? `:${k}` : ''}`, host, style: 'bar', bar: name, normal: { x: across.x, y: across.y, z: 0 },
        path: hookedPath(at(a, side, z), at(b, side, z), up, bar, k === 0 && hooks.start, k === pieces.length - 1 && hooks.end) }));
    }
  }
  return { rebars, barTypes: [...sizes].map(([name, diameter]) => barTypeOf(name, diameter)) };
}

/**
 * The bars of a reinforced sobrecimiento, a foundation beam (E.060 15.2.4, 21.12.3): those designed, as many below as
 * above, spread inside the stirrups, continuous along the wall through its columns, each piece of a lapped bar hosted by
 * the piece of sobrecimiento its middle falls in; at both ends hooked into the section, anchored in what it meets there
 * (21.12.3.1); lapped where longer than a commercial bar, by the Class B lap of each face (12.15), never within twice
 * its height of a column (21.4.4.2, by 21.12.3.3), every other bar a lap and a half off. Its closed stirrups in each
 * piece, from FIRST in from either column at the spacing designed (21.12.3.2). Lengths in metres.
 */
export function plinthRebars(layout: FoundationLayout, pieces: PlinthPieces): { rebars: BimRebar[]; barTypes: BimBarType[] } {
  const rebars: BimRebar[] = [], sizes = new Map<string, number>();
  for (const wall of layout.walls) {
    const plinth = wall.record.foundation!.plinth, spans = pieces.get(wall.wallId) ?? [];
    if (plinth.kind !== 'reinforced' || !plinth.bars || !plinth.stirrup || !spans.length) continue;
    const width = wall.plinth.width, height = layout.plinthTop - layout.top, length = wall.plinth.length, cover = fromDesign(plinth.cover, 'length');
    const bar = fromDesign(plinth.bars.diameter, 'length'), tie = fromDesign(plinth.stirrup, 'length'), spacing = plinth.stirrupSpacing && fromDesign(plinth.stirrupSpacing, 'length');
    const laps = plinth.lap && { bottom: fromDesign(plinth.lap.bottom, 'length'), top: fromDesign(plinth.lap.top, 'length') };
    if (!(height > 2 * (cover + tie + bar)) || !(width > 2 * (cover + tie + bar))) continue;
    const { axis, across, at } = frame(wall), barKey = barName(bar), tieKey = barName(tie);
    sizes.set(barKey, bar); sizes.set(tieKey, tie);
    // Along the wall from its start: the frame's points are from its centre.
    const point = (along: number, side: number, z: number) => at(along - length / 2, side, z);
    // The piece one of a bar's ends lies in, its end first; the longest where neither is in one: as Revit asks (see confinementBim's beamBars).
    const longest = spans.reduce((best, span) => span.to - span.from > best.to - best.from ? span : best, spans[0]!).id;
    const holding = (a: number, b: number) => spans.find((span) => b >= span.from && b <= span.to)?.id ?? spans.find((span) => a >= span.from && a <= span.to)?.id;
    const faces = plinthFaces(plinth.bars.count);
    // Each face's bars inside its stirrups, the corner ones in their bends.
    const insets = stirrupInsets(cover, tie, bar, barTypeOf(tieKey, tie).tieBend);
    const rows = [
      { face: 'inf', z: (inset: number) => layout.top + inset, count: faces.bottom, inward: 1, lap: laps?.bottom },
      { face: 'sup', z: (inset: number) => layout.plinthTop - inset, count: faces.top, inward: -1, lap: laps?.top },
    ];
    for (const { face, z: zOf, count, inward, lap } of rows) faceBars(width, insets, count).forEach(({ side, inset }, n) => {
      if (!count) return;
      const z = zOf(inset);
      const runs = piecesOf(cover, length - cover, bar, { start: true, end: true }, spans, n % 2 === 1, lap ? { lap, keepOut: 2 * height } : undefined);
      runs.forEach(([a, b], k) => rebars.push({ id: `sobrecimiento/${wall.wallId}/bar:${face}:${n}${runs.length > 1 ? `:${k}` : ''}`, host: { kind: 'wall', id: holding(a, b) ?? longest }, style: 'bar', bar: barKey,
        path: hookedPath(point(a, side, z), point(b, side, z), { x: 0, y: 0, z: inward }, bar, k === 0, k === runs.length - 1), normal: { x: across.x, y: across.y, z: 0 } }));
    });
    // The stirrups of each piece: closed round the bars, as many as fit at the spacing.
    const half = width / 2 - cover - tie / 2, low = layout.top + cover + tie / 2, high = layout.plinthTop - cover - tie / 2;
    for (const span of spans) {
      const clear = span.to - span.from;
      if (!(clear > 2 * FIRST)) continue;
      const ring = (along: number): Point3[] => { const corners = [point(along, -half, low), point(along, half, low), point(along, half, high), point(along, -half, high)]; return [corners.at(-1)!, ...corners]; };
      const stirrups = spacing && spacing > 0 ? Math.floor((clear - 2 * FIRST) / spacing + 1e-9) + 1 : 1;
      rebars.push({ id: `sobrecimiento/${wall.wallId}/hoop:${span.id}`, host: { kind: 'wall', id: span.id }, style: 'tie', bar: tieKey, path: ring(span.from + FIRST), normal: { x: axis.x, y: axis.y, z: 0 },
        hooks: { angle: 135, tail: hookTail(tie) }, ...(stirrups > 1 && spacing ? { repeat: { count: stirrups, spacing } } : {}) });
    }
  }
  return { rebars, barTypes: [...sizes].map(([name, diameter]) => barTypeOf(name, diameter)) };
}

/** Where a sobrecimiento's pieces run along its wall, from the wall's start: what `plinthRebars` hosts them by. */
export const pieceSpan = (piece: { id: string; start: Point2; end: Point2 }, offset: number) => ({ id: piece.id, from: offset, to: offset + Math.hypot(piece.end.x - piece.start.x, piece.end.y - piece.start.y) });

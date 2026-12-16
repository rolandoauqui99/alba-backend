import type { BimBarType, BimBeam, BimRebar, Point3 } from '../../../shared/bim.js';
import type { FoundationLayout } from '../foundations/foundationLayout.js';
import { fromDesign } from '../designUnits.js';
import { barTypeOf, hookedPath, lappedPieces } from './confinementBim.js';
import { faceBars, stirrupInsets } from './stirrupBars.js';

/** The commercial name of a bar by its diameter in millimetres; others by their millimetres. */
const NAMES: readonly [number, string][] = [[6, 'Ø 6 mm'], [8, 'Ø 8 mm'], [9.5, 'Ø 3/8"'], [12, 'Ø 12 mm'], [12.7, 'Ø 1/2"'], [15.9, 'Ø 5/8"'], [19.1, 'Ø 3/4"'], [22.2, 'Ø 7/8"'], [25.4, 'Ø 1"']];
export const barName = (metres: number) => { const mm = metres * 1000; return NAMES.find(([size]) => Math.abs(size - mm) < 0.15)?.[1] ?? `Ø ${Number(mm.toFixed(1))} mm`; };
/** E.060 7.1.3: the extension past a 135° stirrup hook, 6 db and no less than 75 mm. */
export const hookTail = (diameter: number) => Math.max(6 * diameter, 0.075);
/** The first stirrup this far from each end of the beam. */
export const FIRST = 0.05;

/**
 * The foundation beams as the BIM model takes them: each a concrete beam on the foundation level, its top as high
 * over the base of the footing as it is deep, with its bars along it, as many on top as below, inside its cover,
 * anchored at both ends in the footings it ties with a standard 90° hook turned into the section (E.060 21.12.3.1);
 * lapped where longer than a commercial bar, by the Class B lap of each face (12.15), never within twice its depth of
 * either end (21.4.4.2, by 21.12.3.3), every other bar a lap and a half off; and its closed stirrups at the spacing
 * designed. Lengths in metres; `cover` to the stirrups.
 */
export function foundationBeamsBim(layout: FoundationLayout, level: string, cover: number): { beams: BimBeam[]; rebars: BimRebar[]; barTypes: BimBarType[] } {
  const beams: BimBeam[] = [], rebars: BimRebar[] = [], sizes = new Map<string, number>();
  for (const { id, from, to, start, end, width, depth, beam } of layout.beams) {
    const length = Math.hypot(end.x - start.x, end.y - start.y);
    if (!(length > 2 * FIRST)) continue;
    const host = `cimiento/viga:${id}`, top = layout.bottom + depth;
    beams.push({ id: host, name: `Viga de cimentación ${from}-${to}`, level, start, end, top, width, depth, role: 'cimentacion', cover });
    const axis = { x: (end.x - start.x) / length, y: (end.y - start.y) / length }, across = { x: -axis.y, y: axis.x };
    const at = (along: number, side: number, z: number): Point3 => ({ x: start.x + axis.x * along + across.x * side, y: start.y + axis.y * along + across.y * side, z });
    const bar = fromDesign(beam.bars.diameter, 'length'), tie = fromDesign(beam.stirrup.diameter, 'length'), spacing = fromDesign(beam.stirrup.spacing, 'length');
    const barKey = barName(bar), tieKey = barName(tie);
    sizes.set(barKey, bar); sizes.set(tieKey, tie);
    // The bars: as many on each face, spread across the width inside the stirrups, from cover to cover along it.
    // The corner ones in the bends of the stirrups, the others against their legs.
    const count = Math.max(2, beam.bars.count), bars = faceBars(width, stirrupInsets(cover, tie, bar, barTypeOf(tieKey, tie).tieBend), count);
    const faces = [(inset: number) => layout.bottom + inset, (inset: number) => top - inset];
    const laps = beam.lap && { bottom: fromDesign(beam.lap.bottom, 'length'), top: fromDesign(beam.lap.top, 'length') };
    faces.forEach((zOf, face) => bars.forEach(({ side, inset }, n) => {
      const lap = laps && (face ? laps.top : laps.bottom), z = zOf(inset);
      // Each end its cover clear of the beam's end, its axis half a bar further in.
      const end = cover + bar / 2, pieces = lap ? lappedPieces(end, length - end, bar, { start: true, end: true }, [{ from: 0, to: length }], n % 2 === 1, { lap, keepOut: 2 * depth }) : [[end, length - end] as [number, number]];
      pieces.forEach(([a, b], k) => rebars.push({ id: `${host}/bar:${face ? 'sup' : 'inf'}:${n}${pieces.length > 1 ? `:${k}` : ''}`, host: { kind: 'beam', id: host }, style: 'bar', bar: barKey,
        path: hookedPath(at(a, side, z), at(b, side, z), { x: 0, y: 0, z: face ? -1 : 1 }, bar, k === 0, k === pieces.length - 1), normal: { x: across.x, y: across.y, z: 0 } }));
    }));
    // The stirrups: closed, round the bars, from FIRST in from the joint at the spacing designed, as many as fit.
    const half = width / 2 - cover - tie / 2, low = layout.bottom + cover + tie / 2, high = top - cover - tie / 2;
    const corners = (along: number) => { const ring = [at(along, -half, low), at(along, half, low), at(along, half, high), at(along, -half, high)]; return [ring.at(-1)!, ...ring]; };
    const stirrups = spacing > 0 ? Math.floor((length - 2 * FIRST) / spacing + 1e-9) + 1 : 1;
    rebars.push({ id: `${host}/hoop`, host: { kind: 'beam', id: host }, style: 'tie', bar: tieKey, path: corners(FIRST), normal: { x: axis.x, y: axis.y, z: 0 },
      hooks: { angle: 135, tail: hookTail(tie) }, ...(stirrups > 1 ? { repeat: { count: stirrups, spacing } } : {}) });
  }
  return { beams, rebars, barTypes: [...sizes].map(([name, diameter]) => barTypeOf(name, diameter)) };
}

import { E060OneWaySlab2009, E060SlabBand2009, type OneWaySlabInput, type OneWaySlabSpan, type RuleResult } from '@app-alba/peru-rne';
import { MODEL_UNITS } from '../../../shared/units.js';
import type { Axis, PanelBox } from './slabContinuity.js';

/** The rules work in the project's own units: nothing is converted. */
const oneWay = new E060OneWaySlab2009(MODEL_UNITS.units);
const band = new E060SlabBand2009(MODEL_UNITS.units);

interface Point { x: number; y: number }
/** An opening a rib analysis takes: a rectangle square to the plan's axes. */
const RECTANGULAR = 0.02;

/** Where the ribs of a panel are across it: one every spacing, centred in it. */
export function ribPositions(min: number, max: number, spacing: number): number[] {
  const count = Math.max(1, Math.floor((max - min) / spacing + 1e-9)), first = min + (max - min - (count - 1) * spacing) / 2;
  return Array.from({ length: count }, (_, n) => first + n * spacing);
}

/** The opening of a ribbed panel as analysed: the ribs that frame it, the design of those doubled, and the cross ribs at its ends. */
export interface RibbedOpening {
  /** Across the panel, the axes of the ribs at either side of it, doubled towards it. */
  ribs: readonly [number, number];
  /** Where the rib more of each doubled rib is: towards the opening where it fits inside the cover, away from it where it does not. */
  twins: readonly [number, number];
  edge: ReturnType<E060OneWaySlab2009['design']>['design'];
  /** At each end of it the cut ribs bear on: a band of solid slab, where along the panel its middle is, its width, and its design. */
  bands: readonly { at: number; width: number; design: ReturnType<E060SlabBand2009['design']>['design'] }[];
}

/**
 * An opening of a ribbed panel by analysis (E.060 8.3.1, as 13.4.1 asks): the ribs it cuts bear, from the support to
 * it, on a cross rib at its end, a band of solid slab one row of blocks wide that spans, simply supported, between the
 * ribs at its sides; those ribs, doubled, take the band's reactions as point loads besides their own load, and are
 * analysed along their strip with the live load laid out as 8.9.2 allows, the point loads leaving the coefficients of
 * 8.3.3 (c). The cut ribs' reactions, of the stretch from the support to the opening, are taken as on a simple span,
 * and the band's own weight as all of solid concrete: the engineer's criteria, on the safe side. None when it is not a
 * rectangle inside the panel with ribs at both its sides: then 13.4.1 is left to the engineer.
 */
export function analyseRibbedOpening(hole: readonly Point[], box: PanelBox, axis: Axis, strip: { input: OneWaySlabInput; own: number }, perArea: { dead: number; live: number },
  bars: { concreteStrength: number; yieldStrength: number; bars: OneWaySlabInput['bars']; cover: number }, concreteWeight: number):
  { opening: RibbedOpening; checks: RuleResult[] } | undefined {
  const cross: Axis = axis === 'x' ? 'y' : 'x', section = strip.input.section;
  const xs = hole.map((p) => p.x), ys = hole.map((p) => p.y), lo = { x: Math.min(...xs), y: Math.min(...ys) }, hi = { x: Math.max(...xs), y: Math.max(...ys) };
  const area = Math.abs(hole.reduce((sum, p, n) => { const q = hole[(n + 1) % hole.length]!; return sum + p.x * q.y - q.x * p.y; }, 0) / 2), full = (hi.x - lo.x) * (hi.y - lo.y);
  if (!(full > 0) || Math.abs(area - full) > RECTANGULAR * full) return undefined;
  if (lo[axis] < box.min[axis] - 1e-6 || hi[axis] > box.max[axis] + 1e-6 || lo[cross] < box.min[cross] - 1e-6 || hi[cross] > box.max[cross] + 1e-6) return undefined;
  const s = section.ribSpacing!, bw = section.ribWidth!, positions = ribPositions(box.min[cross], box.max[cross], s);
  const cut = positions.filter((p) => p > lo[cross] && p < hi[cross]);
  const below = positions.filter((p) => p < lo[cross]).at(-1), above = positions.find((p) => p > hi[cross]);
  if (!cut.length || below === undefined || above === undefined) return undefined;
  // The cut ribs' stretches from each support to the opening, and the band at the opening's end each bears on.
  const width = s - bw, span = above - below, h = section.height, checks: RuleResult[] = [];
  const ends = [{ stub: lo[axis] - box.min[axis], at: lo[axis] - width / 2 }, { stub: box.max[axis] - hi[axis], at: hi[axis] + width / 2 }].filter((end) => end.stub > 1e-3);
  const bands = ends.map((end) => {
    const dead = cut.length * perArea.dead * s * end.stub / 2 / span + concreteWeight * h * width, live = cut.length * perArea.live * s * end.stub / 2 / span;
    const { design, checks: own } = band.design({ width, height: h, cover: bars.cover, span, load: 1.4 * dead + 1.7 * live, concreteStrength: bars.concreteStrength, yieldStrength: bars.yieldStrength, bars: bars.bars });
    checks.push(...own);
    return { at: end.at, width, design, reaction: { dead: dead * span / 2, live: live * span / 2 } };
  });
  // The ribs at its sides, doubled: their own load and the bands' reactions, along their strip.
  const spans: OneWaySlabSpan[] = strip.input.spans.map((item, i) => i !== strip.own ? item
    : { ...item, points: bands.map(({ at, reaction }) => ({ at: at - box.min[axis], dead: reaction.dead, live: reaction.live })) });
  const edge = oneWay.design({ ...strip.input, section: { ...section, ribWidth: 2 * bw }, spans });
  checks.push(...edge.checks.map((check) => ({ ...check, title: `Vigueta doble: ${check.title}` })));
  const twins: [number, number] = [below + 1.5 * bw + bars.cover <= lo[cross] ? below + bw : below - bw, above - 1.5 * bw - bars.cover >= hi[cross] ? above - bw : above + bw];
  return { opening: { ribs: [below, above], twins, edge: edge.design, bands: bands.map(({ at, width: w, design }) => ({ at, width: w, design })) }, checks };
}

import type { ForceLengthUnits } from '@app-alba/engineering-units';
import { rectangularBeamParameters, slabParameters, type SlabParameters } from '../../adapters/RneDimensionalParameters.js';
import type { NormRuleEngine } from '../../core/rules.js';
import type { RuleResult } from '../../core/types.js';
import { RectangularBeam } from '../../numeric/RectangularBeam.js';
import { beta1, flexureCapacity, maximumSteel, requiredSteel } from '../../numeric/SlabSection.js';
import { inflectionFromMoments, negativeBarLength } from '../../numeric/BarCutoff.js';
import { e060Rules } from './metadata.js';
import type { ProvidedBars, SlabBar } from './OneWaySlab.js';
import { coefficients, NEGATIVE, POSITIVE_DEAD, POSITIVE_LIVE, twoWayCase, type TwoWayCase } from './TwoWaySlabCoefficients.js';

/**
 * A solid slab supported on all its edges by walls or deep beams: its clear spans, short A and long B, and its spans
 * between the centres of its supports; which of its edges are continuous, the two long ones (of length B) and the two
 * short ones; its height and cover; its service loads per area; the lengths, centre to centre in each direction, of the
 * panels beside it; the materials and the bars to choose from, the smallest first.
 */
export interface TwoWaySlabInput {
  clear: { a: number; b: number };
  span: { a: number; b: number };
  continuous: { long: readonly [boolean, boolean]; short: readonly [boolean, boolean] };
  height: number; cover: number;
  dead: number; live: number;
  adjacent: readonly { direction: 'a' | 'b'; span: number }[];
  concreteStrength: number; yieldStrength: number;
  bars: readonly SlabBar[];
}
export interface TwoWayFlexure { moment: number; depth: number; required: number | undefined; minimum: number; bars?: ProvidedBars; capacity: number }
export interface TwoWaySlabDesign {
  kase: TwoWayCase; ratio: number; minimumHeight: number;
  /** Per strip of one metre: in the short direction A and the long one B, positive at mid span and negative at each edge, long edges for A, short for B. */
  a: { positive: TwoWayFlexure; negative: readonly [TwoWayFlexure, TwoWayFlexure]; columnStrip: TwoWayFlexure; extension: readonly [number, number] };
  b: { positive: TwoWayFlexure; negative: readonly [TwoWayFlexure, TwoWayFlexure]; columnStrip: TwoWayFlexure; extension: readonly [number, number] };
  shear: { shear: number; capacity: number };
  /** 13.3.6: at each corner where two discontinuous edges meet, top and bottom, for the largest positive moment, out to a fifth of B. */
  corners: { count: number; reach: number; reinforcement?: TwoWayFlexure };
}

const SHEAR_PHI = 0.85;

/**
 * Two-way solid slabs by the coefficient method of E.060 (2009) 13.7, for slabs on walls or deep beams: its limits
 * (13.7.1), its moments per metre in the middle strips (13-8, 13-9), a third of the positive at a discontinuous edge, the
 * column strips at two thirds, as their moment runs down to a third at the edge (13.7.3.3); its shear at d (13-10), 15 %
 * more opposite a discontinuous edge; its least thickness by (9-17), its supports stiff (9.6.3.3); its steel each way no
 * less than 9.7 asks (13.3.1) nor spaced more than twice its thickness (13.3.2), and the corners (13.3.6). The bars in
 * the short direction below. In the units it is made for.
 */
export class E060TwoWaySlab2009 {
  protected readonly rules: NormRuleEngine = e060Rules;
  private readonly p: SlabParameters;
  private readonly beam: RectangularBeam;
  public constructor(units: ForceLengthUnits) {
    this.p = slabParameters(units);
    this.beam = new RectangularBeam(rectangularBeamParameters(units));
  }

  /** (9-17), the supports stiff (αfm over 2): h ≥ ln (0,8 + fy/1400) / (36 + 9 β), and no less than 90 mm. */
  public minimumHeight(longClear: number, shortClear: number, fy: number): number {
    return Math.max(this.p.twoWayMinimumThickness, longClear * (0.8 + fy / this.p.twoWayYield) / (36 + 9 * longClear / shortClear));
  }

  /** A strip of one metre for a moment: the steel it asks, at least `least`, by the smallest bar at a spacing within 2 h and 400 mm. */
  private strip(input: TwoWaySlabInput, moment: number, below: number, least: number): TwoWayFlexure {
    const { height: h, cover, concreteStrength: fc, yieldStrength: fy } = input, width = this.p.unitWidth, shape = { web: width, height: h };
    const cap = Math.min(2 * h, this.p.maximumSpacing), b1 = beta1(fc, this.p.betaStart, this.p.betaStep);
    let first: TwoWayFlexure | undefined;
    for (const bar of input.bars) {
      const d = h - cover - below - bar.diameter / 2, required = requiredSteel(shape, fc, fy, d, moment), need = required === undefined ? undefined : Math.max(required, least);
      first ??= { moment, depth: d, required, minimum: least, capacity: 0 };
      if (need === undefined) continue;
      const spacing = Math.min(cap, Math.floor(bar.area * width / Math.max(need, 1e-12) / this.p.spacingStep) * this.p.spacingStep);
      const area = spacing > 0 ? bar.area * width / spacing : 0;
      if (spacing > 0 && area <= maximumSteel(shape, fc, fy, this.p.steelModulus, d, b1)) return { moment, depth: d, required, minimum: least, bars: { bar, spacing, area }, capacity: flexureCapacity(shape, fc, fy, d, area) };
    }
    return first!;
  }

  public design(input: TwoWaySlabInput): { design: TwoWaySlabDesign; checks: readonly RuleResult[] } {
    const { clear, span, continuous, height: h, dead, live, yieldStrength: fy } = input, width = this.p.unitWidth;
    const A = clear.a, B = clear.b, m = A / B, checks: RuleResult[] = [];
    const count = (edges: readonly [boolean, boolean]) => (Number(edges[0]) + Number(edges[1])) as 0 | 1 | 2;
    const kase = twoWayCase(count(continuous.long), count(continuous.short));
    // 13.7.1: rectangular on all its edges (as it is given), its spans within two, the panels beside it within a third, the live no more than twice the dead.
    checks.push(this.rules.maximum('13.7.1.2', 'Relación entre luces', span.b / span.a / 2, 1, 'ratio'),
      ...input.adjacent.map((other) => { const own = other.direction === 'a' ? span.a : span.b; return this.rules.maximum('13.7.1.3', 'Luces de paños contiguos', Math.abs(own - other.span) / (Math.max(own, other.span) / 3), 1, 'ratio'); }),
      this.rules.maximum('13.7.1.4', 'Carga viva respecto de la muerta', live / (2 * dead), 1, 'ratio'));
    const minimumHeight = this.minimumHeight(B, A, fy);
    checks.push(this.rules.minimum('9.6.3.3', 'Espesor mínimo', h / minimumHeight, 1, 'ratio'));

    const ratio = Math.max(0.5, Math.min(1, m)), wd = 1.4 * dead * width, wl = 1.7 * live * width, wu = wd + wl;
    const neg = coefficients(NEGATIVE, kase, ratio), pd = coefficients(POSITIVE_DEAD, kase, ratio), pl = coefficients(POSITIVE_LIVE, kase, ratio);
    const positiveA = (pd.ca * wd + pl.ca * wl) * A ** 2, positiveB = (pd.cb * wd + pl.cb * wl) * B ** 2;
    // A third of the positive at a discontinuous edge (13.7.3.5).
    const negativeA = continuous.long.map((edge) => edge ? neg.ca * wu * A ** 2 : positiveA / 3) as [number, number];
    const negativeB = continuous.short.map((edge) => edge ? neg.cb * wu * B ** 2 : positiveB / 3) as [number, number];
    // 13.3.1: no less steel each way than 9.7, all of it below at mid span.
    const least = (fy >= this.p.referenceYield ? 0.0018 : 0.002) * width * h, firstBar = input.bars[0]!.diameter;
    // 12.12: the bars above at each edge run past the point of inflection of the dead load's moments, the positive of
    // Tabla 13.2 and the negatives at the dead load's share, as far as d, 12 db or ln/16 and no less than they develop.
    const extensionOf = (span: number, deadPositive: number, negatives: [number, number], strips: readonly TwoWayFlexure[]) => negatives.map((moment, end) => {
      const bars = strips[end]!.bars;
      if (!bars) return 0;
      const share = wd / wu, near = moment * share, far = negatives[1 - end]! * share;
      const development = this.beam.straightDevelopment({ fy, fc: input.concreteStrength, diameter: bars.bar.diameter, cb: input.cover + bars.bar.diameter / 2, topCast: false, epoxyCoated: false });
      return negativeBarLength(inflectionFromMoments(near, far, deadPositive, span), development, strips[end]!.depth, bars.bar.diameter, span);
    }) as [number, number];
    const direction = (positive: number, negatives: [number, number], below: number, span: number, deadPositive: number) => {
      const negative = negatives.map((moment) => this.strip(input, moment, 0, 0)) as [TwoWayFlexure, TwoWayFlexure];
      return { positive: this.strip(input, positive, below, least), negative, columnStrip: this.strip(input, 2 / 3 * positive, below, least), extension: extensionOf(span, deadPositive, negatives, negative) };
    };
    const a = direction(positiveA, negativeA, 0, A, pd.ca * wd * A ** 2), b = direction(positiveB, negativeB, firstBar, B, pd.cb * wd * B ** 2);
    for (const [name, item] of [['positivo A', a.positive], ['negativo A', a.negative[0]], ['negativo A', a.negative[1]], ['positivo B', b.positive], ['negativo B', b.negative[0]], ['negativo B', b.negative[1]]] as const) {
      checks.push(item.required === undefined ? this.rules.rule('10.2', `Flexión, momento ${name}`, 'fail', 'La losa no alcanza para el momento: aumenta el espesor.')
        : !item.bars ? this.rules.rule('10.3.4', `Acero, momento ${name}`, 'fail', 'Ninguna de las barras cabe entre el acero mínimo y el máximo.')
        : this.rules.maximum('10.2', `Flexión, momento ${name}`, item.moment / item.capacity, 1, 'ratio'));
    }
    // (13-10): V = wu (A/2 − d)(1 − 0,5 A/B), 15 % more where a continuous long edge faces a discontinuous one.
    const d = a.positive.depth, opposite = continuous.long[0] !== continuous.long[1];
    const shear = wu * (A / 2 - d) * (1 - 0.5 * m) * (opposite ? 1.15 : 1), capacity = SHEAR_PHI * this.beam.concreteShear(input.concreteStrength, width, d);
    checks.push(this.rules.maximum('13.7.4 (13-10)', 'Fuerza cortante', shear / capacity, 1, 'ratio'));
    // 13.3.6: the outer corners, where a long and a short edge both discontinuous meet, the supports stiff.
    const free = (edges: readonly [boolean, boolean]) => edges.filter((edge) => !edge).length;
    const corners = Math.min(free(continuous.long), free(continuous.short)) * Math.max(free(continuous.long), free(continuous.short));
    const largest = Math.max(positiveA, positiveB);
    const cornerSteel = corners ? this.strip(input, largest, 0, 0) : undefined;
    return { design: { kase, ratio: m, minimumHeight, a, b, shear: { shear, capacity }, corners: { count: corners, reach: B / 5, ...(cornerSteel ? { reinforcement: cornerSteel } : {}) } }, checks };
  }
}

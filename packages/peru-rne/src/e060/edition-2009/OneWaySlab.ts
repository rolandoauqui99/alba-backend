import type { ForceLengthUnits } from '@app-alba/engineering-units';
import { rectangularBeamParameters, slabParameters, type SlabParameters } from '../../adapters/RneDimensionalParameters.js';
import type { NormRuleEngine } from '../../core/rules.js';
import type { RuleResult } from '../../core/types.js';
import { liveLoadEnvelope } from '../../numeric/ContinuousBeam.js';
import { inflectionFromEnd, negativeBarLength } from '../../numeric/BarCutoff.js';
import { RectangularBeam } from '../../numeric/RectangularBeam.js';
import { beta1, crackedInertia, crackingMoment, flexureCapacity, grossSection, maximumSteel, requiredSteel, type SlabSectionShape } from '../../numeric/SlabSection.js';
import { e060Rules } from './metadata.js';

/**
 * A slab that spans one way: ribbed (aligerado: ribs at a spacing under a topping, the blocks between them left in) or
 * solid. Its height, and for a ribbed one its topping and its ribs' width and spacing, axis to axis; the cover to its bars.
 */
export interface OneWaySlabSection { kind: 'ribbed' | 'solid'; height: number; cover: number; topping?: number; ribWidth?: number; ribSpacing?: number }
/** A bar: its diameter and area. */
export interface SlabBar { diameter: number; area: number }
/**
 * A span of the slab: its clear span between the faces of its supports and its span between their centres, and its
 * service loads per area, dead (its own weight included) and live.
 */
export interface OneWaySlabSpan {
  clear: number; span: number; dead: number; live: number;
  /** Service loads at points of the clear span, on the rib or strip as a whole: how far from its start, dead and live. */
  points?: readonly { at: number; dead: number; live: number }[];
}
/**
 * The slab's run over its spans: how its two outer ends rest, cast with an edge beam (a solera, a beam) or on a support
 * that does not restrain it; the materials; the bars to choose from, the smallest first, and the bar across for shrinkage
 * and temperature; what its deflection may harm, and how much of its live load lasts.
 */
export interface OneWaySlabInput {
  section: OneWaySlabSection;
  spans: readonly OneWaySlabSpan[];
  ends: { start: 'beam' | 'free'; end: 'beam' | 'free' };
  concreteStrength: number; yieldStrength: number;
  bars: readonly SlabBar[]; temperatureBar: SlabBar;
  /** Tabla 9.2: whether it carries, or is joined to, non-structural elements deflections would harm; and whether it is a roof. */
  fragile: boolean; roof: boolean;
  /** 9.6.2.5: the share of the live load that lasts, 0 to 1. */
  sustainedLive: number;
}

/** The bars a section is given: how many of which, per rib or, in a solid slab, at what spacing per strip. */
export interface ProvidedBars { bar: SlabBar; count?: number; spacing?: number; area: number }
export interface SlabFlexure {
  moment: number; depth: number; required: number | undefined; minimum: number; maximum: number; bars?: ProvidedBars; capacity: number;
  /** Of the bars above a support, how far they run from its faces into the span before it and the one after (12.12). */
  extension?: { before?: number; after?: number };
}
export interface SlabShear { shear: number; capacity: number; widening?: { kind: 'alternate' | 'full'; length: number; capacity: number } }
export interface OneWaySlabDesign {
  /** By the coefficients of 8.3.3, or by analysis (8.3.1) on the spans of 8.7. */
  method: 'coefficients' | 'analysis';
  /** The factored load per length of a rib or a metre's strip, in each span. */
  load: readonly number[];
  spans: readonly { minimumHeight: number; positive: SlabFlexure; shear: { start: SlabShear; end: SlabShear }; deflection?: { live: number; total: number; limit: number; kind: 'live' | 'total' } }[];
  supports: readonly SlabFlexure[];
  temperature: { required: number; spacing: number; bar: SlabBar };
}

const SHEAR_PHI = 0.85;
/** E.060 9.6.2.5: ξ for loads sustained five years or more. */
const XI = 2;

/**
 * One-way slabs by E.060 (2009): the ribbed slab (aligerado) of 8.11, its rib a T under the topping, and the solid one by
 * the strip. Its moments by the coefficients of 8.3.3 where its conditions are met, by analysis otherwise with the live
 * load laid out as 8.9.2 allows, on the spans of 8.7; its thickness by Tabla 9.1, and its deflection checked against
 * Tabla 9.2 where the table does not exempt it (9.6.2); its bars for flexure (10.2) within the least (10.5) and most
 * (10.3.4) steel and the spacing of 9.8 and 10.5.4, the cracking of 9.9; its shear within φVc, 10 % more in ribs
 * (8.11.8), widened where it is not; its shrinkage and temperature steel (9.7). In the units it is made for.
 */
export class E060OneWaySlab2009 {
  protected readonly rules: NormRuleEngine = e060Rules;
  private readonly p: SlabParameters;
  private readonly beam: RectangularBeam;
  public constructor(units: ForceLengthUnits) {
    this.p = slabParameters(units);
    this.beam = new RectangularBeam(rectangularBeamParameters(units));
  }

  /** Tabla 9.1: the least height that spares the deflection, its two ends continuous or not, by (0,4 + fy/700). */
  public minimumHeight(kind: OneWaySlabSection['kind'], span: number, continuous: number, fy: number): number {
    const divisor = kind === 'solid' ? [20, 24, 28][continuous]! : [16, 18.5, 21][continuous]!;
    return span / divisor * (fy === this.p.referenceYield ? 1 : 0.4 + fy / this.p.tableYield);
  }

  /** 8.3.3 (a) to (e): two spans or more, adjacent spans within 20 %, the same uniform load on all and no point load, the live no more than three times the dead. */
  public coefficientsApply(spans: readonly OneWaySlabSpan[]): boolean {
    const same = (a: number, b: number) => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a));
    return spans.length >= 2 && spans.every((span) => !span.points?.length) && spans.every((span, i) => i === 0 || Math.max(span.clear, spans[i - 1]!.clear) <= 1.2 * Math.min(span.clear, spans[i - 1]!.clear))
      && spans.every((span) => same(span.dead, spans[0]!.dead) && same(span.live, spans[0]!.live) && span.live <= 3 * span.dead);
  }

  private shapes(section: OneWaySlabSection, clear: number) {
    const width = this.width(section);
    if (section.kind === 'solid') { const rect = { web: width, height: section.height }; return { width, sagging: rect, hogging: rect, gross: rect }; }
    const bw = section.ribWidth!, hf = section.topping!;
    // 8.10.2: the flange no wider than a quarter of the span, nor than eight toppings on either side, nor than halfway to the next rib.
    const flange = { width: Math.min(width, clear / 4, bw + 16 * hf), thickness: hf };
    return { width, sagging: { web: bw, height: section.height, flange }, hogging: { web: bw, height: section.height }, gross: { web: bw, height: section.height, flange: { width, thickness: hf } } };
  }
  /** What one rib, or one strip of a solid slab, carries: the width its loads per area are taken over. */
  private width(section: OneWaySlabSection) { return section.kind === 'ribbed' ? section.ribSpacing! : this.p.unitWidth; }

  /**
   * Flexure of a section: the steel the moment asks, and no less than 10.5 asks: in a rib φMn ≥ 1,2 Mcr (10.5.1) and
   * As ≥ 0,22 √f'c bw d / fy where its flange is in compression (10.5.2), unless the steel is a third more than it needs
   * (10.5.3); in a solid slab the 9.7 ratio, 0,0012 on the face in tension where it is shared (10.5.4). The bars: in a
   * rib one or two of the smallest that will do; in a solid slab the smallest bar at the spacing that gives it, no wider
   * than 3 h nor 400 mm (10.5.4, 9.8.1).
   */
  private flexure(input: OneWaySlabInput, shape: SlabSectionShape, gross: SlabSectionShape, moment: number, hogging: boolean): SlabFlexure {
    const { section, concreteStrength: fc, yieldStrength: fy } = input, h = section.height, b1 = beta1(fc, this.p.betaStart, this.p.betaStep);
    const options = input.bars.flatMap((bar) => {
      const d = h - section.cover - bar.diameter / 2, required = requiredSteel(shape, fc, fy, d, moment), maximum = maximumSteel(shape, fc, fy, this.p.steelModulus, d, b1);
      let minimum: number;
      if (section.kind === 'solid') minimum = (hogging ? 0.0012 : this.temperatureRatio(fy)) * shape.web * h;
      else {
        // The least steel that makes φMn reach 1,2 Mcr of the gross T, and 10.5.2 where the flange is in compression.
        const cracking = 1.2 * crackingMoment(gross, fc, this.p.crackingCoefficient, hogging);
        const byCracking = requiredSteel(shape, fc, fy, d, cracking) ?? Number.POSITIVE_INFINITY;
        minimum = Math.max(byCracking, hogging ? 0 : this.beam.minimumFlexure(fc, fy, shape.web, h, d).area);
      }
      const need = required === undefined ? undefined : Math.max(required, Math.min(minimum, 4 / 3 * required));
      return [{ bar, d, required, minimum, maximum, need }];
    });
    for (const option of options) {
      if (option.need === undefined) continue;
      const bars = section.kind === 'ribbed' ? this.ribBars(option.bar, option.need) : this.stripBars(option.bar, option.need, h);
      if (bars && bars.area <= option.maximum) return { moment, depth: option.d, required: option.required, minimum: option.minimum, maximum: option.maximum, bars, capacity: flexureCapacity(shape, fc, fy, option.d, bars.area) };
    }
    const first = options[0]!;
    return { moment, depth: first.d, required: first.required, minimum: first.minimum, maximum: first.maximum, capacity: 0 };
  }
  private ribBars(bar: SlabBar, need: number): ProvidedBars | undefined {
    const count = [1, 2].find((n) => n * bar.area >= need - 1e-12 * need);
    return count ? { bar, count, area: count * bar.area } : undefined;
  }
  private stripBars(bar: SlabBar, need: number, h: number): ProvidedBars | undefined {
    const cap = Math.min(3 * h, this.p.maximumSpacing), spacing = Math.min(cap, Math.floor(bar.area * this.p.unitWidth / Math.max(need, 1e-12) / this.p.spacingStep) * this.p.spacingStep);
    return spacing > 0 ? { bar, spacing, area: bar.area * this.p.unitWidth / spacing } : undefined;
  }
  /** 9.7.2: 0,0018 for deformed bars of fy 420 MPa or more, 0,0020 below it. */
  private temperatureRatio(fy: number) { return fy >= this.p.referenceYield ? 0.0018 : 0.002; }

  /** Shear at d from the face: φVc, 10 % more in a rib (8.11.8); a rib that needs more is widened, alternately or in full, as far as it needs. */
  private shear(input: OneWaySlabInput, face: number, load: number, d: number): SlabShear {
    const { section, concreteStrength: fc } = input, shear = Math.max(0, face - load * d);
    const capacityOf = (width: number) => SHEAR_PHI * (section.kind === 'ribbed' ? 1.1 : 1) * this.beam.concreteShear(fc, width, d);
    if (section.kind === 'solid') return { shear, capacity: capacityOf(this.width(section)) };
    const capacity = capacityOf(section.ribWidth!);
    if (shear <= capacity) return { shear, capacity };
    // Each rib takes half the blocks beside it alternately, or all of them.
    for (const [kind, width] of [['alternate', (section.ribWidth! + section.ribSpacing!) / 2], ['full', section.ribSpacing!]] as const) {
      const widened = capacityOf(width);
      if (shear <= widened) return { shear, capacity, widening: { kind, length: Math.max(0, (face - capacity) / load), capacity: widened } };
    }
    return { shear, capacity, widening: { kind: 'full', length: Math.max(0, (face - capacity) / load), capacity: capacityOf(section.ribSpacing!) } };
  }

  public design(input: OneWaySlabInput): { design: OneWaySlabDesign; checks: readonly RuleResult[] } {
    const { section, spans, ends, concreteStrength: fc, yieldStrength: fy } = input, n = spans.length, width = this.width(section);
    const load = spans.map((span) => (1.4 * span.dead + 1.7 * span.live) * width);
    const coefficients = this.coefficientsApply(spans), short = spans.every((span) => span.clear <= this.p.shortSpan);
    // Support moments, hogging, at 0..n; span moments, sagging; shears at each span's faces.
    let supportMoments: number[], spanMoments: number[], shears: { start: number; end: number }[];
    const exterior = (side: 'start' | 'end', span: OneWaySlabSpan, w: number) => ends[side] === 'beam' ? w * span.clear ** 2 / 24 : 0;
    if (coefficients) {
      const average = (i: number) => (spans[i - 1]!.clear + spans[i]!.clear) / 2;
      supportMoments = Array.from({ length: n + 1 }, (_, i) => {
        if (i === 0) return exterior('start', spans[0]!, load[0]!);
        if (i === n) return exterior('end', spans[n - 1]!, load[n - 1]!);
        const w = Math.max(load[i - 1]!, load[i]!), ln = average(i);
        if (short) return w * ln ** 2 / 12;
        return w * ln ** 2 / (i === 1 || i === n - 1 ? (n === 2 ? 9 : 10) : 11);
      });
      spanMoments = spans.map((span, i) => {
        const edge = i === 0 ? ends.start : i === n - 1 ? ends.end : undefined;
        return load[i]! * span.clear ** 2 / (edge === undefined ? 16 : edge === 'beam' ? 14 : 11);
      });
      shears = spans.map((span, i) => ({ start: load[i]! * span.clear / 2 * (i === n - 1 && n > 1 ? 1.15 : 1), end: load[i]! * span.clear / 2 * (i === 0 && n > 1 ? 1.15 : 1) }));
    } else {
      // 8.7.2: on the spans between centres; 8.7.4: on the clear spans where none passes 3 m.
      // A point load where it is on the clear span, on the span analysed: from the centre of its support where that is the span.
      const envelope = liveLoadEnvelope(spans.map((span) => ({ length: short ? span.clear : span.span, dead: 1.4 * span.dead * width, live: 1.7 * span.live * width,
        points: (span.points ?? []).map((point) => ({ at: point.at + (short ? 0 : (span.span - span.clear) / 2), dead: 1.4 * point.dead, live: 1.7 * point.live })) })));
      supportMoments = envelope.negative.map((moment, i) => i === 0 ? Math.max(moment, exterior('start', spans[0]!, load[0]!)) : i === n ? Math.max(moment, exterior('end', spans[n - 1]!, load[n - 1]!)) : moment);
      spanMoments = [...envelope.positive];
      shears = envelope.shear.map((shear) => ({ ...shear }));
    }

    const checks: RuleResult[] = [];
    if (section.kind === 'ribbed') {
      const bw = section.ribWidth!, hf = section.topping!, clearSpacing = section.ribSpacing! - bw;
      checks.push(this.rules.minimum('8.11.2', 'Ancho de las viguetas', bw / this.p.minimumRibWidth, 1, 'ratio'),
        this.rules.maximum('8.11.2', 'Altura de las viguetas', section.height / (3.5 * bw), 1, 'ratio'),
        this.rules.maximum('8.11.3', 'Espaciamiento libre entre viguetas', clearSpacing / this.p.maximumRibClearSpacing, 1, 'ratio'),
        this.rules.minimum('8.11.5', 'Espesor de la losa superior', hf / Math.max(this.p.minimumTopping, clearSpacing / 12), 1, 'ratio'));
    }
    const designedSpans = spans.map((span, i) => {
      const shapes = this.shapes(section, span.clear), continuous = { start: i > 0, end: i < n - 1 };
      const minimumHeight = this.minimumHeight(section.kind, span.span, Number(continuous.start) + Number(continuous.end), fy);
      const positive = this.flexure(input, shapes.sagging, shapes.gross, spanMoments[i]!, false);
      const shear = { start: this.shear(input, shears[i]!.start, load[i]!, positive.depth), end: this.shear(input, shears[i]!.end, load[i]!, positive.depth) };
      return { span, i, shapes, continuous, minimumHeight, positive, shear };
    });
    // 12.12: the bars above run into each span beside the support past its point of inflection, found under the dead load
    // alone with the hogging of the envelope at both its ends, the layout that takes it farthest from the support.
    const supports = supportMoments.map((moment, i) => {
      const near = designedSpans[Math.min(i, n - 1)]!, flexure = this.flexure(input, near.shapes.hogging, near.shapes.gross, moment, true);
      if (!(moment > 0) || !flexure.bars) return flexure;
      const bar = flexure.bars.bar, development = this.beam.straightDevelopment({ fy, fc, diameter: bar.diameter, cb: section.cover + bar.diameter / 2, topCast: false, epoxyCoated: false });
      const into = (j: number, fromStart: boolean) => {
        const span = spans[j]!, dead = 1.4 * span.dead * width, [nearEnd, farEnd] = fromStart ? [supportMoments[j]!, supportMoments[j + 1]!] : [supportMoments[j + 1]!, supportMoments[j]!];
        return negativeBarLength(inflectionFromEnd(nearEnd, farEnd, dead, span.clear), development, flexure.depth, bar.diameter, span.clear);
      };
      return { ...flexure, extension: { ...(i > 0 ? { before: into(i - 1, false) } : {}), ...(i < n ? { after: into(i, true) } : {}) } };
    });

    const designed = designedSpans.map(({ span, i, shapes, continuous, minimumHeight, positive, shear }) => {
      // Tabla 9.1 spares the deflection only of what carries nothing it would harm; otherwise it is computed (9.6.2.2 to 9.6.2.5).
      const exempt = section.height >= minimumHeight && !input.fragile;
      checks.push(exempt ? this.rules.minimum('9.6.2.1', 'Espesor mínimo (Tabla 9.1)', section.height / minimumHeight, 1, 'ratio')
        : this.rules.rule('9.6.2.1', 'Espesor mínimo (Tabla 9.1)', 'pass', input.fragile ? 'Soporta elementos que la deflexión dañaría: se calcula (9.6.2.2).' : 'Menor que el de la Tabla 9.1: se calcula la deflexión (9.6.2.2).'));
      const deflection = exempt ? undefined : this.deflection(input, span, shapes, positive, [supports[i]!, supports[i + 1]!], continuous);
      if (deflection) checks.push(this.rules.maximum('9.6.2.6 (Tabla 9.2)', deflection.kind === 'live' ? 'Deflexión inmediata por carga viva' : 'Deflexión después de unir los elementos no estructurales', deflection.kind === 'live' ? deflection.live / deflection.limit : deflection.total / deflection.limit, 1, 'ratio'));
      checks.push(...this.flexureChecks('positivo', positive), ...[shear.start, shear.end].map((item) => this.shearCheck(item)));
      return { minimumHeight, positive, shear, ...(deflection ? { deflection } : {}) };
    });
    supports.forEach((support) => { if (support.moment > 0) checks.push(...this.flexureChecks('negativo', support)); });
    checks.push(...designed.flatMap(({ positive }, i) => this.crackCheck(input, spans[i]!, positive, false)),
      ...supports.flatMap((support, i) => support.moment > 0 ? this.crackCheck(input, spans[Math.min(i, n - 1)]!, support, true) : []));

    // 9.7: across the ribs in the topping, or across the strip in all its thickness.
    const thickness = section.kind === 'ribbed' ? section.topping! : section.height, required = this.temperatureRatio(fy) * this.p.unitWidth * thickness;
    const cap = Math.min((section.kind === 'ribbed' ? 5 : 3) * thickness, this.p.maximumSpacing);
    const spacing = Math.min(cap, Math.floor(input.temperatureBar.area * this.p.unitWidth / required / this.p.spacingStep) * this.p.spacingStep);
    checks.push(spacing > 0 ? this.rules.rule('9.7', 'Refuerzo por contracción y temperatura', 'pass', 'Cumple.') : this.rules.rule('9.7', 'Refuerzo por contracción y temperatura', 'fail', 'La barra elegida no alcanza ni a la separación mínima.'));
    return { design: { method: coefficients ? 'coefficients' : 'analysis', load, spans: designed, supports, temperature: { required, spacing, bar: input.temperatureBar } }, checks };
  }

  private flexureChecks(face: 'positivo' | 'negativo', item: SlabFlexure): RuleResult[] {
    if (item.required === undefined) return [this.rules.rule('10.2', `Flexión, momento ${face}`, 'fail', 'La sección no alcanza para el momento: aumenta el espesor.')];
    if (!item.bars) return [this.rules.rule('10.3.4', `Acero, momento ${face}`, 'fail', 'Ninguna de las barras cabe entre el acero mínimo y el máximo.')];
    return [this.rules.maximum('10.2', `Flexión, momento ${face}`, item.moment / item.capacity, 1, 'ratio'), this.rules.maximum('10.3.4', `Acero máximo, momento ${face}`, item.bars.area / item.maximum, 1, 'ratio')];
  }
  private shearCheck(item: SlabShear): RuleResult {
    const capacity = item.widening?.capacity ?? item.capacity;
    return this.rules.maximum(item.widening ? '8.11.8 (ensanche)' : '11.3', 'Fuerza cortante', item.shear / capacity, 1, 'ratio');
  }

  /** 9.9.3: Z = fs ∛(dc Act) ≤ 26 kN/mm, fs = Ms / (0,9 d As), Ms the service share of the moment. */
  private crackCheck(input: OneWaySlabInput, span: OneWaySlabSpan, item: SlabFlexure, hogging: boolean): RuleResult[] {
    if (!item.bars || !(item.moment > 0)) return [];
    const service = item.moment * this.serviceShare(input, span, 1, 1), fs = service / (0.9 * item.depth * item.bars.area);
    const dc = input.section.height - item.depth, around = input.section.kind === 'ribbed' ? 2 * dc * input.section.ribWidth! / item.bars.count! : 2 * dc * item.bars.spacing!;
    return [this.rules.maximum('9.9.3', `Control de fisuración, momento ${hogging ? 'negativo' : 'positivo'}`, fs * Math.cbrt(dc * around) / this.p.crackLimit, 1, 'ratio')];
  }

  /**
   * 9.6.2.2 to 9.6.2.5: the immediate deflection at mid span, δ = 5 ℓ² [Mm − 0,1 (M1 + M2)] / (48 Ec Ie), with the
   * gross inertia where the service moment does not crack the section and the cracked one where it does, weighted as
   * (9-13) and (9-14); the live load's the difference between all loads' and the dead's; the sustained loads' times
   * λ = ξ / (1 + 50 ρ'), no steel in compression counted. Against Tabla 9.2: ℓ/180 or ℓ/360 of the live load where it
   * harms nothing, ℓ/480 of what follows the joining of what it would harm.
   */
  /**
   * The share of a span's factored loads, uniform and at points, that a service load is: its dead load and the share
   * of its live load given. What the factored moments are scaled by for the service ones.
   */
  private serviceShare(input: OneWaySlabInput, span: OneWaySlabSpan, dead: number, live: number): number {
    const width = this.width(input.section), points = span.points ?? [];
    const deadTotal = span.dead * width * span.clear + points.reduce((sum, point) => sum + point.dead, 0);
    const liveTotal = span.live * width * span.clear + points.reduce((sum, point) => sum + point.live, 0);
    return (dead * deadTotal + live * liveTotal) / (1.4 * deadTotal + 1.7 * liveTotal);
  }

  private deflection(input: OneWaySlabInput, span: OneWaySlabSpan, shapes: ReturnType<E060OneWaySlab2009['shapes']>, positive: SlabFlexure, ends: readonly SlabFlexure[], continuous: { start: boolean; end: boolean }) {
    const fc = input.concreteStrength, ec = this.p.elasticCoefficient * Math.sqrt(fc), n = this.p.steelModulus / ec, fr = this.p.crackingCoefficient;
    const gross = grossSection(shapes.gross);
    const inertiaAt = (item: SlabFlexure, hogging: boolean, share: number) => {
      const moment = item.moment * share, cracking = crackingMoment(shapes.gross, fc, fr, hogging);
      if (!item.bars || moment <= cracking) return gross.inertia;
      return crackedInertia(hogging ? shapes.hogging : shapes.sagging, n, item.depth, item.bars.area);
    };
    const at = (dead: number, live: number) => {
      const share = this.serviceShare(input, span, dead, live);
      const middle = inertiaAt(positive, false, share), sides = ends.map((item) => inertiaAt(item, true, share));
      // (9-13) both ends continuous, (9-14) one, the section at mid span for a simple span.
      const ie = continuous.start && continuous.end ? (sides[0]! + sides[1]! + 2 * middle) / 4 : continuous.start ? (sides[0]! + 2 * middle) / 3 : continuous.end ? (sides[1]! + 2 * middle) / 3 : middle;
      return 5 * span.span ** 2 * share * (positive.moment - 0.1 * (ends[0]!.moment + ends[1]!.moment)) / (48 * ec * ie);
    };
    const dead = at(1, 0), all = at(1, 1), live = all - dead, sustained = at(1, input.sustainedLive);
    const lambda = XI / (1 + 50 * 0);
    if (input.fragile) return { live, total: lambda * sustained + live, limit: span.span / 480, kind: 'total' as const };
    return { live, total: lambda * sustained + live, limit: span.span / (input.roof ? 180 : 360), kind: 'live' as const };
  }
}

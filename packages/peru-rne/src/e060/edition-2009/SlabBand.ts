import type { ForceLengthUnits } from '@app-alba/engineering-units';
import { rectangularBeamParameters, slabParameters, type SlabParameters } from '../../adapters/RneDimensionalParameters.js';
import type { NormRuleEngine } from '../../core/rules.js';
import type { RuleResult } from '../../core/types.js';
import { RectangularBeam } from '../../numeric/RectangularBeam.js';
import { beta1, crackingMoment, flexureCapacity, maximumSteel, requiredSteel } from '../../numeric/SlabSection.js';
import { e060Rules } from './metadata.js';
import type { SlabBar } from './OneWaySlab.js';

/** A band of solid slab: its width and height, the cover to its bars, and the bars to choose from, the smallest first. */
export interface SlabBandInput {
  width: number; height: number; cover: number;
  /** Its span, simply supported, and its factored load per length. */
  span: number; load: number;
  concreteStrength: number; yieldStrength: number;
  bars: readonly SlabBar[];
}
export interface SlabBandDesign { moment: number; shear: number; depth: number; required: number | undefined; minimum: number; maximum: number; bars?: { bar: SlabBar; count: number; area: number }; capacity: number; shearCapacity: number }

const SHEAR_PHI = 0.85;
/** E.060 7.6.1: the least clear spacing between parallel bars, db and no less than 25 mm. */
const MINIMUM_CLEAR = 25;

/**
 * A band of solid slab that spans between two ribs, simply supported, as the cross rib of an opening in a ribbed slab
 * that carries the ribs it cuts: E.060 (2009) 10.2 for flexure, with the least steel of 10.5.1 (φMn ≥ 1,2 Mcr) and
 * 10.5.2 unless a third more than it needs (10.5.3), and the most of 10.3.4; its bars side by side with the clear
 * spacing of 7.6.1; its shear at d within φVc of 11.3, without stirrups. In the units it is made for.
 */
export class E060SlabBand2009 {
  protected readonly rules: NormRuleEngine = e060Rules;
  private readonly p: SlabParameters;
  private readonly beam: RectangularBeam;
  private readonly clear: number;
  public constructor(units: ForceLengthUnits) {
    this.p = slabParameters(units);
    this.beam = new RectangularBeam(rectangularBeamParameters(units));
    this.clear = MINIMUM_CLEAR * this.p.unitWidth / 1000;
  }

  public design(input: SlabBandInput): { design: SlabBandDesign; checks: readonly RuleResult[] } {
    const { width: b, height: h, cover, span, load, concreteStrength: fc, yieldStrength: fy } = input, shape = { web: b, height: h };
    const moment = load * span ** 2 / 8, b1 = beta1(fc, this.p.betaStart, this.p.betaStep);
    let chosen: SlabBandDesign | undefined;
    for (const bar of input.bars) {
      const d = h - cover - bar.diameter / 2, required = requiredSteel(shape, fc, fy, d, moment), maximum = maximumSteel(shape, fc, fy, this.p.steelModulus, d, b1);
      const minimum = Math.max(requiredSteel(shape, fc, fy, d, 1.2 * crackingMoment(shape, fc, this.p.crackingCoefficient, false)) ?? Number.POSITIVE_INFINITY, this.beam.minimumFlexure(fc, fy, b, h, d).area);
      const shear = Math.max(0, load * (span / 2 - d)), shearCapacity = SHEAR_PHI * this.beam.concreteShear(fc, b, d);
      const base = { moment, shear, depth: d, required, minimum, maximum, capacity: 0, shearCapacity };
      chosen ??= base;
      if (required === undefined) continue;
      const need = Math.max(required, Math.min(minimum, 4 / 3 * required));
      // As many as it needs, at least two, as many as fit side by side.
      const count = Math.max(2, Math.ceil(need / bar.area - 1e-9)), fits = Math.floor((b - 2 * cover + Math.max(bar.diameter, this.clear)) / (bar.diameter + Math.max(bar.diameter, this.clear)));
      if (count <= fits && count * bar.area <= maximum) { chosen = { ...base, bars: { bar, count, area: count * bar.area }, capacity: flexureCapacity(shape, fc, fy, d, count * bar.area) }; break; }
    }
    const design = chosen!;
    return { design, checks: [
      design.required === undefined ? this.rules.rule('10.2', 'Flexión de la vigueta transversal', 'fail', 'La banda no alcanza para el momento.')
        : !design.bars ? this.rules.rule('7.6.1', 'Acero de la vigueta transversal', 'fail', 'Las barras no caben en la banda entre el acero mínimo y el máximo.')
        : this.rules.maximum('10.2', 'Flexión de la vigueta transversal', design.moment / design.capacity, 1, 'ratio'),
      this.rules.maximum('11.3', 'Cortante de la vigueta transversal', design.shear / design.shearCapacity, 1, 'ratio'),
    ] };
  }
}

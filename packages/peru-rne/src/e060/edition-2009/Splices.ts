import type { ForceLengthUnits } from '@app-alba/engineering-units';
import { rectangularBeamParameters, rneUnitScales } from '../../adapters/RneDimensionalParameters.js';
import type { NormRuleEngine } from '../../core/rules.js';
import type { RuleResult } from '../../core/types.js';
import { RectangularBeam } from '../../numeric/RectangularBeam.js';
import { e060Rules } from './metadata.js';

/** E.060 12.15.1: the classes of a lap splice in tension, and how many development lengths each is. */
export type TensionSpliceClass = 'A' | 'B';
export const TENSION_SPLICE_FACTOR: Readonly<Record<TensionSpliceClass, number>> = { A: 1.0, B: 1.3 };

/**
 * E.060 12.15.2: a lap splice in tension is of Class A only where the steel provided is at least twice the steel the
 * analysis asks over the whole splice and no more than half the steel is spliced within the lap length; Class B
 * otherwise.
 */
export function tensionSpliceClass(providedOverRequired: number, splicedShare: number): TensionSpliceClass {
  return providedOverRequired >= 2 && splicedShare <= 0.5 ? 'A' : 'B';
}

/** A bar to be lap spliced in tension: its yield strength and diameter, and its cover to the centre of the bar or half the spacing to the next, the lesser. */
export interface SplicedBar {
  yieldStrength: number;
  diameter: number;
  /** cb of 12.2.3. */
  confinement: number;
  /** 12.2.4 ψt: a horizontal bar with more than 300 mm of fresh concrete cast below it. */
  topCast: boolean;
}

/**
 * Lap splices of deformed bars in tension by E.060 (2009). The length is that of the class times ld, the development
 * length of 12.2 for fy without the reduction of 12.2.5 for steel in excess, and no less than 300 mm (12.15.1); bars
 * larger than 1 3/8" are not lap spliced (12.14.2.1). In the units it is made for.
 */
export class E060TensionSplices2009 {
  protected readonly rules: NormRuleEngine = e060Rules;
  private readonly beam: RectangularBeam;
  private readonly minimum: number;
  private readonly largest: number;
  public constructor(units: ForceLengthUnits) {
    this.beam = new RectangularBeam(rectangularBeamParameters(units));
    const scales = rneUnitScales(units);
    this.minimum = 300 * scales.length;
    // 1 3/8": 35.8 mm, the largest bar 12.14.2.1 lets be lap spliced.
    this.largest = 35.8 * scales.length;
  }

  /** The length of a lap splice in tension of the class given. */
  public lap(bar: SplicedBar, compressiveStrength: number, spliceClass: TensionSpliceClass): number {
    const development = this.beam.straightDevelopment({ fy: bar.yieldStrength, fc: compressiveStrength, diameter: bar.diameter, cb: bar.confinement, topCast: bar.topCast, epoxyCoated: false });
    return Math.max(this.minimum, TENSION_SPLICE_FACTOR[spliceClass] * development);
  }

  /** 12.14.2.1: whether a bar of this diameter may be lap spliced at all. */
  public check(diameter: number): RuleResult {
    const fits = diameter <= this.largest + 1e-9 * this.largest;
    return this.rules.rule('12.14.2.1', 'Empalme por traslape', fits ? 'pass' : 'fail', fits ? 'Se permite empalmar por traslape.' : 'Las barras mayores de 1 3/8" no se empalman por traslape: usa empalmes mecánicos o soldados.');
  }
}

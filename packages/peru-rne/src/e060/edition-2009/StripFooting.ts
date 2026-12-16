import type { ForceLengthUnits } from '@app-alba/engineering-units';
import { rectangularBeamParameters, stripFootingParameters } from '../../adapters/RneDimensionalParameters.js';
import type { NormRuleEngine } from '../../core/rules.js';
import type { RuleResult } from '../../core/types.js';
import { RectangularBeam } from '../../numeric/RectangularBeam.js';
import { StripFooting, type PlainStripDesign, type ReinforcedStripDesign, type StripFootingBars, type StripFootingGeometry } from '../../numeric/StripFooting.js';
import { e060Rules } from './metadata.js';

export type { PlainStripDesign, ReinforcedStripDesign, StripFootingBars, StripFootingGeometry };
export interface StripFootingCheck<T> { design: T; checks: readonly RuleResult[] }

/** E.060 15.2.4: the allowable pressure of the soil with earthquake or wind, 30 % over the one for service loads. */
export const seismicAllowablePressure = (allowable: number) => 1.3 * allowable;
/** E.060 15.2.5: the seismic actions may be taken at 80 % for the pressures on the soil, E.030 giving them at strength level. */
export const SOIL_SEISMIC_REDUCTION = 0.8;

/**
 * Continuous footings under walls by E.060 (2009), of plain concrete (Chapter 22: cyclopean concrete is plain
 * concrete, 2.2 of E.070) or reinforced (Chapter 15), for a uniform net factored pressure. Values go in and come out
 * in the units the footing is made for; every check is a ratio, so none of them is tied to a unit.
 */
export class E060StripFooting2009 {
  protected readonly rules: NormRuleEngine = e060Rules;
  private readonly kernel: StripFooting;
  public constructor(units: ForceLengthUnits) {
    this.kernel = new StripFooting(stripFootingParameters(units), new RectangularBeam(rectangularBeamParameters(units)));
  }

  /** At least as much as needed: the provided over the required. */
  private atLeast(clause: string, title: string, provided: number, required: number): RuleResult {
    return this.rules.minimum(clause, title, required > 0 ? provided / required : 1, 1, 'ratio');
  }
  /** No more than resisted: the demand over the capacity. */
  private atMost(clause: string, title: string, demand: number, capacity: number): RuleResult {
    return capacity > 0 ? this.rules.maximum(clause, title, demand / capacity, 1, 'ratio') : this.rules.rule(clause, title, 'fail', 'La sección no tiene resistencia.');
  }

  /** Chapter 22: f'c of at least 14 MPa, a thickness of at least 300 mm, and its moment and shear within φ = 0,65. */
  public plain(geometry: StripFootingGeometry, pressure: number, compressiveStrength: number): StripFootingCheck<PlainStripDesign> {
    const design = this.kernel.plain(geometry, pressure, compressiveStrength);
    return { design, checks: [
      this.atLeast('22.2', 'Resistencia mínima del concreto simple', compressiveStrength, this.kernel.plainMinimumStrength),
      this.atLeast('22.7.4', 'Espesor mínimo del cimiento', geometry.thickness, this.kernel.plainMinimumThickness),
      this.atMost('22.5 (22-2)', 'Flexión en la sección crítica', design.moment, design.momentCapacity),
      this.atMost('22.5 (22-9)', 'Cortante a h de la cara del muro', design.shear, design.shearCapacity),
    ] };
  }

  /**
   * Chapter 15: a height over the bars of at least 300 mm, the bars across for the moment (at least the 9.7 ratio) within
   * the spacing of 10.5.4, the one-way shear within φVc, and their straight development; a hook may anchor them (15.6.2).
   */
  public reinforced(geometry: StripFootingGeometry, pressure: number, compressiveStrength: number, bars: StripFootingBars): StripFootingCheck<ReinforcedStripDesign> {
    const design = this.kernel.reinforced(geometry, pressure, compressiveStrength, bars);
    const anchored = design.availableDevelopment >= design.development;
    return { design, checks: [
      this.atLeast('15.7', 'Peralte mínimo sobre el refuerzo', design.depth, this.kernel.reinforcedMinimumDepth),
      design.requiredArea === undefined
        ? this.rules.rule('15.4', 'Flexión en la sección crítica', 'fail', 'Ningún refuerzo basta: aumenta el peralte.')
        : this.atLeast('15.4', 'Flexión en la sección crítica', design.providedArea, Math.max(design.requiredArea, design.minimumArea)),
      this.atMost('15.5 y 11.12.1.1', 'Cortante a d de la cara del muro', design.shear, design.shearCapacity),
      this.rules.rule('15.6', 'Desarrollo del refuerzo', anchored ? 'pass' : 'warning', anchored ? 'Se desarrolla en tramo recto.' : 'No alcanza en tramo recto: ánclalo con gancho (15.6.2).'),
    ] };
  }
}

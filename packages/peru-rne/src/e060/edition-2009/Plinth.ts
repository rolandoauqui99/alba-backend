import type { ForceLengthUnits } from '@app-alba/engineering-units';
import { plinthParameters, rectangularBeamParameters } from '../../adapters/RneDimensionalParameters.js';
import type { NormRuleEngine } from '../../core/rules.js';
import { Plinth, type PlainPlinthDesign, type PlinthBars, type PlinthGeometry, type ReinforcedPlinthDesign } from '../../numeric/Plinth.js';
import { RectangularBeam } from '../../numeric/RectangularBeam.js';
import { e060Rules } from './metadata.js';
import type { StripFootingCheck } from './StripFooting.js';

export type { PlainPlinthDesign, PlinthBars, PlinthGeometry, ReinforcedPlinthDesign };

/**
 * The sobrecimiento by E.060 (2009). Of plain concrete (Chapter 22, cyclopean concrete included) it is a foundation
 * wall that carries the wall above it; reinforced, the sobrecimiento armado that 15.2.4 accepts to join the foundation
 * of masonry walls, a foundation beam (21.12.3). In the units it is made for; every check is a ratio.
 */
export class E060Plinth2009 {
  protected readonly rules: NormRuleEngine = e060Rules;
  private readonly kernel: Plinth;
  public constructor(units: ForceLengthUnits) {
    this.kernel = new Plinth(plinthParameters(units), new RectangularBeam(rectangularBeamParameters(units)));
  }

  /**
   * Chapter 22: f'c of at least 14 MPa; the 200 mm of a foundation wall (22.6.6.3), said and not imposed, since a
   * sobrecimiento as wide as its wall is the usual one; the factored load within the empirical φPn (22.6.5) and the
   * bearing of the wall on it (22-12).
   */
  public plain(geometry: PlinthGeometry, load: number, compressiveStrength: number): StripFootingCheck<PlainPlinthDesign> {
    const design = this.kernel.plain(geometry, compressiveStrength), wide = geometry.width >= this.kernel.foundationWallMinimumThickness;
    return { design, checks: [
      this.rules.minimum('22.2', 'Resistencia mínima del concreto simple', compressiveStrength / this.kernel.plainMinimumStrength, 1, 'ratio'),
      this.rules.rule('22.6.6.3', 'Espesor de muro de cimentación', wide ? 'pass' : 'warning', wide ? 'Cumple.' : 'Menor que los 200 mm de un muro de cimentación de concreto simple: revisa si el sobrecimiento lo es.'),
      design.capacity > 0 ? this.rules.maximum('22.6.5 (22-14)', 'Compresión en el sobrecimiento', load / design.capacity, 1, 'ratio') : this.rules.rule('22.6.5 (22-14)', 'Compresión en el sobrecimiento', 'fail', 'Demasiado esbelto: lc no puede llegar a 32 h.'),
      this.rules.maximum('22.5 (22-12)', 'Aplastamiento del muro', load / design.bearingCapacity, 1, 'ratio'),
    ] };
  }

  /** A foundation beam: no less than the least flexural steel of 10.5.2, its stirrups spaced within 21.12.3.2. */
  public reinforced(geometry: PlinthGeometry, compressiveStrength: number, bars: PlinthBars): StripFootingCheck<ReinforcedPlinthDesign> {
    const design = this.kernel.reinforced(geometry, compressiveStrength, bars);
    return { design, checks: [
      this.rules.minimum('10.5.2', 'Acero longitudinal mínimo', design.providedArea / design.minimumArea, 1, 'ratio'),
      design.stirrupSpacing > 0
        ? this.rules.rule('21.12.3.2', 'Espaciamiento de estribos', 'pass', 'Estribos cerrados al espaciamiento indicado.')
        : this.rules.rule('21.12.3.2', 'Espaciamiento de estribos', 'fail', 'La sección no deja espacio para estribos.'),
    ] };
  }

  /** The kernel's anchorage of a vertical bar, for the norm that asks for it. */
  public anchorage(foundationHeight: number, cover: number, bar: { yieldStrength: number; diameter: number }, compressiveStrength: number) {
    return this.kernel.anchorage(foundationHeight, cover, bar, compressiveStrength);
  }
}

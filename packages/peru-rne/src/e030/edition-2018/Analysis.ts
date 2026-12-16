import type { RuleResult } from '../../core/types.js';
import { E030ModalSpectral2026 } from '../edition-2026/ModalSpectral.js';
import { E030StaticAnalysis2026 } from '../edition-2026/StaticAnalysis.js';
import { E030TimeHistory2026, type SpectrumPoint } from '../edition-2026/TimeHistory.js';
import { e030Rules2018 } from './metadata.js';

const NO_DIRECTIONAL_COMBINATION = 'La E.030:2018 no combina las dos direcciones: en una estructura regular cada una actúa independientemente, en una irregular en la dirección más desfavorable (24.1).';

/**
 * Article 28. The base shear and C/R ≥ 0.11 (28.2), the distribution in height (28.3), T = hn/CT and Rayleigh's
 * with 0.85 (28.4), the accidental eccentricity of 0.05 (28.5) and the vertical force of 2/3 ZUS (28.6) read as in
 * 2026.
 */
export class E030StaticAnalysis2018 extends E030StaticAnalysis2026 {
  protected override readonly rules = e030Rules2018;
  protected override readonly clauses = { eligibility: '28.1.2' };

  public override get combinesDirections(): boolean { return false; }

  public override directionalCombination(_primary: number, _perpendicular: number): number {
    throw new Error(NO_DIRECTIONAL_COMBINATION);
  }
}

/** Article 29: modes with 90% of the mass and three at least, Sa = ZUCS/R g, CQC with 5%, 80% / 90% of the static shear. */
export class E030ModalSpectral2018 extends E030ModalSpectral2026 {
  public override get combinesDirections(): boolean { return false; }

  public override directionalCombination(_primary: number, _perpendicular: number): number {
    throw new Error(NO_DIRECTIONAL_COMBINATION);
  }
}

/**
 * Article 30: three sets of records at least (30.1.1), scaled as one so that their mean SRSS spectrum is nowhere
 * below the design spectrum with R = 1 from 0.2 T to 1.5 T (30.1.3), damping of 5% at most (30.2.5), and drifts of
 * 1.25 times Table 11 (30.3.2).
 */
export class E030TimeHistory2018 extends E030TimeHistory2026 {
  protected override readonly rules = e030Rules2018;
  protected override readonly clauses = { recordSets: '30.1.1', meanSpectrum: '30.1.3', individualSpectrum: '30.1.3', damping: '30.2.5' };
  public override readonly minimumRecordSets = 3;

  /** 30.3.1: the mean of the largest of each run with seven sets or more; with fewer, the largest of all. */
  public override designValues(runs: number): 'mean' | 'maximum' {
    return runs >= 7 ? 'mean' : 'maximum';
  }

  /** 30.1.3 scales the mean of the sets, never one set alone. */
  public override checkIndividualCompatibleSpectrum(_record: readonly SpectrumPoint[], _design: readonly SpectrumPoint[], _fundamentalPeriod: number): RuleResult {
    return this.rules.rule(this.clauses.individualSpectrum, 'Espectro individual compatible', 'notApplicable', 'La E.030:2018 compara con el espectro de diseño el promedio de los registros, no cada uno.');
  }
}

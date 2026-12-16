import { forceKNValue, stressMPaValue } from '../../adapters/measurements.js';
import type { Measure } from '../../adapters/measurements.js';
import type { NormRuleEngine } from '../../core/rules.js';
import type { RuleResult } from '../../core/types.js';
import type { E030SeismicZone, E030SoilProfile } from './metadata.js';
import { e030Rules } from './metadata.js';

export class E030Foundations2026 {
  protected readonly rules: NormRuleEngine = e030Rules;
  protected readonly clauses = { overturning: '64.2' };
  /** Allowable pressure below which footings are tied together, MPa. */
  protected readonly connectionPressureMPa: number = 0.1;

  public allowableStressSeismicForce(force: Measure<'force'>): number {
    return 0.8 * forceKNValue(force);
  }

  public checkOverturningSafetyFactor(safetyFactor: number): RuleResult {
    return this.rules.minimum(this.clauses.overturning, 'Factor de seguridad al volteo', safetyFactor, 1.2, 'ratio');
  }

  public requiresFoundationConnection(zone: E030SeismicZone, soil: E030SoilProfile, allowablePressure: Measure<'stress'>): boolean {
    return (zone >= 3 && (soil === 'S3' || soil === 'S4')) || stressMPaValue(allowablePressure) < this.connectionPressureMPa;
  }

  public minimumConnectionForce(amplifiedVerticalLoad: Measure<'force'>): number {
    return 0.1 * forceKNValue(amplifiedVerticalLoad);
  }

  public minimumPileTension(verticalLoad: Measure<'force'>): number {
    return 0.15 * forceKNValue(verticalLoad);
  }
}

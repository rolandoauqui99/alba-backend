import { stressMPaValue, timeSeconds } from '../../adapters/measurements.js';
import type { Measure } from '../../adapters/measurements.js';
import type { RuleResult } from '../../core/types.js';
import type { BuildingCategory } from '../edition-2026/BuildingClassification.js';
import { E030Hazard2026, type SiteParameters, type SoilClassificationInput } from '../edition-2026/Hazard.js';
import type { E030SeismicZone, E030SoilProfile } from '../edition-2026/metadata.js';
import { e030Rules2018 } from './metadata.js';

type TabledProfile = 'S0' | 'S1' | 'S2' | 'S3';

/** Table 3: S by zone and profile. */
const SOIL_FACTORS: Readonly<Record<TabledProfile, Readonly<Record<E030SeismicZone, number>>>> = {
  S0: { 4: 0.8, 3: 0.8, 2: 0.8, 1: 0.8 },
  S1: { 4: 1, 3: 1, 2: 1, 1: 1 },
  S2: { 4: 1.05, 3: 1.15, 2: 1.2, 1: 1.6 },
  S3: { 4: 1.1, 3: 1.2, 2: 1.4, 1: 2 },
};
/** Table 4: TP and TL by profile. */
const PERIODS: Readonly<Record<TabledProfile, { tp: number; tl: number }>> = {
  S0: { tp: 0.3, tl: 3 }, S1: { tp: 0.4, tl: 2.5 }, S2: { tp: 0.6, tl: 2 }, S3: { tp: 1, tl: 1.6 },
};
const RANK: Readonly<Record<E030SoilProfile, number>> = { S0: 0, S1: 1, S2: 2, S3: 3, S4: 4, S5: 5 };

/**
 * Seismic hazard of E.030:2018, Chapter II. Zone factors (Table 1) and the weighted averages of 12.2 are those of
 * 2026; the profiles, their parameters and C are its own.
 */
export class E030Hazard2018 extends E030Hazard2026 {
  /**
   * The profiles a project can be designed on with this edition alone: those of Tables 3 and 4. S4, the exceptional
   * one of 12.1.4 e), has no parameters there; it needs a study of its site.
   */
  public override readonly soilProfiles: readonly E030SoilProfile[] = ['S0', 'S1', 'S2', 'S3'];
  /** Table 3 gives S by profile: Vs30 classifies the profile, it does not move S, TP or TL. */
  public override readonly interpolatesWithVs30 = false;

  /**
   * 12.1 and Table 2. Where two ranges share a bound (Vs 500 m/s, Su 50 kPa) the softer profile is taken; Su under
   * 25 kPa is S3, as 12.1.4 d.3. The worst of the measures given decides, as 12.1.3.
   */
  public override classifySoil(input: SoilClassificationInput): E030SoilProfile {
    if (input.exceptional) return 'S4';
    const candidates: E030SoilProfile[] = [];
    if (input.vs30Mps !== undefined) {
      const vs = input.vs30Mps;
      if (!(vs > 0)) throw new RangeError('vs30Mps must be greater than zero.');
      candidates.push(vs > 1500 ? 'S0' : vs > 500 ? 'S1' : vs > 180 ? 'S2' : 'S3');
    }
    if (input.correctedN60 !== undefined) {
      const n = input.correctedN60;
      if (!(n > 0)) throw new RangeError('correctedN60 must be greater than zero.');
      candidates.push(n > 50 ? 'S1' : n >= 15 ? 'S2' : 'S3');
    }
    if (input.undrainedShearStrength !== undefined) {
      const suKpa = stressMPaValue(input.undrainedShearStrength) * 1000;
      candidates.push(suKpa > 100 ? 'S1' : suKpa > 50 ? 'S2' : 'S3');
    }
    if (candidates.length === 0) throw new RangeError('At least one soil classification parameter is required.');
    return candidates.reduce((worst, candidate) => RANK[candidate] > RANK[worst] ? candidate : worst);
  }

  /** Article 13, Tables 3 and 4. S4 needs a study of its own site (12.1.4 e). */
  public override siteParameters(zone: E030SeismicZone, profile: E030SoilProfile, _vs30Mps?: number): SiteParameters {
    if (profile === 'S5') throw new RangeError('La E.030:2018 no define el perfil S5: sus perfiles son S0 a S4.');
    if (profile === 'S4') return { soilFactor: null, tpSeconds: null, tlSeconds: null, requiresSiteResponseAnalysis: true };
    const { tp, tl } = PERIODS[profile];
    return { soilFactor: SOIL_FACTORS[profile][zone], tpSeconds: tp, tlSeconds: tl, requiresSiteResponseAnalysis: false };
  }

  /** Article 14: 2.5 up to TP, 2.5 TP/T up to TL, 2.5 TP TL/T² beyond. */
  public override amplificationFactor(periodSeconds: Measure<'time'>, tpSeconds: Measure<'time'>, tlSeconds: Measure<'time'>): number {
    const period = timeSeconds(periodSeconds), tp = timeSeconds(tpSeconds), tl = timeSeconds(tlSeconds);
    if (period < 0 || !(tp > 0) || !(tl > tp)) throw new RangeError('Invalid spectral periods.');
    if (period <= tp) return 2.5;
    if (period < tl) return 2.5 * tp / period;
    return 2.5 * tp * tl / period ** 2;
  }

  /** The static analysis takes C as article 14 gives it. */
  public override staticAmplificationFactor(periodSeconds: Measure<'time'>, tpSeconds: Measure<'time'>, tlSeconds: Measure<'time'>): number {
    return this.amplificationFactor(periodSeconds, tpSeconds, tlSeconds);
  }

  public override checkPredominantSitePeriod(_category: BuildingCategory, _zone: E030SeismicZone, _profile: E030SoilProfile, _sitePeriodSeconds: Measure<'time'>, _tlSeconds: Measure<'time'>): RuleResult {
    return e030Rules2018.rule('12', 'Período predominante del sitio', 'notApplicable', 'La E.030:2018 no compara el período predominante del sitio.');
  }
}

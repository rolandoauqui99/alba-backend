import {StaticSeismic} from '../../numeric/StaticSeismic.js';
import { units } from '@app-alba/engineering-units';
import { forceKNValue, lengthM, timeSeconds } from '../../adapters/measurements.js';
import type { Measure } from '../../adapters/measurements.js';
import type { NormRuleEngine } from '../../core/rules.js';
import type { RuleResult } from '../../core/types.js';
import type { E030SeismicZone } from './metadata.js';
import { e030Rules } from './metadata.js';

export type ApproximatePeriodSystem = 'concreteOrSteelFrame' | 'bracedFrame' | 'masonryDualOrWalls';

export interface BaseShearInput {
  zoneFactor: number;
  useFactor: number;
  amplificationFactor: number;
  soilFactor: number;
  reductionFactor: number;
  seismicWeight: Measure<'force'>;
}

export interface BaseShearResult {
  coefficient: number;
  effectiveAmplificationFactor: number;
  baseShearKN: number;
}

export interface LevelWeight {
  level: string | number;
  weight: Measure<'force'>;
  height: Measure<'length'>;
}

export interface LevelForce {
  level: string | number;
  alpha: number;
  forceKN: number;
}

export interface RayleighLevel {
  weight: Measure<'force'>;
  lateralForce: Measure<'force'>;
  displacement: Measure<'length'>;
}

export class E030StaticAnalysis2026 {
  protected readonly rules: NormRuleEngine = e030Rules;
  protected readonly clauses = { eligibility: '33.2' };
  private readonly numeric=new StaticSeismic({gravity:units.convert(1,'g','m/s2'),periodBreak:.5,periodSlope:.5,periodIntercept:.75,periodMaximumExponent:2,approximatePeriodCoefficients:{concreteOrSteelFrame:35,bracedFrame:45,masonryDualOrWalls:60}});
  public checkEligibility(zone: E030SeismicZone, regular: boolean, totalHeight: Measure<'length'>, bearingWallSystem: boolean): RuleResult {
    const heightM = lengthM(totalHeight);
    const allowed = zone === 1 || (regular && heightM <= 30) || (bearingWallSystem && heightM <= 15);
    return this.rules.boolean(this.clauses.eligibility, 'Aplicabilidad del análisis estático', allowed, 'La estructura requiere análisis dinámico modal espectral.');
  }

  public baseShear(input: BaseShearInput): BaseShearResult {
    if (!(input.reductionFactor > 0)) throw new RangeError('reductionFactor must be greater than zero.');
    const result=this.numeric.baseShear({...input,weight:forceKNValue(input.seismicWeight)});
    return {coefficient:result.coefficient,effectiveAmplificationFactor:result.amplification,baseShearKN:result.baseShear};
  }

  public heightExponent(periodSeconds: Measure<'time'>): number {
    const period = timeSeconds(periodSeconds);
    if (period < 0) throw new RangeError('periodSeconds must not be negative.');
    return this.numeric.heightExponent(period);
  }

  public distributeByHeight(baseShear: Measure<'force'>, levels: readonly LevelWeight[], periodSeconds: Measure<'time'>): LevelForce[] {
    if (levels.length === 0) throw new RangeError('At least one level is required.');
    const shear=forceKNValue(baseShear),period=timeSeconds(periodSeconds);
    if(period<0)throw new RangeError('periodSeconds must not be negative.');
    const input=levels.map(l=>({weight:forceKNValue(l.weight),height:lengthM(l.height)}));
    const fractions=this.numeric.heightFractions(input,period);
    return levels.map((level,index)=>({level:level.level,alpha:fractions[index]!,forceKN:shear*fractions[index]!}));
  }

  public approximatePeriod(totalHeight: Measure<'length'>, system: ApproximatePeriodSystem): number {
    return this.numeric.approximatePeriod(lengthM(totalHeight),system);
  }

  public rayleighPeriod(levels: readonly RayleighLevel[], includeNonStructuralStiffness: boolean): number {
    if (levels.length === 0) throw new RangeError('At least one level is required.');
    return this.numeric.rayleighPeriod(levels.map(l=>({weight:forceKNValue(l.weight),lateralForce:forceKNValue(l.lateralForce),displacement:lengthM(l.displacement)})),includeNonStructuralStiffness);
  }

  public accidentalEccentricity(perpendicularPlanDimension: Measure<'length'>): number {
    return 0.05 * lengthM(perpendicularPlanDimension);
  }

  public accidentalTorsion(levelForce: Measure<'force'>, eccentricity: Measure<'length'>): number {
    return forceKNValue(levelForce) * lengthM(eccentricity);
  }

  public verticalSeismicForceFraction(zoneFactor: number, useFactor: number, soilFactor: number): number {
    return 2 / 3 * zoneFactor * useFactor * soilFactor;
  }

  /** 28.1: each direction analysed with 100% of its earthquake and 30% of the perpendicular one at once. */
  public get combinesDirections(): boolean { return true; }

  /** 33.3: the static responses of the two, in absolute value, added. */
  public directionalCombination(primary: number, perpendicular: number): number {
    return Math.abs(primary) + 0.3 * Math.abs(perpendicular);
  }
}

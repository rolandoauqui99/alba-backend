import {masonryElasticModuli} from '../../numeric/MasonryElasticity.js';
import {E070LocalShearMath} from './LocalShearMath.js';
import { checkMaximum, checkMinimum, clamp } from '../../core/rules.js';
import { forceKN } from '../../adapters/stressConversions.js';
import type { RuleResult } from '../../core/types.js';
import type { MasonryUnitMaterial } from './Materials.js';
import { forceKNValue, lengthM, momentKNm, stressMPaValue } from '../../adapters/measurements.js';
import type { Measure } from '../../adapters/measurements.js';

export interface CrackingShearInput {
  material: MasonryUnitMaterial;
  vmMpa: Measure<'stress'>;
  wallThicknessM: Measure<'length'>;
  wallLengthM: Measure<'length'>;
  /** Legacy field name: this is Pg, gravitational service load with reduced live load, not dead load alone. */
  axialDeadLoadKN: Measure<'force'>;
  elasticShearKN: Measure<'force'>;
  elasticMomentKNm: Measure<'moment'>;
}

export interface MasonryElasticProperties {
  elasticModulusMpa: number;
  shearModulusMpa: number;
}

export class E070Analysis2006 {
  public responseReductionFactor(level: 'moderate' | 'severe'): number {
    return level === 'severe' ? 3 : 6;
  }

  public checkStoryDrift(driftRatio: number): RuleResult {
    return checkMaximum('22.1', 'Distorsión angular de entrepiso', driftRatio, 1 / 200, 'ratio');
  }

  public elasticProperties(material: MasonryUnitMaterial, fmMpa: Measure<'stress'>): MasonryElasticProperties {
    const properties = masonryElasticModuli(material, stressMPaValue(fmMpa));
    return { elasticModulusMpa: properties.elasticModulus, shearModulusMpa: properties.shearModulus };
  }

  public shearReductionFactor(input: Pick<CrackingShearInput, 'elasticShearKN' | 'wallLengthM' | 'elasticMomentKNm'>): number {
    const moment = momentKNm(input.elasticMomentKNm);
    if (moment === 0) throw new RangeError('elasticMomentKNm must not be zero.');
    return clamp(Math.abs(forceKNValue(input.elasticShearKN) * lengthM(input.wallLengthM) / moment), 1 / 3, 1);
  }

  public crackingShear(input: CrackingShearInput): number {
    this.shearReductionFactor(input); // Preserve the legacy zero-moment contract.
    return new E070LocalShearMath().evaluate({material:input.material,
      shearStrength:forceKN(stressMPaValue(input.vmMpa),1),
      length:lengthM(input.wallLengthM),thickness:lengthM(input.wallThicknessM),
      gravity:forceKNValue(input.axialDeadLoadKN),shear:forceKNValue(input.elasticShearKN),moment:momentKNm(input.elasticMomentKNm),
    }).capacity;
  }

  public checkCrackingControl(elasticShearKN: Measure<'force'>, crackingShearKN: Measure<'force'>): RuleResult {
    return checkMaximum('26.2', 'Control de fisuración en servicio', forceKNValue(elasticShearKN), 0.55 * forceKNValue(crackingShearKN), 'kN');
  }

  public checkBuildingShearCapacity(sumCrackingShearKN: Measure<'force'>, buildingShearKN: Measure<'force'>): RuleResult {
    return checkMinimum('26.4', 'Resistencia global al corte', forceKNValue(sumCrackingShearKN), forceKNValue(buildingShearKN), 'kN');
  }

  public mayUseElasticResponse(sumCrackingShearKN: Measure<'force'>, buildingShearKN: Measure<'force'>): boolean {
    return forceKNValue(sumCrackingShearKN) >= 3 * forceKNValue(buildingShearKN);
  }

  public severeEarthquakeAmplification(firstStoryCrackingShearKN: Measure<'force'>, firstStoryElasticShearKN: Measure<'force'>): number {
    const elastic = forceKNValue(firstStoryElasticShearKN);
    if (!(elastic > 0)) throw new RangeError('firstStoryElasticShearKN must be greater than zero.');
    return clamp(forceKNValue(firstStoryCrackingShearKN) / elastic, 2, 3);
  }
}

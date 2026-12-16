import { lengthM, areaM2 } from '../../adapters/measurements.js';
import type { Measure } from '../../adapters/measurements.js';
import type { RuleResult } from '../../core/types.js';
import { E030DriftAndSeparation2026, type PredominantMaterial } from '../edition-2026/DriftAndSeparation.js';
import { E030Foundations2026 } from '../edition-2026/Foundations.js';
import { E030GeneralChecks2026, type ModelReviewInput } from '../edition-2026/GeneralChecks.js';
import { E030Instrumentation2026, type AccelerometricStationRequirement, type AccelerometricStationRequirementInput } from '../edition-2026/Instrumentation.js';
import { e030Rules2018 } from './metadata.js';

/**
 * Chapter V. Displacements of 0.75 R or 0.85 R (31), the boundary separation (33.3) and the redundancy of 125% (34)
 * read as in 2026; the drift limits (Table 11) and the separation s (33.2) are its own.
 */
export class E030DriftAndSeparation2018 extends E030DriftAndSeparation2026 {
  protected override readonly rules = e030Rules2018;
  protected override readonly clauses = { drift: '32 y Tabla N° 11', timeHistoryDrift: '30.3.2', limitsTable: 'Table 11' };
  protected override readonly limits: Readonly<Record<PredominantMaterial, number>> = {
    reinforcedConcrete: 0.007, steel: 0.01, masonry: 0.005, wood: 0.01, emdl: 0.005,
  };

  /** 33.2: 2/3 of the sum of the largest displacements of both, and s = 0.006 h ≥ 0.03 m. Z and S do not enter. */
  public override minimumBuildingSeparation(_zoneFactor: number, _soilFactor: number, height: Measure<'length'>, adjacentDisplacementSum?: Measure<'length'>): number {
    const minimum = Math.max(0.006 * lengthM(height), 0.03);
    return adjacentDisplacementSum === undefined ? minimum : Math.max(minimum, 2 / 3 * lengthM(adjacentDisplacementSum));
  }
}

/** Chapter VII: 0.8 of the seismic forces (44.2), overturning at 1.2 (46), and footings tied below 0.15 MPa (47.2). */
export class E030Foundations2018 extends E030Foundations2026 {
  protected override readonly rules = e030Rules2018;
  protected override readonly clauses = { overturning: '46' };
  protected override readonly connectionPressureMPa = 0.15;
}

/** Article 50: a station at the base from 10 000 m² covered; another on the roof above 20 storeys or with isolation or dissipation. */
export class E030Instrumentation2018 extends E030Instrumentation2026 {
  public override requiredStations(input: AccelerometricStationRequirementInput): AccelerometricStationRequirement {
    const roofRequired = input.stories > 20 || input.hasBaseIsolation || input.hasEnergyDissipation;
    const baseRequired = roofRequired || areaM2(input.coveredArea) >= 10_000;
    const baseStations = baseRequired ? 1 : 0, roofStations = roofRequired ? 1 : 0;
    return { baseStations, roofStations, total: (baseStations + roofStations) as 0 | 1 | 2 };
  }
}

/** Article 25, the model. It has no requirement on the out-of-plane stiffness of slabs. */
export class E030GeneralChecks2018 extends E030GeneralChecks2026 {
  protected override readonly rules = e030Rules2018;

  public override checkModel(input: ModelReviewInput): RuleResult[] {
    return [
      this.rules.boolean('25.1', 'Distribución espacial de masas y rigideces', input.spatialMassAndStiffnessRepresented, 'El modelo no representa adecuadamente las masas y rigideces.'),
      this.rules.boolean('25.2', 'Secciones brutas en concreto y albañilería', input.grossSectionsUsedForConcreteAndMasonry, 'Deben usarse inercias de secciones brutas según E.030:2018.'),
      this.rules.boolean('25.3-25.4', 'Hipótesis de diafragma', input.diaphragmAssumptionVerified, 'La rigidez, resistencia o conexión del diafragma no ha sido verificada.'),
      this.rules.boolean('25.5', 'Tabiquería no aislada', input.nonIsolatedPartitionsConsidered, 'El modelo debe incluir la tabiquería que no esté debidamente aislada.'),
      this.rules.boolean('25.7', 'Interacción de muros perpendiculares', input.perpendicularWallInteractionConsidered, 'El modelo de muros debe considerar formas H, T y L.'),
    ];
  }
}

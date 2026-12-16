import type { E030Report, RuleResult } from '../../core/types.js';
import { E030BuildingClassification2026 } from './BuildingClassification.js';
import { E030DriftAndSeparation2026 } from './DriftAndSeparation.js';
import { E030Foundations2026 } from './Foundations.js';
import { E030GeneralChecks2026 } from './GeneralChecks.js';
import { E030Hazard2026 } from './Hazard.js';
import { E030Instrumentation2026 } from './Instrumentation.js';
import { E030ModalSpectral2026 } from './ModalSpectral.js';
import { E030NonStructural2026 } from './NonStructural.js';
import { E030SeismicWeight2026 } from './SeismicWeight.js';
import { E030StaticAnalysis2026 } from './StaticAnalysis.js';
import { E030TimeHistory2026 } from './TimeHistory.js';
import { E030_2026_SOURCE, e030Rules } from './metadata.js';
import { E030ZoningCatalog2026 } from './ZoningCatalog.js';
import { E030Irregularities2026 } from './Irregularities.js';
import { E030StructuralSystems2026 } from './StructuralSystems.js';

/** The articles and tables of an edition the program cites to the engineer. */
export interface E030References {
  /** Table of the systems each category and zone admit. */
  categorySystems: string;
  /** Table of the structural systems and R0, and the article that gives them. */
  systems: string;
  systemsClause: string;
  /** Each direction its own system; with several in one, the least R0. */
  directionSystems: string;
  leastReduction: string;
  /** Where concrete frames, dual systems and walls are told apart by the wall shear, as a phrase. */
  concreteSystems: string;
  heightIrregularities: string;
  planIrregularities: string;
  irregularityRestrictions: string;
  /** Regular and irregular structures, and Ia and Ip as the least factor of each table. */
  regular: string;
  irregular: string;
  irregularityFactors: string;
  /** The accidental eccentricity of the static analysis, Mt = F·e (verified in the edition's text). */
  accidentalEccentricity?: string;
  /** Displacements of 0.75 R or 0.85 R, and the table of drift limits. */
  displacements: string;
  drift: string;
  seismicWeight: string;
  period: string;
  timeHistory: string;
  timeHistoryRecords: string;
  /** Forces divided by R = 2 to check strength. */
  timeHistoryStrength: string;
}

export class E030_2026 {
  public readonly source = E030_2026_SOURCE;
  public readonly references: E030References = {
    categorySystems: 'Tabla 9', systems: 'Tabla 10', systemsClause: '22.1 y Tabla 10', directionSystems: '22.1', leastReduction: '22.2',
    concreteSystems: 'la Tabla 10', heightIrregularities: 'Tabla 11', planIrregularities: 'Tabla 12', irregularityRestrictions: 'Tabla 13',
    regular: '23.2', irregular: '23.3', irregularityFactors: '24', displacements: '50', drift: 'Tabla 14', seismicWeight: '31',
    period: '36.1', accidentalEccentricity: '37', timeHistory: '46 a 49', timeHistoryRecords: '47.1', timeHistoryStrength: '49.4',
  };
  public readonly zoning = new E030ZoningCatalog2026();
  public readonly hazard = new E030Hazard2026();
  public readonly buildings = new E030BuildingClassification2026();
  public readonly seismicWeight = new E030SeismicWeight2026();
  public readonly staticAnalysis = new E030StaticAnalysis2026();
  public readonly modalSpectral = new E030ModalSpectral2026();
  public readonly timeHistory = new E030TimeHistory2026();
  public readonly driftAndSeparation = new E030DriftAndSeparation2026();
  public readonly nonStructural = new E030NonStructural2026();
  public readonly foundations = new E030Foundations2026();
  public readonly instrumentation = new E030Instrumentation2026();
  public readonly generalChecks = new E030GeneralChecks2026();
  public readonly irregularities = E030Irregularities2026;
  public readonly systems = E030StructuralSystems2026;

  public report(results: readonly RuleResult[]): E030Report {
    return e030Rules.report(results) as E030Report;
  }
}

export const e030_2026 = new E030_2026();

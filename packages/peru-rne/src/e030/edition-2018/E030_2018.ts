import type { E030Report, RuleResult } from '../../core/types.js';
import type { E030References } from '../edition-2026/E030_2026.js';
import { e030Irregularities } from '../edition-2026/Irregularities.js';
import { E030NonStructural2026 } from '../edition-2026/NonStructural.js';
import { E030SeismicWeight2026 } from '../edition-2026/SeismicWeight.js';
import { e030StructuralSystems } from '../edition-2026/StructuralSystems.js';
import { E030ZoningCatalog } from '../edition-2026/ZoningCatalog.js';
import { E030ModalSpectral2018, E030StaticAnalysis2018, E030TimeHistory2018 } from './Analysis.js';
import { E030BuildingClassification2018 } from './BuildingClassification.js';
import { E030Hazard2018 } from './Hazard.js';
import { E030_2018_SOURCE, e030Rules2018 } from './metadata.js';
import { E030DriftAndSeparation2018, E030Foundations2018, E030GeneralChecks2018, E030Instrumentation2018 } from './Requirements.js';
import { E030_2018_ZONING } from './zoning-data.generated.js';

/**
 * RNE E.030:2018, verified against its text of El Peruano (7 December 2018) and RM 043-2019-VIVIENDA. What it
 * states as 2026 does is that edition's: the seismic weight (26) and the non-structural elements (Chapter VI) whole,
 * the irregularities of Tables 8 and 9 save the net section of a diaphragm, 25% here.
 */
export class E030_2018 {
  public readonly source = E030_2018_SOURCE;
  public readonly references: E030References = {
    categorySystems: 'Tabla N° 6', systems: 'Tabla N° 7', systemsClause: '18 y Tabla N° 7', directionSystems: '18.1', leastReduction: '18.2',
    concreteSystems: 'el numeral 16.1', heightIrregularities: 'Tabla N° 8', planIrregularities: 'Tabla N° 9', irregularityRestrictions: 'Tabla N° 10',
    regular: '19.2', irregular: '19.3', irregularityFactors: '20', displacements: '31', drift: 'Tabla N° 11', seismicWeight: '26',
    period: '28.4.1', timeHistory: '30', timeHistoryRecords: '30.1.1', timeHistoryStrength: '30.3.4',
  };
  public readonly zoning = new E030ZoningCatalog(E030_2018_ZONING, 'E.030:2018 Annex II');
  public readonly hazard = new E030Hazard2018();
  public readonly buildings = new E030BuildingClassification2018();
  public readonly seismicWeight = new E030SeismicWeight2026();
  public readonly staticAnalysis = new E030StaticAnalysis2018();
  public readonly modalSpectral = new E030ModalSpectral2018();
  public readonly timeHistory = new E030TimeHistory2018();
  public readonly driftAndSeparation = new E030DriftAndSeparation2018();
  public readonly nonStructural = new E030NonStructural2026();
  public readonly foundations = new E030Foundations2018();
  public readonly instrumentation = new E030Instrumentation2018();
  public readonly generalChecks = new E030GeneralChecks2018();
  public readonly irregularities = e030Irregularities({ heightTable: 'Tabla N° 8', planTable: 'Tabla N° 9', diaphragmNetSection: 0.25 });
  public readonly systems = e030StructuralSystems({
    buildings: this.buildings, systemsTable: 'la Tabla N° 7', periodClause: 'el numeral 28.4.1', periodAnalysisClause: 'el numeral 28.4.2', driftTable: 'la Tabla N° 11',
  });

  public report(results: readonly RuleResult[]): E030Report {
    return e030Rules2018.report(results) as E030Report;
  }
}

export const e030_2018 = new E030_2018();

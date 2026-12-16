import { E030BuildingClassification2026, type BuildingUseArea, type StructuralSystem } from '../edition-2026/BuildingClassification.js';
import type { E030SeismicZone } from '../edition-2026/metadata.js';
import { e030Rules2018 } from './metadata.js';

/**
 * Chapter III of E.030:2018. Categories and U (Table 5), the systems each category and zone admit (Table 6), the
 * classification of concrete systems by the wall shear (16.1), R = R0 Ia Ip (22), the restrictions to irregularity
 * (Table 10) and to transfer systems (21.2) read as in 2026; R0 (Table 7) is its own.
 */
export class E030BuildingClassification2018 extends E030BuildingClassification2026 {
  protected override readonly rules = e030Rules2018;
  protected override readonly clauses = { system: '17 y Tabla N° 6', irregularity: '21.1 y Tabla N° 10', transfer: '21.2.2', reductionTable: 'Table 7 of RNE E.030:2018' };
  /** Table 7. Its note (*): not for inverted pendulums, which it gives no R0. */
  protected override readonly r0: Readonly<Partial<Record<StructuralSystem, number>>> = {
    'steel-smf': 8, 'steel-imf': 5, 'steel-omf': 4, 'steel-scbf': 7, 'steel-ocbf': 4, 'steel-ebf': 8,
    'concrete-frame': 8, 'concrete-dual': 7, 'concrete-wall': 6, 'concrete-emdl': 4,
    masonry: 3, wood: 7,
  };

  public override useFactorForCombinedUses(_uses: readonly BuildingUseArea[], _seismicZone: E030SeismicZone, _baseIsolated = false): number {
    throw new Error('La E.030:2018 no da U para edificaciones de usos combinados: se clasifica según la Tabla N° 5.');
  }
}

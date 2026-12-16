import { e030Edition } from '@app-alba/peru-rne';
import type { ProjectBuilding } from '../../shared/contracts.js';

type SeismicParameters = ProjectBuilding['seismicParameters'];

/** The factors of the site under E.030: Z, U and S of its edition; an error where the soil needs its own study. */
export function seismicFactors(value: SeismicParameters): { z?: number; u?: number; s?: number; error?: string } {
  try {
    const e030 = e030Edition(value.edition), site = e030.hazard.siteParameters(value.zone, value.soilProfile, value.vs30Mps);
    if (site.soilFactor === null) return { error: 'Esta combinación requiere un estudio específico de respuesta de sitio.' };
    return { z: e030.hazard.zoneFactor(value.zone), u: e030.buildings.useFactor({ category: value.category, seismicZone: value.zone, baseIsolated: value.baseIsolated ?? false }), s: site.soilFactor };
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
}

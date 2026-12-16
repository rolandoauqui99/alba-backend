import {e030Edition} from '@app-alba/peru-rne';
import type {BuildingStructuringInput,ResolvedSeismicParameters} from './types.js';
/** E.070:2006 zones 2 and 3 share h/20; E.030's zone 4 falls in the same group. */
export function e070Zone(zone: ResolvedSeismicParameters["zone"]): 1 | 2 | 3 {
  return zone === 1 ? 1 : zone === 2 ? 2 : 3;
}
export function resolveSeismicParameters(
  input: BuildingStructuringInput,
): ResolvedSeismicParameters {
  const s = input.seismicParameters, e030 = e030Edition(s.edition),
    site = e030.hazard.siteParameters(s.zone, s.soilProfile, s.vs30Mps);
  if (site.soilFactor === null)
    throw new Error("El suelo requiere un estudio de respuesta de sitio.");
  return {
    edition: s.edition,
    zone: s.zone,
    soilProfile: s.soilProfile,
    category: s.category,
    zoneFactor: e030.hazard.zoneFactor(s.zone),
    useFactor: e030.buildings.useFactor({
      category: s.category,
      seismicZone: s.zone,
      ...(s.baseIsolated !== undefined ? { baseIsolated: s.baseIsolated } : {}),
    }),
    soilFactor: site.soilFactor,
  };
}

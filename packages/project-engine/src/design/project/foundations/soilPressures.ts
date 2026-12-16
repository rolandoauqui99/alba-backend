import { E050ShallowFoundations2018, type RuleResult } from '@app-alba/peru-rne';
import type { BuildingVerificationResult, EngineSummary } from '../../../shared/contracts.js';
import { MODEL_UNITS } from '../../../shared/units.js';
import { baseLevelOf, baseRows, baseSeismicActions } from './wallBases.js';
import { seismicAllowableOf, soilSeismicFactor, type SoilSettings } from './soil.js';

/** The rules work in the project's own units: nothing is converted. */
const e050 = new E050ShallowFoundations2018(MODEL_UNITS.units);

/** One case with the earthquake on one wall: the load and moment it brings to the footing, its pressure and check. */
export interface SeismicPressure { caseId: string; load: number; moment: number; effectiveLength: number; pressure: number | undefined; result: RuleResult }
/** The continuous footing of one wall on the soil: its loads, pressures and what E.050 says of them. Model units. */
export interface WallSoilPressure {
  wall: string;
  direction: 'x' | 'y';
  length: number;
  /** Dead and live service loads at the base of the wall, from the metering. */
  dead: number;
  live: number;
  /** Weight of the footing and of the fill over it. */
  weight: number;
  pressure: number;
  static: RuleResult;
  /** The worst case with the earthquake, when the analysis has the wall. */
  seismic?: SeismicPressure;
}
export interface SoilPressureCheck { depth: RuleResult; walls: readonly WallSoilPressure[] }

/** How bad a seismic case is, for the worst of several: outside the footing is worst of all. */
const severity = (option: SeismicPressure) => option.pressure ?? Number.POSITIVE_INFINITY;
const worst = (options: readonly SeismicPressure[]) => options.reduce<SeismicPressure | undefined>((found, option) => !found || severity(option) > severity(found) ? option : found, undefined);

/**
 * E.050 for the continuous footing under each wall: its depth (26.2), and the pressure on the soil of the service loads
 * (17.1) over the footing, and of those with each seismic case along the wall over its effective area (28.2), against
 * the allowable pressures of the EMS (22.2). The service loads are those at the base of the wall; the seismic ones, the
 * axial force and moment at the base of its first storey, unamplified (5.11). Undefined until the EMS pressure is given.
 */
export function soilPressures(soil: SoilSettings, verification: BuildingVerificationResult, engine?: EngineSummary): SoilPressureCheck | undefined {
  const allowable = soil.allowablePressure;
  if (allowable === undefined || allowable <= 0 || soil.footingWidth <= 0) return undefined;
  const seismicAllowable = seismicAllowableOf({ ...soil, allowablePressure: allowable }), factor = soilSeismicFactor(soil), width = soil.footingWidth;
  const base = baseLevelOf(verification);
  const walls = baseRows(verification, base).map((row): WallSoilPressure => {
    const length = row.wallLength, area = width * length, weight = soil.unitWeight * soil.depth * area;
    const gravity = row.serviceDeadLoad + row.serviceLiveLoad + weight;
    // Each case either way: its axial force adding to the gravity load or taken from it, with its moment.
    const seismic = worst(baseSeismicActions(engine, row, base).flatMap(({ caseId, axial, moment }) =>
      [gravity + axial * factor, gravity - axial * factor].filter((load) => load > 0).map((load): SeismicPressure => {
        const effective = e050.effectiveDimensions(width, length, load, 0, moment * factor);
        return { caseId, load, moment: moment * factor, effectiveLength: effective.length, pressure: e050.pressure(load, effective.area), result: e050.checkPressure(load, effective.area, seismicAllowable, 'seismic') };
      })));
    return { wall: row.tag, direction: row.direction, length, dead: row.serviceDeadLoad, live: row.serviceLiveLoad, weight,
      pressure: gravity / area, static: e050.checkPressure(gravity, area, allowable, 'static'), ...(seismic ? { seismic } : {}) };
  });
  return { depth: e050.checkDepth(soil.depth, soil.onRock), walls };
}

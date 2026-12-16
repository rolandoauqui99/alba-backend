import { E050ShallowFoundations2018, E060StripFooting2009, type PlainStripDesign, type ReinforcedStripDesign, type RuleResult, type StripFootingCheck } from '@app-alba/peru-rne';
import type { BuildingVerificationResult, EngineSummary } from '../../../shared/contracts.js';
import { MODEL_UNITS } from '../../../shared/units.js';
import { footingOf, type SoilSettings } from './soil.js';
import { baseLevelOf, baseRows, baseSeismicActions, factoredLoads, isConcreteWall, type FactoredLoad } from './wallBases.js';
import { gravityMoment, type Strip } from './strips.js';
import { E060_2009_COMBINATIONS } from '@app-alba/peru-rne';

/**
 * The factored loads of E.060 9.2 on a strip: its walls' gravity loads, which act each at its own centre and so turn
 * about the strip's, and the earthquake on it in each case either way.
 */
function stripLoads(strip: Strip, actions: readonly { caseId: string; axial: number; moment: number }[]): FactoredLoad[] {
  return E060_2009_COMBINATIONS.flatMap((combination): FactoredLoad[] => {
    const gravity = strip.members.reduce((sum, { row }) => sum + combination.dead * row.serviceDeadLoad + combination.live * row.serviceLiveLoad, 0);
    const turning = gravityMoment(strip, combination.dead, combination.live);
    if (!combination.seismic) return [{ combination: combination.id, load: gravity, moment: turning, dead: combination.dead }];
    return actions.map(({ caseId, axial, moment }) => ({ combination: combination.id, caseId, load: gravity + combination.seismic * axial, moment: turning + Math.abs(combination.seismic) * moment, dead: combination.dead }));
  }).filter(({ load }) => load > 0);
}

/** The rules work in the project's own units: nothing is converted. */
const e050 = new E050ShallowFoundations2018(MODEL_UNITS.units);
const e060 = new E060StripFooting2009(MODEL_UNITS.units);

/** The net factored pressure that governs a footing, and the combination and seismic case it comes from. */
export interface GoverningPressure { combination: string; caseId?: string; pressure: number }
/** The footing of one wall, designed for its worst combination; or the combination its load falls outside of. */
export interface WallFootingDesign {
  wall: string;
  length: number;
  wallThickness: number;
  material: 'masonry' | 'concrete';
  governing?: GoverningPressure;
  /** A combination whose resultant falls outside the footing: no pressure there to design for. */
  outside?: string;
  /** The walls of the strip footing it is part of, when it is: it is that strip that holds the earthquake. */
  strip?: readonly string[];
  plain?: StripFootingCheck<PlainStripDesign>;
  reinforced?: StripFootingCheck<ReinforcedStripDesign>;
  checks: readonly RuleResult[];
}

/**
 * How a wall's footing bears on the soil when its own width is designed: that width, and, cast as one with the footings
 * of the walls across it, the rectangle that stands for them all and the service loads they bring besides.
 */
export interface FootingBearing {
  width: number; equivalent?: { width: number; length: number }; dead?: number; live?: number;
  /**
   * The strip footing along the wall's axis it is part of, when it is: its walls, its length, the service loads of
   * them all and the earthquake on it in each case. Its resultant and its pressure are the strip's.
   */
  strip?: { walls: readonly string[]; length: number; strip: Strip; actions: readonly { caseId: string; axial: number; moment: number }[] };
}

/** The worst status of some checks, for a wall's verdict. */
const ORDER: readonly RuleResult['status'][] = ['fail', 'warning', 'manual', 'pass', 'notApplicable'];
export const verdictOf = (checks: readonly RuleResult[]): RuleResult['status'] => ORDER.find((status) => checks.some((check) => check.status === status)) ?? 'notApplicable';

/**
 * The continuous footing under each wall designed by E.060 (2009): the factored loads of 9.2 at the base of the wall,
 * gravity alone and with each seismic case either way. Where each falls is found with the weight of the footing and the
 * fill over it, factored as the dead load of its combination, since the soil carries them too (E.050: the contact
 * pressure includes the footing's own weight; 28.2, its effective area); only a resultant outside that footing fails.
 * The footing is then designed for the net pressure, that weight taken off, since it bends nothing: the worst of them
 * designs it, of plain concrete (Chapter 22) or reinforced (Chapter 15), as the project's footing is. Model units throughout.
 */
export function footingDesigns(soil: SoilSettings, verification: BuildingVerificationResult, engine?: EngineSummary, bearingOf?: (wall: string) => FootingBearing | undefined): WallFootingDesign[] {
  const footing = footingOf(soil), base = baseLevelOf(verification);
  if (footing.thickness <= 0) return [];
  const barArea = Math.PI * footing.barDiameter ** 2 / 4;
  return baseRows(verification, base).flatMap((row): WallFootingDesign[] => {
    const bearing = bearingOf?.(row.tag), width = bearing?.width ?? soil.footingWidth;
    if (!(width > 0)) return [];
    const length = row.wallLength, material = isConcreteWall(verification, row.tag) ? 'concrete' as const : 'masonry' as const;
    // What the soil takes: the strip along its axis, or the wall's footing or the one it is cast with as one, with what
    // it carries besides.
    const strip = bearing?.strip, soilSide = strip ? { width, length: strip.length } : bearing?.equivalent ?? { width, length };
    const loads = strip ? stripLoads(strip.strip, strip.actions)
      : factoredLoads({ ...row, serviceDeadLoad: row.serviceDeadLoad + (bearing?.dead ?? 0), serviceLiveLoad: row.serviceLiveLoad + (bearing?.live ?? 0) }, baseSeismicActions(engine, row, base));
    // The footing and the fill over it, per unit of area, as the soil carries them.
    const weight = soil.unitWeight * soil.depth;
    let governing: GoverningPressure | undefined, outside: string | undefined;
    for (const { combination, caseId, load, moment, dead } of loads) {
      const own = dead * weight, total = load + own * soilSide.width * soilSide.length;
      const contact = e050.pressure(total, e050.effectiveDimensions(soilSide.width, soilSide.length, total, 0, moment).area);
      if (contact === undefined) { outside ??= caseId ? `${combination}, ${caseId}` : combination; continue; }
      const pressure = Math.max(0, contact - own);
      if (!governing || pressure > governing.pressure) governing = { combination, ...(caseId ? { caseId } : {}), pressure };
    }
    const common = { wall: row.tag, length, wallThickness: row.effectiveThickness, material, ...(outside ? { outside } : {}), ...(strip ? { strip: strip.walls } : {}) };
    if (!governing || outside) return [{ ...common, ...(governing ? { governing } : {}), checks: [] }];
    const geometry = { width, length, thickness: footing.thickness, wallThickness: row.effectiveThickness, wall: material };
    if (footing.kind === 'plain') {
      const plain = e060.plain(geometry, governing.pressure, footing.concreteStrength);
      return [{ ...common, governing, plain, checks: plain.checks }];
    }
    const reinforced = e060.reinforced(geometry, governing.pressure, footing.concreteStrength, { yieldStrength: footing.steelYield, diameter: footing.barDiameter, area: barArea, cover: footing.cover });
    return [{ ...common, governing, reinforced, checks: reinforced.checks }];
  });
}

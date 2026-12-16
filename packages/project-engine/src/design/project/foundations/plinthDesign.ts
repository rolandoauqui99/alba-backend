import { E050ShallowFoundations2018, E060Plinth2009, checkFoundationAnchorage, type PlainPlinthDesign, type ReinforcedPlinthDesign, type RuleResult, type StripFootingCheck } from '@app-alba/peru-rne';
import type { BuildingVerificationResult, EngineSummary } from '../../../shared/contracts.js';
import { MODEL_UNITS } from '../../../shared/units.js';
import { footingOf, plinthOf, type SoilSettings } from './soil.js';
import { baseLevelOf, baseRows, baseSeismicActions, factoredLoads } from './wallBases.js';

/** The rules work in the project's own units: nothing is converted. */
const e050 = new E050ShallowFoundations2018(MODEL_UNITS.units);
const e060 = new E060Plinth2009(MODEL_UNITS.units);
const barArea = (diameter: number) => Math.PI * diameter ** 2 / 4;

/** The factored load that governs a sobrecimiento, the combination and seismic case it comes from, and the length it takes. */
export interface GoverningLoad { combination: string; caseId?: string; load: number; effectiveLength: number }
/** The sobrecimiento of one wall: its governing load, its design, and the anchorage the foundation gives the columns. */
export interface WallPlinthDesign {
  wall: string;
  length: number;
  governing?: GoverningLoad;
  plain?: StripFootingCheck<PlainPlinthDesign>;
  reinforced?: StripFootingCheck<ReinforcedPlinthDesign>;
  anchorage: { development: number; available: number; result: RuleResult };
  checks: readonly RuleResult[];
}

/**
 * The sobrecimiento under each wall by E.060 (2009): of plain concrete, the wall above it carried within the empirical
 * strength of 22.6.5 and its bearing (22-12), for the worst factored load of 9.2 spread over the effective length of
 * its in-plane moment; reinforced, a foundation beam of least steel and stirrups (15.2.4, 21.12.3). With either, the
 * footing and the sobrecimiento deep enough to anchor the confinement columns straight (E.070 21.4). Model units.
 */
export function plinthDesigns(soil: SoilSettings, verification: BuildingVerificationResult, engine?: EngineSummary): WallPlinthDesign[] {
  const plinth = plinthOf(soil), footing = footingOf(soil), base = baseLevelOf(verification);
  if (plinth.width <= 0 || plinth.height <= 0) return [];
  // The bars are anchored in the weaker of the two concretes they cross.
  const { development, available } = e060.anchorage(footing.thickness + plinth.height, footing.cover, { yieldStrength: plinth.steelYield, diameter: plinth.columnBarDiameter }, Math.min(footing.concreteStrength, plinth.concreteStrength));
  const anchorage = { development, available, result: checkFoundationAnchorage(available, development) };
  return baseRows(verification, base).map((row): WallPlinthDesign => {
    const length = row.wallLength, geometry = { width: plinth.width, height: plinth.height, length, wallThickness: row.effectiveThickness };
    if (plinth.kind === 'reinforced') {
      const reinforced = e060.reinforced(geometry, plinth.concreteStrength, { yieldStrength: plinth.steelYield, diameter: plinth.barDiameter, area: barArea(plinth.barDiameter), count: plinth.barCount, stirrupDiameter: plinth.stirrupDiameter, cover: plinth.cover });
      return { wall: row.tag, length, reinforced, anchorage, checks: [...reinforced.checks, anchorage.result] };
    }
    // The worst load per length it takes: the one whose moment leaves it the least of the wall to bear on.
    const governing = factoredLoads(row, baseSeismicActions(engine, row, base)).map(({ combination, caseId, load, moment }): GoverningLoad =>
      ({ combination, ...(caseId ? { caseId } : {}), load, effectiveLength: e050.effectiveDimensions(plinth.width, length, load, 0, moment).length }))
      .reduce<GoverningLoad | undefined>((worst, option) => !worst || option.load * worst.effectiveLength > worst.load * option.effectiveLength ? option : worst, undefined);
    if (!governing || governing.effectiveLength <= 0) return { wall: row.tag, length, ...(governing ? { governing } : {}), anchorage, checks: [anchorage.result] };
    const plain = e060.plain({ ...geometry, length: governing.effectiveLength }, governing.load, plinth.concreteStrength);
    return { wall: row.tag, length, governing, plain, anchorage, checks: [...plain.checks, anchorage.result] };
  });
}

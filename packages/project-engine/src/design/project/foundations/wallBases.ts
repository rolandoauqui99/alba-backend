import { E060_2009_COMBINATIONS } from '@app-alba/peru-rne';
import type { BuildingVerificationResult, EngineSummary } from '../../../shared/contracts.js';
import { checkedCases } from '../seismicCases.js';

type AxialRow = BuildingVerificationResult['axial'][number];
const same = (a: string, b: string) => a.trim().toUpperCase() === b.trim().toUpperCase();

/** The first storey of the building, whose walls stand on the foundation. */
export const baseLevelOf = (verification: BuildingVerificationResult): string | undefined =>
  verification.levels.reduce<(typeof verification.levels)[number] | undefined>((lowest, level) => !lowest || level.index < lowest.index ? level : lowest, undefined)?.id;

/** Each wall at the base of the building, with the service loads the metering accumulated on it. */
export const baseRows = (verification: BuildingVerificationResult, base: string | undefined): AxialRow[] =>
  (verification.axialByLevel ?? verification.axial).filter((row) => !base || !row.levelId || row.levelId === base);

/** The seismic axial force and in-plane moment at the base of a wall, in each converged case along it; magnitudes. */
export function baseSeismicActions(engine: EngineSummary | undefined, row: AxialRow, base: string | undefined): { caseId: string; axial: number; moment: number }[] {
  return (engine ? checkedCases(engine) : []).filter((item) => item.converged).flatMap((item) => {
    const action = item.wallActions.find((candidate) => same(candidate.wallId, row.tag) && candidate.direction === row.direction && (!base || candidate.levelId === base));
    return action ? [{ caseId: item.caseId, axial: Math.abs(action.axial), moment: Math.abs(action.moment) }] : [];
  });
}

/** A wall the metering marks as a concrete placa; the rest are masonry. */
export const isConcreteWall = (verification: BuildingVerificationResult, tag: string) => (verification.placas ?? []).some((placa) => same(placa, tag));

/** A factored load at the base of a wall: its combination, the seismic case in it, the axial load and the moment; the dead load's factor in it. */
export interface FactoredLoad { combination: string; caseId?: string; load: number; moment: number; dead: number }

/**
 * The factored loads of E.060 9.2 at the base of a wall: gravity alone, and with each seismic case either way, its
 * moment with it; only those that press on what is under the wall.
 */
export function factoredLoads(row: AxialRow, actions: readonly { caseId: string; axial: number; moment: number }[]): FactoredLoad[] {
  return E060_2009_COMBINATIONS.flatMap((combination): FactoredLoad[] => {
    const gravity = combination.dead * row.serviceDeadLoad + combination.live * row.serviceLiveLoad;
    if (!combination.seismic) return [{ combination: combination.id, load: gravity, moment: 0, dead: combination.dead }];
    return actions.map(({ caseId, axial, moment }) => ({ combination: combination.id, caseId, load: gravity + combination.seismic * axial, moment: Math.abs(combination.seismic) * moment, dead: combination.dead }));
  }).filter(({ load }) => load > 0);
}

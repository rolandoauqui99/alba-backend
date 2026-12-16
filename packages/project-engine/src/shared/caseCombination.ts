import type { WallStoryAction } from '@app-alba/structural-core';
import type { EngineCaseSummary } from './contracts.js';

/** How the values of one result in several cases make one, the values in the order the cases are given. */
export type CaseValueRule = (values: readonly number[]) => number;

/** The values added with their signs, each case with its factor. */
export const linearSum = (factors: readonly number[]): CaseValueRule => (values) =>
  values.reduce((sum, value, index) => sum + factors[index]! * value, 0);

/** The largest in magnitude, each case with its factor, with its sign: what an envelope takes. */
export const largestMagnitude = (factors: readonly number[]): CaseValueRule => (values) =>
  values.map((value, index) => factors[index]! * value).reduce((largest, value) => Math.abs(value) > Math.abs(largest) ? value : largest, 0);

/** E.030:2026 43: the square root of the sum of the squares, each case with its factor; without sign. */
export const squareRootSum = (factors: readonly number[]): CaseValueRule => (values) =>
  Math.sqrt(values.reduce((sum, value, index) => sum + (factors[index]! * value) ** 2, 0));

/** E.030:2026 33.3: the absolute values added, each case with its factor. */
export const absoluteSum = (factors: readonly number[]): CaseValueRule => (values) =>
  values.reduce((sum, value, index) => sum + Math.abs(factors[index]! * value), 0);

/** What a combined case says of itself; its results come from the cases it is made of. */
type CaseIdentity = Omit<EngineCaseSummary, 'levels' | 'wallActions' | 'drifts' | 'elementForces' | 'stories' | 'details' | 'converged' | 'equilibriumError'>;

/** Rows that stand for the same thing in every case, each value the rule over theirs; one missing from a case is left out. */
function combinedRows<T extends object>(groups: readonly (readonly T[])[], keyOf: (row: T) => string, numeric: readonly (keyof T)[], rule: CaseValueRule): T[] {
  const byKey = groups.map((rows) => new Map(rows.map((row) => [keyOf(row), row])));
  return (groups[0] ?? []).flatMap((row) => {
    const same = byKey.map((rows) => rows.get(keyOf(row)));
    if (same.some((other) => !other)) return [];
    return [{ ...row, ...Object.fromEntries(numeric.map((field) => [field, rule(same.map((other) => other![field] as unknown as number))])) }];
  });
}

const motion = (motions: readonly { ux: number; uy: number; driftX: number; driftY: number }[], rule: CaseValueRule) =>
  ({ ux: rule(motions.map((item) => item.ux)), uy: rule(motions.map((item) => item.uy)), driftX: rule(motions.map((item) => item.driftX)), driftY: rule(motions.map((item) => item.driftY)) });

/** A wall's actions with their signs where it has them, its magnitudes otherwise. */
const withSigns = (row: WallStoryAction): WallStoryAction =>
  ({ ...row, shear: row.signedShear ?? row.shear, moment: row.signedMoment ?? row.moment, axial: row.signedAxial ?? row.axial });

/**
 * A case made of others, each of its results the rule over the same result of theirs: levels, wall actions, wall drifts,
 * element end forces and storey displacements. Signed, the wall actions are combined with their signs and keep them;
 * otherwise they are magnitudes, without sign.
 */
export function combinedCase(parts: readonly EngineCaseSummary[], rule: CaseValueRule, own: CaseIdentity, signed = false): EngineCaseSummary {
  const wallKey = (row: { wallId: string; levelId: string }) => `${row.wallId}|${row.levelId}`;
  const walls = signed
    ? combinedRows(parts.map((item) => item.wallActions.map(withSigns)), wallKey, ['shear', 'moment', 'axial'], rule).map((row) => ({ ...row,
      shear: Math.abs(row.shear), moment: Math.abs(row.moment), axial: Math.abs(row.axial), signedShear: row.shear, signedMoment: row.moment, signedAxial: row.axial }))
    : combinedRows(parts.map((item) => item.wallActions), wallKey, ['shear', 'moment', 'axial'], rule)
      .map(({ signedShear: _shear, signedMoment: _moment, signedAxial: _axial, ...magnitudes }) => magnitudes);
  const forces = parts.every((item) => item.elementForces?.length) ? parts[0]!.elementForces!.flatMap((row) => {
    const same = parts.map((item) => item.elementForces!.find((other) => other.elementId === row.elementId));
    return same.every(Boolean) ? [{ elementId: row.elementId, forces: row.forces.map((_, slot) => rule(same.map((other) => other!.forces[slot] ?? 0))) }] : [];
  }) : undefined;
  const stories = parts.every((item) => item.stories?.length === parts[0]!.stories?.length && item.stories?.length) ? parts[0]!.stories!.map((story, index) => {
    const same = parts.map((item) => item.stories![index]!);
    const ends = same.every((item) => item.ends) ? { ends: {
      x: [rule(same.map((item) => item.ends!.x[0])), rule(same.map((item) => item.ends!.x[1]))] as const,
      y: [rule(same.map((item) => item.ends!.y[0])), rule(same.map((item) => item.ends!.y[1]))] as const } } : {};
    return { ...story, master: motion(same.map((item) => item.master), rule), maximum: motion(same.map((item) => item.maximum), rule), ...ends };
  }) : undefined;
  return {
    ...own,
    converged: parts.every((item) => item.converged),
    equilibriumError: Math.max(...parts.map((item) => Math.abs(item.equilibriumError))),
    levels: combinedRows(parts.map((item) => item.levels), (row) => row.levelId, ['ux', 'uy', 'rz'], rule),
    wallActions: walls,
    drifts: combinedRows(parts.map((item) => item.drifts), wallKey, ['driftX', 'driftY'], rule),
    ...(forces ? { elementForces: forces } : {}),
    ...(stories ? { stories } : {}),
  };
}

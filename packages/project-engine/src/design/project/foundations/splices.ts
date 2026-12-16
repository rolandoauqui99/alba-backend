import { E060TensionSplices2009, type RuleResult } from '@app-alba/peru-rne';
import { MODEL_UNITS, modelValueFrom } from '../../../shared/units.js';

/** The rules work in the project's own units: nothing is converted. */
const e060 = new E060TensionSplices2009(MODEL_UNITS.units);
/** E.060 12.2.4: a horizontal bar with more than this of fresh concrete cast below it is a top bar. */
const TOP_CAST = modelValueFrom(300, 'length', 'mm');

/**
 * The lap splices of the foundation's bars, all of them in tension under the earthquake that turns either way: of Class
 * B (E.060 12.15.2), since none of them is twice what it needs over its splice, with the cb of 12.2.3 the cover to the
 * bar's centre or half the spacing to the next bar, the lesser. Model units.
 */
const lap = (bar: { yieldStrength: number; diameter: number }, concreteStrength: number, confinement: number, topCast: boolean) =>
  e060.lap({ yieldStrength: bar.yieldStrength, diameter: bar.diameter, confinement, topCast }, concreteStrength, 'B');

/** The bars of a sobrecimiento on each face: as many below as above, the odd one below. */
export const plinthFaces = (count: number) => ({ bottom: Math.ceil(count / 2), top: Math.floor(count / 2) });

/** Where the bars of a face lie across a section, from its middle: spread evenly inside the stirrups, one in the middle. */
export function acrossFace(width: number, cover: number, stirrup: number, diameter: number, count: number): number[] {
  const inside = width / 2 - cover - stirrup - diameter / 2;
  return count > 1 ? Array.from({ length: count }, (_, n) => -inside + 2 * inside * n / (count - 1)) : [0];
}

/**
 * The laps of a beam's bars, a foundation beam's or a reinforced sobrecimiento's: those of each face, the top ones
 * longer where the section casts more than 300 mm of concrete under them (12.2.4).
 */
export function faceLaps(section: { width: number; depth: number; cover: number; stirrup: number }, bar: { yieldStrength: number; diameter: number }, concreteStrength: number, faces: { bottom: number; top: number }): { bottom: number; top: number } {
  const toCentre = section.cover + section.stirrup + bar.diameter / 2;
  const confinement = (count: number) => { const at = acrossFace(section.width, section.cover, section.stirrup, bar.diameter, count); return Math.min(toCentre, at.length > 1 ? (at[1]! - at[0]!) / 2 : toCentre); };
  return { bottom: lap(bar, concreteStrength, confinement(faces.bottom), false), top: lap(bar, concreteStrength, confinement(Math.max(1, faces.top)), section.depth - toCentre > TOP_CAST) };
}

/** The lap of a reinforced footing's bars along the wall, laid over those across it: never top bars. */
export function footingLap(bar: { yieldStrength: number; diameter: number }, concreteStrength: number, cover: number, spacing: number): number {
  return lap(bar, concreteStrength, Math.min(cover + 1.5 * bar.diameter, spacing / 2), false);
}

/** E.060 12.14.2.1: of the bars given, those too large to be lap spliced, as failing checks. */
export const spliceChecks = (diameters: readonly number[]): RuleResult[] =>
  [...new Set(diameters)].map((diameter) => e060.check(diameter)).filter((check) => check.status === 'fail');

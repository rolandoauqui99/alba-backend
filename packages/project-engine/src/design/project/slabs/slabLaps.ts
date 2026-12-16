import { E060TensionSplices2009 } from '@app-alba/peru-rne';
import { MODEL_UNITS, modelValueFrom } from '../../../shared/units.js';

/** The rules work in the project's own units: nothing is converted. */
const e060 = new E060TensionSplices2009(MODEL_UNITS.units);
/** E.060 12.2.4: a horizontal bar with more than this of fresh concrete cast below it is a top bar. */
const TOP_CAST = modelValueFrom(300, 'length', 'mm');

/**
 * The lap of a slab's bar where it is longer than a commercial bar, by E.060 12.15: of Class B, since a slab's steel,
 * for flexure or for shrinkage and temperature (which must develop fy at its splices, 9.7.6), is less than twice what
 * it needs (Tabla 12.3); ld of 12.2 with cb the cover to its centre or half the spacing to the next bar, the lesser, and
 * ψt where more than 300 mm of concrete is cast below it. Model units.
 */
export function slabLap(bar: { diameter: number; yieldStrength: number }, concreteStrength: number, cover: number, spacing: number, concreteBelow: number): number {
  return e060.lap({ yieldStrength: bar.yieldStrength, diameter: bar.diameter, confinement: Math.min(cover + bar.diameter / 2, spacing / 2), topCast: concreteBelow > TOP_CAST }, concreteStrength, 'B');
}

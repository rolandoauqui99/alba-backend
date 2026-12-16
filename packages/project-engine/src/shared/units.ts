import { ConsistentUnitSystems, units, type ConsistentDimension, type UnitFor, type UnitSymbol } from '@app-alba/engineering-units';

/**
 * Units in which every value crossing the desktop contracts is stored: the internal kN–m
 * system of structural-core. Fields in other units declare them explicitly (e.g. MPa).
 */
export const MODEL_UNITS = ConsistentUnitSystems.kN_m;

/** A model value expressed in a named unit of the registry, e.g. a stress in MPa. */
export function modelValueIn(value: number, dimension: ConsistentDimension, unit: UnitSymbol): number {
  return units.fromSI(MODEL_UNITS.toSI(value, dimension), unit as UnitFor<'stress'>).value;
}

/** A value in a named registry unit expressed in the model units. */
export function modelValueFrom(value: number, dimension: ConsistentDimension, unit: UnitSymbol): number {
  return MODEL_UNITS.fromSI(units.toSI(units.quantity(value, unit)), dimension);
}

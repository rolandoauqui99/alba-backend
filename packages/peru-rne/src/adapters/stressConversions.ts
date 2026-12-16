import { units } from "@app-alba/engineering-units";
import { assertPositive } from "../numeric/validation.js";
export function stressMpa(forceKN: number, areaM2: number): number {
  assertPositive(areaM2, "areaM2");
  const stressPa =
    units.convert(forceKN, "kN", "N") / units.convert(areaM2, "m2", "m2");
  return units.convert(stressPa, "Pa", "MPa");
}

export function forceKN(stressMPa: number, areaM2: number): number {
  const forceN =
    units.convert(stressMPa, "MPa", "Pa") * units.convert(areaM2, "m2", "m2");
  return units.convert(forceN, "N", "kN");
}

export function steelAreaMm2(forceKNValue: number, stressMPa: number): number {
  assertPositive(stressMPa, "stressMPa");
  const forceN = units.convert(forceKNValue, "kN", "N");
  const stressNmm2 = units.convert(stressMPa, "MPa", "N/mm2");
  return forceN / stressNmm2;
}

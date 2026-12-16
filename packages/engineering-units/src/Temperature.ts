export type TemperatureUnit = 'C' | 'F' | 'K';

export const TEMPERATURE_LABELS: Readonly<Record<TemperatureUnit, string>> = { C: '°C', F: '°F', K: 'K' };

/** Absolute temperatures are affine, so they convert through kelvin, never by a factor. */
const toKelvin: Readonly<Record<TemperatureUnit, (value: number) => number>> = {
  K: (value) => value,
  C: (value) => value + 273.15,
  F: (value) => (value + 459.67) * 5 / 9,
};

const fromKelvin: Readonly<Record<TemperatureUnit, (value: number) => number>> = {
  K: (value) => value,
  C: (value) => value - 273.15,
  F: (value) => value * 9 / 5 - 459.67,
};

/** Kelvin or rankine-size step of one degree; temperature differences scale without offset. */
const degreeSize: Readonly<Record<TemperatureUnit, number>> = { K: 1, C: 1, F: 5 / 9 };

export function convertTemperature(value: number, from: TemperatureUnit, to: TemperatureUnit): number {
  if (!Number.isFinite(value)) throw new TypeError('value must be finite.');
  const kelvin = toKelvin[from](value);
  if (kelvin < 0) throw new RangeError('Temperature below absolute zero.');
  return fromKelvin[to](kelvin);
}

/** A temperature change (gradient, ΔT): no offset. */
export function convertTemperatureDifference(value: number, from: TemperatureUnit, to: TemperatureUnit): number {
  if (!Number.isFinite(value)) throw new TypeError('value must be finite.');
  return value * degreeSize[from] / degreeSize[to];
}

import {
  ConsistentUnitSystem,
  TEMPERATURE_LABELS,
  convertTemperature,
  units,
  type ConsistentDimension,
  type TemperatureUnit,
  type UnitSymbol,
} from '@app-alba/engineering-units';
import { MODEL_UNITS } from '../../../shared/units.js';

export interface DisplayUnitPreferences {
  force: ConsistentUnitSystem['units']['force'];
  length: ConsistentUnitSystem['units']['length'];
  temperature: TemperatureUnit;
}

/**
 * Display adapter. Stored values are in MODEL_UNITS unless their unit is stated (`source`);
 * each value converts once, from that known unit to the selected system.
 */
export interface EngineeringUnitsValue {
  readonly preferences: DisplayUnitPreferences;
  readonly system: ConsistentUnitSystem;
  unit(dimension: ConsistentDimension): string;
  toDisplay(value: number, dimension: ConsistentDimension, source?: UnitSymbol): number;
  fromDisplay(value: number, dimension: ConsistentDimension, target?: UnitSymbol): number;
  temperatureUnit: string;
  /** Absolute temperature stored in °C. */
  temperatureToDisplay(valueCelsius: number): number;
}


export function createDisplayUnits(preferences: DisplayUnitPreferences): EngineeringUnitsValue {
  const system = new ConsistentUnitSystem(preferences);
  return {
    preferences,
    system,
    unit: (dimension) => system.label(dimension),
    toDisplay: (value, dimension, source) => source === undefined
      ? MODEL_UNITS.convertTo(value, dimension, system)
      : system.fromSI(units.toSI(units.quantity(value, source)), dimension),
    fromDisplay: (value, dimension, target) => target === undefined
      ? system.convertTo(value, dimension, MODEL_UNITS)
      : units.fromSI(system.toSI(value, dimension), target).value,
    temperatureUnit: TEMPERATURE_LABELS[preferences.temperature],
    temperatureToDisplay: (valueCelsius) => convertTemperature(valueCelsius, 'C', preferences.temperature),
  };
}

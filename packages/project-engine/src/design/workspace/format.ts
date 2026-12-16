import { units, type ConsistentDimension, type NumberCategory, type NumberFormatter, type UnitSymbol } from '@app-alba/engineering-units';
import type { EngineeringUnitsValue } from '../features/units/displayUnits.js';

export interface Formatter {
  toDisplay(value: number, dimension: ConsistentDimension): number;
  fromDisplay(value: number, dimension: ConsistentDimension): number;
  /** Stored value (model units, or `source`) shown in the selected system, without its label. */
  quantity(value: number | null | undefined, dimension: ConsistentDimension, source?: UnitSymbol): string;
  /** A section property: a value too small for its decimals keeps its order of magnitude. */
  significant(value: number | null | undefined, dimension: ConsistentDimension): string;
  /** The same property for paper: a value too small for its decimals is written with all the digits it needs, never as a power of ten. */
  digits(value: number | null | undefined, dimension: ConsistentDimension): string;
  /** A value that carries its own unit, as normative rule results do (e.g. MPa). */
  measure(value: { value: number; unit: string } | null | undefined, dimension: ConsistentDimension): string;
  /** A stored value in the only notation a numeric field accepts. */
  editable(value: number, dimension: ConsistentDimension): string;
  number(value: number | null | undefined): string;
  drift(value: number | null | undefined): string;
  /** The decimals the project writes a quantity of this dimension with. */
  decimals(dimension: ConsistentDimension): number;
  percent(value: number | null | undefined): string;
  unit(dimension: ConsistentDimension): string;
}

const DIMENSION_CATEGORY: Readonly<Partial<Record<ConsistentDimension, NumberCategory>>> = {
  force: 'force', lineLoad: 'force', moment: 'moment', plateMoment: 'moment', length: 'length',
  area: 'area', stress: 'stress', areaLoad: 'stress', inertia: 'section',
};

function unitSymbol(unit: string): UnitSymbol | undefined {
  try {
    units.dimension(unit as UnitSymbol);
    return unit as UnitSymbol;
  } catch {
    return undefined;
  }
}


/** A value under one with the digits it needs, `figures` from its first one on, however many decimals that is. */
function smallNumber(value: number, figures: number, { decimalSeparator, trailingZeros }: NumberFormatter['settings']): string {
  const fraction = Math.abs(value).toFixed(Math.min(100, figures - 1 - Math.floor(Math.log10(Math.abs(value))))).slice(2);
  return `${value < 0 ? '-' : ''}0${decimalSeparator}${trailingZeros ? fraction : fraction.replace(/0+$/, '')}`;
}

/** The same numbers on screen and on paper: the units shown and the decimals of the project. */
export function createFormatter(display: EngineeringUnitsValue, numbers: NumberFormatter): Formatter {
  const number: Formatter['number'] = (value) => numbers.format(value);
  const quantity: Formatter['quantity'] = (value, dimension, source) => value === null || value === undefined
    ? numbers.format(value)
    : numbers.format(display.toDisplay(value, dimension, source), { category: DIMENSION_CATEGORY[dimension] });
  return {
    toDisplay: (value, dimension) => display.toDisplay(value, dimension),
    fromDisplay: (value, dimension) => display.fromDisplay(value, dimension),
    number,
    quantity,
    decimals: (dimension) => numbers.decimals(DIMENSION_CATEGORY[dimension]),
    significant: (value, dimension) => value === null || value === undefined
      ? numbers.format(value)
      : numbers.format(display.toDisplay(value, dimension), { category: 'section', keepMagnitude: true }),
    digits: (value, dimension) => {
      const shown = value === null || value === undefined ? undefined : display.toDisplay(value, dimension), decimals = numbers.decimals('section');
      if (!shown || !Number.isFinite(shown) || !decimals || Math.abs(shown) >= 10 ** -decimals) return numbers.format(shown, { category: 'section' });
      return smallNumber(shown, decimals, numbers.settings);
    },
    measure: (value, dimension) => {
      if (!value) return numbers.format(undefined);
      const source = unitSymbol(value.unit);
      // A unit the registry does not know (ratio, count) is not a physical quantity to convert.
      return source ? quantity(value.value, dimension, source) : number(value.value);
    },
    editable: (value, dimension) => numbers.editable(display.toDisplay(value, dimension), DIMENSION_CATEGORY[dimension]),
    drift: (value) => numbers.format(value, { category: 'drift' }),
    percent: (value) => numbers.percent(value),
    unit: (dimension) => display.unit(dimension),
  };
}

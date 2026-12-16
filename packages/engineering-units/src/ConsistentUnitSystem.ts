import { units } from './UnitConverter.js';
import type { UnitFor } from './types.js';

/** The two fundamental units of a consistent structural system, as in ETABS/SAP2000. */
export interface ForceLengthUnits {
  readonly force: UnitFor<'force'>;
  readonly length: UnitFor<'length'>;
}

/**
 * Exponents of force, length, time (second) and angle (radian). Time and angle never vary
 * with the selected system: mass is F·s²/L and rotational stiffness F·L/rad by convention.
 */
export interface DimensionExponents {
  readonly force: number;
  readonly length: number;
  readonly time?: number;
  readonly angle?: number;
}

export const CONSISTENT_DIMENSIONS = {
  force: { force: 1, length: 0 },
  length: { force: 0, length: 1 },
  area: { force: 0, length: 2 },
  volume: { force: 0, length: 3 },
  /** Second moment of area. */
  inertia: { force: 0, length: 4 },
  moment: { force: 1, length: 1 },
  /** Moment per unit width; dimensionally a force, labelled F·L/L. */
  plateMoment: { force: 1, length: 0 },
  stress: { force: 1, length: -2 },
  areaLoad: { force: 1, length: -2 },
  lineLoad: { force: 1, length: -1 },
  /** Weight per unit volume (specific weight), not mass density. */
  volumetricWeight: { force: 1, length: -3 },
  translationalStiffness: { force: 1, length: -1 },
  rotationalStiffness: { force: 1, length: 1, angle: -1 },
  /** Mass in F·s²/L, the unit consistent with F = m·a. */
  mass: { force: 1, length: -1, time: 2 },
  /** Mass per unit volume, F·s²/L⁴. */
  massDensity: { force: 1, length: -4, time: 2 },
  acceleration: { force: 0, length: 1, time: -2 },
  time: { force: 0, length: 0, time: 1 },
  angle: { force: 0, length: 0, angle: 1 },
} as const satisfies Readonly<Record<string, DimensionExponents>>;

export type ConsistentDimension = keyof typeof CONSISTENT_DIMENSIONS;

const SUPERSCRIPTS: Readonly<Record<string, string>> = { '-': '⁻', 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹' };

/**
 * A strictly consistent unit system: every derived unit is F^a·L^b of the selected force and
 * length. Factors come from the shared unit registry; nothing here duplicates them.
 */
export class ConsistentUnitSystem {
  public readonly units: ForceLengthUnits;
  /** SI value (N, m) of one selected force and length unit. */
  private readonly forceToSI: number;
  private readonly lengthToSI: number;

  public constructor(selection: ForceLengthUnits) {
    this.forceToSI = units.convert(1, selection.force, 'N');
    this.lengthToSI = units.convert(1, selection.length, 'm');
    this.units = Object.freeze({ force: selection.force, length: selection.length });
  }

  /** SI value of one unit of F^force·L^length (time in seconds, angles in radians). */
  public scale(exponents: DimensionExponents): number {
    return this.forceToSI ** exponents.force * this.lengthToSI ** exponents.length;
  }

  public factor(dimension: ConsistentDimension): number {
    return this.scale(CONSISTENT_DIMENSIONS[dimension]);
  }

  public toSI(value: number, dimension: ConsistentDimension): number {
    return value * this.factor(dimension);
  }

  public fromSI(value: number, dimension: ConsistentDimension): number {
    return value / this.factor(dimension);
  }

  /** One multiplication from this system to another; values never pass through display units. */
  public convertTo(value: number, dimension: ConsistentDimension | DimensionExponents, target: ConsistentUnitSystem): number {
    const exponents = typeof dimension === 'string' ? CONSISTENT_DIMENSIONS[dimension] : dimension;
    return value * this.scale(exponents) / target.scale(exponents);
  }

  /** Display label such as tf/m², tf·m or tf·s²/m. */
  public label(dimension: ConsistentDimension): string {
    if (dimension === 'plateMoment') return `${this.units.force}·${this.units.length}/${this.units.length}`;
    return this.compose(CONSISTENT_DIMENSIONS[dimension], '·', (power) => [...String(power)].map((digit) => SUPERSCRIPTS[digit]).join(''));
  }

  /** Plain-text label for files (tf-m, tf/m2), the format used by CSV and spreadsheet headers. */
  public asciiLabel(dimension: ConsistentDimension): string {
    if (dimension === 'plateMoment') return `${this.units.force}-${this.units.length}/${this.units.length}`;
    return this.compose(CONSISTENT_DIMENSIONS[dimension], '-', String);
  }

  public equals(other: ForceLengthUnits): boolean {
    return this.units.force === other.force && this.units.length === other.length;
  }

  private compose(exponents: DimensionExponents, joiner: string, power: (value: number) => string): string {
    const terms: [string, number][] = [[this.units.force, exponents.force], [this.units.length, exponents.length], ['s', exponents.time ?? 0], ['rad', exponents.angle ?? 0]];
    const write = (selected: [string, number][]) => selected.map(([symbol, exponent]) => exponent === 1 ? symbol : `${symbol}${power(exponent)}`).join(joiner);
    const numerator = terms.filter(([, exponent]) => exponent > 0);
    const denominator = terms.filter(([, exponent]) => exponent < 0).map(([symbol, exponent]): [string, number] => [symbol, -exponent]);
    if (!numerator.length && !denominator.length) return '';
    const top = numerator.length ? write(numerator) : '1';
    return denominator.length ? `${top}/${write(denominator)}` : top;
  }
}

/** Strictly consistent presets; display presets with mixed units remain in UnitSystems. */
export const ConsistentUnitSystems = Object.freeze({
  N_mm: new ConsistentUnitSystem({ force: 'N', length: 'mm' }),
  N_m: new ConsistentUnitSystem({ force: 'N', length: 'm' }),
  kN_mm: new ConsistentUnitSystem({ force: 'kN', length: 'mm' }),
  kN_m: new ConsistentUnitSystem({ force: 'kN', length: 'm' }),
  kgf_cm: new ConsistentUnitSystem({ force: 'kgf', length: 'cm' }),
  kgf_m: new ConsistentUnitSystem({ force: 'kgf', length: 'm' }),
  tf_cm: new ConsistentUnitSystem({ force: 'tf', length: 'cm' }),
  tf_m: new ConsistentUnitSystem({ force: 'tf', length: 'm' }),
  kip_in: new ConsistentUnitSystem({ force: 'kip', length: 'in' }),
  kip_ft: new ConsistentUnitSystem({ force: 'kip', length: 'ft' }),
  lbf_in: new ConsistentUnitSystem({ force: 'lbf', length: 'in' }),
});

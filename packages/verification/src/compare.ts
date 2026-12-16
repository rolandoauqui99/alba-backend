import type { KnownDifference, SourceLocation, VerificationCheck } from './types.js';

/** Of a printed value, the decimals it shows: a check cannot ask more of it than the document gives. */
export interface Printed { value: number; decimals: number }
export const printed = (value: number, decimals = 2): Printed => ({ value, decimals });

/**
 * The difference accepted between a printed value and the program's: one unit of its last digit, or 0.5 % of it,
 * whichever is larger. The document rounds every step it prints and carries the rounded values into the next ones.
 */
export function toleranceOf({ value, decimals }: Printed): number {
  return Math.max(10 ** -decimals, 0.005 * Math.abs(value));
}

/** A further difference accepted: of a rounding the document carries from an earlier value into this one. */
export interface Allowance { value: number; note: string }

export interface CheckSpec {
  id: string; group: string; quantity: string; unit: string; location: SourceLocation;
  published: Printed; computed: number; difference?: KnownDifference; allowance?: Allowance;
}

/** The comparison: the published value, or, where the program follows another rule, the value of that rule. */
export function check({ published, computed, difference, allowance, ...rest }: CheckSpec): VerificationCheck {
  const tolerance = toleranceOf(published) + (allowance?.value ?? 0), target = difference?.expected ?? published.value;
  const within = Math.abs(computed - target) <= tolerance;
  return { ...rest, published: published.value, computed, tolerance, ...(allowance ? { toleranceNote: allowance.note } : {}), ...(difference ? { difference } : {}),
    status: within ? (difference ? 'explained' : 'pass') : 'fail' };
}

/** A published document whose worked example the program is checked against. */
export interface VerificationSource {
  id: string;
  author: string;
  title: string;
  institution: string;
  year: number;
  /** The editions of the standards the document applies, as it states them. */
  standards: readonly string[];
}

/** Where in the document a value is printed. */
export interface SourceLocation { page: number; table?: string; section?: string }

/**
 * A value the program does not reproduce on purpose: what the document prints, what the program follows instead,
 * and the value that rule gives from the document's own numbers. The check passes when the program gives that value.
 */
export interface KnownDifference { reason: string; expected: number }

/** One published value against the program's. */
export interface VerificationCheck {
  id: string;
  group: string;
  quantity: string;
  unit: string;
  location: SourceLocation;
  published: number;
  computed: number;
  /** The largest difference accepted, in the unit of the value. */
  tolerance: number;
  /** Why the tolerance is larger than the printed rounding, where it is. */
  toleranceNote?: string;
  difference?: KnownDifference;
  status: 'pass' | 'explained' | 'fail';
}

export interface VerificationReport { source: VerificationSource; checks: readonly VerificationCheck[] }

/**
 * The value under which the share given of the values falls: 1 is the largest. A scale that ends there lets the few
 * largest values stand out of it without leaving the rest too small to read.
 */
export function quantile(values: readonly number[], share = 1): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil(share * sorted.length) - 1)] ?? 0;
}

/** Of the results drawn to a scale, the share of values the scale covers. */
export const READABLE_SHARE = 0.95;

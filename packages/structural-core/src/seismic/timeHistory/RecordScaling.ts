import { e030Edition, type E030EditionId, type RuleResult } from '@app-alba/peru-rne';
import type { GroundMotionPair } from './GroundMotion.js';
import { responseSpectrum, type ResponseSpectrumPoint } from './ResponseSpectrum.js';

/** E.030 47.4: the spectra are those of 5% damping. */
export const RECORD_SPECTRUM_DAMPING = 0.05;

export interface PairScaling {
  id: string;
  /** The same for both components (47.5). */
  factor: number;
  /** SRSS spectrum of the pair as recorded, before scaling. */
  srss: readonly ResponseSpectrumPoint[];
}

export interface RecordScalingResult {
  periods: readonly number[];
  /** E.030 design spectrum with R = 1, m/s². */
  target: readonly ResponseSpectrumPoint[];
  pairs: readonly PairScaling[];
  /** Mean of the scaled SRSS spectra. */
  mean: readonly ResponseSpectrumPoint[];
  /** 0.2 T to 1.5 T. */
  range: readonly [number, number];
  /** Least mean over target in the range: 1 or more as scaled. */
  minimumRatio: number;
  /** 47.1 number of sets, and 47.5 the mean spectrum. */
  checks: readonly RuleResult[];
}

/** Periods to sample: spread over the spectrum, and dense where 47.5 compares. */
export function scalingPeriods(fundamentalPeriod: number): number[] {
  const end = Math.max(4, 3 * fundamentalPeriod), spread = Array.from({ length: 80 }, (_, i) => 0.02 * (end / 0.02) ** (i / 79));
  const [low, high] = [0.2 * fundamentalPeriod, 1.5 * fundamentalPeriod], dense = Array.from({ length: 41 }, (_, i) => low + (high - low) * i / 40);
  return [...new Set([0, ...spread, ...dense].map((period) => +period.toFixed(6)))].sort((a, b) => a - b);
}

/**
 * E.030 47.4–47.5, amplitude scaling: each pair is first fitted to the target over 0.2 T–1.5 T (the geometric mean
 * of target over SRSS there), then all are raised by one common factor until their mean is nowhere below the
 * target in that range. Both components of a pair share its factor. Never scales down below the fit.
 */
export function scaleRecords(pairs: readonly GroundMotionPair[], fundamentalPeriod: number, target: (period: number) => number, edition: E030EditionId): RecordScalingResult {
  const e030 = e030Edition(edition);
  if (!pairs.length) throw new Error('Agrega al menos un par de registros.');
  if (!(fundamentalPeriod > 0)) throw new RangeError('El período fundamental debe ser positivo.');
  const periods = scalingPeriods(fundamentalPeriod), range = [0.2 * fundamentalPeriod, 1.5 * fundamentalPeriod] as const;
  const inRange = (period: number) => period >= range[0] - 1e-9 && period <= range[1] + 1e-9;
  const design = periods.map((period) => ({ period, acceleration: target(period) }));
  const fitted = pairs.map((pair) => {
    const x = responseSpectrum(pair.x, periods, RECORD_SPECTRUM_DAMPING), y = responseSpectrum(pair.y, periods, RECORD_SPECTRUM_DAMPING);
    const srss = e030.timeHistory.srssSpectrum(x.map((p) => ({ periodSeconds: p.period, acceleration: p.acceleration })), y.map((p) => ({ periodSeconds: p.period, acceleration: p.acceleration })))
      .map((point) => ({ period: point.periodSeconds, acceleration: point.acceleration }));
    const logs = srss.filter((point) => inRange(point.period)).map((point) => Math.log(target(point.period) / point.acceleration));
    if (logs.some((value) => !Number.isFinite(value))) throw new Error(`${pair.name}: su espectro es nulo en el rango de 0,2T a 1,5T.`);
    return { id: pair.id, srss, fit: Math.exp(logs.reduce((sum, value) => sum + value, 0) / logs.length) };
  });
  const meanOf = (factors: readonly number[]) => periods.map((period, i) => ({ period, acceleration: fitted.reduce((sum, pair, j) => sum + factors[j]! * pair.srss[i]!.acceleration, 0) / fitted.length }));
  const first = meanOf(fitted.map((pair) => pair.fit));
  const common = Math.max(1, ...first.filter((point) => inRange(point.period)).map((point) => target(point.period) / point.acceleration));
  const factors = fitted.map((pair) => common * pair.fit), mean = meanOf(factors);
  const minimumRatio = Math.min(...mean.filter((point) => inRange(point.period)).map((point) => point.acceleration / target(point.period)));
  const asNorm = (points: readonly { period: number; acceleration: number }[]) => points.map((point) => ({ periodSeconds: point.period, acceleration: point.acceleration }));
  return {
    periods, target: design, range, mean, minimumRatio,
    pairs: fitted.map((pair, i) => ({ id: pair.id, factor: factors[i]!, srss: pair.srss })),
    checks: [e030.timeHistory.checkRecordSets(pairs.length), e030.timeHistory.checkMeanSpectrum(asNorm(mean), asNorm(design), fundamentalPeriod)],
  };
}

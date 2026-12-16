export interface StaticSeismicParameters {
  gravity: number;
  periodBreak: number;
  periodSlope: number;
  periodIntercept: number;
  periodMaximumExponent: number;
  approximatePeriodCoefficients: Readonly<
    Record<
      "concreteOrSteelFrame" | "bracedFrame" | "masonryDualOrWalls",
      number
    >
  >;
}
/** E.030 numerical kernel. Dimensional gravity, time thresholds and period coefficients are explicit. */
export class StaticSeismic {
  constructor(private readonly parameters: StaticSeismicParameters) {
    for (const n of [
      parameters.gravity,
      parameters.periodBreak,
      parameters.periodSlope,
      parameters.periodIntercept,
      parameters.periodMaximumExponent,
      ...Object.values(parameters.approximatePeriodCoefficients),
    ])
      if (!Number.isFinite(n) || n <= 0)
        throw new RangeError("Explicit positive seismic parameters required");
  }
  baseShear(i: {
    zoneFactor: number;
    useFactor: number;
    soilFactor: number;
    amplificationFactor: number;
    reductionFactor: number;
    weight: number;
  }) {
    if (!(i.reductionFactor > 0))
      throw new RangeError("Reduction factor must be positive");
    const amplification = Math.max(
        i.amplificationFactor,
        0.11 * i.reductionFactor,
      ),
      coefficient =
        (i.zoneFactor * i.useFactor * i.soilFactor * amplification) /
        i.reductionFactor;
    return { coefficient, amplification, baseShear: coefficient * i.weight };
  }
  heightExponent(period: number) {
    if (!Number.isFinite(period) || period < 0)
      throw new RangeError("Period must be nonnegative and finite");
    return period <= this.parameters.periodBreak
      ? 1
      : Math.min(
          this.parameters.periodIntercept +
            this.parameters.periodSlope * period,
          this.parameters.periodMaximumExponent,
        );
  }
  heightFractions(
    levels: readonly { weight: number; height: number }[],
    period: number,
  ) {
    const k = this.heightExponent(period),
      terms = levels.map((l) => l.weight * l.height ** k),
      sum = terms.reduce((a, b) => a + b, 0);
    if (!(sum > 0)) throw new Error("Invalid distribution denominator");
    return terms.map((n) => n / sum);
  }
  distribute(
    baseShear: number,
    levels: readonly { weight: number; height: number }[],
    period: number,
  ) {
    return this.heightFractions(levels, period).map((n) => baseShear * n);
  }
  approximatePeriod(
    height: number,
    system: keyof StaticSeismicParameters["approximatePeriodCoefficients"],
  ) {
    return height / this.parameters.approximatePeriodCoefficients[system];
  }
  rayleighPeriod(
    levels: readonly {
      weight: number;
      lateralForce: number;
      displacement: number;
    }[],
    includeNonStructuralStiffness: boolean,
  ) {
    const a = levels.reduce((s, l) => s + l.weight * l.displacement ** 2, 0),
      b =
        this.parameters.gravity *
        levels.reduce((s, l) => s + l.lateralForce * l.displacement, 0);
    if (!(b > 0)) throw new Error("Rayleigh denominator must be positive");
    return (
      2 *
      Math.PI *
      Math.sqrt(a / b) *
      (includeNonStructuralStiffness ? 1 : 0.85)
    );
  }
}

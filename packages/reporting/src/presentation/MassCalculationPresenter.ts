export interface CalculationFactor {
  name: string;
  value: number;
  dimension: string;
}
/** Attach externally supplied labels without changing numeric values or calculating mass from weight. */
export class MassCalculationPresenter {
  constructor(private readonly labels: Readonly<Record<string, string>>) {}
  factors(factors: readonly CalculationFactor[]) {
    return factors.map((f) => {
      const unit = this.labels[f.dimension];
      if (unit === undefined)
        throw new Error("Missing presentation label for " + f.dimension);
      return { name: f.name, value: f.value, unit };
    });
  }
}

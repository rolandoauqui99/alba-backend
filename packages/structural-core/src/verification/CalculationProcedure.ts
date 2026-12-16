/** Calculation evidence uses the same consistent numeric system as its source, without units or UI dependencies. */
export type ProcedureDimension = 'force' | 'moment' | 'length' | 'area' | 'stress' | 'number';
export interface ProcedureValue { symbol: string; value: number; dimension: ProcedureDimension }
export interface CalculationStep {
  label: string;
  /** Display-only mathematical expression; placeholders refer to inputs, never executable code. */
  expression: string;
  inputs: readonly ProcedureValue[];
  result: ProcedureValue;
}
export interface CalculationProcedure { reference: string; steps: readonly CalculationStep[] }

/**
 * Values reach a limit through arithmetic on drawing coordinates, whose rounding grows with their
 * size: a 13 cm wall can measure 0.12999999999999 m. Far below any construction tolerance.
 */
const LIMIT_TOLERANCE = 1e-6;

/** Numerical comparisons are dimensionless; no construction allowance or unit conversion. */
export const meetsMinimum = (value:number,minimum:number,relativeTolerance=LIMIT_TOLERANCE):boolean=>{
  if(!Number.isFinite(relativeTolerance)||relativeTolerance<0||relativeTolerance>=1)throw new RangeError('Relative comparison tolerance must be finite and in [0, 1).');
  return value>=minimum-relativeTolerance*Math.abs(minimum);
};

/** Imported contours may carry tiny geometric residuals beyond double-arithmetic noise.
 * 1e-5 relative is 0.001% of the required dimension (1.3 micrometres at 130 mm).
 * This policy applies only to geometric minimum dimensions, never stresses or density ratios.
 */
export const GEOMETRY_LIMIT_RELATIVE_TOLERANCE=1e-5;
export const meetsGeometricMinimum=(value:number,minimum:number,relativeTolerance=GEOMETRY_LIMIT_RELATIVE_TOLERANCE):boolean=>meetsMinimum(value,minimum,relativeTolerance);
export const withinMaximum = (value: number, maximum: number): boolean => value <= maximum + LIMIT_TOLERANCE * Math.abs(maximum);

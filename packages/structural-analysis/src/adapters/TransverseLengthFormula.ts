import {units,type UnitFor} from '@app-alba/engineering-units';
import {compileTransverseLengthFormula,type TransverseLengthLimiter} from '@app-alba/analysis-core/analysis/TransverseLength';
/** Persist the expression scale so constants retain their physical meaning after display-unit changes. */
export interface TransverseLengthFormula {expression:string;lengthUnit:UnitFor<'length'>}
/** Model boundary: the source model uses metres; the numeric expression has no unit dependency. */
export function transverseLengthFormulaAdapter(config:TransverseLengthFormula):TransverseLengthLimiter {
 const evaluate=compileTransverseLengthFormula(config.expression);
 const scale=units.convert(1,'m',config.lengthUnit);
 return (t,lnr,context)=>evaluate(t*scale,lnr*scale,context?{longitudinalLength:context.longitudinalLength*scale,...(context.longitudinalThickness===undefined?{}:{longitudinalThickness:context.longitudinalThickness*scale})}:undefined)/scale;
}

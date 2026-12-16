import {compileScalarExpression} from '../math/ScalarExpression.js';
/** Numeric lengths in one consistent caller-selected scale. */
/** Full geometric length of the longitudinal reference wall receiving the flange. */
export interface TransverseLengthContext { longitudinalLength:number; longitudinalThickness?:number; /** The wall receiving the flange. */ longitudinalHandle?:string; /** The available length ends at another element, not at the end of the flange. */ reachesDelimiter?:boolean }
export type TransverseLengthLimiter=(transverseThickness:number,availableLength:number,context?:TransverseLengthContext)=>number;
export const DEFAULT_TRANSVERSE_LENGTH_EXPRESSION='min(Lnr/2, max(Lnr/4, 6*t))';
/** Compile once; geometry independently enforces the available-length ceiling. */
export function compileTransverseLengthFormula(expression:string):TransverseLengthLimiter {
 const compiled=compileScalarExpression(expression,{decimalComma:false,variables:['t','L','Lnr','tl']});
 const evaluate:TransverseLengthLimiter=(t,lnr,context)=>{
  if(compiled.variables.includes('l')&&!context)throw new Error('La fórmula requiere la longitud geométrica L.');
  if(compiled.variables.includes('tl') && context?.longitudinalThickness===undefined)throw new Error('La fórmula requiere el espesor longitudinal tl.');
  const result=compiled.evaluate({t,l:context?.longitudinalLength??0,lnr,tl:context?.longitudinalThickness??0});
  if(result<0)throw new Error('La longitud transversal no puede ser negativa.');
  return result;
 };
 if(compiled.variables.length===0)evaluate(0,0);
 return evaluate;
}

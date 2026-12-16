import type {CalculatorValues,ExpressionSyntax,evaluateExpression} from './calculate.js';
export interface CalculationEntry {id:number;expression:string;value:number;syntax?:ExpressionSyntax;assignment?:string;notation?:string}
export interface CalculatorSession {values:CalculatorValues;history:readonly CalculationEntry[];nextId:number}
export const emptyCalculatorSession=():CalculatorSession=>({values:{},history:[],nextId:1});
/** Records only explicit successful evaluations. Stored results retain full precision. */
export function recordCalculation(session:CalculatorSession,expression:string,evaluation:ReturnType<typeof evaluateExpression>,notation?:string):CalculatorSession {
 const {value,assignment,syntax}=evaluation;
 return {values:{...session.values,...(assignment?{[assignment]:value}:{}),ans:value},history:[...session.history,{id:session.nextId,expression,value,...(notation?{notation}:{}),...(syntax?{syntax}:{}),...(assignment?{assignment}:{})}],nextId:session.nextId+1};
}

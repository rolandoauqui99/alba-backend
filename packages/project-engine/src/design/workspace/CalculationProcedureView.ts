import type {CalculationProcedure,CalculationStep,ProcedureValue} from '@app-alba/structural-core/verification/CalculationProcedure';
import type {Formatter} from './format.js';

export function procedureNumber(value:ProcedureValue,format:Formatter):string {
 return value.dimension==='number'?format.number(value.value):format.quantity(value.value,value.dimension);
}
export function procedureUnit(value:ProcedureValue,format:Formatter):string {
 return value.dimension==='number'?'':format.unit(value.dimension);
}
/** Keep units with the label when a table's value column contains numbers only. */
export function procedureLabel(label:string,value:ProcedureValue,format:Formatter):string {
 const unit=procedureUnit(value,format);
 return unit?`${label} (${unit})`:label;
}
/** A step as it reads: the expression in symbols, then with the source operands formatted, and its result. Display only: nothing is evaluated. */
export function procedureStep(step:CalculationStep,format:Formatter):{symbolic:string;numeric:string;result:string} {
 const inputs=new Map(step.inputs.map(value=>[value.symbol,value]));
 const numeric=step.expression.replace(/\{([^}]+)\}/g,(token:string,symbol:string)=>{
  const value=inputs.get(symbol);return value?procedureNumber(value,format):token;
 });
 return {symbolic:`${step.result.symbol} = ${step.expression.replace(/\{([^}]+)\}/g,'$1')}`,numeric,result:`${procedureNumber(step.result,format)} ${procedureUnit(step.result,format)}`.trim()};
}

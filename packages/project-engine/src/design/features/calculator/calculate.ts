import {compileScalarExpression,EXPRESSION_CONSTANTS,EXPRESSION_FUNCTIONS,type ScalarValues,type ExpressionSyntax} from '@app-alba/analysis-core/math/ScalarExpression';
export {EXPRESSION_CONSTANTS as CALCULATOR_CONSTANTS,type ScalarValues as CalculatorValues,type ExpressionSyntax} from '@app-alba/analysis-core/math/ScalarExpression';
export function calculate(expression:string,values:ScalarValues={}):number {return compileScalarExpression(expression).evaluate(values);}
/** Assignment and Ans belong to the calculator session, not the expression engine. */
export function evaluateExpression(expression:string,values:ScalarValues={}):{value:number;syntax?:ExpressionSyntax;assignment?:string}{
 const equal=expression.indexOf('=');
 if(equal<0){const compiled=compileScalarExpression(expression);return {value:compiled.evaluate(values),syntax:compiled.syntax};}
 const id=expression.slice(0,equal).trim().toLowerCase();
 if(!/^[a-z][a-z0-9_]*$/.test(id)||expression.indexOf('=',equal+1)>=0)throw new Error('Usa nombre = expresión');
 if(Object.hasOwn(EXPRESSION_CONSTANTS,id)||id==='ans'||EXPRESSION_FUNCTIONS.includes(id))throw new Error(`Nombre reservado: ${id}`);
 const compiled=compileScalarExpression(expression.slice(equal+1));
 return {value:compiled.evaluate(values),syntax:compiled.syntax,assignment:id};
}

/** Pure scalar expressions. No JavaScript evaluation, units, UI or structural rules. */
export const EXPRESSION_CONSTANTS:Readonly<Record<string,number>>=Object.freeze({pi:Math.PI,'π':Math.PI,e:Math.E,epsilon:Number.EPSILON,eps:Number.EPSILON,'ε':Number.EPSILON,phi:(1+Math.sqrt(5))/2});
export type ScalarValues=Readonly<Record<string,number>>;
export type ExpressionSyntax=
 | {kind:'atom';text:string}
 | {kind:'group'|'root';operand:ExpressionSyntax}
 | {kind:'unary';operator:'+'|'-';operand:ExpressionSyntax}
 | {kind:'binary';operator:'+'|'-'|'*'|'/'|'^';left:ExpressionSyntax;right:ExpressionSyntax}
 | {kind:'call';name:string;args:readonly ExpressionSyntax[]};
const FUNCTIONS:Readonly<Record<string,{min:number;max:number;run:(...args:number[])=>number}>>={
 min:{min:1,max:64,run:Math.min},max:{min:1,max:64,run:Math.max},pow:{min:2,max:2,run:Math.pow},
 ...Object.fromEntries(Object.entries({sqrt:Math.sqrt,abs:Math.abs,ln:Math.log,log:Math.log10,log10:Math.log10,exp:Math.exp,sin:Math.sin,cos:Math.cos,tan:Math.tan,floor:Math.floor,ceil:Math.ceil,round:Math.round}).map(([name,run])=>[name,{min:1,max:1,run}]))};
export const EXPRESSION_FUNCTIONS=Object.freeze(Object.keys(FUNCTIONS));
interface Node {syntax:ExpressionSyntax;read(values:ScalarValues):number}
export interface CompiledScalarExpression {syntax:ExpressionSyntax;variables:readonly string[];evaluate(values?:ScalarValues):number}
/** Parse once; subsequent evaluations use only a bounded tree of numeric operations. */
export function compileScalarExpression(expression:string,options:{decimalComma?:boolean;variables?:readonly string[]}={}):CompiledScalarExpression {
 if(expression.length>512)throw new Error('Expresión demasiado larga');
 const source=expression.replaceAll('×','*').replaceAll('÷','/').replaceAll('−','-'),names=new Set<string>();let cursor=0;
 const fail=(message:string):never=>{throw new Error(`${message} (posición ${cursor+1})`);};
 const real=(value:number)=>{if(!Number.isFinite(value))return fail('El resultado no es un número real finito');return value;};
 const space=()=>{while(cursor<source.length&&/\s/.test(source[cursor]!))cursor++;};
 const take=(token:string)=>{space();if(source.startsWith(token,cursor)){cursor+=token.length;return true;}return false;};
 const binary=(operator:'+'|'-'|'*'|'/'|'^',left:Node,right:Node):Node=>({syntax:{kind:'binary',operator,left:left.syntax,right:right.syntax},read:values=>{
  const a=left.read(values),b=right.read(values);if(operator==='/'&&b===0)return fail('División entre cero');
  return real(operator==='+'?a+b:operator==='-'?a-b:operator==='*'?a*b:operator==='/'?a/b:a**b);
 }});
 const primary=():Node=>{
  space();if(take('(')){const node=sum();if(!take(')'))return fail('Falta cerrar paréntesis');return {...node,syntax:{kind:'group',operand:node.syntax}};}
  space();const number=(options.decimalComma===false?/^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/:/^(?:\d+(?:[.,]\d*)?|[.,]\d+)(?:[eE][+-]?\d+)?/).exec(source.slice(cursor));
  if(number){cursor+=number[0].length;const value=real(Number(number[0].replace(',','.')));return {syntax:{kind:'atom',text:number[0]},read:()=>value};}
  const name=/^(?:[a-z][a-z0-9_]*|π|ε|√)/i.exec(source.slice(cursor));
  if(name){
   const id=name[0]==='√'?'sqrt':name[0].toLowerCase();cursor+=name[0].length;
   if(take('(')){
    if(!Object.hasOwn(FUNCTIONS,id))return fail(`Función no disponible: ${name[0]}`);
    const args:Node[]=[];if(!take(')')){do{args.push(sum());}while(take(options.decimalComma===false?',':';'));if(!take(')'))return fail('Falta cerrar paréntesis');}
    const fn=FUNCTIONS[id]!;if(args.length<fn.min||args.length>fn.max)return fail(`Argumentos no válidos para ${id}`);
    return {syntax:id==='sqrt'?{kind:'root',operand:args[0]!.syntax}:{kind:'call',name:id,args:args.map(a=>a.syntax)},read:values=>{const numbers=args.map(a=>a.read(values));if(id==='sqrt'&&numbers[0]!<0)return fail('Raíz de un número negativo');return real(fn.run(...numbers));}};
   }
   if(Object.hasOwn(EXPRESSION_CONSTANTS,id))return {syntax:{kind:'atom',text:name[0]},read:()=>EXPRESSION_CONSTANTS[id]!};
   if(options.variables&&!options.variables.some(variable=>variable.toLowerCase()===id))return fail(`Valor no definido: ${name[0]}`);
   names.add(id);return {syntax:{kind:'atom',text:name[0]},read:values=>{if(!Object.hasOwn(values,id))return fail(`Valor no definido: ${name[0]}`);return real(values[id]!);}};
  }
  if(cursor===source.length)return fail('Falta un número o una expresión');
  if(source[cursor]===')')return fail('Paréntesis de cierre inesperado');
  if(/[*/^]/.test(source[cursor]!))return fail(`Falta un operando antes de ${source[cursor]}`);
  return fail(`Símbolo no válido: ${source[cursor]}`);
 };
 const power=():Node=>{const node=primary();return take('^')?binary('^',node,unary()):node;};
 const unary=():Node=>{const operator=take('+')?'+':take('-')?'-':undefined;if(!operator)return power();const node=unary();return {syntax:{kind:'unary',operator,operand:node.syntax},read:values=>operator==='-'?-node.read(values):node.read(values)};};
 const product=():Node=>{let node=unary();for(;;){if(take('*'))node=binary('*',node,unary());else if(take('/'))node=binary('/',node,unary());else return node;}};
 const sum=():Node=>{let node=product();for(;;){if(take('+'))node=binary('+',node,product());else if(take('-'))node=binary('-',node,product());else return node;}};
 const node=sum();space();if(cursor!==source.length){if(source[cursor]===')')return fail('Paréntesis de cierre sin apertura');return fail(`Falta un operador o hay un símbolo no válido: ${source[cursor]}`);}
 return {syntax:node.syntax,variables:[...names],evaluate:(values={})=>real(node.read(values))};
}

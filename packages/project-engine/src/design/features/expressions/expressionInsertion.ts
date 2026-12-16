/** Text editing only; parsing and numerical evaluation stay in the existing engine. */
export function insertExpressionToken(expression:string,start:number,end:number,token:string,arity?:1|2){
 const from=Math.max(0,Math.min(start,expression.length)),to=Math.max(from,Math.min(end,expression.length));
 const selected=expression.slice(from,to);
 let text=token,selectionStart=from+token.length,selectionEnd=selectionStart;
 if(arity){
  const first=selected||'0';text=`${token}(${first}${arity===2?', 0':''})`;
  const offset=token.length+1+(selected&&arity===2?first.length+2:0);
  selectionStart=from+offset;selectionEnd=selectionStart+(selected&&arity===2?1:first.length);
 }
 return {expression:expression.slice(0,from)+text+expression.slice(to),selectionStart,selectionEnd};
}

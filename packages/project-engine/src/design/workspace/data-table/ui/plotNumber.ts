import {NumberFormatter} from '@app-alba/engineering-units';
/** Preserve the column's format, except when it would hide a nonzero magnitude. */
export function plotNumber(value:number,format:((value:number)=>string)|undefined,numbers:NumberFormatter):string {
 const text=format?.(value)??numbers.format(value);
 if(value===0||numbers.parse(text)!==0)return text;
 const scientific=numbers.decimals()>0?numbers:new NumberFormatter({...numbers.settings,decimals:3});
 return scientific.format(value,{keepMagnitude:true});
}

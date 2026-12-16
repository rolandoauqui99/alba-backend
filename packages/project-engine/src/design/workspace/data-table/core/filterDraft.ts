import {filterError,type TableFilter,type FilterOperator} from './filterEngine.js';
import type {FilterDescriptor} from './filterFields.js';
export interface DraftRule {column:string;operator:FilterOperator;value:string;upper:string;values:readonly (string|number|boolean)[]}
export function filterDraft(fields:readonly FilterDescriptor[],filter:TableFilter):DraftRule[] {
  return filter.rules.map(rule=>{
    const field=fields.find(field=>field.key===rule.column);
    const display=(value:string|number|undefined)=>value===undefined?'':typeof value==='number'?String(field?.input?.fromValue(value)??value):value;
    return {column:rule.column,operator:rule.operator,value:display(rule.value),upper:display(rule.upper),values:rule.values??[]};
  });
}
/** Parse inputs only at Apply; the persisted conditions always contain original numerical values. */
export function appliedFilter(fields:readonly FilterDescriptor[],mode:TableFilter['mode'],draft:readonly DraftRule[]):TableFilter {
  const rules=draft.map(rule=>{
    const field=fields.find(field=>field.key===rule.column);
    if(!field)throw new Error(`Columna no disponible: ${rule.column}.`);
    const base={column:rule.column,operator:rule.operator};
    if(rule.operator==='empty'||rule.operator==='present')return base;
    if(rule.operator==='in')return {...base,values:rule.values};
    if(field.type!=='number')return {...base,value:rule.value};
    const number=(text:string)=>{
      const value=text.trim()===''?NaN:Number(text);
      if(!Number.isFinite(value))throw new Error(`Introduce un número para ${field.label}.`);
      return field.input?.toValue(value)??value;
    };
    return {...base,value:number(rule.value),...(rule.operator==='between'?{upper:number(rule.upper)}:{})};
  });
  const result={mode,rules};const error=filterError(fields,result);if(error)throw new Error(error);return result;
}

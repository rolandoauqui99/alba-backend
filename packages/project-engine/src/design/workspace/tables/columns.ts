import type {ConsistentDimension, UnitSymbol} from '@app-alba/engineering-units';
type ReactNode = unknown;
import {modelValueFrom} from '../../../shared/units.js';
import {compareWallTags} from '@app-alba/analysis-core/utils/compareWallTags';
import {RULE_LABELS,RuleStatus} from '../RuleStatus.js';
import type {Formatter} from '../format.js';
import type {ColumnVisibility} from '../data-table/core/column.js';
import type {FilterValue} from '../data-table/core/filterEngine.js';
import type {ViewColumn} from '../data-table/ui/prepareTable.js';

export function textColumn<T>(key: string, label: string, read: (row:T)=>FilterValue, category = false): ViewColumn<T> {
  return {key,label,title:label,value:row=>String(read(row)??''),sortValue:read,filter:{label,type:category?'category':'text'}};
}
export function wallColumn<T>(key: string, read: (row:T)=>string): ViewColumn<T> {
  return {...textColumn(key,'Muro',read),compare:compareWallTags,visibility:'required'};
}
/** Additional filterable fields need not consume space in the visible table. */
export function directionColumn<T>(read:(row:T)=>FilterValue): ViewColumn<T> {
  return {...textColumn('direction','Dirección',row=>{const direction=read(row);return typeof direction==='string'?direction.toUpperCase():direction;},true),visibility:'metadata'};
}
export function numericColumn<T>(key: string, label: string, read: (row:T)=>number|null|undefined, format: Formatter, dimension?: ConsistentDimension,
  options: {heading?: ReactNode; significant?:boolean; percent?:boolean; drift?:boolean; group?:string; family?:string; visibility?:ColumnVisibility} = {}): ViewColumn<T> {
  const suffix=dimension?` (${format.unit(dimension)})`:'';
  const filterLabel=suffix&&label.endsWith(suffix)?label.slice(0,-suffix.length):label;
  const show=(value:number|null|undefined)=>options.percent?format.percent(value):options.drift?format.drift(value):dimension?(options.significant?format.significant(value,dimension):format.quantity(value,dimension)):format.number(value);
  return {plotFormat:show,key,label:options.heading??label,title:options.family??filterLabel,numeric:true,sortValue:read,
    value:row=>show(read(row)),
    filter:{label:options.group?`${filterLabel} (${options.group})`:filterLabel,type:'number',
      ...(dimension?{input:{toValue:(n:number)=>format.fromDisplay(n,dimension),fromValue:(n:number)=>format.toDisplay(n,dimension)}}:
        options.percent?{input:{toValue:(n:number)=>n/100,fromValue:(n:number)=>n*100}}:{})},
    ...(options.group?{group:options.group}:{}),...(options.family?{family:options.family}:{}),...(options.visibility?{visibility:options.visibility}:{})};
}
export function statusColumn<T>(read:(row:T)=>string):ViewColumn<T> {
  const column=textColumn('status','Estado',read,true);
  return {...column,filter:{...column.filter,choiceLabel:value=>RULE_LABELS[String(value)]??String(value)},value:row=>RuleStatus({status:read(row)})};
}
/** Normative measurements declare their source unit; adapt them to the model convention once. */
export function measurement(value:{value:number;unit:string}|null|undefined,dimension:ConsistentDimension):number|undefined {
  return value ? modelValueFrom(value.value,dimension,value.unit as UnitSymbol) : undefined;
}

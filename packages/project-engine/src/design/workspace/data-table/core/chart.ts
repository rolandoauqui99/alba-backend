import type {FilterValue} from './filterEngine.js';

/** Plot data and choices are independent of React, units and structural result types. */
export interface ChartColumn {key:string;label:string;numeric:boolean;toDisplay?(value:number):number;format?(value:number):string}
export interface ChartDataset {columns:readonly ChartColumn[];rows:readonly {id:string;values:Readonly<Record<string,FilterValue>>}[]}
export interface AxisRange {min:number;max:number}
export interface ChartConfig {xRange?:AxisRange|undefined;yRange?:AxisRange|undefined;position:string;values:readonly string[];type:'line'|'scatter'|'bar';valuesOnX:boolean}
export interface PlotPoint {position:number|string;value:number|null;rowId:string}
export interface PlotSeries {key:string;name:string;column:ChartColumn;points:readonly PlotPoint[]}
export interface PlotData {position:ChartColumn;series:readonly PlotSeries[];rows:readonly Record<string,number|string|null>[];positions:readonly (number|string)[]}
const finite=(value:unknown):value is number=>typeof value==='number'&&Number.isFinite(value);
export function defaultChartConfig(columns:readonly ChartColumn[]):ChartConfig {
 const position=columns.find(c=>!c.numeric)??columns[0],value=columns.find(c=>c.numeric&&c.key!==position?.key);
 return {position:position?.key??'',values:value?[value.key]:[],type:'line',valuesOnX:false};
}
/** No aggregation or interpolation: each row retains its original value and identity. */
export function buildPlot(dataset:ChartDataset,config:ChartConfig):PlotData {
 validateRange(config.xRange);validateRange(config.yRange);
 const position=dataset.columns.find(c=>c.key===config.position),values=config.values.map(key=>dataset.columns.find(c=>c.key===key));
 if(!position||!values.length||values.some(c=>!c?.numeric||c.key===position.key)||new Set(config.values).size!==values.length)throw new Error('Selecciona un eje y al menos una serie numérica diferente.');
 const series=(values as ChartColumn[]).map((column,index)=>({key:`s${index}`,name:column.label,column,points:[] as PlotPoint[]}));
 const rows:Record<string,number|string|null>[]=[];
 for(const row of dataset.rows){
  const rawPosition=row.values[position.key];
  if(rawPosition===undefined||rawPosition===null||rawPosition===''||position.numeric&&!finite(rawPosition))continue;
  const p=position.numeric?position.toDisplay?.(rawPosition as number)??rawPosition as number:String(rawPosition);
  const plotted:Record<string,number|string|null>={position:p};
  for(const s of series){
   const raw=row.values[s.column.key],value=finite(raw)?s.column.toDisplay?.(raw)??raw:null;
   plotted[s.key]=value;s.points.push({position:p,value,rowId:row.id});
  }
  rows.push(plotted);
 }
 if(position.numeric){
  rows.sort((a,b)=>Number(a.position)-Number(b.position));
  for(const s of series)s.points.sort((a,b)=>Number(a.position)-Number(b.position));
 }
 return {position,series,rows,positions:rows.map(row=>row.position as number|string)};
}

function validateRange(range:AxisRange|undefined):void {
 if(range&&(!Number.isFinite(range.min)||!Number.isFinite(range.max)||range.min>=range.max))throw new Error('Los límites deben ser finitos y el mínimo menor que el máximo.');
}
/** Relative padding preserves very small magnitudes; it never changes the data. */
function autoRange(values:readonly number[],includeZero=false):[number,number] {
 let min=includeZero?0:Infinity,max=includeZero?0:-Infinity;
 for(const value of values)if(Number.isFinite(value)){min=Math.min(min,value);max=Math.max(max,value);}
 if(!Number.isFinite(min)||!Number.isFinite(max))return [0,1];
 const padding=(max>min?max-min:Math.abs(min)||1)*.05;
 return [min-padding,max+padding];
}
export function plotAxisDomains(plot:PlotData,config:ChartConfig):{x:[number,number]|undefined;y:[number,number]|undefined}{
 validateRange(config.xRange);validateRange(config.yRange);
 const reference=plot.position.numeric&&config.type!=='bar'?autoRange(plot.positions.filter((v):v is number=>typeof v==='number')):undefined;
 const values=autoRange(plot.series.flatMap(s=>s.points.flatMap(p=>p.value===null?[]:[p.value])),config.type==='bar');
 const x=config.valuesOnX?values:reference,y=config.valuesOnX?reference:values;
 return {x:x?(config.xRange?[config.xRange.min,config.xRange.max]:x):undefined,y:y?(config.yRange?[config.yRange.min,config.yRange.max]:y):undefined};
}


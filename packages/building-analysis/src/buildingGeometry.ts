import {FloorMassGeometrySource,ScaledGeometryQuery,maxWidth,minWidth,toRing,type GeometryQuery} from '@app-alba/analysis-core';
import type {FloorMassGeometryLoadResult} from '@app-alba/analysis-core/analysis/mass/FloorMassGeometrySource';
import {units} from '@app-alba/engineering-units';
import {createGeometrySelector} from './selectorFactory.js';
import type {BuildingStructuringInput} from './types.js';
export async function loadBuildingPlan(source:GeometryQuery,input:BuildingStructuringInput){
 const query=new ScaledGeometryQuery(source,units.convert(1,input.drawingLengthUnit??'m','m')),floor=input.typicalFloor;
 const frameSources={...(floor.sources.frameColumns?{frameColumns:createGeometrySelector(floor.sources.frameColumns)}:{}),...(floor.sources.beams?{beams:createGeometrySelector(floor.sources.beams)}:{}),...(floor.sources.braces?{braces:createGeometrySelector(floor.sources.braces)}:{})};
 const sources={...(floor.sources.wallsX?{wallsX:createGeometrySelector(floor.sources.wallsX)}:{}),...(floor.sources.wallsY?{wallsY:createGeometrySelector(floor.sources.wallsY)}:{}),...frameSources,
  ...(floor.sources.sills?{sills:createGeometrySelector(floor.sources.sills)}:{}),
  ...(floor.sources.lintels?{lintels:createGeometrySelector(floor.sources.lintels)}:{}),...(floor.sources.slabs?{slabs:createGeometrySelector(floor.sources.slabs)}:{})};
 const [raw,columns]=await Promise.all([FloorMassGeometrySource.load(query,sources,floor.closureTolerance),floor.sources.columns?createGeometrySelector(floor.sources.columns).resolve(query):Promise.resolve([])]);
 return {query,sources,raw,columns};
}
export function buildingSupports(loaded:FloorMassGeometryLoadResult){
 const tags=new Set<string>();
 return loaded.geometry.walls.map(wall=>{
  if(!wall.tag?.trim())throw new Error(`El muro ${wall.geometry.handle} necesita un tag para conservar su identidad.`);
  const tag=wall.tag.trim().toUpperCase();if(tags.has(tag))throw new Error(`Tag de muro duplicado: ${wall.tag}. Usa un identificador único por muro físico.`);tags.add(tag);
  return {handle:wall.geometry.handle,tag:wall.tag,length:maxWidth(toRing(wall.geometry)),thickness:minWidth(toRing(wall.geometry)),category:wall.category==='wall-x'?'Muros X' as const:'Muros Y' as const};
 });
}
/** Frame members as owners of weight in the metering (their own, and a beam's slab cells); each needs its tag. */
export function frameSupports(loaded:FloorMassGeometryLoadResult){
 return (loaded.geometry.frames??[]).map(frame=>{
  if(!frame.tag?.trim())throw new Error(`El elemento de pórtico ${frame.geometry.handle} necesita un tag para conservar su identidad.`);
  return {handle:frame.geometry.handle,tag:frame.tag,length:maxWidth(toRing(frame.geometry)),thickness:minWidth(toRing(frame.geometry)),category:'Pórticos' as const};
 });
}
export const planPoints=(geometry:{points:readonly {x:number;y:number}[]})=>geometry.points.map(({x,y})=>({x,y}));

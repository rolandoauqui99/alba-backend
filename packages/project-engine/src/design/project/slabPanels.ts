import type {CreatedObject} from '@app-alba/analysis-core/geometry/ProjectGeometry';
import {entityLayer} from './drawingLayers.js';
import {withLayerFor} from './planDefinitions.js';
import {slabAnalysisLayer,materializeSlabPanels} from './slabAnalysisSource.js';
import {ImplicitSlabDetector} from '@app-alba/analysis-core/analysis/tributary/ImplicitSlabDetector';
import {PolygonOps} from '@app-alba/analysis-core/analysis/PolygonOps';
import {slabPanelId,maximumPanelThickness,validateSlabRegime,orphanSlabAssignments,type SlabPanelRegime} from '@app-alba/analysis-core/analysis/tributary/SlabPanelAssignments';
import type {TributarySupport} from '@app-alba/analysis-core/analysis/tributary/types';
import type {ProjectSettings} from './ProjectDocument.js';
import {deleteDrawingObjects,planObjects} from './geometry.js';

export interface PlanPanel {id:string;label:string;points:readonly {x:number;y:number}[];area:number;perimeter:number;closed:true;sourceHandle?:string;sourceLayer?:string;duplicateSources?:readonly string[]}
/** Panel inference is expensive and reused by the canvas, inspector and warnings. One immutable snapshot per import. */
const cache=new WeakMap<NonNullable<ProjectSettings['geometry']>,{edits:ProjectSettings['planEdits'];sources:ProjectSettings['building']['typicalFloor']['sources'];closure:number;unit:string;panels:PlanPanel[];deleted:ProjectSettings['deletedSlabPanels'];autoDetect:boolean;roles:ProjectSettings['structuralRoles']}>();
export function planPanels(settings:ProjectSettings):PlanPanel[]{
 if(!settings.geometry)return [];
 const floor=settings.building.typicalFloor,closure=floor.closureTolerance??0.25,unit=settings.building.drawingLengthUnit??'m',autoDetect=settings.autoDetectSlabs??true;
 const previous=cache.get(settings.geometry);
 if(previous&&previous.edits===settings.planEdits&&previous.sources===floor.sources&&previous.closure===closure&&previous.unit===unit&&previous.deleted===settings.deletedSlabPanels&&previous.autoDetect===autoDetect&&previous.roles===settings.structuralRoles)return previous.panels;
 const objects=planObjects(settings).filter(object=>!object.excluded);
 const slabObjects=objects.filter(object=>object.category==='slab');
 const explicit=slabObjects.filter(object=>object.closed&&object.points.length>=3);
 const contours=slabObjects.length?explicit.map(object=>({points:object.points,area:object.area,length:object.perimeter})):!autoDetect||floor.sources.slabs?.values.length?[]:ImplicitSlabDetector.detect(slabSupports(objects),closure).slabs.map(slab=>slab.geometry);
 const sourceLayers=new Map(Object.entries(settings.geometry.layers).flatMap(([name,items])=>items.map(item=>[item.handle,name] as const)));
 const candidates=contours.map((contour,index)=>({id:slabPanelId(contour.points),label:explicit[index]?.name??`P${index+1}`,points:contour.points,area:contour.area,perimeter:contour.length,closed:true as const,...(explicit[index]?{sourceHandle:explicit[index]!.handle,sourceLayer:sourceLayers.get(explicit[index]!.handle)??explicit[index]!.layer}:{})})).filter(panel=>!settings.deletedSlabPanels?.includes(panel.id));
 const unique=new Map<string,PlanPanel>();
 for(const panel of candidates){const first=unique.get(panel.id);if(!first)unique.set(panel.id,panel);else if(panel.sourceHandle)unique.set(panel.id,{...first,duplicateSources:[...(first.duplicateSources??[]),panel.sourceHandle]});}
 const panels=[...unique.values()];
 cache.set(settings.geometry,{edits:settings.planEdits,sources:floor.sources,closure,unit,panels,deleted:settings.deletedSlabPanels,autoDetect,roles:settings.structuralRoles});return panels;
}
/** What closes a slab panel: the walls and lintels of the plan. */
function slabSupports(objects:readonly ReturnType<typeof planObjects>[number][]):TributarySupport[]{
 return objects.filter(object=>object.category==='wall'||object.category==='lintel').map(object=>({kind:object.category==='lintel'?'lintel':object.direction==='y'?'wall-y':'wall-x',geometry:{handle:object.handle,type:'Polyline',points:object.points.map(point=>({...point,z:0})),closed:true,area:object.area,length:object.perimeter}}));
}
/** The categories that bound a room in plan: what stands from floor to slab around it. */
const BOUNDING=new Set(['wall','lintel','column','frame-column','beam']);
/** A gap this small between two of them, in metres, as drawings leave between pieces that meet, still closes a room. */
const CLOSING_GAP=0.01;
/** A rectangle square to the plan's axes made longer by `gap` at each end; any other shape as it is. */
function closing(points:readonly {x:number;y:number}[],gap:number):{x:number;y:number}[]{
 const xs=points.map(point=>point.x),ys=points.map(point=>point.y),[x0,x1,y0,y1]=[Math.min(...xs),Math.max(...xs),Math.min(...ys),Math.max(...ys)];
 const corner=(point:{x:number;y:number})=>(Math.abs(point.x-x0)<1e-9||Math.abs(point.x-x1)<1e-9)&&(Math.abs(point.y-y0)<1e-9||Math.abs(point.y-y1)<1e-9);
 const ring=points.length>4&&points[0]!.x===points.at(-1)!.x&&points[0]!.y===points.at(-1)!.y?points.slice(0,-1):points;
 if(ring.length!==4||!ring.every(corner))return [...points];
 const [a,b,c,d]=x1-x0>=y1-y0?[x0-gap,x1+gap,y0,y1]:[x0,x1,y0-gap,y1+gap];
 return [{x:a,y:c},{x:b,y:c},{x:b,y:d},{x:a,y:d}];
}
/** A ring without the corners where it goes straight on, nor repeated points: where the pieces of a union meet. */
function simplified(ring:readonly {x:number;y:number}[]):{x:number;y:number}[]{
 let points=ring.filter((point,n)=>{const next=ring[(n+1)%ring.length]!;return Math.hypot(next.x-point.x,next.y-point.y)>1e-9;});
 for(let changed=true;changed&&points.length>3;){
  changed=false;
  const kept=points.filter((point,n)=>{const a=points[(n+points.length-1)%points.length]!,b=points[(n+1)%points.length]!;return Math.abs((point.x-a.x)*(b.y-a.y)-(point.y-a.y)*(b.x-a.x))>1e-9*Math.max(1,Math.hypot(b.x-a.x,b.y-a.y));});
  if(kept.length<points.length){points=kept;changed=true;}
 }
 return points;
}
/**
 * Every area closed by walls, lintels and columns, whatever slabs are drawn: what a slab can be picked from, as
 * AutoCAD's boundary finds it. The rooms are the holes their union leaves, of any shape (an L, a U); the rectangles the
 * slab detector finds between support lines too, as they always were. In metres.
 */
export function enclosedAreas(settings:ProjectSettings):(readonly {x:number;y:number}[])[]{
 const objects=planObjects(settings).filter(object=>!object.excluded);
 const rectangles=ImplicitSlabDetector.detect(slabSupports(objects),settings.building.typicalFloor.closureTolerance??0.25).slabs.map(slab=>slab.geometry.points.map(({x,y})=>({x,y})));
 const bounding=objects.filter(object=>BOUNDING.has(object.category)&&object.closed&&object.points.length>=3);
 if(!bounding.length)return rectangles;
 // As drawn, each room exactly between the faces; with the pieces made a little longer, the rooms a small gap left open.
 const holes=(rings:{x:number;y:number}[][])=>PolygonOps.unionRegions(rings).flatMap(region=>region.holes).map(simplified).filter(ring=>ring.length>=3);
 const exact=holes(bounding.map(object=>[...object.points])),closed=holes(bounding.map(object=>closing(object.points,CLOSING_GAP)));
 const box=(ring:readonly {x:number;y:number}[])=>({x0:Math.min(...ring.map(p=>p.x)),x1:Math.max(...ring.map(p=>p.x)),y0:Math.min(...ring.map(p=>p.y)),y1:Math.max(...ring.map(p=>p.y))});
 const same=(a:readonly {x:number;y:number}[],b:readonly {x:number;y:number}[])=>{const p=box(a),q=box(b),near=(u:number,v:number)=>Math.abs(u-v)<=2*CLOSING_GAP;return near(p.x0,q.x0)&&near(p.x1,q.x1)&&near(p.y0,q.y0)&&near(p.y1,q.y1);};
 return [...rectangles,...exact,...closed.filter(room=>!exact.some(own=>same(own,room)))];
}
/** The smallest of the areas that holds the point: the room it was picked in. */
export function areaAt(areas:readonly (readonly {x:number;y:number}[])[],point:{x:number;y:number}):readonly {x:number;y:number}[]|undefined{
 const inside=(ring:readonly {x:number;y:number}[])=>{let hit=false;for(let i=0,j=ring.length-1;i<ring.length;j=i++){const a=ring[i]!,b=ring[j]!;if((a.y>point.y)!==(b.y>point.y)&&point.x<(b.x-a.x)*(point.y-a.y)/(b.y-a.y)+a.x)hit=!hit;}return hit;};
 const size=(ring:readonly {x:number;y:number}[])=>Math.abs(ring.reduce((sum,p,i)=>{const q=ring[(i+1)%ring.length]!;return sum+p.x*q.y-q.x*p.y;},0));
 return areas.filter(inside).sort((a,b)=>size(a)-size(b))[0];
}
/** Resolve provenance and user overrides consistently for every slab view. */
export function slabPanelLayer(settings:ProjectSettings,panel:PlanPanel):string {
 const source=panel.sourceHandle?entityLayer(settings,panel.sourceHandle,panel.sourceLayer??'Losas'):'Losas';
 return entityLayer(settings,'panel:'+panel.id,source);
}
export function withSlabRegime(settings:ProjectSettings,panelId:string,regime:SlabPanelRegime|undefined):ProjectSettings {
 const panel=planPanels(settings).find(panel=>panel.id===panelId);
 if(!panel)throw new Error('El paño ya no existe. Selecciona nuevamente la losa.');
 if(regime)validateSlabRegime(regime);
 const assignments=(settings.building.typicalFloor.slabAssignments??[]).filter(assignment=>assignment.panelId!==panelId);
 if(regime)assignments.push({panelId,label:panel.label,regime});
 return {...settings,building:{...settings.building,typicalFloor:{...settings.building.typicalFloor,slabAssignments:assignments}}};
}
export function slabAssignmentWarnings(settings:ProjectSettings):string[]{
 return [...planPanels(settings).filter(p=>p.duplicateSources?.length).map(p=>`Losa ${p.label}: contorno repetido; se utiliza un solo paño para el metrado.`),...orphanSlabAssignments((settings.building.typicalFloor.slabAssignments??[]).filter(a=>!settings.deletedSlabPanels?.includes(a.panelId)),planPanels(settings)).map(assignment=>`Losa ${assignment.label??assignment.panelId}: asignación sin paño coincidente; revisar. Los paños nuevos requieren su propia definición.`)];
}

/** Removed on explicit cleanup; a fresh import resets every panel assignment. */
export function withoutOrphanSlabAssignments(settings:ProjectSettings):ProjectSettings {
 const ids=new Set([...planPanels(settings).map(panel=>panel.id),...(settings.deletedSlabPanels??[])]);
 return {...settings,building:{...settings.building,typicalFloor:{...settings.building.typicalFloor,slabAssignments:(settings.building.typicalFloor.slabAssignments??[]).filter(assignment=>ids.has(assignment.panelId))}}};
}

/** Panels that still lack a regime and thickness of their own. */
export function pendingSlabPanels(settings:ProjectSettings):{id:string;label:string;requirement:string}[]{
 const assignments=settings.building.typicalFloor.slabAssignments??[];
 return planPanels(settings).flatMap(panel=>{
  const assignment=assignments.find(item=>item.panelId===panel.id);
  if(!assignment?.regime.thickness||!Number.isFinite(assignment.regime.thickness)||assignment.regime.thickness<=0)return [{id:panel.id,label:panel.label,requirement:`Losa ${panel.label}: definir régimen y espesor`}];
  return [];
 });
}
export function slabPanelRequirements(settings:ProjectSettings):string[]{
 return pendingSlabPanels(settings).map(panel=>panel.requirement);
}
/** One-time migration only. New/imported panels never inherit a hidden global thickness. */
export function migrateSlabPanelSettings(settings:ProjectSettings):ProjectSettings {
 if(settings.slabConfigurationVersion===2)return settings;
 const assignments=[...(settings.building.typicalFloor.slabAssignments??[])];
 if(settings.slabConfigurationVersion!==1){
  for(let index=0;index<assignments.length;index++){const item=assignments[index]!;assignments[index]={...item,regime:{...item.regime,thickness:item.regime.thickness??settings.building.slabThickness}};}
  for(const panel of planPanels(settings))if(!assignments.some(item=>item.panelId===panel.id))assignments.push({panelId:panel.id,label:panel.label,regime:{...settings.building.typicalFloor.slab,thickness:settings.building.slabThickness}});
 }
 const levels=settings.building.levels.map(({elevation:_e,bondBeamDepth:_d,...level})=>level);
 return {...settings,slabConfigurationVersion:2,building:{...settings.building,levels,typicalFloor:{...settings.building.typicalFloor,slabAssignments:assignments}}};
}

/** Ignore pending/orphaned assignments when deriving the active model; they remain stored for review. */
export function currentSlabBuilding(settings:ProjectSettings):ProjectSettings['building'] {
 const ids=new Set(planPanels(settings).map(panel=>panel.id));
 return {...settings.building,typicalFloor:{...settings.building.typicalFloor,...(usesSlabPanelProjection(settings)?{sources:{...settings.building.typicalFloor.sources,slabs:{type:'layer' as const,values:[slabAnalysisLayer(settings)]}}}:{}),slabAssignments:(settings.building.typicalFloor.slabAssignments??[]).filter(item=>ids.has(item.panelId))}};
}

/** Only a change in the governing thickness requires rebuilding the geometric model. */
export function slabEditSection(before:ProjectSettings,after:ProjectSettings):'geometry'|'loads' {
 const governing=(settings:ProjectSettings)=>maximumPanelThickness(currentSlabBuilding(settings).typicalFloor.slabAssignments??[]);
 return governing(before)===governing(after)?'loads':'geometry';
}

/** An explicitly drawn/assigned contour replaces a prior deletion at the same location. */
export function activateSlabContour(settings:ProjectSettings,points:readonly {x:number;y:number}[]):ProjectSettings {
 const id=slabPanelId(points);
 return settings.deletedSlabPanels?.includes(id)?{...settings,deletedSlabPanels:settings.deletedSlabPanels.filter(deleted=>deleted!==id)}:settings;
}

/**
 * The detected panels as contours of their own, with the same names and so the same definitions.
 * Detection stands only while no slab has a contour, so they all go together.
 */
export function detectedSlabObjects(settings:ProjectSettings,newHandle:()=>string):readonly CreatedObject[] {
 return planPanels(settings).filter(panel=>!panel.sourceHandle).map(panel=>({handle:newHandle(),role:'slabs',name:panel.label,closed:true,points:panel.points.map(({x,y})=>({x,y}))}));
}

export function withDetectedSlabContours(settings: ProjectSettings, objects: readonly CreatedObject[]): ProjectSettings {
  if (!objects.length) return settings;
  return {
    ...settings,
    autoDetectSlabs: false,
    building: withLayerFor(settings.building, 'slabs'),
    planEdits: { ...settings.planEdits, created: [...settings.planEdits.created, ...objects] },
  };
}

export type SlabContourEdit={conflict:true}|{conflict:false;settings:ProjectSettings;renamed:ReadonlyMap<string,string>};
const slabContours=(settings:ProjectSettings)=>new Map(planObjects(settings).filter(object=>object.category==='slab'&&object.closed&&!object.excluded&&object.points.length>=3).map(object=>[object.handle,{id:slabPanelId(object.points),name:object.name}]));
/**
 * A panel is identified by its contour, so changing the contour must carry along what was defined for it.
 * A contour that lands on another slab is a conflict: two panels cannot be the same one.
 */
export function withSlabContourEdits(before:ProjectSettings,after:ProjectSettings):SlabContourEdit {
 const previous=slabContours(before),current=slabContours(after),deleted=new Set(before.deletedSlabPanels??[]),renamed=new Map<string,string>();
 const owners=new Map<string,string[]>();
 for(const [handle,{id}] of current)owners.set(id,[...(owners.get(id)??[]),handle]);
 for(const handles of owners.values())if(handles.length>1&&handles.some(handle=>previous.get(handle)?.id!==current.get(handle)!.id))return {conflict:true};
 for(const [handle,{id}] of current){const old=previous.get(handle)?.id;if(old&&old!==id&&!deleted.has(old))renamed.set(old,id);}
 if(!renamed.size)return {conflict:false,settings:after,renamed};
 const names=new Map([...current.values()].map(item=>[item.id,item.name]));
 const floor=after.building.typicalFloor;
 const assignments=after.drawingLayers?.assignments;
 const next:ProjectSettings={...after,
  building:{...after.building,typicalFloor:{...floor,...(floor.slabAssignments?{slabAssignments:floor.slabAssignments.map(item=>{const id=renamed.get(item.panelId);if(!id)return item;const label=names.get(id)??item.label;return {...item,panelId:id,...(label===undefined?{}:{label})};})}:{})}},
  ...(after.deletedSlabPanels?{deletedSlabPanels:after.deletedSlabPanels.filter(id=>![...renamed.values()].includes(id))}:{}),
  ...(after.drawingLayers&&assignments?{drawingLayers:{...after.drawingLayers,assignments:Object.fromEntries(Object.entries(assignments).map(([key,layer])=>{const id=key.startsWith('panel:')?renamed.get(key.slice(6)):undefined;return [id?'panel:'+id:key,layer];}))}}:{}),
 };
 return {conflict:false,settings:next,renamed};
}

/**
 * A panel is identified by its contour, so moving the whole plan by `delta` (metres) renames every panel: the id each
 * takes, matched by contour within the last bits that inferring the panels again may change.
 */
export function translatedPanelIds(before:ProjectSettings,after:ProjectSettings,delta:{x:number;y:number}):ReadonlyMap<string,string>{
 const all=(settings:ProjectSettings)=>planPanels(settings.deletedSlabPanels?.length?{...settings,deletedSlabPanels:[]}:settings);
 const mapping=new Map<string,string>(),panels=all(before);
 if(!panels.length)return mapping;
 const current=all(after);
 for(const panel of panels){
  const points=panel.points.map(point=>({x:point.x-delta.x,y:point.y-delta.y})),exact=slabPanelId(points);
  const scale=Math.max(...points.map(point=>Math.hypot(point.x-points[0]!.x,point.y-points[0]!.y)));
  const tolerance=Math.max(scale,Math.abs(delta.x),Math.abs(delta.y))*Number.EPSILON*256;
  const matches=current.filter(candidate=>candidate.id===exact||candidate.points.length===points.length&&points.every(point=>candidate.points.some(other=>Math.hypot(other.x-point.x,other.y-point.y)<=tolerance)));
  if(matches.length===1)mapping.set(panel.id,matches[0]!.id);
 }
 return mapping;
}
/** What the project defines for each panel, carried to its new id. */
export function withPanelIds(settings:ProjectSettings,mapping:ReadonlyMap<string,string>):ProjectSettings{
 if(!mapping.size)return settings;
 const floor=settings.building.typicalFloor,assignments=settings.drawingLayers?.assignments,renamed=(id:string)=>mapping.get(id)??id;
 return {...settings,
  ...(settings.deletedSlabPanels?{deletedSlabPanels:settings.deletedSlabPanels.map(renamed)}:{}),
  ...(settings.drawingLayers&&assignments?{drawingLayers:{...settings.drawingLayers,assignments:Object.fromEntries(Object.entries(assignments).map(([key,layer])=>[key.startsWith('panel:')?'panel:'+renamed(key.slice(6)):key,layer]))}}:{}),
  ...(floor.slabAssignments?{building:{...settings.building,typicalFloor:{...floor,slabAssignments:floor.slabAssignments.map(item=>({...item,panelId:renamed(item.panelId)}))}}}:{}),
 };
}

/** Takes out drawn contours. A plan left without any must not fall back on detecting slabs the user did not ask for. */
function withoutDrawnObjects(settings:ProjectSettings,handles:readonly string[]):ProjectSettings {
 if(!handles.length)return settings;
 const next={...settings,planEdits:deleteDrawingObjects(settings,handles)};
 return planObjects(next).some(object=>object.category==='slab'&&!object.excluded)?next:{...next,autoDetectSlabs:false};
}

/** Deleting a panel removes local contours and excludes imported contours through the shared deletion operation. */
export function withoutDrawnSlabContours(settings:ProjectSettings,panelIds:readonly string[]):ProjectSettings {
 const ids=new Set(panelIds);
 return withoutDrawnObjects(settings,planObjects(settings).filter(object=>object.category==='slab'&&!object.excluded&&ids.has(slabPanelId(object.points))).map(object=>object.handle));
}

/** Projects saved before deleting took the contours out: one per panel stays, and none of a deleted panel. */
export function withoutRepeatedSlabContours(settings:ProjectSettings):ProjectSettings {
 if(!settings.geometry)return settings;
 const deleted=new Set(settings.deletedSlabPanels??[]),seen=new Set<string>(),repeated:string[]=[];
 for(const object of planObjects(settings)){
  if(object.category!=='slab'||object.excluded)continue;
  const id=slabPanelId(object.points);
  if(deleted.has(id)||(object.created&&seen.has(id)))repeated.push(object.handle);
  seen.add(id);
 }
 return withoutDrawnObjects(settings,repeated);
}

/** A repeated source contour represents one physical slab, including in downstream calculations. */
export function usesSlabPanelProjection(settings:ProjectSettings):boolean {return materializeSlabPanels(settings)||planPanels(settings).some(p=>!!p.duplicateSources?.length);}
export function existingSlabContour(settings:ProjectSettings,points:readonly {x:number;y:number}[]):PlanPanel|undefined {const id=slabPanelId(points);return planPanels(settings).find(p=>p.sourceHandle&&p.id===id);}

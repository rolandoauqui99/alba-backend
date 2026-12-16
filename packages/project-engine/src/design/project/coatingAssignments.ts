import {wallFaces,type WallFaceId} from '@app-alba/analysis-core/analysis/mass/WallFaceGeometry';
import type {ProjectWallCoating} from '../../shared/contracts.js';
import type {ProjectSettings} from './ProjectDocument.js';
import {planObjects,type PlanObject} from './geometry.js';
type FaceSelection={handle:string;faces:readonly WallFaceId[]};
export interface CoatingDraft {handles:readonly string[];selections:readonly FaceSelection[];materialId:string;thickness:number;mixedMaterial:boolean;mixedThickness:boolean;base:readonly ProjectWallCoating[]}
export const coatable=(object:PlanObject)=>(object.category==='wall'||object.category==='sill')&&!object.excluded&&object.closed;
const targets=(item:ProjectWallCoating,object:PlanObject)=>object.category==='sill'?item.includeSills===true:(!item.direction||item.direction===('wall-'+object.direction));
const applies=(item:ProjectWallCoating,object:PlanObject)=>item.enabled!==false&&targets(item,object);
/** The faces of a wall or sill a coating is on; 'unlocated', one of them without saying which. */
export function coatedFaces(item:ProjectWallCoating,object:PlanObject):readonly WallFaceId[]|'unlocated'{
 if(!coatable(object)||!applies(item,object))return [];
 if(item.faceSelections)return item.faceSelections.find(s=>s.handle===object.handle)?.faces??[];
 const left=(['positive','negative'] as const).filter(face=>!item.faceExclusions?.some(s=>s.handle===object.handle&&s.faces.includes(face)));
 return item.faces===1&&left.length?'unlocated':left;
}
export function beginCoating(settings:ProjectSettings,objects:readonly PlanObject[]):CoatingDraft {
 const selected=objects.filter(coatable);if(!selected.length)throw new Error('Selecciona un muro o alféizar.');
 for(const object of selected)wallFaces(object.points);
 return {handles:selected.map(o=>o.handle),selections:[],materialId:'',thickness:0,mixedMaterial:false,mixedThickness:false,base:settings.building.wallCoatings??[]};
}
/** Read actual assignments; no coordinates or mass computation belongs to the form. */
export function selectCoatingFaces(draft:CoatingDraft,selections:readonly FaceSelection[],objects:readonly PlanObject[]):CoatingDraft {
 const values:{materialId:string;thickness:number;ambiguous:boolean}[]=[];
 for(const selected of selections){const object=objects.find(o=>o.handle===selected.handle);if(!object)throw new Error('El elemento seleccionado no está disponible.');
  for(const face of selected.faces){
   const items=draft.base.filter(item=>applies(item,object)&&(item.faceSelections?item.faceSelections.some(s=>s.handle===selected.handle&&s.faces.includes(face)):!item.faceExclusions?.some(s=>s.handle===selected.handle&&s.faces.includes(face))));
   const item=items[0];values.push({materialId:item?.materialId??'',thickness:item?.thickness??0,ambiguous:items.length>1||!!item&&item.faces===1&&!item.faceSelections});
  }
 }
 const first=values[0],mixedMaterial=values.some(v=>v.ambiguous||v.materialId!==first?.materialId),mixedThickness=values.some(v=>v.ambiguous||v.thickness!==first?.thickness);
 return {...draft,selections,materialId:mixedMaterial?'':first?.materialId??'',thickness:mixedThickness?0:first?.thickness??0,mixedMaterial,mixedThickness};
}
export function toggleCoatingFace(draft:CoatingDraft,handle:string,face:WallFaceId,objects:readonly PlanObject[]):CoatingDraft {
 if(!draft.handles.includes(handle))return draft;
 const selected=draft.selections.find(s=>s.handle===handle)?.faces??[],faces=selected.includes(face)?selected.filter(f=>f!==face):[...selected,face];
 return selectCoatingFaces(draft,[...draft.selections.filter(s=>s.handle!==handle),...(faces.length?[{handle,faces}]:[])],objects);
}
function validateSelection(settings:ProjectSettings,draft:CoatingDraft){
 if(JSON.stringify(settings.building.wallCoatings??[])!==JSON.stringify(draft.base))throw new Error('Las asignaciones cambiaron. Reinicia la selección.');
 if(!draft.selections.length)throw new Error('Selecciona al menos una cara.');
 const objects=planObjects(settings);
 for(const selection of draft.selections){const object=objects.find(o=>o.handle===selection.handle);if(!draft.handles.includes(selection.handle)||!object||!coatable(object))throw new Error('Revisa los elementos seleccionados.');const faces=wallFaces(object.points);if(!selection.faces.length||new Set(selection.faces).size!==selection.faces.length||selection.faces.some(id=>!faces.some(f=>f.id===id)))throw new Error('Cara no disponible.');}
 return objects;
}
/** Replace or clear only selected physical faces, preserving every unrelated host and face. */
function withoutPickedFaces(settings:ProjectSettings,draft:CoatingDraft,objects:readonly PlanObject[],locateUnknown:boolean):ProjectWallCoating[]{
 const picked=new Map(draft.selections.map(s=>[s.handle,s.faces])),items:ProjectWallCoating[]=[];
 for(const previous of settings.building.wallCoatings??[]){
  if(previous.faceSelections){
   const remaining=previous.faceSelections.map(s=>({...s,faces:s.faces.filter(face=>!picked.get(s.handle)?.includes(face))})).filter(s=>s.faces.length);
   if(remaining.length)items.push({...previous,faceSelections:remaining});
  }else{
   const exclusions=new Map((previous.faceExclusions??[]).map(s=>[s.handle,[...s.faces]]));
   for(const object of objects.filter(coatable)){
    if(!targets(previous,object))continue;let remove=picked.get(object.handle)??[];if(!remove.length)continue;
    if(previous.faces===1&&(exclusions.get(object.handle)?.length??0)!==2){
     if(!locateUnknown&&remove.length!==2)throw new Error('La cara anterior no tiene ubicación. Selecciona Ambas para quitarla.');
     remove=['positive','negative'];
    }
    exclusions.set(object.handle,[...new Set([...(exclusions.get(object.handle)??[]),...remove])]);
   }
   items.push({...previous,...(exclusions.size?{faceExclusions:[...exclusions].map(([handle,faces])=>({handle,faces}))}:{})});
  }
 }
 return items;
}
export function commitCoating(settings:ProjectSettings,draft:CoatingDraft):ProjectSettings {
 const objects=validateSelection(settings,draft);
 if(draft.mixedMaterial||draft.mixedThickness||!Number.isFinite(draft.thickness)||draft.thickness<=0)throw new Error('Define material y espesor para las caras seleccionadas.');
 const material=settings.materials.materials.find(m=>m.id===draft.materialId);
 if(!material||!(material.specificWeight>0))throw new Error('El material requiere peso específico positivo.');
 const items=withoutPickedFaces(settings,draft,objects,true);
 items.push({name:material.name,materialId:draft.materialId,thickness:draft.thickness,faces:2,...(draft.selections.some(s=>objects.some(o=>o.handle===s.handle&&o.category==='sill'))?{includeSills:true}:{}),faceSelections:draft.selections});
 return {...settings,building:{...settings.building,wallCoatings:items}};
}
export function removeCoating(settings:ProjectSettings,draft:CoatingDraft):ProjectSettings {
 const objects=validateSelection(settings,draft);
 const wallCoatings=withoutPickedFaces(settings,draft,objects,false);
 return JSON.stringify(wallCoatings)===JSON.stringify(settings.building.wallCoatings??[])?settings:{...settings,building:{...settings.building,wallCoatings}};
}

export interface CoatingTableRow {
 /** The coating's own name, as the metering lists it; empty, that of its material. */
 id:string;sourceIndex?:number;name:string;materialId:string;thickness:number;
 faces:'positive'|'negative'|'both'|'various'|'unlocated';
 selections:readonly FaceSelection[];
}
export interface CoatingTableDraft {handles:readonly string[];base:readonly ProjectWallCoating[];rows:readonly CoatingTableRow[]}
/** Read every overlapping layer separately, including legacy assignments. */
export function beginCoatingTable(settings:ProjectSettings,objects:readonly PlanObject[]):CoatingTableDraft {
 const selected=objects.filter(coatable);
 const initial={handles:selected.map(object=>object.handle),base:settings.building.wallCoatings??[]},rows:CoatingTableRow[]=[];
 initial.base.forEach((item,sourceIndex)=>{
  const selections=objects.filter(o=>applies(item,o)).flatMap(object=>{
   const faces=item.faceSelections?item.faceSelections.find(s=>s.handle===object.handle)?.faces??[]:
    (['positive','negative'] as const).filter(face=>!item.faceExclusions?.some(s=>s.handle===object.handle&&s.faces.includes(face)));
   return faces.length?[{handle:object.handle,faces}]:[];
  });
  if(!selections.length)return;
  const modes=selections.map(s=>s.faces.length===2?'both':s.faces[0]!);
  rows.push({id:item.id??`legacy-${sourceIndex}`,sourceIndex,name:item.name,materialId:item.materialId,thickness:item.thickness,selections,
   faces:!item.faceSelections&&item.faces===1?'unlocated':modes.every(mode=>mode===modes[0])?modes[0]!:'various'});
 });
 return {handles:initial.handles,base:initial.base,rows};
}
export function newCoatingRow():CoatingTableRow {
 return {id:crypto.randomUUID(),name:'',materialId:'',thickness:0,faces:'both',selections:[]};
}
/** Confirm only changed rows; leave unrelated layers, hosts and assignments intact. */
export function commitCoatingTable(settings:ProjectSettings,draft:CoatingTableDraft):ProjectSettings {
 if(JSON.stringify(settings.building.wallCoatings??[])!==JSON.stringify(draft.base))throw new Error('Las asignaciones cambiaron. Vuelve a abrir la selección.');
 const objects=planObjects(settings).filter(o=>draft.handles.includes(o.handle)&&coatable(o));
 if(objects.length!==draft.handles.length)throw new Error('Revisa los elementos seleccionados.');
 const original=beginCoatingTable(settings,objects),replacements=new Map<number,ProjectWallCoating[]>(),added:ProjectWallCoating[]=[];
 const seen=new Set<string>();
 for(const row of draft.rows){
  if(seen.has(row.id))throw new Error('Revestimiento duplicado.');seen.add(row.id);
  if(row.sourceIndex!==undefined&&!original.rows.some(r=>r.sourceIndex===row.sourceIndex&&r.id===row.id))throw new Error('Revestimiento no disponible.');
 }
 for(const previous of original.rows){
  const row=draft.rows.find(r=>r.id===previous.id);
  if(row&&JSON.stringify(row)===JSON.stringify(previous))continue;
  const source=draft.base[previous.sourceIndex!]!;
  const picked:CoatingDraft={handles:draft.handles,selections:objects.map(o=>({handle:o.handle,faces:['positive','negative']})),materialId:'',thickness:0,mixedMaterial:false,mixedThickness:false,base:[source]};
  replacements.set(previous.sourceIndex!,withoutPickedFaces({...settings,building:{...settings.building,wallCoatings:[source]}},picked,objects,false));
 }
 for(const row of draft.rows){
  const previous=original.rows.find(r=>r.id===row.id);
  if(previous&&JSON.stringify(row)===JSON.stringify(previous))continue;
  if(row.faces==='unlocated')throw new Error('Selecciona la cara A, B o ambas del revestimiento anterior.');
  const mode=row.faces;
  const selections:readonly FaceSelection[]=mode==='various'||previous?.faces===mode?row.selections:draft.handles.map(handle=>({handle,faces:mode==='both'?['positive','negative']:[mode]}));
  const check:CoatingDraft={handles:draft.handles,selections,materialId:row.materialId,thickness:row.thickness,mixedMaterial:false,mixedThickness:false,base:draft.base};
  validateSelection(settings,check);
  const material=settings.materials.materials.find(m=>m.id===row.materialId);
  if(!material||!Number.isFinite(material.specificWeight)||material.specificWeight<=0)throw new Error('Selecciona un material con peso específico positivo.');
  if(!Number.isFinite(row.thickness)||row.thickness<=0)throw new Error('Define un espesor positivo.');
  const source=row.sourceIndex===undefined?undefined:draft.base[row.sourceIndex];
  // Keep the identity of the edited local assignment; a shared remainder gets its own identity.
  const remaining=row.sourceIndex===undefined?undefined:replacements.get(row.sourceIndex);
  if(remaining)replacements.set(row.sourceIndex!,remaining.map(item=>({...item,id:crypto.randomUUID()})));
  const {direction:_direction,faceExclusions:_exclusions,...retained}=source??{};
  added.push({...retained,id:source?.id??row.id,name:row.name.trim()||material.name,materialId:row.materialId,thickness:row.thickness,faces:2,
   includeSills:objects.some(o=>o.category==='sill'),faceSelections:selections});
 }
 if(!replacements.size&&!added.length)return settings;
 const wallCoatings=[...draft.base.flatMap((item,index)=>replacements.get(index)??[item]),...added];
 return {...settings,building:{...settings.building,wallCoatings}};
}

/** Presentation-only face selection for one table row; no assignment is committed. */
export interface CoatingPreview {selections:readonly FaceSelection[]}
export function coatingTablePreview(draft:CoatingTableDraft,row:CoatingTableRow):CoatingPreview|undefined {
 if(row.faces==='unlocated')return undefined;
 const mode=row.faces;
 return {selections:mode==='various'?row.selections:draft.handles.map(handle=>({handle,faces:mode==='both'?['positive','negative']:[mode]}))};
}

import {activateSlabContour,existingSlabContour} from '../slabPanels.js';
import {validateEntity} from '@app-alba/editor-core';
import {measureRectangle} from '@app-alba/analysis-core/geometry/ProjectGeometry';
import type {CreatedObject} from '@app-alba/analysis-core/geometry/ProjectGeometry';
import type {ProjectDocument} from '../ProjectDocument.js';
import {planObjects} from '../geometry.js';
import {roleLayers,withLayerFor} from '../planDefinitions.js';
import {drawingLayers,assignDrawingLayer} from '../drawingLayers.js';
import type {EntityRef} from './EditorContracts.js';
import type {EditorTransaction} from './ProjectEditor.js';
/** Shared contour requirements for direct creation and assignment. No solver dependency. */
export function validateStructuralContour(object:Pick<CreatedObject,'handle'|'points'|'closed'|'role'>):void {
 validateEntity({id:object.handle,points:object.points,closed:object.closed??true,layer:'',category:object.role});
 if(object.role==='reference')return;
 if(object.closed===false)throw new Error('La función estructural requiere un contorno cerrado.');
 if(['wallsX','wallsY','lintels','sills','parapets'].includes(object.role)){
  const measure=measureRectangle({points:object.points.map(p=>({...p,z:0}))});
  if(!measure||measure.length<=measure.thickness)throw new Error('Se requiere un contorno rectangular alargado.');
  if(Math.min(Math.abs(measure.axis.x),Math.abs(measure.axis.y))>1e-6)throw new Error('El motor actual admite elementos alineados con X o Y.');
 }
}
export function prepareRoleAssignment(document:ProjectDocument,refs:readonly EntityRef[],category:string,lockedLayers:readonly string[]=[]):EditorTransaction {
 const base=document.settings,objects=planObjects(base),ids=new Set(refs.map(r=>r.id));
 if(!refs.length||refs.some(r=>r.kind!=='object'))throw new Error('Selecciona contornos del dibujo.');
 const selected=objects.filter(o=>ids.has(o.handle)&&!o.excluded);
 if(selected.length!==ids.size)throw new Error('La selección ya no está disponible.');
 const locked=new Set([...lockedLayers,...drawingLayers(base).layers.filter(l=>l.locked||l.frozen).map(l=>l.name)]);
 let building=base.building;const structuralRoles={...base.structuralRoles};
 for(const object of selected){
  if(locked.has(object.layer))throw new Error('Desbloquea la capa '+object.layer+'.');
  const measure=measureRectangle({points:object.points.map(p=>({...p,z:0}))});
  const role=category==='wall'?(measure&&Math.abs(measure.axis.x)>=Math.abs(measure.axis.y)?'wallsX':'wallsY'):category==='reference'?'reference':roleLayers(building).find(r=>r.category===category)?.role;
  if(role==='slabs'){const existing=existingSlabContour(base,object.points);if(existing&&existing.sourceHandle!==object.handle)throw new Error('Ya existe una losa con ese contorno.');}
  if(!role)throw new Error('Función desconocida.');
  validateStructuralContour({handle:object.handle,points:object.points,closed:object.closed,role});
  structuralRoles[object.handle]=role;building=withLayerFor(building,role);
 }
 let next={...base,building,structuralRoles};
 if(category==='slab')for(const object of selected)next=activateSlabContour(next,object.points) as typeof next;
 // Keep original visual membership even when analytical membership changes.
 for(const object of selected)next=assignDrawingLayer(next,[object.handle],object.layer) as typeof next;
 const projected=planObjects(next);
 next={...next,planEdits:{...next.planEdits,edits:next.planEdits.edits.map(edit=>{
  const before=selected.find(o=>o.edit.category===edit.category&&o.edit.key===edit.key);
  const after=before&&projected.find(o=>o.handle===before.handle);
  return after?{...edit,category:after.edit.category,key:after.edit.key}:edit;
 })}};
 return {base,next,sections:['geometry']};
}

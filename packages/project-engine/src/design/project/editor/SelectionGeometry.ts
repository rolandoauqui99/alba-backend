import { entityKey, type EntityRef, type GeometryEntity } from '@app-alba/editor-core';
import { entityLayer } from '../drawingLayers.js';
import type { ProjectDocument } from '../ProjectDocument.js';
import { entityLayerId, projectEditor, type ProjectEditorEntity } from './ProjectEditor.js';

export function selectionGeometry(document:ProjectDocument,hiddenLayers:readonly string[]=[],visible:(entity:ProjectEditorEntity)=>boolean=()=>true):readonly (GeometryEntity&{ref:EntityRef})[]{
 return projectEditor.entities(document).flatMap(entity=>{
  if(!entity.contour||!visible(entity))return [];
  const source=entity.properties.find(p=>p.key==='layer')?.value;
  const layer=entityLayer(document.settings,entityLayerId(entity),typeof source==='string'?source:'0');
  return [{id:entityKey(entity.ref),ref:entity.ref,category:entity.ref.kind,layer,...entity.contour,hidden:hiddenLayers.includes(layer)}];
 });
}
export function selectionGeometryRefs(entities:readonly (GeometryEntity&{ref:EntityRef})[],ids:readonly string[]):readonly EntityRef[]{const wanted=new Set(ids);return entities.filter(entity=>wanted.has(entity.id)).map(entity=>entity.ref);}

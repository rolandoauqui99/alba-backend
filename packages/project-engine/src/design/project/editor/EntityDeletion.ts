import type {ProjectDocument,ProjectSettings} from '../ProjectDocument.js';
import {entityKey,type EntityRef} from './EditorContracts.js';
import {chainedTransaction,projectEditor,type EditorTransaction} from './ProjectEditor.js';
import {drawingLayerEntities} from '../selectionDrawingLayers.js';
import {drawingLayerId,lockedLayerNames} from '../drawingLayers.js';
import {deleteDrawingObjects} from '../geometry.js';
import {withoutDrawnSlabContours} from '../slabPanels.js';
/** Source drawing objects and detected slab panels go together: a panel is known by the contour its walls give it. */
function deletionTargets(document:ProjectDocument,refs:readonly EntityRef[],lockedLayers:readonly string[]=[]):readonly EntityRef[]|undefined {
 const unique=[...new Map(refs.map(ref=>[drawingLayerId(ref),ref])).values()];
 if(!unique.length||unique.some(ref=>ref.kind!=='object'&&ref.kind!=='slab'))return undefined;
 const bindings=new Map(drawingLayerEntities(document).map(e=>[e.id,e]));
 const locked=new Set(lockedLayerNames(document.settings,lockedLayers));
 if(unique.some(ref=>!bindings.has(drawingLayerId(ref))||locked.has(bindings.get(drawingLayerId(ref))!.layer)))return undefined;
 return unique;
}
function drawingDeletion(base:ProjectSettings,targets:readonly EntityRef[]):EditorTransaction {
 const handles=targets.filter(ref=>ref.kind==='object').map(ref=>ref.id);
 const slabs=targets.filter(ref=>ref.kind==='slab').map(ref=>ref.id);
 const next=withoutDrawnSlabContours({...base,planEdits:handles.length?deleteDrawingObjects(base,handles):base.planEdits,...(slabs.length?{deletedSlabPanels:[...new Set([...(base.deletedSlabPanels??[]),...slabs])]}:{})},slabs);
 return {base,next,sections:['geometry']};
}
/** What a deletion would do, checked in full before anything changes; undefined if any of it is refused. */
function deletionSteps(document:ProjectDocument,refs:readonly EntityRef[],lockedLayers:readonly string[]):readonly ((settings:ProjectSettings)=>EditorTransaction)[]|undefined {
 const entities=new Map(projectEditor.entities(document).map(entity=>[entityKey(entity.ref),entity]));
 const unique=[...new Map(refs.map(ref=>[entityKey(ref),ref])).values()];
 if(!unique.length)return undefined;
 const removalOf=(ref:EntityRef)=>entities.get(entityKey(ref))?.reference?.remove;
 const drawing=unique.filter(ref=>!removalOf(ref));
 const targets=drawing.length?deletionTargets(document,drawing,lockedLayers):[];
 if(!targets)return undefined;
 return [...unique.flatMap(ref=>removalOf(ref)??[]),...(targets.length?[(settings:ProjectSettings)=>drawingDeletion(settings,targets)]:[])];
}
export function canDeleteEntities(document:ProjectDocument,refs:readonly EntityRef[],lockedLayers:readonly string[]=[]):boolean{return !!deletionSteps(document,refs,lockedLayers);}
export function prepareEntityDeletion(document:ProjectDocument,refs:readonly EntityRef[],lockedLayers:readonly string[]=[]):EditorTransaction|undefined {
 const steps=deletionSteps(document,refs,lockedLayers);
 return steps?chainedTransaction(document.settings,steps):undefined;
}

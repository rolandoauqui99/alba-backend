import {ribbedWeight} from '../slabs/slabSizing.js';
import {assignedMaterial} from '@app-alba/structural-core/materials/MaterialCatalog';
import {assignDrawingLayer,drawingLayerId,drawingLayers} from '../drawingLayers.js';
import {tributaryLayerId} from '../tributaryLayers.js';
import {defaultFixedSide,withWallThickness} from '../wallThickness.js';
import {bondBeams} from '../bondBeams.js';
import type {ProjectDocument,ProjectSettings,InputSection} from '../ProjectDocument.js';
import type {Selection} from '../workspaceStore.js';
import {planObjects,objectStateFrom,withObjectEdit,objectNameError} from '../geometry.js';
import {behaviorOf} from '../planCatalog.js';
import {resizedLength,resizedThickness,movedObject,renamedObject} from '../objectEditing.js';
import {planPanels,slabPanelLayer,withSlabRegime,slabEditSection,withSlabContourEdits} from '../slabPanels.js';
import {currentJobRecords} from '../jobs.js';
import {contourPerimeter} from '../../workspace/planGeometry.js';
import {EditorRegistry,BulkEditService,SelectionController,SimilarSelectionService} from './EditorServices.js';
import {entityKey,type EntityRef,type EditorEntity,type EditorProperty,type PropertyValue} from './EditorContracts.js';
import type {Point} from '@app-alba/editor-core';
import {referenceEntities} from '../references/referenceEntities.js';
import {lintelDepthOf,sillHeightOf} from '@app-alba/analysis-core';
import {withLintelDepth,withSillHeight} from '../objectHeights.js';

export const tributaryEntityRef=(runId:string,index:number):EntityRef=>({kind:'tributary',id:`${runId}/${index}`});

type SingleSelection=Exclude<Selection,undefined|{kind:'multiple'}>;
/** What a reference of the plan can do now: what its state forbids is absent. Having it says the entity is no drawing. */
export interface ReferenceCapabilities {
 remove?(base:ProjectSettings):EditorTransaction;
 move?:{outline():{points:readonly Point[];closed:boolean}|undefined;translate(base:ProjectSettings,delta:Point,lockedLayers:readonly string[]):EditorTransaction};
}
export interface ProjectEditorEntity extends EditorEntity<ProjectDocument> {/** Set when several entities answer to one layer entry. */layerId?:string;contour?:{points:readonly {x:number;y:number}[];closed:boolean};selection:SingleSelection;matches(selection:Selection):boolean;reference?:ReferenceCapabilities}
const number=(key:string,label:string,value:number|undefined,dimension:EditorProperty['dimension'],editable=false,comparable=false):EditorProperty=>({key,label,value,type:'number',...(dimension?{dimension}:{}),editable,comparable});
const text=(key:string,label:string,value:string,comparable=false):EditorProperty=>({key,label,value,type:'text',editable:false,comparable});
/** What one object gives another when their properties are matched. */
const matchable=(property:EditorProperty):EditorProperty=>({...property,matchable:true});
const replaceSettings=(document:ProjectDocument,settings:ProjectSettings):ProjectDocument=>({...document,settings});

export const entityLayerId=(entity:ProjectEditorEntity):string=>entity.layerId??drawingLayerId(entity.ref);

function drawingEntities(document:ProjectDocument):ProjectEditorEntity[]{
 return planObjects(document.settings).filter(item=>item.category!=='slab'&&!item.excluded).map(item=>{
  const object=objectStateFrom(item),behavior=behaviorOf(object.category),measure=object.measure;
  const alongX=measure?Math.abs(measure.axis.x)>=Math.abs(measure.axis.y):true;
  const layers=drawingLayers(document.settings).layers.map(layer=>({value:layer.name,label:layer.name}));
  const properties:EditorProperty[]=[text('type','Tipo',behavior?.title??(object.closed?'Contorno':'Curva'),true),text('name','Nombre',object.name),
   // The layer it is drawn on: chosen among the plan's, or kept as read when that layer is not among them.
   layers.some(layer=>layer.value===object.layer)?matchable({key:'layer',label:'Capa',type:'choice',value:object.layer,editable:true,comparable:true,options:layers}):text('layer','Capa',object.layer,true),number('area','Área',object.closed?object.area:undefined,'area'),number('perimeter',object.closed?'Perímetro':'Longitud de contorno',object.perimeter,'length'),number('x','X',object.center.x,'length',!!behavior),number('y','Y',object.center.y,'length',!!behavior)];
  if(behavior){
   properties[1]={...properties[1]!,editable:true,bulkEditable:false};
   if(measure){
    if(object.category==='column')properties.push(matchable(number('widthX','Ancho X',alongX?measure.length:measure.thickness,'length',true,true)),matchable(number('widthY','Ancho Y',alongX?measure.thickness:measure.length,'length',true)));
    else properties.push(number('length','Longitud',measure.length,'length',true),matchable(number('thickness','Espesor',measure.thickness,'length',true,true)));
   }
   // A wall takes it from its layer; a lintel or a sill, spanning between two walls, from the axis it is measured along.
   const direction=object.direction??((object.category==='lintel'||object.category==='sill')&&measure?(alongX?'x':'y'):undefined);
   if(direction)properties.push(text('direction','Dirección',direction.toUpperCase(),true));
   if(object.category==='sill')properties.push(matchable(number('sillHeight','Altura',sillHeightOf(object.handle,document.settings.building.typicalFloor),'length',true,true)));
   if(object.category==='lintel')properties.push(matchable(number('lintelDepth','Peralte',lintelDepthOf(object.handle,document.settings.building.typicalFloor.lintelDepths),'length',true,true)));
  }
  return {contour:{points:object.points,closed:object.closed},ref:{kind:'object',id:object.handle},label:object.name,selection:{kind:'object',handle:object.handle},matches:selection=>selection?.kind==='object'?selection.handle===object.handle:selection?.kind==='wall'&&object.category==='wall'&&selection.id.trim().toUpperCase()===object.name.toUpperCase(),properties,
   ...(behavior?{apply:(current:ProjectDocument,patch:Readonly<Record<string,PropertyValue>>)=>{
    // As the document has it now: in a selection, what was applied before it may have moved it already.
    const latest=planObjects(current.settings).find(entry=>entry.handle===item.handle),now=latest?objectStateFrom(latest):object,size=now.measure;
    const acrossX=size?Math.abs(size.axis.x)>=Math.abs(size.axis.y):true;
    const geometryKeys=['x','y','length','thickness','widthX','widthY'];
    if(now.excluded&&patch.included!==true&&geometryKeys.some(key=>Object.hasOwn(patch,key)))throw new Error(now.name+': incluye el objeto antes de modificar su geometría.');
    let edit=now.edit;
    if(size){
     const length=typeof patch.length==='number'?patch.length:typeof patch[acrossX?'widthX':'widthY']==='number'?patch[acrossX?'widthX':'widthY'] as number:size.length;
     const thickness=typeof patch.thickness==='number'?patch.thickness:typeof patch[acrossX?'widthY':'widthX']==='number'?patch[acrossX?'widthY':'widthX'] as number:size.thickness;
     if(!behavior.fits(length,thickness))throw new Error(now.name+': dimensiones incompatibles.');
     if(length!==size.length)edit=resizedLength(edit,{...size,thickness},length,'center',behavior.fits);
     if(thickness!==size.thickness&&now.category!=='wall')edit=resizedThickness(edit,{...size,length},thickness,behavior.thicknessSides(size)[0]![0],behavior.fits);
    }
    if(typeof patch.x==='number'||typeof patch.y==='number')edit=movedObject(edit,typeof patch.x==='number'?patch.x-now.center.x:0,typeof patch.y==='number'?patch.y-now.center.y:0);
    if(typeof patch.name==='string'){const error=objectNameError(current.settings,now,patch.name);if(error)throw new Error(error);edit=renamedObject(edit,patch.name);}
    if(typeof patch.included==='boolean'){const {excluded:_,...rest}=edit;edit=patch.included?rest:{...rest,excluded:true};}
    if(typeof patch.sillHeight==='number'&&!(patch.sillHeight>0))throw new Error(now.name+': la altura debe ser positiva.');
    if(typeof patch.lintelDepth==='number'&&!(patch.lintelDepth>0))throw new Error(now.name+': el peralte debe ser positivo.');
    const own=typeof patch.sillHeight==='number'?withSillHeight(current.settings,now.handle,patch.sillHeight):current.settings;
    const sill=typeof patch.lintelDepth==='number'?withLintelDepth(own,now.handle,patch.lintelDepth):own;
    const raised=typeof patch.layer==='string'&&patch.layer!==now.layer?assignDrawingLayer(sill,[now.handle],patch.layer):sill;
    const edited={...raised,planEdits:withObjectEdit(raised.planEdits,edit)};
    // Several walls at once follow the same rule as one: what they meet goes with them, and no wall changes its length.
    if(now.category!=='wall'||typeof patch.thickness!=='number'||!size||patch.thickness===size.thickness)return replaceSettings(current,edited);
    const followed={...edited,planEdits:withWallThickness(edited,now.handle,patch.thickness,defaultFixedSide(edited,now.handle)).planEdits};
    const contours=withSlabContourEdits(edited,followed);
    if(contours.conflict)throw new Error(now.name+': una losa quedaría igual a otra.');
    return replaceSettings(current,contours.settings);
   }}:{})};
 });
}
function slabEntities(document:ProjectDocument):ProjectEditorEntity[]{
 return planPanels(document.settings).map(panel=>{
  const assigned=document.settings.building.typicalFloor.slabAssignments?.find(item=>item.panelId===panel.id)?.regime;
  const regime=assigned?(assigned.type==='bidirectional'?'bidirectional':assigned.construction==='solid'?`solid-${assigned.spanDirection}`:assigned.spanDirection):undefined;
  return {contour:{points:panel.points,closed:true},ref:{kind:'slab',id:panel.id},label:panel.label,selection:{kind:'slab',id:panel.id},matches:selection=>selection?.kind==='slab'&&selection.id===panel.id,
   properties:[text('type','Tipo','Losa',true),text('name','Nombre',panel.label),text('layer','Capa',slabPanelLayer(document.settings,panel),true),number('area','Área',panel.area,'area'),number('perimeter','Perímetro',panel.perimeter,'length'),number('thickness','Espesor',assigned?.thickness,'length',true,true),{key:'regime',label:'Régimen',type:'choice',value:regime,editable:true,comparable:true,options:[{value:'bidirectional',label:'Bidireccional'},{value:'x',label:'Unidireccional X'},{value:'y',label:'Unidireccional Y'},{value:'solid-x',label:'Maciza unidireccional X'},{value:'solid-y',label:'Maciza unidireccional Y'}]},{...number('selfWeight','Peso propio',assigned?.type==='unidirectional'?assigned.selfWeightPerArea:undefined,'areaLoad',true),requires:{key:'regime',values:['x','y']}}],
   apply:(current,patch)=>{
    // An aligerado given a thickness weighs what E.020 Anexo 1 gives for it, unless a weight is given too.
    const mode=patch.regime??regime,thickness=patch.thickness??assigned?.thickness,ribbedMode=mode==='x'||mode==='y',fresh=patch.thickness!==undefined||patch.regime!==undefined&&assigned?.type!=='unidirectional';
    const weight=patch.selfWeight??(ribbedMode&&fresh&&typeof thickness==='number'&&thickness>0?ribbedWeight(thickness):assigned?.type==='unidirectional'?assigned.selfWeightPerArea:ribbedMode&&typeof thickness==='number'&&thickness>0?ribbedWeight(thickness):undefined);
    if(typeof thickness!=='number'||!Number.isFinite(thickness)||thickness<=0)throw new Error(panel.label+': define un espesor positivo.');
    if(mode!=='bidirectional'&&mode!=='x'&&mode!=='y'&&mode!=='solid-x'&&mode!=='solid-y')throw new Error(panel.label+': define el régimen.');
    // A solid one-way slab weighs what its concrete does; an aligerado, what is set for it.
    if(mode==='solid-x'||mode==='solid-y'){const next=withSlabRegime(current.settings,panel.id,{type:'unidirectional',construction:'solid',spanDirection:mode==='solid-x'?'x':'y',thickness,selfWeightPerArea:assignedMaterial(current.settings.materials,'concrete').specificWeight*thickness});return replaceSettings(current,next);}
    if(mode!=='bidirectional'&&(typeof weight!=='number'||!Number.isFinite(weight)||weight<=0))throw new Error(panel.label+': define el peso propio superficial.');
    const next=withSlabRegime(current.settings,panel.id,mode==='bidirectional'?{type:'bidirectional',thickness}:{type:'unidirectional',spanDirection:mode,thickness,selfWeightPerArea:weight as number});
    return replaceSettings(current,next);
   }};
 });
}
function resultEntities(document:ProjectDocument):ProjectEditorEntity[]{
 const record=currentJobRecords(document).verification??currentJobRecords(document).metering;
 return (record?.data.plan?.tributary??[]).map((cell,index)=>({contour:{points:cell.points,closed:true},ref:tributaryEntityRef(record!.runId,index),layerId:tributaryLayerId(document.settings,cell.supportTag),label:`Área ${index+1}`,selection:{kind:'tributary',index,runId:record!.runId},matches:selection=>selection?.kind==='tributary'&&selection.runId===record!.runId&&selection.index===index,properties:[text('type','Tipo','Área tributaria',true),text('receiver','Elemento receptor',cell.supportTag,true),number('area','Área',cell.area,'area'),number('perimeter','Perímetro',contourPerimeter(cell.points),'length')]}));
}
function bondBeamEntities(document:ProjectDocument):ProjectEditorEntity[]{
 return bondBeams(document.settings).map(beam=>({ref:{kind:'bond-beam',id:beam.id},label:beam.label,selection:{kind:'bond-beam',id:beam.id,levelId:beam.levelId},matches:selection=>selection?.kind==='bond-beam'&&selection.id===beam.id,properties:[text('type','Tipo','Solera',true),text('name','Nombre',beam.label),text('layer','Capa',beam.layer,true),text('level','Nivel',beam.levelId,true),number('area','Área',beam.area,'area'),number('perimeter','Perímetro',beam.perimeter,'length'),number('length','Longitud',beam.measure?.length,'length'),{...number('thickness','Ancho',beam.measure?.thickness,'length'),comparable:true},number('height','Altura',beam.height,'length'),...(beam.direction?[text('direction','Dirección',beam.direction.toUpperCase(),true)]:[])]}));
}
export const projectEditor=new EditorRegistry<ProjectDocument,ProjectEditorEntity>([drawingEntities,slabEntities,resultEntities,bondBeamEntities,referenceEntities],document=>document);
export const selectionController=new SelectionController();
export const similarSelection=new SimilarSelectionService();
const bulkEditor=new BulkEditService(projectEditor);

export function editorSelectionRefs(document:ProjectDocument,selection:Selection):readonly EntityRef[]{
 return refsAmong(projectEditor.entities(document),selection);
}
function refsAmong(entities:readonly ProjectEditorEntity[],selection:Selection):readonly EntityRef[]{
 if(!selection||selection.kind==='level'||selection.kind==='density')return [];
 if(selection.kind==='multiple'){const keys=new Set(entities.map(entity=>entityKey(entity.ref)));return selection.items.filter(ref=>keys.has(entityKey(ref)));}
 const entity=entities.find(entity=>entity.matches(selection));return entity?[entity.ref]:[];
}
/**
 * Whether what a row, a mark or any other view stands for is within the selection: all its objects among those
 * selected, on the selection's level when both name one. What is no object of the plan, a level or a wall known by
 * name only, is within it when it is the very one selected.
 */
export function selectionMatcher(document:ProjectDocument,selection:Selection):(candidate:Selection)=>boolean{
 if(!selection)return()=>false;
 const entities=projectEditor.entities(document),chosen=new Set(refsAmong(entities,selection).map(entityKey));
 const level=(candidate:NonNullable<Selection>)=>!('levelId' in candidate)||!candidate.levelId||!('levelId' in selection)||!selection.levelId||candidate.levelId===selection.levelId;
 const bare=(value:NonNullable<Selection>)=>JSON.stringify(Object.entries(value).filter(([key])=>key!=='levelId').sort(([a],[b])=>a.localeCompare(b)));
 return candidate=>{
  if(!candidate||!level(candidate))return false;
  const refs=refsAmong(entities,candidate);
  return refs.length?refs.every(ref=>chosen.has(entityKey(ref))):bare(candidate)===bare(selection);
 };
}
export function selectionFromRefs(document:ProjectDocument,refs:readonly EntityRef[],levelId?:string):Selection {
 const known=new Map(projectEditor.entities(document).map(entity=>[entityKey(entity.ref),entity]));
 const items=[...new Map(refs.filter(ref=>known.has(entityKey(ref))).map(ref=>[entityKey(ref),ref])).values()];
 if(!items.length)return undefined;
 if(items.length>1)return {kind:'multiple',items,...(levelId?{levelId}:{})};
 return {...known.get(entityKey(items[0]!))!.selection,...(levelId?{levelId}:{})};
}
export interface EditorSnapshot {autoDetectSlabs?:ProjectSettings['autoDetectSlabs'];structuralRoles?:ProjectSettings['structuralRoles'];sources?:ProjectSettings['building']['typicalFloor']['sources'];deletedSlabPanels?:ProjectSettings['deletedSlabPanels'];planEdits:ProjectSettings['planEdits'];slabAssignments:ProjectSettings['building']['typicalFloor']['slabAssignments'];references?:ReferenceSnapshot;objectMaterials?:ProjectSettings['materials']['elements'];drawing?:DrawingSnapshot}
/** The parts of the plan an edit may change besides its objects: all restored together by undo. */
export type ReferenceSnapshot=Pick<ProjectSettings,typeof REFERENCE_KEYS[number]>;
const REFERENCE_KEYS=['grids','gridConstraints','dimensions','frameSections','elementTypes','objectTypes','objectRelations','openings','stairs','objectLevels','views','viewLayout'] as const;
const referenceSnapshot=(settings:ProjectSettings):ReferenceSnapshot=>Object.fromEntries(REFERENCE_KEYS.flatMap(key=>settings[key]===undefined?[]:[[key,settings[key]]]));
/** The drawing beneath the plan, held only by the edits that change it, so that undoing any other edit never reverts an import. */
export type DrawingSnapshot=Partial<Pick<ProjectSettings,typeof DRAWING_KEYS[number]>>;
const DRAWING_KEYS=['geometry','drawingLayers'] as const;
const drawingOf=(settings:ProjectSettings,keys:readonly (typeof DRAWING_KEYS[number])[]):DrawingSnapshot=>Object.fromEntries(keys.map(key=>[key,settings[key]]));
/** What undoing a transaction restores. */
export function transactionSnapshot({base,next}:EditorTransaction):EditorSnapshot {
 const changed=DRAWING_KEYS.filter(key=>base[key]!==next[key]);
 return {...editorSnapshot(base),...(changed.length?{drawing:drawingOf(base,changed)}:{})};
}
/** The state to go back to from an entry undone or redone: the same parts of the project it holds. */
export function counterSnapshot(settings:ProjectSettings,entry:EditorSnapshot):EditorSnapshot {
 return {...editorSnapshot(settings),...(entry.drawing?{drawing:drawingOf(settings,Object.keys(entry.drawing) as (typeof DRAWING_KEYS[number])[])}:{})};
}
export interface EditorHistoryEntry {kind:'entities';snapshot:EditorSnapshot;sections:readonly InputSection[]}
export interface EditorTransaction {base:ProjectSettings;next:ProjectSettings;sections:readonly InputSection[]}
/** Steps applied one after the other as one edit: undone at once, and nothing of it if one is refused. */
export function chainedTransaction(base:ProjectSettings,steps:readonly ((settings:ProjectSettings)=>EditorTransaction)[]):EditorTransaction {
 let next=base;const sections=new Set<InputSection>();
 for(const step of steps){const transaction=step(next);next=transaction.next;transaction.sections.forEach(section=>sections.add(section));}
 return {base,next,sections:[...sections]};
}
export const editorSnapshot=(settings:ProjectSettings):EditorSnapshot=>({...(settings.autoDetectSlabs===undefined?{}:{autoDetectSlabs:settings.autoDetectSlabs}),structuralRoles:settings.structuralRoles,sources:settings.building.typicalFloor.sources,deletedSlabPanels:settings.deletedSlabPanels,planEdits:settings.planEdits,slabAssignments:settings.building.typicalFloor.slabAssignments,references:referenceSnapshot(settings),...(settings.materials.elements?{objectMaterials:settings.materials.elements}:{})});
export function restoreEditorSnapshot(settings:ProjectSettings,snapshot:EditorSnapshot):ProjectSettings {
 const {slabAssignments:_,...floor}=settings.building.typicalFloor;
 const {structuralRoles:_roles,deletedSlabPanels:discard,autoDetectSlabs:_autoDetect,...kept}=settings;
 const base=Object.fromEntries(Object.entries(kept).filter(([key])=>!snapshot.references||!(REFERENCE_KEYS as readonly string[]).includes(key))) as typeof kept;
 const {elements:_elements,...catalog}=settings.materials;
 return {...base,...snapshot.drawing,...snapshot.references,...(snapshot.references?{materials:snapshot.objectMaterials?{...catalog,elements:snapshot.objectMaterials}:catalog}:{}),...(snapshot.autoDetectSlabs===undefined?{}:{autoDetectSlabs:snapshot.autoDetectSlabs}),...(snapshot.structuralRoles?{structuralRoles:snapshot.structuralRoles}:{}),...(snapshot.deletedSlabPanels?{deletedSlabPanels:snapshot.deletedSlabPanels}:{}),planEdits:snapshot.planEdits,building:{...settings.building,typicalFloor:{...floor,...(snapshot.sources?{sources:snapshot.sources}:{}),...(snapshot.slabAssignments?{slabAssignments:snapshot.slabAssignments}:{})}}};
}
export function prepareEntityEdit(document:ProjectDocument,refs:readonly EntityRef[],patch:Readonly<Record<string,PropertyValue>>):EditorTransaction {
 const next=bulkEditor.prepare(document,refs,patch).settings;
 const sections:InputSection[]=[];
 if(next.planEdits!==document.settings.planEdits||next.building.typicalFloor.sillHeights!==document.settings.building.typicalFloor.sillHeights||next.building.typicalFloor.lintelDepths!==document.settings.building.typicalFloor.lintelDepths)sections.push('geometry');
 if(next.building.typicalFloor.slabAssignments!==document.settings.building.typicalFloor.slabAssignments){const section=slabEditSection(document.settings,next);if(!sections.includes(section))sections.push(section);}
 if(next.drawingLayers!==document.settings.drawingLayers)sections.push('presentation');
 return {base:document.settings,next,sections};
}

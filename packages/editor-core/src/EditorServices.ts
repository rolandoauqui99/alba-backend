import {entityKey,type EntityRef,type EditorEntity,type EntityProvider,type PropertyValue,type CommonProperty,type EditorProperty} from './EditorContracts.js';

export function samePropertyValue(a:PropertyValue,b:PropertyValue):boolean {
 return typeof a==='number'&&typeof b==='number'?a===b||Math.abs(a-b)<=1e-6*Math.max(Math.abs(a),Math.abs(b)):a===b;
}
/** Providers own their object knowledge; discovery and common-property inspection do not. */
export class EditorRegistry<C,E extends EditorEntity<C>=EditorEntity<C>> {
 /** Reuse is opt-in: the caller supplies an immutable snapshot identity. */
 private readonly snapshots=new WeakMap<object,readonly E[]>();
 constructor(private readonly providers:readonly EntityProvider<C,E>[],private readonly snapshotKey?:(context:C)=>object){}
 entities(context:C):readonly E[]{
  const key=this.snapshotKey?.(context),cached=key?this.snapshots.get(key):undefined;
  if(cached)return cached;
  const entities=this.providers.flatMap(provider=>[...provider(context)]),ids=new Set<string>();
  for(const entity of entities){const key=entityKey(entity.ref);if(ids.has(key))throw new Error('Identificador de entidad duplicado.');ids.add(key);}
  if(key)this.snapshots.set(key,entities);
  return entities;
 }
 selected(context:C,refs:readonly EntityRef[]):readonly E[]{
  const entities=new Map(this.entities(context).map(entity=>[entityKey(entity.ref),entity]));
  return [...new Map(refs.map(ref=>[entityKey(ref),ref])).values()].map(ref=>{const entity=entities.get(entityKey(ref));if(!entity)throw new Error('La selección contiene una entidad que ya no existe.');return entity;});
 }
 common(entities:readonly E[]):readonly CommonProperty[]{
  if(!entities.length)return [];
  return entities[0]!.properties.flatMap(property=>{
   const matches=entities.map(entity=>entity.properties.find(candidate=>candidate.key===property.key));
   if(matches.some(candidate=>!candidate||candidate.type!==property.type||candidate.dimension!==property.dimension||JSON.stringify(candidate.options)!==JSON.stringify(property.options)))return [];
   return [{...property,editable:matches.every(candidate=>candidate!.editable&&(entities.length===1||candidate!.bulkEditable!==false)),mixed:matches.some(candidate=>!samePropertyValue(property.value,candidate!.value))}];
  });
 }
}
export class SelectionController {
 toggle(current:readonly EntityRef[],target:EntityRef):readonly EntityRef[]{
  const key=entityKey(target);return current.some(ref=>entityKey(ref)===key)?current.filter(ref=>entityKey(ref)!==key):[...current,target];
 }
}
export class SimilarSelectionService {
 find<C>(entities:readonly EditorEntity<C>[],seed:EditorEntity<C>,criteria:readonly string[]):readonly EntityRef[]{
  if(!criteria.length)throw new Error('Selecciona al menos un criterio.');
  const expected=criteria.map(key=>{const property=seed.properties.find(property=>property.key===key&&property.comparable);if(!property)throw new Error('Criterio no disponible: '+key);return property;});
  return entities.filter(entity=>expected.every(property=>{const actual=entity.properties.find(candidate=>candidate.key===property.key);return actual?.type===property.type&&samePropertyValue(actual.value,property.value);})).map(entity=>entity.ref);
 }
}
function validateValue(property:EditorProperty,value:PropertyValue){
 if(property.type==='number'&&(typeof value!=='number'||!Number.isFinite(value)))throw new Error(property.label+': introduce un número finito.');
 if(property.type==='boolean'&&typeof value!=='boolean')throw new Error(property.label+': valor inválido.');
 if(property.type==='text'&&typeof value!=='string')throw new Error(property.label+': texto inválido.');
 if(property.type==='choice'&&!property.options?.some(option=>option.value===value))throw new Error(property.label+': opción inválida.');
}
/** What one entity gives another: its matchable values the other can take, of the keys asked or all, where they differ. */
export class MatchPropertiesService {
 patch<C>(source:EditorEntity<C>,target:EditorEntity<C>,keys?:readonly string[]):Readonly<Record<string,PropertyValue>>{
  const patch:Record<string,PropertyValue>={};
  for(const property of source.properties){
   if(!property.matchable||!property.editable||(keys&&!keys.includes(property.key)))continue;
   const own=target.properties.find(candidate=>candidate.key===property.key);
   if(own?.editable&&own.matchable&&own.type===property.type&&!samePropertyValue(own.value,property.value)&&(own.type!=='choice'||own.options?.some(option=>option.value===property.value)))patch[property.key]=property.value;
  }
  return patch;
 }
 /** The matchable properties a source can give, for the engineer to choose among. */
 offered<C>(source:EditorEntity<C>):readonly EditorProperty[]{return source.properties.filter(property=>property.matchable&&property.editable);}
}
/** Prepares on immutable values; no caller state changes unless the whole operation succeeds. */
export class BulkEditService<C,E extends EditorEntity<C>=EditorEntity<C>> {
 constructor(private readonly registry:EditorRegistry<C,E>){}
 prepare(context:C,refs:readonly EntityRef[],patch:Readonly<Record<string,PropertyValue>>):C {
  const entities=this.registry.selected(context,refs);
  if(!entities.length)throw new Error('Selecciona al menos una entidad.');
  const common=this.registry.common(entities);
  for(const [key,value] of Object.entries(patch)){
   const property=common.find(property=>property.key===key&&property.editable);
   if(!property)throw new Error('La propiedad no es editable en toda la selección: '+key);
   validateValue(property,value);
   for(const entity of entities){
    const requirement=entity.properties.find(property=>property.key===key)!.requires;
    if(requirement){const actual=Object.hasOwn(patch,requirement.key)?patch[requirement.key]:entity.properties.find(property=>property.key===requirement.key)?.value;if(!requirement.values.includes(actual))throw new Error(entity.label+': '+property.label+' no corresponde al régimen seleccionado.');}
   }
  }
  if(!Object.keys(patch).length||entities.every(entity=>Object.entries(patch).every(([key,value])=>entity.properties.find(property=>property.key===key)?.value===value)))return context;
  let next=context;
  for(const entity of entities){if(!entity.apply)throw new Error(entity.label+': solo lectura.');next=entity.apply(next,patch);}
  this.registry.selected(next,refs); // Never leave a selected panel referring to a changed contour.
  return next;
 }
}

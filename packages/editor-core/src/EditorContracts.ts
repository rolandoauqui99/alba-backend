/** Editor contracts are independent of object geometry, solvers, norms and React. */
export interface EntityRef {kind:string;id:string}
export type PropertyValue=number|string|boolean|undefined;
export interface EditorProperty {
 key:string;label:string;type:'number'|'text'|'choice'|'boolean';value:PropertyValue;
 dimension?:'length'|'area'|'areaLoad';editable:boolean;bulkEditable?:boolean;comparable?:boolean;
 /** What one entity can give another, as what it is made of rather than where it stands; it must be editable. */
 matchable?:boolean;
 options?:readonly {value:string;label:string}[];
 requires?:{key:string;values:readonly PropertyValue[]};
}
export interface EditorEntity<C> {
 ref:EntityRef;label:string;properties:readonly EditorProperty[];
 apply?(context:C,patch:Readonly<Record<string,PropertyValue>>):C;
}
export type EntityProvider<C,E extends EditorEntity<C>=EditorEntity<C>>=(context:C)=>readonly E[];
export interface CommonProperty extends EditorProperty {mixed:boolean}
export const entityKey=(ref:EntityRef):string=>JSON.stringify([ref.kind,ref.id]);

import type {ProjectSettings} from './ProjectDocument.js';
import {roleLayers} from './planDefinitions.js';
/** Project input adapter: role overrides move analytical membership, never visual layers. */
export function roleGeometry(settings:ProjectSettings){
 const geometry=settings.geometry;if(!geometry)return undefined;
 const overrides=settings.structuralRoles;if(!overrides||!Object.keys(overrides).length)return geometry;
 const roles=roleLayers(settings.building),layers:Record<string,typeof geometry.layers[string][number][]>=Object.fromEntries(Object.entries(geometry.layers).map(([name,items])=>[name,items.filter(item=>!overrides[item.handle])]));
 for(const items of Object.values(geometry.layers))for(const item of items){const role=overrides[item.handle];if(!role)continue;const target=roles.find(r=>r.role===role)?.layers[0]??'__EDITOR_REFERENCE';(layers[target]??=[]).push(item);}
 return {...geometry,layers};
}
export function roleCreated(settings:ProjectSettings){return settings.planEdits.created.map(object=>settings.structuralRoles?.[object.handle]?{...object,role:settings.structuralRoles[object.handle]!}:object);}

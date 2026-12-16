import type {ProjectSettings} from './ProjectDocument.js';
/** Private analysis projection; never a user drawing layer. */
export function slabAnalysisLayer(settings:ProjectSettings):string {
 let name='__ALBA_ACTIVE_SLAB_PANELS';
 while(Object.keys(settings.geometry?.layers??{}).some(n=>n.toLowerCase()===name.toLowerCase()))name+='_';
 return name;
}

/** Explicit projection also prevents downstream solvers from inferring disabled panels. */
export function materializeSlabPanels(settings:ProjectSettings):boolean {return !!settings.deletedSlabPanels?.length||settings.autoDetectSlabs===false;}

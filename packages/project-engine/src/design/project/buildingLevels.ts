import {currentSlabBuilding} from './slabPanels.js';
import type {ProjectSettings} from './ProjectDocument.js';
/** Shared physical storey extents for derived entities and scene adapters. */
export function physicalLevels(settings:ProjectSettings){
 const thickness=Math.max(0,...((settings.deletedSlabPanels?.length?currentSlabBuilding(settings):settings.building).typicalFloor.slabAssignments??[]).map(a=>a.regime.thickness??0));
 let bottom=0;
 return settings.building.levels.map(level=>{const top=level.elevation??bottom+level.wallHeight+thickness;const result={level,bottom,top,bondBeamDepth:level.bondBeamDepth??thickness};bottom=top;return result;});
}

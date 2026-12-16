import {NO_PLAN_EDITS} from '@app-alba/analysis-core/geometry/ProjectGeometry';
import type {AreaWeightItem} from '@app-alba/analysis-core';
import type {ProjectGeometry} from '../../shared/contracts.js';
import type {ProjectSettings} from './ProjectDocument.js';
import {localImport} from './localCoordinates.js';
import {drawingLayers} from './drawingLayers.js';

/** Keep general load definitions, never assignments measured or targeted on the old model. */
function generalAreaLoads(items:readonly AreaWeightItem[]|undefined){return items?.filter(item=>!item.targets?.tags?.length).map(({additionalAreas:_,...item})=>item);}
/** A new import has its own origin, entities and visual catalog. Project-wide settings survive. */
export function freshGeometryImport(previous:ProjectSettings,incoming:ProjectGeometry):ProjectSettings {
 const {structuralRoles:_roles,geometry:_g,deletedSlabPanels:_d,drawingLayers:_l,importedLayerStyles:_s,...general}=previous;
 const {slabAssignments:_,...floor}=previous.building.typicalFloor;
 const {wallCoatings:_c,areaWeights:areas,roof,...building}=previous.building;
 const {sourceLayerStyles,...snapshot}=incoming;
 const settings:ProjectSettings={...general,slabConfigurationVersion:2,planEdits:NO_PLAN_EDITS,building:{...building,levels:building.levels.map(({elevation:_,bondBeamDepth:__,...level})=>level),typicalFloor:floor,...(areas?{areaWeights:generalAreaLoads(areas)!}:{}),...(roof?{roof:{...(roof.liveLoadPerArea===undefined?{}:{liveLoadPerArea:roof.liveLoadPerArea}),...(roof.areaWeights?{areaWeights:generalAreaLoads(roof.areaWeights)!}:{})}}:{})},...(sourceLayerStyles?{importedLayerStyles:sourceLayerStyles}:{})};
 const imported={...settings,geometry:localImport(settings,snapshot)};
 return {...imported,drawingLayers:drawingLayers(imported)};
}

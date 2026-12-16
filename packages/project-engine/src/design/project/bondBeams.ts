import type {ProjectSettings} from './ProjectDocument.js';
import {isOnLevel} from './objectLevels.js';
import {planObjects,measured} from './geometry.js';
import {placaHandles} from './objectMaterials.js';
import {physicalLevels} from './buildingLevels.js';
import {drawingLayerId,entityLayer} from './drawingLayers.js';
/** Bond beams inherit geometry from the wall and storey; their visual layer is independent. A concrete placa has none. */
export function bondBeams(settings:ProjectSettings){
 const placas=placaHandles(settings);
 const walls=planObjects(settings).filter(w=>w.category==='wall'&&!w.excluded&&w.closed&&!placas.has(w.handle));
 // A solera tops each wall on the storeys it stands on, not on others.
 return physicalLevels(settings).flatMap(({level,top,bondBeamDepth})=>bondBeamDepth>0?walls.filter(wall=>isOnLevel(settings,wall.handle,level.id)).map(wall=>{
  const id=level.id+'/'+wall.handle;
  return {id,levelId:level.id,wallHandle:wall.handle,wallName:wall.name,label:'S-'+wall.name,points:wall.points,closed:true as const,area:wall.area,perimeter:wall.perimeter,measure:measured(wall),...(wall.direction?{direction:wall.direction}:{}),height:bondBeamDepth,elevation:top-bondBeamDepth,top,layer:entityLayer(settings,drawingLayerId({kind:'bond-beam',id}),wall.layer)};
 }):[]);
}

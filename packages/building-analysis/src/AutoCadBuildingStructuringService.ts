import {planOutlineArea,type GeometryQuery} from '@app-alba/analysis-core';
import {MasonryVerificationUnitsAdapter} from '@app-alba/structural-core/verification/MasonryVerificationUnitsAdapter';
import {axialWallLengths} from '@app-alba/structural-core/axial/AxialLoadService';
import {e070_2006} from '@app-alba/peru-rne';
import {loadBuildingPlan,buildingSupports,planPoints} from './buildingGeometry.js';
import {resolveSeismicParameters,e070Zone} from './buildingSeismicParameters.js';
import type {BuildingStructuringInput,BuildingStructuringResult} from './types.js';
import {BUILDING_STRUCTURING_RESULT_VERSION} from './resultVersion.js';
import {placaFactors} from './ObjectMaterials.js';
/** Density and minimum thickness only: no tributary partition, mass, axial loads or sections. */
export class AutoCadBuildingStructuringService {
 static async calculate(source:GeometryQuery,input:BuildingStructuringInput):Promise<BuildingStructuringResult>{
  if(!input.levels.length||input.levels.some(level=>!level.id.trim()||!Number.isFinite(level.wallHeight)||level.wallHeight<=0)||new Set(input.levels.map(level=>level.id)).size!==input.levels.length)throw new Error('Niveles o alturas no válidos.');
  // The walls on some storey of the building: one on none of them (a stair box's, carried to the roof) counts in none.
  const storeys=new Set(input.levels.map(level=>level.id)),stands=(handle:string)=>!input.objectLevels?.[handle]||input.objectLevels[handle]!.some(id=>storeys.has(id));
  const {raw,columns:all}=await loadBuildingPlan(source,input),supports=buildingSupports(raw).filter(wall=>stands(wall.handle)),columns=all.filter(column=>stands(column.handle));
  if(!supports.length)throw new Error('No se encontraron muros en la planta.');
  const seismicParameters=resolveSeismicParameters(input),lengths=axialWallLengths(raw,columns,input.typicalFloor.contactTolerance??1e-3);
  // A concrete placa counts in the density with its thickness times Ec/Em (E.070 7.1.2b); the thickness check is masonry's alone.
  const placas=placaFactors(input),masonry=supports.filter(wall=>!placas.has(wall.handle));
  const walls=supports.map(wall=>({id:wall.handle,tag:wall.tag,direction:wall.category==='Muros X'?'x' as const:'y' as const,length:lengths.get(wall.handle)??wall.length,thickness:wall.thickness*(placas.get(wall.handle)??1),...(placas.has(wall.handle)?{ecEm:placas.get(wall.handle)!}:{})}));
  const area=planOutlineArea([...raw.geometry.walls,...raw.geometry.lintels,...raw.geometry.slabs].map(item=>item.geometry).concat(columns),raw.geometry.slabs.map(slab=>planPoints(slab.geometry)));
  const density=new MasonryVerificationUnitsAdapter().verifyDensity(walls,{floorArea:area,stories:input.levels.length,zoneFactor:seismicParameters.zoneFactor,useFactor:seismicParameters.useFactor,soilFactor:seismicParameters.soilFactor,areaConfirmed:true},{force:'kN',length:'m'});
  return {source:'autocad',calculationVersion:BUILDING_STRUCTURING_RESULT_VERSION,generatedAt:new Date().toISOString(),levels:input.levels.map((level,index)=>({id:level.id,index})),
   density:density.map(row=>({direction:row.direction,wallCount:row.wallCount,providedWallArea:row.providedWallArea,floorArea:row.floorArea,result:row.report,...(row.procedure?{procedure:row.procedure}:{}),contributions:walls.filter(wall=>wall.direction===row.direction).map(wall=>({tag:wall.tag,length:wall.length,thickness:wall.thickness,...(wall.ecEm===undefined?{}:{ecEm:wall.ecEm})}))})),
   thickness:input.levels.flatMap(level=>masonry.filter(wall=>!input.objectLevels?.[wall.handle]||input.objectLevels[wall.handle]!.includes(level.id)).map(wall=>({tag:wall.tag,levelId:level.id,direction:wall.category==='Muros X'?'x' as const:'y' as const,thickness:wall.thickness,clearHeight:level.wallHeight,result:e070_2006.minimumRequirements.checkWallThickness({seismicZone:e070Zone(seismicParameters.zone),clearHeightM:level.wallHeight,effectiveThicknessM:wall.thickness})}))),
   plan:{walls:raw.geometry.walls.map(wall=>({tag:wall.tag!.trim(),direction:wall.category==='wall-y'?'y' as const:'x' as const,points:planPoints(wall.geometry)})),lintels:raw.geometry.lintels.map(lintel=>planPoints(lintel.geometry)),columns:columns.map(planPoints),slabs:raw.geometry.slabs.map(slab=>planPoints(slab.geometry)),tributary:[]},seismicParameters,warnings:raw.warnings};
 }
}

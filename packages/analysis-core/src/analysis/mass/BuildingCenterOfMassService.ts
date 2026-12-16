import {BuildingWeightService} from './BuildingWeightService.js';
import {buildingMassProperties} from './MassProperties.js';
import type {GeometryQuery} from '../../contracts/GeometrySource.js';
import type {BuildingCenterOfMassOptions,BuildingCenterOfMassResult} from './buildingTypes.js';
import type {FloorMassGeometryLoadResult} from './FloorMassGeometrySource.js';
import type {TributaryAnalysisResult} from '../tributary/types.js';
/** Compatibility facade: weight calculation and spatial-property evaluation are separate services. */
export class BuildingCenterOfMassService {
 static calculateWeights=BuildingWeightService.calculate;
 static async calculate(query:GeometryQuery,options:BuildingCenterOfMassOptions,prepared?:{loaded:FloorMassGeometryLoadResult;tributary:TributaryAnalysisResult}):Promise<BuildingCenterOfMassResult>{
  return buildingMassProperties(await BuildingWeightService.calculate(query,options,prepared));
 }
}

import {FloorWeightService} from './FloorWeightService.js';
import {floorMassProperties} from './MassProperties.js';
import type {GeometryQuery} from '../../contracts/GeometrySource.js';
import type {FloorCenterOfMassOptions,FloorCenterOfMassResult} from './types.js';
import type {FloorMassGeometryLoadResult} from './FloorMassGeometrySource.js';
import type {TributaryAnalysisResult} from '../tributary/types.js';
/** Compatibility facade over independent weight and spatial-property services. */
export class FloorCenterOfMassService {
 static calculateWeights=FloorWeightService.calculate;
 static calculatePreparedWeights=FloorWeightService.calculatePrepared;
 static async calculate(query:GeometryQuery,options:FloorCenterOfMassOptions):Promise<FloorCenterOfMassResult>{return floorMassProperties(await FloorWeightService.calculate(query,options));}
 static calculatePrepared(loaded:FloorMassGeometryLoadResult,tributary:TributaryAnalysisResult,options:FloorCenterOfMassOptions):FloorCenterOfMassResult{return floorMassProperties(FloorWeightService.calculatePrepared(loaded,tributary,options));}
}

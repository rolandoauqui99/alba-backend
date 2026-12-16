import {RotationalMassInertia} from './RotationalMassInertia.js';
import type {FloorWeightResult,FloorCenterOfMassResult} from './types.js';
import type {BuildingWeightResult,BuildingCenterOfMassResult} from './buildingTypes.js';
/** Spatial properties from existing contributions. Never recalculates or relocates weights. */
export function floorMassProperties(weights:FloorWeightResult):FloorCenterOfMassResult {
 const momentX=weights.contributions.reduce((s,c)=>s+c.weight*c.centroid.x,0);
 const momentY=weights.contributions.reduce((s,c)=>s+c.weight*c.centroid.y,0);
 const centerOfMass=weights.totalWeight>0?{x:momentX/weights.totalWeight,y:momentY/weights.totalWeight}:{x:0,y:0};
 return {...weights,momentX,momentY,centerOfMass,rotationalInertia:RotationalMassInertia.calculate(weights.contributions,centerOfMass).rotationalInertia};
}
export function buildingMassProperties(weights:BuildingWeightResult):BuildingCenterOfMassResult {
 if(!(weights.totalWeight>0))throw new Error('El peso total debe ser positivo para calcular el centro de masa.');
 const levels=weights.levels.map(l=>({...l,result:floorMassProperties(l.result)}));
 return {...weights,levels,centerOfMass:{x:levels.reduce((s,l)=>s+l.result.momentX,0)/weights.totalWeight,y:levels.reduce((s,l)=>s+l.result.momentY,0)/weights.totalWeight}};
}

import type {JobRecords} from '../project/ProjectDocument.js';

/** Prepared centers are in plan coordinates. Never use the preparation reference as a mass center. */
export function rigidityMarkerLevel(jobs:JobRecords,levelId:string|undefined){
 const solved=jobs.analysis?.data.levels.find(level=>level.id===levelId);
 if(solved)return solved;
 const level=jobs.model?.data.rigidity?.levels.find(level=>level.levelId===levelId);
 const cm=jobs.model?.data.levels?.find(l=>l.id===levelId)?.centerOfMass;
 return level?{centerOfRigidity:level.centerOfRigidity,...(cm?{centerOfMass:cm}:{})}:undefined;
}

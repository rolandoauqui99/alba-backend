/** How the engineer chooses to treat the elastic wall forces before the shear check. Unset: as the analysis gives them. */
export interface ElasticForceAdjustment {
 /** A storey never carries more than the one below it: when Ve or Me of storey i+1 is larger than that of storey i, i+1 takes it from i. */
 envelope?:boolean;
 /** Under the earthquake along the wall, the small negative values of the top storeys are taken as 0. */
 zeroNegative?:boolean}

interface StoryAction {wallId:string;levelId:string;direction:'x'|'y';shear:number;moment:number}

/**
 * The wall actions of one case, adjusted wall by wall from the base up, first the envelope, then the zeros.
 * Along the earthquake (`caseDirection` equal to the wall's) the forces are positive: larger means larger in value.
 * Across it they may be negative from the base up, so they are compared by size and keep their sign; never set to 0.
 */
export function adjustedElasticForces<T extends StoryAction>(actions:readonly T[],levelOrder:readonly string[],caseDirection:'x'|'y'|undefined,adjustment:ElasticForceAdjustment={}):T[] {
 if(!adjustment.envelope&&!adjustment.zeroNegative)return [...actions];
 const height=new Map(levelOrder.map((level,index)=>[level,index]));
 const storey=(action:T)=>{const index=height.get(action.levelId);if(index===undefined)throw new Error(`Nivel desconocido para ajustar fuerzas: ${action.wallId}/${action.levelId}`);return index;};
 const adjusted=new Map<T,T>();
 const walls=new Map<string,T[]>();
 for(const action of actions){const key=action.wallId.trim().toUpperCase();walls.set(key,[...(walls.get(key)??[]),action]);}
 for(const stack of walls.values()){
  const along=stack[0]!.direction===caseDirection;
  const size=(value:number)=>along?value:Math.abs(value);
  let below:{shear:number;moment:number}|undefined;
  for(const action of [...stack].sort((a,b)=>storey(a)-storey(b))){
   let {shear,moment}=action;
   if(adjustment.envelope&&below){if(size(shear)>size(below.shear))shear=below.shear;if(size(moment)>size(below.moment))moment=below.moment;}
   below={shear,moment};
   if(adjustment.zeroNegative&&along){shear=Math.max(0,shear);moment=Math.max(0,moment);}
   adjusted.set(action,{...action,shear,moment});
  }
 }
 return actions.map(action=>adjusted.get(action)!);
}

/** Pure level geometry. Elevations and beam depths are independent of panel slab thicknesses. */
export interface BuildingLevelDimensionInput {id:string;wallHeight:number;elevation?:number;bondBeamDepth?:number}
export function buildingLevelDimensions(levels:readonly BuildingLevelDimensionInput[],legacySlabThickness:number,baseElevation=0){
 let below=baseElevation;
 return levels.map(level=>{
  const elevation=level.elevation??below+level.wallHeight+legacySlabThickness;
  const bondBeamDepth=level.bondBeamDepth??legacySlabThickness;
  const storyHeight=elevation-below;
  if(!Number.isFinite(elevation)||!(storyHeight>0)||!Number.isFinite(bondBeamDepth)||!(bondBeamDepth>0))throw new Error(`Invalid elevation or bond-beam depth at ${level.id}.`);
  if(!Number.isFinite(level.wallHeight)||level.wallHeight<=0||level.wallHeight+bondBeamDepth>storyHeight*(1+1e-6))throw new Error(`Wall and bond beam exceed the storey height at ${level.id}.`);
  below=elevation;
  return {...level,elevation,storyHeight,bondBeamDepth};
 });
}

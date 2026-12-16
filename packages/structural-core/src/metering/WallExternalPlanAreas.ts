import {Polygon,toRing,type FloorMassGeometryLoadResult} from '@app-alba/analysis-core';
import {PlanarPolygonBoolean} from '@app-alba/analysis-core/analysis/PlanarPolygonBoolean';

/** Net plan footprint outside slab cells, using the already partitioned physical owners. */
export function wallExternalPlanAreas(loaded:FloorMassGeometryLoadResult):ReadonlyMap<string,number> {
 const clipping=new PlanarPolygonBoolean();
 return new Map(loaded.geometry.walls.map(wall=>{
  const handle=wall.geometry.handle;
  const rings=[toRing(wall.geometry),...(loaded.geometry.ownedLintelPlans?.get(handle)??[]).map(plan=>plan.ring),...(loaded.geometry.ownedSillPlans?.get(handle)??[]).map(plan=>plan.ring)];
  const merged=clipping.union(...rings.map(ring=>[[ring.map(point=>[point.x,point.y] as [number,number])]]));
  const area=merged.reduce((sum,part)=>sum+part.reduce((subtotal,ring,index)=>{
   const origin=ring[0]!;
   return subtotal+(index===0?1:-1)*Math.abs(new Polygon(ring.map(([x,y])=>({x:x-origin[0],y:y-origin[1]}))).A());
  },0),0);
  return [handle,area];
 }));
}

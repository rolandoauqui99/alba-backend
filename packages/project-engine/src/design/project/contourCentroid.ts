import {Polygon} from '@app-alba/analysis-core';

type Point={x:number;y:number};
/** Geometric centroid in the supplied plan coordinates: area for polygons, length for open curves. */
export function contourCentroid(points:readonly Point[],closed:boolean):Point|undefined {
 if(!points.length||points.some(p=>!Number.isFinite(p.x)||!Number.isFinite(p.y)))return undefined;
 const origin=points[0]!;
 if(closed){
  if(points.length<3)return undefined;
  try {
   const polygon=new Polygon(points.map(p=>({x:p.x-origin.x,y:p.y-origin.y})));
   if(polygon.A()===0)return undefined;
   const x=origin.x+polygon.Cx(),y=origin.y+polygon.Cy();
   return Number.isFinite(x)&&Number.isFinite(y)?{x,y}:undefined;
  } catch(error) {
   if(error && typeof error==='object' && 'code' in error && error.code==='DEGENERATE_GEOMETRY')return undefined;
   throw error;
  }
 }
 let length=0,mx=0,my=0;
 for(let i=1;i<points.length;i++){
  const a=points[i-1]!,b=points[i]!,segment=Math.hypot(b.x-a.x,b.y-a.y);
  length+=segment;
  mx+=segment*((a.x-origin.x)+(b.x-origin.x))/2;
  my+=segment*((a.y-origin.y)+(b.y-origin.y))/2;
 }
 return length>0?{x:origin.x+mx/length,y:origin.y+my/length}:undefined;
}

import {PolygonOps,type Ring} from './PolygonOps.js';
import {boundingBox,epsilonFor,type BoundingBox} from './geometryMath.js';

/** Local coordinates: x along the study wall, y across it. No materials or placement policy. */
export interface ColumnBandReplacement {original:BoundingBox;transformed:BoundingBox}

/** Replace the physical column band and attach the remaining masonry to its transformed faces.
 * Each outer masonry piece is translated, never stretched. Portions outside the column's x span
 * remain untouched. The original column footprint is excluded from the masonry contribution.
 * Each piece keeps a sliver inside the column, so that the union joins them instead of leaving two faces that only touch.
 */
export function composeColumnFlanges(flanges:readonly Ring[],columns:readonly ColumnBandReplacement[]):Ring[] {
 let pieces=[...flanges];
 for(const column of columns){
  const physical=column.original,target=column.transformed,overlap=epsilonFor(physical);
  pieces=pieces.flatMap(ring=>{
   const box=boundingBox(ring);
   const left=Math.max(box.xMin,physical.xMin),right=Math.min(box.xMax,physical.xMax);
   const tolerance=Math.max(box.xMax-box.xMin,box.yMax-box.yMin,physical.xMax-physical.xMin,physical.yMax-physical.yMin)*1e-9;
   if(right-left<=tolerance)return [ring];
   const result:Ring[]=[];
   if(left-box.xMin>tolerance)result.push(...PolygonOps.clipToBand(ring,'x',box.xMin,left));
   if(box.xMax-right>tolerance)result.push(...PolygonOps.clipToBand(ring,'x',right,box.xMax));
   const middle=PolygonOps.clipToBand(ring,'x',left,right);
   for(const part of middle){
    const bounds=boundingBox(part);
    if(bounds.yMax-physical.yMax>tolerance){
     const upper=PolygonOps.clipToBand(part,'y',Math.max(bounds.yMin,physical.yMax-overlap),bounds.yMax);
     result.push(...translate(upper,target.yMax-physical.yMax));
    }
    if(physical.yMin-bounds.yMin>tolerance){
     const lower=PolygonOps.clipToBand(part,'y',bounds.yMin,Math.min(bounds.yMax,physical.yMin+overlap));
     result.push(...translate(lower,target.yMin-physical.yMin));
    }
   }
   return result;
  });
 }
 return pieces;
}
function translate(rings:Ring[],dy:number):Ring[]{return rings.map(ring=>ring.map(point=>({x:point.x,y:point.y+dy})));}

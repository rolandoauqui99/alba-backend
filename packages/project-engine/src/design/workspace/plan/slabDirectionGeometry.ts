/** Presentation geometry only. No structural quantities or panel assignments are changed. */
type Point={x:number;y:number};
export type SlabSymbolDirection='x'|'y'|'both';
export interface SlabDirectionSymbol {center:Point;halfSize:number;direction:SlabSymbolDirection}

/** Find an interior location even when the bounding-box centre lies outside a concave panel. */
export function slabDirectionGeometry(points:readonly Point[],direction:SlabSymbolDirection,pixel:number):SlabDirectionSymbol|undefined {
 if(points.length<3||!Number.isFinite(pixel)||pixel<=0)return undefined;
 const ys=[...new Set(points.map(point=>point.y))].sort((a,b)=>a-b);
 let best:{center:Point;clearance:number}|undefined;
 for(let band=1;band<ys.length;band++){
  const y=(ys[band-1]!+ys[band]!)/2;
  const intersections:number[]=[];
  for(let index=0;index<points.length;index++){
   const a=points[index]!,b=points[(index+1)%points.length]!;
   if((a.y>y)===(b.y>y))continue;
   intersections.push(a.x+(y-a.y)*(b.x-a.x)/(b.y-a.y));
  }
  intersections.sort((a,b)=>a-b);
  for(let index=1;index<intersections.length;index+=2){
   const width=intersections[index]!-intersections[index-1]!;
   const clearance=Math.min(width,ys[band]!-ys[band-1]!);
   if(clearance>0&&(!best||clearance>best.clearance))best={center:{x:(intersections[index]!+intersections[index-1]!)/2,y},clearance};
  }
 }
 return best?{center:best.center,halfSize:Math.min(best.clearance*.22,pixel*22),direction}:undefined;
}

/** Opposite bent tips match conventional slab span symbols. Coordinates are SVG-local. */
export function slabDirectionPath(halfSize:number):string {
 const tip=halfSize*.4;
 return `M ${-halfSize+tip} ${-tip} L ${-halfSize} 0 L ${halfSize} 0 L ${halfSize-tip} ${tip}`;
}

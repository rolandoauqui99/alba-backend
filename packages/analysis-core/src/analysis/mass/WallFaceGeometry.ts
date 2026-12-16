import {PolygonWithHoles} from '@rolandoauqui99/geometry-ts/sections';
import {mainAxisAngle} from '../geometryMath.js';
export type WallFaceId='positive'|'negative';
export interface WallFaceSegment {start:{x:number;y:number};end:{x:number;y:number};normal:{x:number;y:number};length:number}
export interface WallFace {id:WallFaceId;label:'A'|'B';segments:readonly WallFaceSegment[]}
/** Physical longitudinal surfaces. CCW normalization makes outward normals independent of vertex order. */
export function wallFaces(points:readonly {x:number;y:number}[]):readonly WallFace[]{
 const polygon=new PolygonWithHoles({outer:points});
 let angle=((mainAxisAngle([...polygon.outer])%Math.PI)+Math.PI)%Math.PI;
 if(Math.abs(Math.sin(angle))<1e-10)angle=0;else if(Math.abs(Math.cos(angle))<1e-10)angle=Math.PI/2;
 const axis={x:Math.cos(angle),y:Math.sin(angle)},normal={x:-axis.y,y:axis.x};
 const faces:WallFace[]=[{id:'positive',label:'A',segments:[]},{id:'negative',label:'B',segments:[]}];
 const ring=polygon.outer;
 for(let i=0;i<ring.length;i++){
  const a=ring[i]!,b=ring[(i+1)%ring.length]!,dx=b.x-a.x,dy=b.y-a.y,length=Math.hypot(dx,dy);
  if(length===0||Math.abs((dx*axis.y-dy*axis.x)/length)>1e-8)continue;
  const outward={x:dy/length,y:-dx/length};
  const face=faces[outward.x*normal.x+outward.y*normal.y>0?0:1]!;
  (face.segments as WallFaceSegment[]).push({start:{...a},end:{...b},normal:outward,length});
 }
 if(faces.some(f=>!f.segments.length))throw new Error('El muro requiere dos caras longitudinales identificables para asignar revestimientos.');
 return faces;
}
export function coatingFaceParts(face:WallFace,thickness:number){
 if(!Number.isFinite(thickness)||thickness<=0)throw new Error('El espesor del revestimiento debe ser positivo.');
 return face.segments.map(s=>({length:s.length,centroid:{x:(s.start.x+s.end.x)/2+s.normal.x*thickness/2,y:(s.start.y+s.end.y)/2+s.normal.y*thickness/2},gyrationRadiusSquared:(s.length*s.length+thickness*thickness)/12}));
}

/** Uniform coating centroid of one selected physical face, including stepped parallel segments. */
export function coatingFaceCentroid(face:WallFace,thickness:number){
 const parts=coatingFaceParts(face,thickness),length=parts.reduce((s,p)=>s+p.length,0);
 return {x:parts.reduce((s,p)=>s+p.centroid.x*p.length,0)/length,y:parts.reduce((s,p)=>s+p.centroid.y*p.length,0)/length};
}

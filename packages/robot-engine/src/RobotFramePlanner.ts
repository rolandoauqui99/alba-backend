import {TORSION_FREE_FACTOR,type ElasticMaterial,type FrameMechanicalProperties,type SpatialFrameSection,type SpatialStructuralModel} from '@app-alba/structural-core/domain/types';
import {wallFrameSectionProperties,type WallSectionOptions} from '@app-alba/structural-core/geometry/WallSectionPolicy';
export interface RobotFrameDefinition {id:string;start:string;end:string;properties:FrameMechanicalProperties;releaseStart:boolean;releaseEnd:boolean}
export interface RobotSectionOptions {wallSections?:WallSectionOptions;mechanicalProperties?:Readonly<Record<string,FrameMechanicalProperties>>;connectivity?:Readonly<Record<string,{start:string;end:string}>>}
/** Resolves common model properties once; verified native readback can supply exact solver-default rectangle properties. */
export class RobotFramePlanner {
  plan(model:SpatialStructuralModel,options:RobotSectionOptions={}):RobotFrameDefinition[]{
    const result:RobotFrameDefinition[]=[];
    const add=(id:string,start:string,end:string,p:SpatialFrameSection,material:ElasticMaterial,k=1,releaseStart=false,releaseEnd=false,torsionK=k)=>{
      if(options.mechanicalProperties&&!options.mechanicalProperties[id])throw new Error('Missing verified mechanical properties for '+id);
      const properties=options.mechanicalProperties?.[id]??{area:p.area*k,as2:p.as2*k,as3:p.as3*k,torsion:p.torsion*torsionK,i22:p.i22*k,i33:p.i33*k,material};
      if(![properties.area,properties.as2,properties.as3,properties.torsion,properties.i22,properties.i33,properties.material.elasticModulus,properties.material.shearModulus].every(v=>v>0&&Number.isFinite(v)))throw new Error('Invalid mechanical properties for '+id);
      const connection=options.connectivity?.[id];result.push({id,start:connection?.start??start,end:connection?.end??end,properties,releaseStart,releaseEnd});
    };
    for(const p of model.wallPiers)add(p.id,p.startNodeId,p.endNodeId,wallFrameSectionProperties(p.section,p.direction,p.outOfPlaneStiffnessRatio,options.wallSections),p.section.material,p.stiffnessFactor);
    for(const a of model.rigidArms)add(a.id,a.centerNodeId,a.faceNodeId,rectangle(a.width,a.depth),a.material,a.stiffnessFactor,false,false,a.torsionFree?TORSION_FREE_FACTOR:a.stiffnessFactor);
    for(const l of model.lintels)add(l.id,l.startNodeId,l.endNodeId,l.equivalentSection??rectangle(l.width,l.depth),l.material,1,l.releases.inPlaneMomentStart,l.releases.inPlaneMomentEnd);
    for(const s of model.sillFrames??[])add(s.id,s.startNodeId,s.endNodeId,s.wallSection?wallFrameSectionProperties(s.wallSection,s.direction,model.wallPiers.find(p=>p.wallId===s.wallId)!.outOfPlaneStiffnessRatio,options.wallSections):s.section,s.material,s.stiffnessFactor,s.releaseStart,s.releaseEnd);
    return result;
  }
}
/** Saint-Venant rectangular torsion using a convergent series; overrides avoid differences in solver-specific approximations. */
function rectangle(width:number,depth:number):SpatialFrameSection {
  const a=Math.max(width,depth),b=Math.min(width,depth);let sum=0;for(let n=1;n<80;n+=2)sum+=Math.tanh(n*Math.PI*a/(2*b))/n**5;
  const area=width*depth;
  return {area,as2:area*5/6,as3:area*5/6,i22:depth*width**3/12,i33:width*depth**3/12,torsion:a*b**3/3*(1-192*b/(Math.PI**5*a)*sum)};
}

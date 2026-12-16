import type {EtabsClient} from 'csi-ts';
import { lintelPieces } from '@app-alba/structural-core/domain/LintelPieces';
import type {SpatialStructuralModel,FrameMechanicalProperties} from '@app-alba/structural-core/domain/types';

/** Read actual analysis properties without changing sections, loads or locked analysis state. Caller selects kN-m units. */
export class CsiFramePropertyReader {
  constructor(private readonly client:EtabsClient){}
  async connectivity(model:SpatialStructuralModel):Promise<{frames:Record<string,{start:string;end:string}>;changes:{id:string;sourceStart:string;sourceEnd:string;actualStart:string;actualEnd:string}[]}>{
    const nodes=new Map(model.nodes.map(n=>[safe(n.id),n.id]));
    if(nodes.size!==model.nodes.length)throw new Error('CSI node-name collision');
    const definitions=[...model.wallPiers.map(f=>({id:f.id,native:safe(f.id),start:f.startNodeId,end:f.endNodeId})),...model.rigidArms.map(f=>({id:f.id,native:safe(f.id),start:f.centerNodeId,end:f.faceNodeId})),...model.lintels.flatMap(lintelPieces).map(f=>({id:f.id,native:safe('LINTEL:'+f.id),start:f.startNodeId,end:f.endNodeId})),...(model.sillFrames??[]).map(f=>({id:f.id,native:safe(f.id),start:f.startNodeId,end:f.endNodeId}))];
    const frames:Record<string,{start:string;end:string}>={},changes=[];
    for(const f of definitions){const pair=await this.client.frameObj.getPoints(f.native),start=nodes.get(pair.point1),end=nodes.get(pair.point2);if(!start||!end)throw new Error('CSI frame references an unmapped node: '+f.id);frames[f.id]={start,end};if(start!==f.start||end!==f.end)changes.push({id:f.id,sourceStart:f.start,sourceEnd:f.end,actualStart:start,actualEnd:end});}
    return {frames,changes};
  }
  async read(model:SpatialStructuralModel):Promise<Record<string,FrameMechanicalProperties>> {
    const c=this.client;
    const definitions=[...model.wallPiers.map(f=>({id:f.id,native:safe(f.id)})),...model.rigidArms.map(f=>({id:f.id,native:safe(f.id)})),...model.lintels.flatMap(lintelPieces).map(f=>({id:f.id,native:safe('LINTEL:'+f.id)})),...(model.sillFrames??[]).map(f=>({id:f.id,native:safe(f.id)}))];
    const cache=new Map<string,FrameMechanicalProperties>();
    const result:Record<string,FrameMechanicalProperties>={};
    for(const f of definitions){
      const assignment=await c.frameObj.getSection(f.native);
      let p=cache.get(assignment.propName);
      if(!p){
        const section=await c.propFrame.getSectProps(assignment.propName);
        const modifiers=(await c.propFrame.getModifiers(assignment.propName)).value;
        const material=(await c.propFrame.getMaterial(assignment.propName)).matProp;
        const elastic=await c.propMaterial.getMPIsotropic(material);
        p={area:section.area*modifiers[0]!,as2:section.as2*modifiers[1]!,as3:section.as3*modifiers[2]!,torsion:section.torsion*modifiers[3]!,i22:section.i22*modifiers[4]!,i33:section.i33*modifiers[5]!,material:{elasticModulus:elastic.e,shearModulus:elastic.g,poissonRatio:elastic.u}};
        cache.set(assignment.propName,p);
      }
      const m=(await c.frameObj.getModifiers(f.native)).value;
      const axes=(await c.frameObj.getTransformationMatrix(f.native,true)).value;
      if(axes.length!==9||axes.some(v=>!Number.isFinite(v)))throw new Error('Invalid local axes for '+f.id);
      result[f.id]={area:p.area*m[0]!,as2:p.as2*m[1]!,as3:p.as3*m[2]!,torsion:p.torsion*m[3]!,i22:p.i22*m[4]!,i33:p.i33*m[5]!,material:p.material,localAxes:[[axes[0]!,axes[3]!,axes[6]!],[axes[1]!,axes[4]!,axes[7]!],[axes[2]!,axes[5]!,axes[8]!]]};
    }
    return result;
  }
}
function safe(value:string){return value.replace(/[^A-Za-z0-9_-]+/g,'_').slice(0,64);}

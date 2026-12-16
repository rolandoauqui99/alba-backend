import type {StructuralUnitSelection} from '@app-alba/structural-core/units/StructuralModelUnits';
import {RobotUnitAdapter} from './RobotUnitAdapter.js';
import * as R from '@rolandoauqui99/robot-ts';
import type {SpatialStructuralModel,SpatialStaticAnalysisResult,SpatialStaticCaseResult} from '@app-alba/structural-core/domain/types';
import type {SpatialStructuralAnalysisStrategy} from '@app-alba/structural-core/strategies/SpatialStructuralAnalysisStrategy';
import {assertPierWalls} from '@app-alba/structural-core/validation/WallRepresentationSupport';
import {RobotFramePlanner,type RobotSectionOptions} from './RobotFramePlanner.js';
import {RobotSectionGraphicWriter} from './RobotSectionGraphicWriter.js';
export interface RobotStaticOptions extends RobotSectionOptions {units:StructuralUnitSelection;savePath?:string;onProgress?:(message:string)=>void;verifyReadback?:boolean}
/** Wide-column frame adapter. Geometry/load generation remains in structural-core, never in the Robot API package. */
export class Robot3DStaticStrategy implements SpatialStructuralAnalysisStrategy {
  readonly engine='robot' as const;
  private readonly units:RobotUnitAdapter;
  constructor(private readonly client:R.RobotConnection,private readonly options:RobotStaticOptions){if(!options?.units)throw new Error("Robot requires explicit source units at its integration boundary");this.units=new RobotUnitAdapter(options.units);}
  async analyze(model:SpatialStructuralModel):Promise<SpatialStaticAnalysisResult>{
    assertPierWalls(model,'Robot');
    // A stair splits the walls it rests on between floors, and is bars of its own: neither is written to Robot yet.
    if(model.frames?.some(frame=>frame.role==='stair'))throw new Error('Robot: las escaleras del modelo aún no se exportan; analiza con OpenSees, ETABS o SAP2000, o deja la escalera solo como carga.');
    const plan=new RobotFramePlanner().plan(model,this.options);
    const graphics=new RobotSectionGraphicWriter();
    const app=this.client.application;
    await (await app.Project).New(R.IRobotProjectType.I_PT_FRAME_3D);
    const project=await app.Project,structure=await project.Structure,labels=await structure.Labels,nodes=await structure.Nodes,bars=await structure.Bars;
    const nodeIds=new Map(model.nodes.map((n,i)=>[n.id,i+1])),barIds=new Map(plan.map((f,i)=>[f.id,i+1]));
    const nodeById=new Map(model.nodes.map(n=>[n.id,n]));
    const active=new Set([...plan.flatMap(f=>[f.start,f.end]),...model.fixedNodeIds,...model.floorConstraints.flatMap(f=>[f.masterNodeId,...f.constrainedNodeIds])]);
    this.progress('Robot: defining '+active.size+' active nodes and '+plan.length+' frames');
    for(const n of model.nodes)if(active.has(n.id))await nodes.Create(nodeIds.get(n.id)!,this.units.lengthToNative(n.x),this.units.lengthToNative(n.y),this.units.lengthToNative(n.z));
    const materialNames=new Map<string,string>(),sectionNames=new Map<string,string>();
    for(const [i,frame]of plan.entries()){
      const raw=frame.properties,p={...raw,area:this.units.areaToNative(raw.area),as2:this.units.areaToNative(raw.as2),as3:this.units.areaToNative(raw.as3),torsion:this.units.inertiaToNative(raw.torsion),i22:this.units.inertiaToNative(raw.i22),i33:this.units.inertiaToNative(raw.i33)},material=p.material;
      const nu=material.poissonRatio??material.elasticModulus/(2*material.shearModulus)-1;
      if(Math.abs(material.shearModulus-material.elasticModulus/(2*(1+nu)))>material.shearModulus*1e-8)throw new Error('Robot isotropic E/G/nu mismatch for '+frame.id);
      const materialKey=JSON.stringify([material.elasticModulus,nu]);let materialName=materialNames.get(materialKey);
      if(!materialName){
        materialName='MAT_'+(materialNames.size+1);const label=await labels.Create(R.IRobotLabelType.I_LT_MATERIAL,materialName);
        const data=await this.client.cast(await label.Data,'IRobotMaterialData');
        await data.$set({Name:materialName,Type:R.IRobotMaterialType.I_MT_OTHER,E:this.units.stressToNative(material.elasticModulus),NU:nu,RO:0});await labels.Store(label);materialNames.set(materialKey,materialName);
      }
      const graphic=graphics.resolve(model,frame.id);
      const key=JSON.stringify([materialName,p.area,p.as2,p.as3,p.i22,p.i33,p.torsion,graphic]);let sectionName=sectionNames.get(key);
      if(!sectionName){
        sectionName='SEC_'+(sectionNames.size+1);const label=await labels.Create(R.IRobotLabelType.I_LT_BAR_SECTION,sectionName);
        const data=await this.client.cast(await label.Data,'IRobotBarSectionData');
        await data.$set({Type:R.IRobotBarSectionType.I_BST_STANDARD,ShapeType:R.IRobotBarSectionShapeType.I_BSST_UNKNOWN,MaterialName:materialName});
        if(graphic)await graphics.apply(data,{localY:this.units.lengthToNative(graphic.localY),localZ:this.units.lengthToNative(graphic.localZ)});
        for(const [attribute,value]of [[R.IRobotBarSectionDataValue.I_BSDV_AX,p.area],[R.IRobotBarSectionDataValue.I_BSDV_AY,p.as2],[R.IRobotBarSectionDataValue.I_BSDV_AZ,p.as3],[R.IRobotBarSectionDataValue.I_BSDV_IX,p.torsion],[R.IRobotBarSectionDataValue.I_BSDV_IY,p.i22],[R.IRobotBarSectionDataValue.I_BSDV_IZ,p.i33]] as const)await data.SetValue(attribute,value);
        await labels.Store(label);sectionNames.set(key,sectionName);
        if(this.options.verifyReadback!==false){const stored=await this.client.cast(await (await labels.Get(R.IRobotLabelType.I_LT_BAR_SECTION,sectionName)).Data,'IRobotBarSectionData');for(const [attribute,value]of [[R.IRobotBarSectionDataValue.I_BSDV_AX,p.area],[R.IRobotBarSectionDataValue.I_BSDV_AY,p.as2],[R.IRobotBarSectionDataValue.I_BSDV_AZ,p.as3],[R.IRobotBarSectionDataValue.I_BSDV_IX,p.torsion],[R.IRobotBarSectionDataValue.I_BSDV_IY,p.i22],[R.IRobotBarSectionDataValue.I_BSDV_IZ,p.i33]] as const){const actual=await stored.GetValue(attribute);if(Math.abs(actual-value)>Math.max(value*1e-9,1e-15))throw new Error('Robot modified explicit section property '+sectionName+'/'+attribute);}}
      }
      const number=barIds.get(frame.id)!;await bars.Create(number,nodeIds.get(frame.start)!,nodeIds.get(frame.end)!);
      const bar=await (await bars.Get(number)).$as('IRobotBar');await bar.SetLabel(R.IRobotLabelType.I_LT_BAR_SECTION,sectionName);await bar.SetLabel(R.IRobotLabelType.I_LT_MATERIAL,materialName);
      await bar.set_ShearForces(true);
      const a=nodeById.get(frame.start)!,b=nodeById.get(frame.end)!;const length=Math.hypot(b.x-a.x,b.y-a.y,b.z-a.z);
      const ex=[(b.x-a.x)/length,(b.y-a.y)/length,(b.z-a.z)/length];
      const axes=p.localAxes;
      const ez=axes?.[2]??(Math.abs(ex[2]!)>0.999999?[0,1,0]:[ex[1]!,-ex[0]!,0]);
      // Robot CalcGamma returns radians, while the bar Gamma property consumes degrees.
      await bar.set_Gamma(await bar.CalcGamma(ez[0]!,ez[1]!,ez[2]!)*180/Math.PI);
      const matrix=(await bar.GetLocalMtx(null,null,null,null,null,null,null,null,null)).outParameters;
      const actual=[matrix._m20!,matrix._m21!,matrix._m22!];
      if(Math.hypot(...actual.map((v,j)=>v-ez[j]!))>1e-6)throw new Error('Robot local-axis orientation mismatch for '+frame.id+': '+JSON.stringify(matrix));
      if(frame.releaseStart||frame.releaseEnd){
        const releaseName='HINGE_'+Number(frame.releaseStart)+Number(frame.releaseEnd);
        if(!sectionNames.has(releaseName)){const label=await labels.Create(R.IRobotLabelType.I_LT_BAR_RELEASE,releaseName),data=await this.client.cast(await label.Data,'IRobotBarReleaseData');if(frame.releaseStart)await (await data.StartNode).set_RZ(R.IRobotBarEndReleaseValue.I_BERV_STD);if(frame.releaseEnd)await (await data.EndNode).set_RZ(R.IRobotBarEndReleaseValue.I_BERV_STD);await labels.Store(label);sectionNames.set(releaseName,releaseName);}
        await bar.SetLabel(R.IRobotLabelType.I_LT_BAR_RELEASE,releaseName);
      }
      if((i+1)%50===0)this.progress('Robot: '+(i+1)+'/'+plan.length+' frames');
    }
    for(const [name,fix]of [['FIXED',[1,1,1,1,1,1]],['MASTER',[0,0,1,1,1,0]]] as const){const label=await labels.Create(R.IRobotLabelType.I_LT_NODE_SUPPORT,name),data=await this.client.cast(await label.Data,'IRobotNodeSupportData');await data.$set({UX:fix[0],UY:fix[1],UZ:fix[2],RX:fix[3],RY:fix[4],RZ:fix[5]});await labels.Store(label);}
    for(const id of model.fixedNodeIds)await (await nodes.Get(nodeIds.get(id)!)).SetLabel(R.IRobotLabelType.I_LT_NODE_SUPPORT,'FIXED');
    const diaphragm=await labels.Create(R.IRobotLabelType.I_LT_NODE_RIGID_LINK,'FLOOR_XYRZ'),data=await this.client.cast(await diaphragm.Data,'IRobotNodeRigidLinkData');await data.$set({UX:true,UY:true,UZ:false,RX:false,RY:false,RZ:true});await labels.Store(diaphragm);
    for(const floor of model.floorConstraints){await (await nodes.Get(nodeIds.get(floor.masterNodeId)!)).SetLabel(R.IRobotLabelType.I_LT_NODE_SUPPORT,'MASTER');await (await nodes.RigidLinks).Set(nodeIds.get(floor.masterNodeId)!,floor.constrainedNodeIds.map(id=>nodeIds.get(id)!).join(' '),'FLOOR_XYRZ');}
    const caseIds=new Map(model.loadCaseIds.map((id,i)=>[id,i+1]));const cases=await structure.Cases;
    for(const id of model.loadCaseIds){const c=await cases.CreateSimple(caseIds.get(id)!,id,R.IRobotCaseNature.I_CN_SEISMIC,R.IRobotCaseAnalizeType.I_CAT_STATIC_LINEAR);for(const load of model.loads.filter(l=>l.caseId===id)){const record=await (await c.Records).Create(R.IRobotLoadRecordType.I_LRT_NODE_FORCE);await (await record.Objects).FromText(String(nodeIds.get(load.nodeId)!));await record.SetValue(R.IRobotNodeForceRecordValues.I_NFRV_FX,this.units.forceToNative(load.fx));await record.SetValue(R.IRobotNodeForceRecordValues.I_NFRV_FY,this.units.forceToNative(load.fy));await record.SetValue(R.IRobotNodeForceRecordValues.I_NFRV_CZ,this.units.momentToNative(load.mz));}}
    if(this.options.savePath)await project.SaveAs(this.options.savePath);
    this.progress('Robot: calculating');const engine=await project.CalcEngine;await engine.set_UseStatusWindow(false);await (await engine.AnalysisParams).set_AutoBarMerging(false);
    if(!await engine.Calculate())throw new Error('Robot calculation failed');const results=await structure.Results;if(!await results.Available)throw new Error('Robot returned no results');
    const caseResults:SpatialStaticCaseResult[]=[];
    for(const id of model.loadCaseIds){
      const number=caseIds.get(id)!,reactions=await (await results.Nodes).Reactions;
      const baseReaction={fx:0,fy:0,mz:0};for(const nodeId of model.fixedNodeIds){const node=nodeById.get(nodeId)!,r=await reactions.Value(nodeIds.get(nodeId)!,number);const fx=this.units.forceFromNative(await r.FX),fy=this.units.forceFromNative(await r.FY),mz=this.units.momentFromNative(await r.MZ);baseReaction.fx-=fx;baseReaction.fy-=fy;baseReaction.mz-=mz+node.x*fy-node.y*fx;}
      const levels=[];const displacements=await (await results.Nodes).Displacements;for(const floor of model.floorConstraints){const u=await displacements.Value(nodeIds.get(floor.masterNodeId)!,number);levels.push({levelId:floor.levelId,ux:this.units.lengthFromNative(await u.UX),uy:this.units.lengthFromNative(await u.UY),rz:await u.RZ});}
      const wallActions=[];const forces=await (await results.Bars).Forces;for(const pier of model.wallPiers){const f=await forces.Value(barIds.get(pier.id)!,number,0);wallActions.push({wallId:pier.wallId,levelId:pier.levelId,direction:pier.direction,axial:Math.abs(this.units.forceFromNative(await f.FX)),shear:Math.abs(this.units.forceFromNative(pier.direction==='x'?await f.FY:await f.FZ)),moment:Math.abs(this.units.momentFromNative(pier.direction==='x'?await f.MZ:await f.MY)),station:'bottom' as const});}
      const appliedResultant={fx:0,fy:0,mz:0};for(const load of model.loads.filter(l=>l.caseId===id)){const node=nodeById.get(load.nodeId)!;appliedResultant.fx+=load.fx;appliedResultant.fy+=load.fy;appliedResultant.mz+=load.mz+node.x*load.fy-node.y*load.fx;}
      const equilibriumError=Math.max(...(['fx','fy','mz'] as const).map(k=>Math.abs(appliedResultant[k]-baseReaction[k])/Math.max(1,Math.abs(appliedResultant[k]))));
      caseResults.push({caseId:id,appliedResultant,baseReaction,equilibriumError,converged:equilibriumError<=1e-5,levels,wallActions});
    }
    await graphics.show(project);
    if(this.options.savePath)await project.Save();
    return {engine:'robot',modelId:model.id,cases:caseResults,diagnostics:['Native Robot forces normalized to kN-m and common CSI-aligned local axes.','Shear deformation enabled explicitly on every frame.','Rigid diaphragms couple UX, UY and RZ only.']};
  }
  private progress(message:string){this.options.onProgress?.(message);}
}

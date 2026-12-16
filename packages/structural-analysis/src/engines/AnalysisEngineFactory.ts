import {mkdir} from 'node:fs/promises';
import {dirname} from 'node:path';
import type {SpatialStructuralAnalysisStrategy,SpatialStructuralModel,SpatialStaticAnalysisResult} from '@app-alba/structural-core';
import type {Csi3DStaticStrategyOptions} from '@app-alba/csi-engine';
import type {ConnectToEtabsOptions,ConnectToSap2000Options} from 'csi-ts';
import type {ProjectAnalysisOptions} from '../workflows/ProjectAnalysisOptions.js';
import {CsiConfigurationProjectReport,ReportingStructuralStrategy} from '../reports/csi-configuration/CsiConfigurationProjectReport.js';

export type AnalysisEngineId=SpatialStaticAnalysisResult['engine'];
export interface EngineCreationContext {
  project:ProjectAnalysisOptions;
  csiOptions:Csi3DStaticStrategyOptions;
  connections:{etabs:ConnectToEtabsOptions;sap2000:ConnectToSap2000Options};
}
export interface AnalysisEngineHandle {
  strategy:SpatialStructuralAnalysisStrategy;
  createModel?:(model:SpatialStructuralModel)=>Promise<unknown>;
  close:()=>void|Promise<void>;
  reportFiles?:Record<string,string>;
}
export type AnalysisEngineBuilder=(context:EngineCreationContext)=>Promise<AnalysisEngineHandle>;

/** Factory/registry: selects and constructs only the requested backend. */
export class AnalysisEngineFactory {
  private readonly builders=new Map<AnalysisEngineId,AnalysisEngineBuilder>();
  register(id:AnalysisEngineId,builder:AnalysisEngineBuilder):this {
    if(this.builders.has(id))throw new Error(`El motor ${id} ya esta registrado.`);
    this.builders.set(id,builder);return this;
  }
  create(id:AnalysisEngineId,context:EngineCreationContext):Promise<AnalysisEngineHandle>{
    const builder=this.builders.get(id);if(!builder)throw new Error(`Motor no registrado: ${id}.`);
    return builder(context);
  }
  static defaults():AnalysisEngineFactory {
    return new AnalysisEngineFactory()
      .register('etabs',async context=>{
        const [{connectToEtabs},{Etabs3DStaticStrategy}]=await Promise.all([import('csi-ts'),import('@app-alba/csi-engine')]);
        const client=await connectToEtabs(context.connections.etabs);
        try{
          const strategy=new Etabs3DStaticStrategy(client,context.csiOptions);
          return withCsiReporting(strategy,client,'etabs',context.project,()=>client.close());
        }catch(error){client.close();throw error;}
      })
      .register('sap2000',async context=>{
        sap2000Paths(context);
        const {connectToSap2000}=await import('csi-ts');
        const client=await connectToSap2000(context.connections.sap2000);
        try{
          const {strategy,workflowClient}=await sap2000Strategy(client,context);
          return withCsiReporting(strategy,workflowClient,'sap2000',context.project,()=>client.close());
        }catch(error){client.close();throw error;}
      })
      .register('opensees',async()=>{
        const {OpenSees3DStaticStrategy}=await import('@app-alba/opensees-engine');
        return {strategy:new OpenSees3DStaticStrategy(),close:()=>{}};
      })
      // The simplified method of the E.070: walls as cantilevers on rigid diaphragms, solved here, no program needed.
      .register('simplified',async()=>{
        const {SimplifiedMasonryStrategy}=await import('@app-alba/structural-core');
        return {strategy:new SimplifiedMasonryStrategy(),close:()=>{}};
      });
  }
}

/** Where SAP2000 keeps the project's model and the grid file it imports; both are required. */
function sap2000Paths(context:EngineCreationContext){
  const config=context.project.sap2000;
  if(!config?.modelPath.trim()||!config.gridFilePath.trim())throw new Error('Configura las rutas del modelo y grillas SAP2000.');
  return config;
}

/**
 * SAP2000's strategy for a project on a connected client: the same model, properties and loads as ETABS and OpenSees,
 * through SAP2000's own adapter, with its model and grid files where the project keeps them. The caller owns the client.
 */
export async function sap2000Strategy(client:import('csi-ts').ConnectedSap2000Client,context:EngineCreationContext){
  const config=sap2000Paths(context);
  const {Sap2000StaticStrategy,LegacyCsiWorkflowClient}=await import('@app-alba/csi-engine');
  await mkdir(dirname(config.modelPath),{recursive:true});
  const workflowClient=new LegacyCsiWorkflowClient(client);
  return {workflowClient,strategy:new Sap2000StaticStrategy(workflowClient,{...context.csiOptions,savePath:config.modelPath,gridFilePath:config.gridFilePath})};
}

function withCsiReporting(strategy:import('@app-alba/csi-engine').Csi3DStaticStrategy,client:import('csi-ts').EtabsClient,
  engine:'etabs'|'sap2000',project:ProjectAnalysisOptions,close:()=>void):AnalysisEngineHandle {
  const options=project.documents?.csiConfiguration;
  if(!options?.enabled)return {strategy,createModel:model=>strategy.createModel(model,{includeLoads:false}),close};
  const reportFiles:Record<string,string>={};
  const report=async()=>{
    const exported=await new CsiConfigurationProjectReport().export(client,engine,options);
    reportFiles[`${engine}ConfigurationWord`]=exported.word;
    reportFiles[`${engine}ConfigurationData`]=exported.json;
  };
  return {strategy:new ReportingStructuralStrategy(strategy,report),reportFiles,
    createModel:async model=>{const result=await strategy.createModel(model,{includeLoads:false});await report();return result;},close};
}

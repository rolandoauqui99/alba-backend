import type {EtabsClient} from 'csi-ts';
import {CsiModelNames} from '../strategies/csi/CsiModelNames.js';

export interface CsiPropertyRename {kind:'material'|'section'|'diaphragm'|'grid';from:string;to:string}

/** Optional migration for existing ETABS definitions; CSI retains their assignments. */
export class CsiModelNameMigration {
  constructor(private readonly client:EtabsClient) {}
  async plan():Promise<CsiPropertyRename[]> {
    const result:CsiPropertyRename[]=[];
    for(const [kind,api] of [['material',this.client.propMaterial],['section',this.client.propFrame],['diaphragm',this.client.diaphragm],['grid',this.client.gridSys]] as const) {
      const {myName}=await api.getNameList();
      const used=new Set(myName.map(name=>name.toLowerCase()));
      for(const from of myName) {
        const to=from==='ALBA'&&kind==='grid'?CsiModelNames.grid:CsiModelNames.legacyReplacement(from);
        if(to===from)continue;
        if(!to.trim()||used.has(to.toLowerCase()))throw new Error(`Colision al renombrar ${kind}: ${from} → ${to}.`);
        used.add(to.toLowerCase());result.push({kind,from,to});
      }
    }
    return result;
  }
  async apply() {
    const planned=await this.plan();
    if(!planned.length)return planned;
    if(await this.client.sapModel.getModelIsLocked())throw new Error('El modelo esta bloqueado. No se desbloquea ni se descartan resultados para renombrarlo.');
    const apis={material:this.client.propMaterial,section:this.client.propFrame,diaphragm:this.client.diaphragm,grid:this.client.gridSys};
    const applied:CsiPropertyRename[]=[];
    try {for(const item of planned){await apis[item.kind].changeName(item.from,item.to);applied.push(item);}}
    catch(error) {
      const rollbackErrors=[];
      for(const item of applied.reverse())try{await apis[item.kind].changeName(item.to,item.from);}catch(rollback){rollbackErrors.push(rollback);}
      if(rollbackErrors.length)throw new AggregateError([error,...rollbackErrors],'El renombrado fallo y no pudo revertirse completamente. No se guardo el modelo.');
      throw error;
    }
    return planned;
  }
}

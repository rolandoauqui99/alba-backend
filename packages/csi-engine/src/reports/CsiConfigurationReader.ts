import {createHash} from 'node:crypto';
import {eUnits,type EtabsClient} from 'csi-ts';
import type {CsiConfigurationSnapshot,CsiConfigurationTable} from '@app-alba/reporting';

/** Readback only: never unlocks, selects objects, changes units or starts analysis. */
export class CsiConfigurationReader {
  constructor(private readonly client: EtabsClient, private readonly engine: 'etabs'|'sap2000') {}
  async read(tableKeys: readonly string[] = []): Promise<CsiConfigurationSnapshot> {
    const c=this.client;
    const version=await c.sapModel.getVersion(), modelPath=await c.sapModel.getModelFilename(true);
    const unit=await c.sapModel.getPresentUnits(), locked=await c.sapModel.getModelIsLocked();
    const available=await c.databaseTables.getAllTables();
    if(available.tableKey.length!==available.numberTables || available.isEmpty.length!==available.numberTables || available.importType.length!==available.numberTables) throw new Error('CSI devolvio un catalogo de tablas incompleto.');
    for(const key of tableKeys) if(!available.tableKey.includes(key)) throw new Error(`La tabla solicitada no existe en ${this.engine}: ${key}.`);
    const tables:CsiConfigurationTable[]=[],catalog:CsiConfigurationSnapshot['catalog']=[],warnings:string[]=[];
    for(const [index,key] of available.tableKey.entries()) {
      if(available.isEmpty[index]) {catalog.push({key,status:'empty'});continue;}
      const selected=tableKeys.length?tableKeys.includes(key):available.importType[index]!>0 || /(?:Property Definitions - Summary|Section Property Definitions - Summary|Assignments - Summary|Load Case Definitions - Summary)$/.test(key);
      if(!selected) {catalog.push({key,status:'excluded'});continue;}
      try {
        const raw=await c.databaseTables.getTableForDisplayArray(key,'ALL');
        const keys=raw.fieldsKeysIncluded;
        if(!Array.isArray(keys)||!keys.length||raw.tableData.length!==raw.numberRecords*keys.length) throw new Error('Numero de filas/campos incompatible.');
        let labels:Record<string,{name:string;unit:string}>={};
        try {const metadata=await c.databaseTables.getAllFieldsInTable(key);labels=Object.fromEntries(metadata.fieldKey.map((field,i)=>[field,{name:metadata.fieldName[i]||field,unit:metadata.unitsString[i]||''}]));}
        catch {warnings.push(`${key}: unidades por campo no disponibles; unidades del modelo: ${typeof unit==='string'?unit:eUnits[unit]}.`);}
        const rows=Array.from({length:raw.numberRecords},(_,i)=>raw.tableData.slice(i*keys.length,(i+1)*keys.length).map(value=>value==null?null:String(value)));
        tables.push({key,name:available.tableName[index]||key,fields:keys.map(field=>({key:field,name:labels[field]?.name||field,unit:labels[field]?.unit||''})),rows});
        catalog.push({key,status:'read'});
      } catch(error) {const reason=(error as Error).message;catalog.push({key,status:'failed',reason});warnings.push(`${key}: ${reason}`);}
    }
    if(!tables.length) throw new Error('No se pudo leer ninguna tabla de configuracion del modelo CSI.');
    const units=typeof unit==='string'?unit:eUnits[unit];
    const fingerprint=createHash('sha256').update(JSON.stringify({engine:this.engine,version:version.version,modelPath,units,tables})).digest('hex');
    return {engine:this.engine,version:version.version,modelPath,capturedAt:new Date().toISOString(),units,locked,fingerprint,tables,catalog,warnings};
  }
}

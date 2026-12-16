import {mkdir,writeFile,rename,rm} from 'node:fs/promises';
import {join,basename,win32} from 'node:path';
import {randomUUID} from 'node:crypto';
import {Packer} from 'docx';
import type {CsiConfigurationSnapshot,CsiConfigurationReportOptions} from '@app-alba/reporting';
import {CsiEvidenceReader} from './CsiEvidenceReader.js';
import {CsiConfigurationWordComposer} from './CsiConfigurationWordComposer.js';

export class CsiConfigurationWordExporter {
  constructor(private readonly evidence=new CsiEvidenceReader(),private readonly composer=new CsiConfigurationWordComposer()) {}
  async export(snapshot:CsiConfigurationSnapshot,options:CsiConfigurationReportOptions) {
    if(!options.outputDirectory.trim())throw new Error('Configura la carpeta del reporte CSI.');
    const max=options.maxRowsPerTable??0;
    if(!Number.isInteger(max)||max<0)throw new Error('maxRowsPerTable debe ser entero no negativo (0 = todos).');
    const images=await this.evidence.read(snapshot,options.evidenceManifestPath);
    if(options.requireScreenshots&&!images.length)throw new Error('Faltan capturas reales del modelo actual; no se genero un reporte con imagenes simuladas.');
    const stem=`${win32.basename(snapshot.modelPath).replace(/\.[^.]+$/,'')||'modelo'}-${snapshot.engine}-configuracion`;
    const word=join(options.outputDirectory,`${stem}.docx`),json=join(options.outputDirectory,`${stem}.json`);
    const bytes=await Packer.toBuffer(this.composer.compose(snapshot,images,basename(json),max));
    await mkdir(options.outputDirectory,{recursive:true});
    for(const [path,content] of [[word,bytes],[json,JSON.stringify(snapshot,null,2)+'\n']] as const) {
      const temporary=`${path}.${randomUUID()}.tmp`;
      try{await writeFile(temporary,content,{flag:'wx'});await rename(temporary,path);}finally{await rm(temporary,{force:true});}
    }
    return {word,json,tableCount:snapshot.tables.length,screenshotCount:images.length,warnings:[...snapshot.warnings,...(!images.length?['Sin capturas reales adjuntas.']:[])]};
  }
}

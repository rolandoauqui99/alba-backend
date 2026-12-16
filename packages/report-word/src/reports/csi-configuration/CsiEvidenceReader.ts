import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import sharp from 'sharp';
import type {CsiConfigurationSnapshot,CsiEvidenceManifest} from '@app-alba/reporting';

/** Never substitutes a rendered sketch or a screenshot from a different model/run. */
export class CsiEvidenceReader {
  async read(snapshot:CsiConfigurationSnapshot, path?:string) {
    if(!path?.trim()) return [];
    const manifest=JSON.parse(await readFile(path,'utf8')) as CsiEvidenceManifest;
    if(manifest.engine!==snapshot.engine || manifest.modelPath.toLowerCase()!==snapshot.modelPath.toLowerCase() || manifest.fingerprint!==snapshot.fingerprint) {
      throw new Error('Las capturas pertenecen a otro modelo o a una configuracion anterior. Vuelve a capturar el programa actual.');
    }
    if(!Array.isArray(manifest.screenshots)) throw new Error('Manifiesto de capturas invalido.');
    const images=[];
    for(const item of manifest.screenshots) {
      if(!item.caption?.trim() || !Number.isFinite(Date.parse(item.capturedAt))) throw new Error('Cada captura necesita titulo y fecha de captura.');
      const data=await readFile(item.filePath);
      if(createHash('sha256').update(data).digest('hex')!==item.sha256) throw new Error(`La captura fue modificada: ${item.filePath}.`);
      const meta=await sharp(data).metadata();
      if(!meta.width||!meta.height||!['png','jpeg'].includes(meta.format)) throw new Error('Usa capturas PNG o JPEG.');
      images.push({...item,data,width:meta.width,height:meta.height,type:meta.format==='png'?'png' as const:'jpg' as const});
    }
    return images;
  }
}
export type CsiReportImage = Awaited<ReturnType<CsiEvidenceReader['read']>>[number];

import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {dirname} from 'node:path';
import {createHash} from 'node:crypto';
import type {CsiConfigurationSnapshot,CsiEvidenceManifest} from './CsiConfigurationSnapshot.js';

/** Connects genuine externally captured images to an immutable model readback. */
export class CsiEvidenceRecorder {
  async record(snapshot:CsiConfigurationSnapshot,images:readonly {filePath:string;caption:string;capturedAt:string}[],path:string) {
    const screenshots=[];
    for(const item of images) {
      if(!item.caption.trim()||!Number.isFinite(Date.parse(item.capturedAt)))throw new Error('La captura necesita titulo y fecha.');
      const bytes=await readFile(item.filePath);
      screenshots.push({...item,sha256:createHash('sha256').update(bytes).digest('hex')});
    }
    const manifest:CsiEvidenceManifest={engine:snapshot.engine,modelPath:snapshot.modelPath,fingerprint:snapshot.fingerprint,screenshots};
    await mkdir(dirname(path),{recursive:true});await writeFile(path,JSON.stringify(manifest,null,2)+'\n');
    return manifest;
  }
}

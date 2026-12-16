import {connectToEtabs,eUnits} from 'csi-ts';
import {CsiFramePropertyReader} from '@app-alba/csi-engine';
import {readFile,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
const output=resolve('artifacts/etabs-robot-comparison');const p=JSON.parse(await readFile(join(output,'prepared.json'),'utf8'));
const c=await connectToEtabs({attachOnly:true,processId:25596});try{
 await c.sapModel.setPresentUnits(eUnits.kN_m_C);
 const reader=new CsiFramePropertyReader(c);
 const data=await reader.read(p.model);
 const connectivity=await reader.connectivity(p.model);
 await writeFile(join(output,'connectivity.json'),JSON.stringify(connectivity,null,2));
 console.log('CSI connectivity changes:',connectivity.changes.length);
 await writeFile(join(output,'frame-properties.json'),JSON.stringify(data,null,2));
 console.log('Read back effective properties and axes:',Object.keys(data).length);console.log(Object.entries(data).slice(0,1));
}finally{await c.closeAsync();}

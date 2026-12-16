import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {gunzipSync} from 'node:zlib';

/** Reads package/package.json from an npm tarball without depending on the system tar. */
function archiveManifest(archive){
  const data=gunzipSync(fs.readFileSync(archive));
  for(let offset=0;offset+512<=data.length;){
    const name=data.toString('utf8',offset,offset+100).replace(/\0.*$/s,'');
    if(!name)break;
    const size=parseInt(data.toString('utf8',offset+124,offset+136).replace(/\0.*$/s,'').trim()||'0',8);
    if(name==='package/package.json')return JSON.parse(data.toString('utf8',offset+512,offset+512+size));
    offset+=512+Math.ceil(size/512)*512;
  }
  throw new Error(`No se encontro package.json en ${archive}`);
}

/** Produces versioned npm archives and an explicit local installation manifest. */
export class ModulePackager {
  constructor(graph,npm){this.graph=graph;this.npm=npm;}
  /** Vendored archives reachable from the packed modules, filtered to the current platform. */
  vendored(modules){
    const root=JSON.parse(fs.readFileSync(path.join(this.graph.root,'package.json'),'utf8'));
    const vendor={...root.dependencies,...root.optionalDependencies};
    const found=new Map();
    const visit=name=>{
      const spec=vendor[name];
      if(found.has(name)||typeof spec!=='string'||!spec.startsWith('file:'))return;
      const archive=path.resolve(this.graph.root,spec.slice('file:'.length));
      const config=archiveManifest(archive);
      if(config.os&&!config.os.includes(process.platform)||config.cpu&&!config.cpu.includes(process.arch))return;
      const dependencies=Object.keys({...config.dependencies,...config.optionalDependencies}).filter(dependency=>vendor[dependency]);
      found.set(name,{archive,config,dependencies});
      dependencies.forEach(visit);
    };
    for(const item of modules)Object.keys({...item.config.dependencies,...item.config.optionalDependencies}).forEach(visit);
    for(const item of found.values())item.dependencies=item.dependencies.filter(name=>found.has(name));
    return [...found.values()];
  }
  pack(names){
    const destination=path.join(this.graph.root,'artifacts','modules-local');
    fs.mkdirSync(destination,{recursive:true});
    const modules=this.graph.ordered(names).filter(item=>!item.config.private);
    const packages=[];
    // Independent libraries (csi-ts, opensees-ts, ...) ship as prebuilt archives in vendor/.
    for(const item of this.vendored(modules)){
      fs.copyFileSync(item.archive,path.join(destination,path.basename(item.archive)));
      modules.push({config:item.config});
      packages.push({name:item.config.name,version:item.config.version,file:path.basename(item.archive),dependencies:item.dependencies,
        sha256:createHash('sha256').update(fs.readFileSync(item.archive)).digest('hex')});
      console.log(`[vendor] ${item.config.name}: ${path.basename(item.archive)}`);
    }
    for(const item of modules){
      if(!item.folder)continue;
      const result=JSON.parse(this.npm.run(['pack',item.folder,'--ignore-scripts','--json','--pack-destination',destination],{capture:true}))[0];
      if(!result?.filename)throw new Error(`npm pack no devolvio archivo: ${item.config.name}`);
      const archive=path.join(destination,result.filename);
      packages.push({name:item.config.name,version:item.config.version,file:result.filename,
        dependencies:Object.keys({...item.config.dependencies,...item.config.optionalDependencies}).filter(name=>modules.some(module=>module.config.name===name)),
        sha256:createHash('sha256').update(fs.readFileSync(archive)).digest('hex')});
      console.log(`[pack] ${item.config.name}: ${result.filename}`);
    }
    const manifest={platform:process.platform,arch:process.arch,packages};
    fs.writeFileSync(path.join(destination,'modules.json'),JSON.stringify(manifest,null,2)+'\n');
    fs.writeFileSync(path.join(destination,'install-local.mjs'),`import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
const folder=path.dirname(fileURLToPath(import.meta.url));
const manifest=JSON.parse(fs.readFileSync(path.join(folder,'modules.json'),'utf8'));
const byName=new Map(manifest.packages.map(p=>[p.name,p]));
const selected=new Map();
function include(name){
 if(selected.has(name))return;
 const p=byName.get(name);if(!p)throw new Error('Modulo no incluido: '+name);
 selected.set(name,p);for(const dependency of p.dependencies)include(dependency);
}
for(const name of process.argv.slice(2).length?process.argv.slice(2):byName.keys())include(name);
for(const p of selected.values()){
 const actual=createHash('sha256').update(fs.readFileSync(path.join(folder,p.file))).digest('hex');
 if(actual!==p.sha256)throw new Error('Archivo modificado: '+p.file);
}
const cli=process.env.npm_execpath||path.join(path.dirname(process.execPath),'node_modules/npm/bin/npm-cli.js');
const result=spawnSync(process.execPath,[cli,'install',...Array.from(selected.values(),p=>path.join(folder,p.file)),'--no-audit','--no-fund'],{stdio:'inherit',windowsHide:true});
if(result.error)throw result.error;
process.exitCode=result.status??1;
`);
    return {destination,manifest};
  }
}

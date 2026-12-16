import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {WorkspaceGraph} from './modules/WorkspaceGraph.mjs';
import {NpmRunner} from './modules/NpmRunner.mjs';
import {ModuleBuilder} from './modules/ModuleBuilder.mjs';
import {DependencyAuditor} from './modules/DependencyAuditor.mjs';
import {ModulePackager} from './modules/ModulePackager.mjs';
import {StandaloneVerifier} from './modules/StandaloneVerifier.mjs';

const root=path.resolve(fileURLToPath(new URL('..',import.meta.url)));
const [command='list',...args]=process.argv.slice(2);
const graph=new WorkspaceGraph(root),npm=new NpmRunner(root);
const scope=args.indexOf('--scope'),names=scope>=0?args[scope+1].split(','):undefined;
try{
  if(command==='build')new ModuleBuilder(graph,npm).build(names);
  else if(command==='audit')new DependencyAuditor(graph).verify(names);
  else if(command==='pack'){
    const targets=names??JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8')).workspaces.map(w=>JSON.parse(fs.readFileSync(path.join(root,w,'package.json'),'utf8')).name);
    new ModuleBuilder(graph,npm).build(targets);
    new DependencyAuditor(graph).verify(targets);
    new ModulePackager(graph,npm).pack(targets);
  }
  else if(command==='verify')new StandaloneVerifier(graph,npm).verify();
  else if(command==='list')for(const item of graph.ordered(names))console.log(`${item.config.name}\t${item.directory}`);
  else throw new Error(`Unknown module command: ${command}`);
}catch(error){console.error(error.message);process.exitCode=1;}

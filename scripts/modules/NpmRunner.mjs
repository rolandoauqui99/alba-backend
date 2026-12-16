import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export class NpmRunner {
  constructor(root){this.root=root;}
  run(args,{cwd=this.root,capture=false,env={}}={}){
    const candidates=[process.env.npm_execpath,path.join(path.dirname(process.execPath),'node_modules/npm/bin/npm-cli.js')];
    const cli=candidates.find(file=>file&&file.endsWith('.js')&&fs.existsSync(file));
    if(!cli)throw new Error('No se encontro npm-cli.js. Ejecuta el comando mediante npm run.');
    const result=spawnSync(process.execPath,[cli,...args],{cwd,env:{...process.env,...env},encoding:'utf8',stdio:capture?'pipe':'inherit',windowsHide:true});
    if(result.error)throw result.error;
    if(result.status!==0)throw new Error(`npm ${args.join(' ')} failed (${result.status}).\n${result.stderr??''}\n${capture?result.stdout??'':''}`);
    return result.stdout??'';
  }
}

import fs from 'node:fs';
import path from 'node:path';

/** Workspace discovery, dependency ordering and cycle validation shared by build/pack/verify. */
export class WorkspaceGraph {
  constructor(root){
    this.root=path.resolve(root);
    const manifest=JSON.parse(fs.readFileSync(path.join(this.root,'package.json'),'utf8'));
    this.packages=new Map(manifest.workspaces.map(directory=>{
      const folder=path.resolve(this.root,directory),config=JSON.parse(fs.readFileSync(path.join(folder,'package.json'),'utf8'));
      return [config.name,{directory,folder,config}];
    }));
  }
  ordered(names=[...this.packages.keys()],{includeDevelopment=false}={}){
    const state=new Map(),ordered=[];
    const visit=(name,chain=[])=>{
      if(state.get(name)===2)return;
      if(state.get(name)===1)throw new Error(`Workspace dependency cycle: ${[...chain,name].join(' -> ')}`);
      const item=this.packages.get(name);if(!item)throw new Error(`Unknown module: ${name}`);
      state.set(name,1);
      for(const dependency of Object.keys({...item.config.dependencies,...item.config.optionalDependencies,...(includeDevelopment?item.config.devDependencies:{})})){
        if(this.packages.has(dependency))visit(dependency,[...chain,name]);
      }
      state.set(name,2);ordered.push(item);
    };
    for(const name of names)visit(name);
    return ordered;
  }
}

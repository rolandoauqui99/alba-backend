/** Build dependencies once in topological order; native backend compilation stays explicit. */
export class ModuleBuilder {
  constructor(graph,npm){this.graph=graph;this.npm=npm;}
  build(names){
    // Optional feature adapters need their existing workspace development dependencies at build time.
    // Packaging keeps using the runtime graph and does not bundle optional engineering peers.
    const modules=this.graph.ordered(names,{includeDevelopment:true});
    for(const item of modules){
      const script=item.config.scripts?.['build:client']?'build:client':'build';
      if(!item.config.scripts?.[script])continue;
      process.stdout.write(`\n[build] ${item.config.name}\n`);
      this.npm.run(['run',script,'--workspace',item.config.name]);
    }
    return modules;
  }
}

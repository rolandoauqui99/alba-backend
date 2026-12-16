/** Presentation aggregation only: collect existing weights by level and component without rounding. */
export function weightComponentTable(items:readonly {levelId:string;component:string;weight:number}[],levelIds:readonly string[]=[]) {
  const components=[...new Set(items.map(item=>item.component))];
  const levels=new Map<string,{levelId:string;weights:Map<string,number>;total:number}>();
  for(const levelId of levelIds) levels.set(levelId,{levelId,weights:new Map(),total:0});
  for(const item of items){
    let row=levels.get(item.levelId);
    if(!row){row={levelId:item.levelId,weights:new Map(),total:0};levels.set(item.levelId,row);}
    row.weights.set(item.component,(row.weights.get(item.component)??0)+item.weight);
    row.total+=item.weight;
  }
  return {components,rows:[...levels.values()]};
}

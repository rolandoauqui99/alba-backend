import type {RawGeometry} from '../../contracts/GeometrySource.js';
import type {SlabLoadBehavior} from './types.js';

/** Numbers use the caller's consistent force/length system. */
/** One way, an aligerado unless `construction` says it is a solid slab. */
export type SlabPanelRegime=({type:'bidirectional'}|{type:'unidirectional';spanDirection:'x'|'y';selfWeightPerArea:number;construction?:'solid'}) & {
 /** Physical thickness; optional only for legacy API callers using a floor-wide thickness. */
 thickness?:number;
};
export interface SlabPanelAssignment {panelId:string;label?:string;regime:SlabPanelRegime}

/** Independent of vertex order, winding and detector enumeration. Changed contours do not inherit an assignment. */
export function slabPanelId(points:readonly {x:number;y:number}[]):string {
 const values=points.map(p=>`${Number(p.x.toPrecision(14))},${Number(p.y.toPrecision(14))}`);
 if(values.length>1&&values[0]===values[values.length-1])values.pop();
 if(values.length<3)throw new Error('A slab panel requires at least three contour vertices.');
 const variants:string[]=[];
 for(const order of [values,[...values].reverse()])for(let i=0;i<order.length;i++)variants.push([...order.slice(i),...order.slice(0,i)].join(';'));
 return `panel:${variants.sort()[0]}`;
}
export function validateSlabRegime(regime:SlabPanelRegime):void {
 if(regime.thickness!==undefined&&(!Number.isFinite(regime.thickness)||regime.thickness<=0))throw new Error('Slab panel thickness must be finite and positive.');
 if(regime.type==='bidirectional')return;
 if(regime.type!=='unidirectional'||!['x','y'].includes(regime.spanDirection)||!Number.isFinite(regime.selfWeightPerArea)||regime.selfWeightPerArea<=0)throw new Error('A one-way slab requires an X/Y direction and a finite positive self weight per area.');
 if(regime.construction!==undefined&&regime.construction!=='solid')throw new Error('A one-way slab is an aligerado or solid.');
}
/** Resolves once for repeated partition/weight evaluations, rather than scanning assignments for every cell. */
export function slabRegimeResolver(fallback:SlabPanelRegime,assignments:readonly SlabPanelAssignment[]=[]):(panelId:string)=>SlabPanelRegime {
 validateSlabRegime(fallback);
 const byId=new Map<string,SlabPanelRegime>();
 for(const assignment of assignments){
  if(!assignment.panelId||byId.has(assignment.panelId))throw new Error('Missing or duplicate slab panel assignment.');
  validateSlabRegime(assignment.regime);byId.set(assignment.panelId,assignment.regime);
 }
 return id=>byId.get(id)??fallback;
}
export function slabTributaryResolver(fallback:SlabPanelRegime,thickness:number,assignments?:readonly SlabPanelAssignment[]):(slab:RawGeometry)=>SlabLoadBehavior {
 const resolve=slabRegimeResolver(fallback,assignments);
 return slab=>{const regime=resolve(slabPanelId(slab.points));return regime.type==='bidirectional'?regime:{type:'unidirectional',spanDirection:regime.spanDirection,thickness:regime.thickness??thickness};};
}
export function orphanSlabAssignments(assignments:readonly SlabPanelAssignment[],panels:readonly {points:readonly {x:number;y:number}[]}[]):SlabPanelAssignment[]{
 const ids=new Set(panels.map(panel=>slabPanelId(panel.points)));
 return assignments.filter(assignment=>!ids.has(assignment.panelId));
}

/** Maximum configured panel thickness, without a hidden default or unit conversion. */
export function maximumPanelThickness(assignments:readonly SlabPanelAssignment[]):number|undefined {
 let maximum:number|undefined;
 for(const {regime} of assignments){
  if(regime.thickness===undefined)continue;
  validateSlabRegime(regime);
  maximum=maximum===undefined?regime.thickness:Math.max(maximum,regime.thickness);
 }
 return maximum;
}

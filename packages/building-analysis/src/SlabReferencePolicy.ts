import {maximumPanelThickness} from '@app-alba/analysis-core/analysis/tributary/SlabPanelAssignments';
import type {BuildingVerificationInput} from './types.js';

/** Boundary policy, shared by metering and structural preparation; slab weights retain each panel's own thickness. */
export function resolveSlabReference<T extends BuildingVerificationInput>(input:T,activePanelIds?:ReadonlySet<string>):T {
 if(input.slabReferencePolicy!=='maximum-panel-thickness')return input;
 const assignments=(input.typicalFloor.slabAssignments??[]).filter(item=>!activePanelIds||activePanelIds.has(item.panelId));
 const thickness=maximumPanelThickness(assignments);
 if(thickness===undefined)throw new Error('Define el espesor de los paños para obtener la altura de solera y de entrepiso.');
 let elevation=0;
 const levels=input.levels.map(({elevation:_oldElevation,bondBeamDepth:_oldDepth,...level})=>({
  ...level,elevation:elevation+=level.wallHeight+thickness,bondBeamDepth:thickness,
 }));
 return {...input,slabThickness:thickness,levels};
}

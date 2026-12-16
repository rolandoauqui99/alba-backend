import {units} from '@app-alba/engineering-units';
import {effectiveGeometry} from './geometry.js';
import {planPanels,usesSlabPanelProjection} from './slabPanels.js';
import {slabAnalysisLayer} from './slabAnalysisSource.js';
import type {ProjectSettings} from './ProjectDocument.js';
/** Materializes only surviving panels for existing analysis selectors, without altering the import. */
export function analysisGeometry(settings:ProjectSettings){
 const geometry=effectiveGeometry(settings);
 if(!usesSlabPanelProjection(settings))return geometry;
 const scale=units.convert(1,'m',settings.building.drawingLengthUnit??'m');
 const panels=planPanels(settings);
 const slabs=panels.map(panel=>({handle:'active-slab:'+panel.id,type:'Polyline' as const,closed:true,area:panel.area*scale*scale,length:panel.perimeter*scale,points:panel.points.map(p=>({x:p.x*scale,y:p.y*scale,z:0}))}));
 return {...geometry,tags:{...geometry.tags,...Object.fromEntries(slabs.map((slab,i)=>[slab.handle,panels[i]!.label]))},layers:{...geometry.layers,[slabAnalysisLayer(settings)]:slabs}};
}

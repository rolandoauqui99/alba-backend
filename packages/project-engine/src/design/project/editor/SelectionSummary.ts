import type {ProjectEditorEntity} from './ProjectEditor.js';

export interface SelectionSummary {
 count:number;
 area?:number;
 perimeter?:number;
 length?:number;
 unavailable:number;
}
const valid=(value:unknown):value is number=>typeof value==='number'&&Number.isFinite(value)&&value>=0;

/** Sums existing measurements, without unioning contours or recalculating geometry. */
export function summarizeSelection(entities:readonly ProjectEditorEntity[]):SelectionSummary {
 const summary:SelectionSummary={count:entities.length,unavailable:0};
 for(const entity of entities){
  const area=entity.properties.find(property=>property.key==='area')?.value;
  const perimeter=entity.properties.find(property=>property.key==='perimeter')?.value;
  // Providers without a contour can still publish a measured closed section.
  const closed=entity.contour?.closed??valid(area);
  if(closed){
   if(valid(area))summary.area=(summary.area??0)+area;
   if(valid(perimeter))summary.perimeter=(summary.perimeter??0)+perimeter;
   if(!valid(area)||!valid(perimeter))summary.unavailable++;
  }else if(entity.contour&&entity.contour.points.length===1){
   // Points contribute to the selection count, not to lengths or surfaces.
  }else if(valid(perimeter))summary.length=(summary.length??0)+perimeter;
  else summary.unavailable++;
 }
 return summary;
}

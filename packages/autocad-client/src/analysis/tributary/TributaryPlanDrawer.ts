import type {GeometryQuery,RawGeometry} from '@app-alba/analysis-core';
import {Layer,type LayerReference} from 'cad-ts';
import type {CadDrawing} from '../../cad/CadDrawing.js';
import type {TributaryPositionOptions} from './TributaryAreaDrawer.js';

export interface TributaryPlanOptions {
    enabled?:boolean;
    /** Original layers whose lines and polylines accompany the areas. */
    layers?:LayerReference[];
}
export interface TributaryPlanGeometry {geometry:RawGeometry;layer:LayerReference}
export type TributaryPlanQuery=Pick<GeometryQuery,'getGeometryByLayer'>;

/** Original plan outlines, independently of tributary partitioning. */
export class TributaryPlanDrawer {
    static validate(options:TributaryPlanOptions={}):void {
        if(!options.enabled)return;
        if(!options.layers?.length)throw new Error('plan.layers: indica al menos una capa de la planta original.');
        for(const layer of options.layers)Layer.name(layer);
    }
    static async prepare(query:TributaryPlanQuery|undefined,options:TributaryPlanOptions={}):Promise<TributaryPlanGeometry[]> {
        this.validate(options);
        if(!options.enabled)return [];
        if(!query)throw new Error('Pasa query como cuarto argumento de TributaryAreaDrawer.draw, o usa TributaryAreaWorkflow.run.');
        const layers=new Map<string,LayerReference>();
        for(const layer of options.layers!)if(!layers.has(Layer.name(layer).toLowerCase()))layers.set(Layer.name(layer).toLowerCase(),layer);
        const groups=await Promise.all([...layers.values()].map(async layer=>(await query.getGeometryByLayer(Layer.name(layer))).map(geometry=>({geometry,layer}))));
        const unique=new Map<string,TributaryPlanGeometry>();
        for(const item of groups.flat())if(!unique.has(item.geometry.handle.toUpperCase()))unique.set(item.geometry.handle.toUpperCase(),item);
        const geometries=[...unique.values()];
        for(const {geometry} of geometries){
            if(geometry.points.length<(geometry.closed?3:2)||geometry.points.some(p=>!Number.isFinite(p.x)||!Number.isFinite(p.y)||!Number.isFinite(p.z??0)))throw new Error('La geometria '+geometry.handle+' de la planta no tiene un contorno valido.');
        }
        return geometries;
    }
    static async draw(cad:CadDrawing,geometries:readonly TributaryPlanGeometry[],position:TributaryPositionOptions,options:TributaryPlanOptions={}):Promise<void> {
        if(!options.enabled||!geometries.length)return;
        for(const {geometry,layer} of geometries){
            const points=geometry.points.map(p=>({x:p.x+(position.offsetX??0),y:p.y+(position.offsetY??0),z:p.z??0}));
            // Create fresh entities, carrying geometry and the source layer name only.
            // Never clone source handles, tags, XData, attributes or extension dictionaries.
            await cad.polyline(points,geometry.closed,{layer:Layer.name(layer)});
        }
    }
}

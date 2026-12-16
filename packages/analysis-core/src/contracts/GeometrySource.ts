import type { LayerReference } from '@app-alba/layers';
export interface RawGeometry {
    handle: string;
    type: 'Line' | 'Polyline';
    points: { x: number; y: number; z: number }[];
    length: number;
    closed: boolean;
    area: number;
}

export interface GeometryQuery {
 getGeometryByLayer(layer:LayerReference):Promise<RawGeometry[]>;
 getGeometryByTag(tag:string):Promise<RawGeometry[]>;
 getTagsByHandles(handles:string[]):Promise<Record<string,string|null>>;
}
export interface GeometrySelector {
 resolve(client:GeometryQuery):Promise<RawGeometry[]>;
 describe():string;
 resolveLabels(client:GeometryQuery):Promise<Map<string,string>>;
}

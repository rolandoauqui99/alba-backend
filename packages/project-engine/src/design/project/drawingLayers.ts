import type {EntityRef} from '@app-alba/editor-core';
import { LayerCatalog, type DrawingLayers } from '@app-alba/editor-core';
import type { ProjectSettings } from './ProjectDocument.js';
export const DEFAULT_LAYER_COLOR='#657786';
/** Imported layer names are geometric provenance; structural roles remain in their existing adapter. */
export function drawingLayers(settings: ProjectSettings): DrawingLayers {
    const saved = settings.drawingLayers;
    const layers = [...(saved?.layers ?? [])];
    const names = new Set(layers.map(l => l.name.toLowerCase()));
    const aliases=new Set(Object.keys(saved?.aliases??{}).map(name=>name.toLowerCase()));
    for (const name of ['0', 'Losas', ...Object.keys(settings.geometry?.layers ?? {}), ...settings.planEdits.created.map(o => o.role)])
        if (!names.has(name.toLowerCase()) && !aliases.has(name.toLowerCase())) {
            names.add(name.toLowerCase());
            layers.push({ name, color: Object.entries(settings.importedLayerStyles??{}).find(([source])=>source.toLowerCase()===name.toLowerCase())?.[1].color??DEFAULT_LAYER_COLOR });
        }
    return { layers, assignments: saved?.assignments ?? {}, current: saved && names.has(saved.current.toLowerCase()) ? saved.current : '0', ...(saved?.aliases ? { aliases: saved.aliases } : {}) };
}
export function entityLayer(settings:ProjectSettings,handle:string,sourceLayer:string):string {
 const saved=settings.drawingLayers;
 const alias=Object.entries(saved?.aliases??{}).find(([source])=>source.toLowerCase()===sourceLayer.toLowerCase())?.[1];
 const name=saved?.assignments[handle]??alias??sourceLayer??'0';
 return saved?.layers.find(layer=>layer.name.toLowerCase()===name.toLowerCase())?.name??name;
}
export function layerAppearance(settings: ProjectSettings, name: string) { const layer = drawingLayers(settings).layers.find(l => l.name === name); return { color: layer?.color ?? DEFAULT_LAYER_COLOR, ...(layer?.lineType ? { lineType: layer.lineType } : {}), ...(layer?.lineWeight !== undefined ? { lineWeight: layer.lineWeight } : {}), ...(layer?.opacity !== undefined ? { opacity: layer.opacity } : {}) }; }
export function layerColor(settings: ProjectSettings, layer: string): string { return drawingLayers(settings).layers.find(l => l.name === layer)?.color ?? '#657786'; }
export function assignDrawingLayer(settings: ProjectSettings, handles: readonly string[], name: string): ProjectSettings { return { ...settings, drawingLayers: new LayerCatalog(drawingLayers(settings)).assign(handles, name) }; }
export function layerView(settings: ProjectSettings) { const { layers } = drawingLayers(settings); return { hiddenLayers: layers.filter(l => l.visible === false || l.frozen === true).map(l => l.name), lockedLayers: layers.filter(l => l.locked).map(l => l.name) }; }

/** Persistent visual identity for model and generated entities. */
/** Layers nothing may change on: those locked for the session and those locked in the project. */
export function lockedLayerNames(settings:ProjectSettings,viewLocked:readonly string[]=[]):readonly string[]{return [...viewLocked,...drawingLayers(settings).layers.filter(layer=>layer.locked).map(layer=>layer.name)];}
export function drawingLayerId(ref:EntityRef):string{return ref.kind==='object'?ref.id:ref.kind==='slab'?'panel:'+ref.id:ref.kind+':'+ref.id;}

/**
 * The layer an object of a role is drawn on when none is chosen: the one its role is read from (MUROS_X, PARAPETOS...),
 * as the catalog spells it, whatever its case; undefined where the role is read from no layer.
 */
export function roleDrawingLayer(settings: ProjectSettings, role: string): string | undefined {
    const value = (settings.building.typicalFloor.sources as Readonly<Record<string, { values: readonly (string | { name: string })[] } | undefined>>)[role]?.values[0];
    const source = value === undefined ? undefined : typeof value === 'string' ? value : value.name;
    return source && (drawingLayers(settings).layers.find(layer => layer.name.toLowerCase() === source.toLowerCase())?.name ?? source);
}

/** The settings with the layer in the catalog, the current one kept. */
export function withDrawingLayer(settings: ProjectSettings, name: string): ProjectSettings {
    const catalog = drawingLayers(settings);
    if (catalog.layers.some(layer => layer.name.toLowerCase() === name.toLowerCase())) return settings;
    return { ...settings, drawingLayers: { ...catalog, layers: [...catalog.layers, { name, color: DEFAULT_LAYER_COLOR }] } };
}

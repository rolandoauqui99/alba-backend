import { LayerCatalog } from '@app-alba/editor-core';
import { planObjects } from './geometry.js';
import { planPanels,slabPanelLayer } from './slabPanels.js';
import { drawingLayers, entityLayer } from './drawingLayers.js';
import { retainedTributaryAssignments } from './tributaryLayers.js';
import type { ProjectSettings } from './ProjectDocument.js';
/** Includes hidden active entities; deleted objects remain only in reversible edit history. */
export interface AdditionalLayerMember {
    id: string;
    layer: string;
}
export function layerMembers(settings: ProjectSettings, additional: readonly AdditionalLayerMember[] = []) { return [...additional.map(m => ({ id: m.id, layer: entityLayer(settings, m.id, m.layer) })), ...planObjects(settings).filter(o=>!o.excluded).map(o => ({ id: o.handle, layer: o.layer })), ...planPanels(settings).map(p => ({ id: 'panel:' + p.id, layer: slabPanelLayer(settings,p) }))]; }
function materialized(settings: ProjectSettings, additional: readonly AdditionalLayerMember[] = []) { const state = drawingLayers(settings), members = layerMembers(settings, additional); return { ...state, assignments: { ...retainedTributaryAssignments(settings), ...Object.fromEntries(members.map(e => [e.id, e.layer])) } }; }
export function renameDrawingLayer(settings: ProjectSettings, name: string, next: string, additional: readonly AdditionalLayerMember[] = []): ProjectSettings { return { ...settings, drawingLayers: new LayerCatalog(materialized(settings, additional)).rename(name, next) }; }
export function removeDrawingLayer(settings: ProjectSettings, name: string, additional: readonly AdditionalLayerMember[] = []): ProjectSettings { return { ...settings, drawingLayers: new LayerCatalog(materialized(settings, additional)).remove(name, layerMembers(settings, additional).some(e => e.layer === name)) }; }
export function mergeDrawingLayer(settings: ProjectSettings, name: string, target: string, additional: readonly AdditionalLayerMember[] = []): ProjectSettings { return { ...settings, drawingLayers: new LayerCatalog(materialized(settings, additional)).merge(name, target) }; }

import type { ProjectDocument } from './ProjectDocument.js';
import type { Selection } from './workspaceStore.js';
import { entityKey } from '@app-alba/editor-core';
import { entityLayerId, projectEditor, editorSelectionRefs } from './editor/ProjectEditor.js';
import { drawingLayers, entityLayer, assignDrawingLayer } from './drawingLayers.js';
export {drawingLayerId} from './drawingLayers.js';
export function drawingLayerEntities(document: ProjectDocument, selection?: Selection) {
    const refs = selection ? new Set(editorSelectionRefs(document, selection).map(entityKey)) : undefined;
    return projectEditor.entities(document).flatMap(entity => {
        const id = entityLayerId(entity);
        if (entity.reference || (refs && !refs.has(entityKey(entity.ref))))
            return [];
        const source = entity.properties.find(p => p.key === 'layer')?.value;
        return [{ id, kind: entity.ref.kind, layer: entityLayer(document.settings, id, typeof source === 'string' ? source : entity.ref.kind === 'slab' ? 'Losas' : '0') }];
    });
}
/** One assignment policy for single, mixed and derived selections. No structural edits. */
export function assignSelectedDrawingLayer(document: ProjectDocument, selection: Selection, name: string) {
    if (!selection)
        throw new Error('Selecciona un objeto.');
    const targets = drawingLayerEntities(document, selection), catalog = drawingLayers(document.settings);
    if (!targets.length)
        throw new Error('La selección ya no está disponible.');
    const destination = catalog.layers.find(l => l.name === name);
    if (!destination)
        throw new Error('Capa desconocida: ' + name);
    if (destination.locked || destination.frozen)
        throw new Error('Desbloquea y descongela la capa destino.');
    const locked = targets.find(t => catalog.layers.find(l => l.name === t.layer)?.locked);
    if (locked)
        throw new Error('Desbloquea la capa ' + locked.layer + ' antes de reasignar sus objetos.');
    return assignDrawingLayer(document.settings, targets.map(t => t.id), name);
}

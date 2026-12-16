import { entityKey, type EntityRef, type GeometryEntity, type Point } from '@app-alba/editor-core';
import { lockedLayerNames } from '../drawingLayers.js';
import type { ProjectDocument } from '../ProjectDocument.js';
import { chainedTransaction, projectEditor, type EditorTransaction } from './ProjectEditor.js';

/** Moves axes and openings as one edit. Walls and columns keep their own path, through the plan edits. */
export function prepareEntityTranslation(document: ProjectDocument, refs: readonly EntityRef[], delta: Point, lockedLayers: readonly string[] = []): EditorTransaction {
  const locked = lockedLayerNames(document.settings, lockedLayers);
  return chainedTransaction(document.settings, projectEditor.selected(document, refs).map((entity) => {
    const move = entity.reference?.move;
    if (!move) throw new Error(`${entity.label} no se puede mover.`);
    return (base) => move.translate(base, delta, locked);
  }));
}

/** Where they would end up; a move the model refuses throws, and has nothing to show. */
export function translatedOutlines(document: ProjectDocument, refs: readonly EntityRef[], delta: Point, lockedLayers: readonly string[] = []): readonly GeometryEntity[] {
  const settings = prepareEntityTranslation(document, refs, delta, lockedLayers).next;
  return projectEditor.selected({ ...document, settings }, refs).flatMap((entity) => {
    const outline = entity.reference?.move?.outline();
    return outline ? [{ id: entityKey(entity.ref), category: entity.ref.kind, layer: '', ...outline }] : [];
  });
}

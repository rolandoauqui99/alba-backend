import { slabPanelId } from '@app-alba/analysis-core/analysis/tributary/SlabPanelAssignments';
import type { EntityRef, Transform2D } from '@app-alba/editor-core';
import { planObjects } from '../geometry.js';
import { newImmediateError } from '../planValidation.js';
import type { ProjectSettings } from '../ProjectDocument.js';
import { activateSlabContour, detectedSlabObjects, planPanels, slabPanelLayer, withDetectedSlabContours, withSlabContourEdits, withSlabRegime } from '../slabPanels.js';
import { copiedGeometry } from './GeometryAdapter.js';
import type { EditorTransaction } from './ProjectEditor.js';

export function copyableRefs(settings: ProjectSettings, refs: readonly EntityRef[], lockedLayers: readonly string[] = []): readonly EntityRef[] {
  if (!refs.length) return [];
  const objects = planObjects(settings);
  const panels = planPanels(settings);
  return refs.every(ref => {
    if (ref.kind === 'slab') {
      const panel = panels.find(item => item.id === ref.id);
      return !!panel && !lockedLayers.includes(slabPanelLayer(settings, panel));
    }
    if (ref.kind !== 'object') return false;
    const object = objects.find(item => item.handle === ref.id);
    return !!object && !object.excluded && !lockedLayers.includes(object.layer);
  }) ? refs : [];
}

/** What an object has of its own beyond its contour passes to its copy, by the copy's new identity. */
export function withInheritedProperties(settings: ProjectSettings, pairs: readonly (readonly [string, string])[]): ProjectSettings {
  const elements = { ...settings.materials.elements }, sections = { ...settings.frameSections };
  let materials = false, frames = false;
  for (const [source, copy] of pairs) {
    if (settings.materials.elements?.[source] !== undefined) { elements[copy] = settings.materials.elements[source]!; materials = true; }
    if (settings.frameSections?.[source] !== undefined) { sections[copy] = settings.frameSections[source]!; frames = true; }
  }
  return { ...settings, ...(materials ? { materials: { ...settings.materials, elements } } : {}), ...(frames ? { frameSections: sections } : {}) };
}

/** Copy into one transaction, including the contours that a detected slab needs to remain visible. */
export function prepareGeometryCopy(base: ProjectSettings, refs: readonly EntityRef[], transform: Transform2D): EditorTransaction {
  const panels = planPanels(base);
  const chosenPanels = refs.filter(ref => ref.kind === 'slab').map(ref => {
    const panel = panels.find(item => item.id === ref.id);
    if (!panel) throw new Error('La losa seleccionada ya no está disponible.');
    return panel;
  });
  const source = chosenPanels.some(panel => !panel.sourceHandle)
    ? withDetectedSlabContours(base, detectedSlabObjects(base, () => crypto.randomUUID()))
    : base;
  const selected = new Set(refs.filter(ref => ref.kind === 'object').map(ref => ref.id));
  for (const panel of planPanels(source)) {
    if (chosenPanels.some(chosen => chosen.id === panel.id) && panel.sourceHandle) selected.add(panel.sourceHandle);
  }
  if (!selected.size || selected.size !== refs.length) throw new Error('La selección ya no está disponible.');

  const sourceObjects = planObjects(source).filter(object => selected.has(object.handle));
  const edits = copiedGeometry(source, [...selected], transform);
  const copies = edits.created.slice(source.planEdits.created.length).map((copy, index) => {
    const original = sourceObjects[index]!;
    if (original.role !== 'slabs') return copy;
    const panel = chosenPanels.find(item => item.id === slabPanelId(original.points));
    return panel ? { ...copy, layer: slabPanelLayer(base, panel) } : copy;
  });
  let next: ProjectSettings = { ...source, planEdits: { ...edits, created: [...source.planEdits.created, ...copies] } };
  const contours = withSlabContourEdits(source, next);
  if (contours.conflict) throw new Error('Ya existe una losa con ese contorno.');
  next = contours.settings;

  for (const [index, copy] of copies.entries()) {
    if (copy.role !== 'slabs') continue;
    next = activateSlabContour(next, copy.points);
    const original = sourceObjects[index]!;
    const oldPanelId = slabPanelId(original.points);
    const assignment = base.building.typicalFloor.slabAssignments?.find(item => item.panelId === oldPanelId);
    if (assignment) next = withSlabRegime(next, slabPanelId(copy.points), assignment.regime);
  }
  const error = newImmediateError(base, next);
  if (error) throw new Error(error);
  const inherited = withInheritedProperties(next, sourceObjects.map((original, index) => [original.handle, copies[index]!.handle] as const));
  return { base, next: inherited, sections: inherited.materials !== next.materials ? ['geometry', 'materials'] : ['geometry'] };
}

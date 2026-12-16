import type { ProjectDocument } from '../ProjectDocument.js';
import type { ProjectEditorEntity, ReferenceCapabilities } from '../editor/ProjectEditor.js';
import type { ReferenceSelection } from '../workspaceStore.js';
import { openingShape, openingsOf, prepareOpeningMove, prepareOpeningRemove } from '../openings.js';
import { prepareDimensionRemove } from './planDimensions.js';
import { prepareStairMove, prepareStairRemove, stairOutline, stairPlans } from '../stairs.js';
import { gridsOf, prepareGridRemove, prepareGridTranslation } from './structuralGrids.js';

const entity = (kind: ReferenceSelection['kind'], id: string, label: string, reference: ReferenceCapabilities, contour?: ProjectEditorEntity['contour']): ProjectEditorEntity => ({
  ref: { kind, id }, label, properties: [], selection: { kind, id }, reference, ...(contour ? { contour } : {}),
  matches: (selection) => selection?.kind === kind && selection.id === id,
});

/** Axes, dimensions and openings as entities of the editor; a locked axis offers nothing. A visible axis has its line as its contour, so a selection window takes it. */
export function referenceEntities(document: ProjectDocument): ProjectEditorEntity[] {
  const { settings } = document;
  return [
    ...gridsOf(settings).map((grid) => entity('grid', grid.id, `Eje ${grid.label}`, grid.locked ? {} : {
      remove: (base) => prepareGridRemove(base, grid.id),
      move: { outline: () => ({ points: [grid.start, grid.end], closed: false }), translate: (base, delta, locked) => prepareGridTranslation(base, grid.id, delta, locked) },
    }, grid.hidden ? undefined : { points: [grid.start, grid.end], closed: false })),
    ...(settings.dimensions ?? []).map((dimension) => entity('dimension', dimension.id, 'Cota', { remove: (base) => prepareDimensionRemove(base, dimension.id) })),
    ...openingsOf(settings).map((opening) => entity('opening', opening.id, opening.label, {
      remove: (base) => prepareOpeningRemove(base, opening.id),
      move: {
        outline: () => { const shape = openingShape(settings, opening); return shape ? { points: shape.outline, closed: true } : undefined; },
        translate: (base, delta) => prepareOpeningMove(base, opening.id, delta),
      },
    })),
    // A stair: removed and moved whole, taken by a selection window by the outline around it.
    ...stairPlans(settings).map((plan) => entity('stair', plan.id, `Escalera ${plan.name}`, {
      remove: (base) => prepareStairRemove(base, plan.id),
      move: { outline: () => ({ points: stairOutline(plan), closed: true }), translate: (base, delta) => prepareStairMove(base, plan.id, delta) },
    }, { points: stairOutline(plan), closed: true })),
  ];
}

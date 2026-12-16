import { planObjects } from '../geometry.js';
import { behaviorOf, roleMaterial } from '../planDefinitions.js';
import { ownMaterialKind } from '../objectMaterials.js';
import type { ProjectSettings } from '../ProjectDocument.js';
import type { SelectionFilter } from './GeometryOperations.js';
import type { EntityRef } from './EditorContracts.js';
import { gridsOf } from '../references/structuralGrids.js';

/** The axes, a category of the filter of their own: no object of the plan, nor of any material. */
const GRIDS = { id: 'grid', label: 'Ejes' } as const;

const MATERIAL_LABELS: Readonly<Record<string, string>> = { masonry: 'Albañilería', concrete: 'Concreto', steel: 'Acero' };
const materialOf = (settings: ProjectSettings, object: { handle: string; role: string }) => ownMaterialKind(settings, object.handle) ?? (object.role === 'reference' ? undefined : roleMaterial(object.role as Parameters<typeof roleMaterial>[0]));

/** The categories and materials the plan actually has; the axes, if it has any. */
export function filterChoices(settings: ProjectSettings) {
  const objects = planObjects(settings).filter((object) => !object.excluded);
  return {
    categories: [...[...new Set(objects.map((object) => object.category))].map((id) => ({ id, label: behaviorOf(id)?.plural ?? id })), ...(gridsOf(settings).length ? [GRIDS] : [])],
    materials: [...new Set(objects.flatMap((object) => materialOf(settings, object) ?? []))].map((id) => ({ id, label: MATERIAL_LABELS[id] ?? id })),
  };
}

/** Whether a filter lets this object be selected. A filter with nothing ticked lets everything through. */
export function passesSelectionFilter(settings: ProjectSettings, filter: SelectionFilter | undefined, handle: string): boolean {
  if (!filter?.categories?.length && !filter?.materials?.length) return true;
  const object = planObjects(settings).find((item) => item.handle === handle);
  if (!object) return true;
  if (filter.categories?.length && !filter.categories.includes(object.category)) return false;
  const material = materialOf(settings, object);
  return !filter.materials?.length || (!!material && filter.materials.includes(material));
}

/**
 * Whether a filter lets this entity be selected: an object by its category and material, an axis only where the
 * filter has the axes ticked or nothing ticked at all; anything else, always.
 */
export function refPassesSelectionFilter(settings: ProjectSettings, filter: SelectionFilter | undefined, ref: EntityRef): boolean {
  if (ref.kind === 'object') return passesSelectionFilter(settings, filter, ref.id);
  if (ref.kind !== GRIDS.id || (!filter?.categories?.length && !filter?.materials?.length)) return true;
  return !!filter.categories?.includes(GRIDS.id) && !filter.materials?.length;
}

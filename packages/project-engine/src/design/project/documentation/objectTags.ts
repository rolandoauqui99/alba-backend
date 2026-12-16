import { findMaterial } from '@app-alba/structural-core/materials/MaterialCatalog';
import { typeOfObject } from '../elementTypes.js';
import { objectState, type PlanObject } from '../geometry.js';
import { storeysOf } from '../objectLevels.js';
import type { ProjectSettings } from '../ProjectDocument.js';

export type TagField = 'name' | 'type' | 'section' | 'level' | 'material';
export const TAG_FIELDS: readonly { id: TagField; label: string }[] = [{ id: 'name', label: 'Identificador' }, { id: 'type', label: 'Tipo' }, { id: 'section', label: 'Sección' }, { id: 'level', label: 'Nivel' }, { id: 'material', label: 'Material' }];

/** What an object is, read from the model each time: nothing of it is stored in a tag or a row. */
export function objectProperties(settings: ProjectSettings, object: PlanObject): Readonly<Record<TagField, string>> {
  const measure = objectState(settings, object.handle)?.measure, section = settings.frameSections?.[object.handle];
  const centimetres = (value: number) => String(Number((value * 100).toFixed(1)));
  const sectionText = section?.kind === 'general' ? 'Sección general'
    : section?.kind === 'rectangular' && section.depth && measure ? `${centimetres(measure.thickness)}×${centimetres(section.depth)}`
      : measure ? `${centimetres(measure.thickness)}×${centimetres(measure.length)}` : '';
  const own = settings.materials.elements?.[object.handle], assigned = object.category === 'wall' ? settings.materials.assignments.walls : settings.materials.assignments.concrete;
  const storeys = storeysOf(settings, object.handle), levels = settings.objectLevels?.[object.handle] ? (storeys.length > 1 ? `${storeys[0]}–${storeys.at(-1)}` : storeys[0] ?? '') : 'Típica';
  return { name: object.name, type: typeOfObject(settings, object.handle)?.name ?? '', section: sectionText, level: levels, material: findMaterial(settings.materials, own ?? assigned)?.name ?? '' };
}

export const objectTag = (settings: ProjectSettings, object: PlanObject, fields: readonly TagField[]): string => {
  const values = objectProperties(settings, object);
  return fields.map((field) => values[field]).filter(Boolean).join(' ');
};

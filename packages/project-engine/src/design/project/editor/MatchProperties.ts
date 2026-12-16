import { MatchPropertiesService } from '@app-alba/editor-core';
import { typeOfObject } from '../elementTypes.js';
import { planObjects } from '../geometry.js';
import { prepareObjectLevels } from '../objectLevels.js';
import { prepareTypeAssign, prepareTypeRelease } from '../elementTypes.js';
import { FRAME_CATEGORIES } from '../planDefinitions.js';
import type { InputSection, ProjectDocument, ProjectSettings } from '../ProjectDocument.js';
import { prepareEntityEdit, projectEditor, type EditorTransaction } from './ProjectEditor.js';

/** Something an object can give another: one of its matchable properties, or how the project defines it elsewhere. */
export interface MatchOption { key: string; label: string }

const service = new MatchPropertiesService();
const objectRef = (handle: string) => ({ kind: 'object' as const, id: handle });
const entityOf = (document: ProjectDocument, handle: string) => projectEditor.entities(document).find((entity) => entity.ref.kind === 'object' && entity.ref.id === handle);

/**
 * How an object is defined beyond its own properties, each given only to one of its own category: its material, the
 * section of a frame member, its element type; and the storeys it stands on, to any.
 */
interface Attribute extends MatchOption {
  offered(settings: ProjectSettings, source: string, category: string): boolean;
  sameCategory: boolean;
  prepare(document: ProjectDocument, source: string, target: string): EditorTransaction;
}
const kept = (base: ProjectSettings, next: ProjectSettings, sections: readonly InputSection[]): EditorTransaction => ({ base, next, sections });
const ATTRIBUTES: readonly Attribute[] = [
  { key: 'material', label: 'Material', sameCategory: true, offered: () => true, prepare: ({ settings: base }, source, target) => {
    const elements = { ...base.materials.elements }, own = base.materials.elements?.[source];
    if (own === undefined) delete elements[target]; else elements[target] = own;
    const { elements: _elements, ...catalog } = base.materials;
    return kept(base, { ...base, materials: Object.keys(elements).length ? { ...catalog, elements } : catalog }, ['materials']);
  } },
  { key: 'section', label: 'Sección', sameCategory: true, offered: (_settings, _source, category) => FRAME_CATEGORIES.includes(category), prepare: ({ settings: base }, source, target) => {
    const sections = { ...base.frameSections }, own = base.frameSections?.[source];
    if (own === undefined) delete sections[target]; else sections[target] = own;
    const { frameSections: _sections, ...rest } = base;
    return kept(base, (Object.keys(sections).length ? { ...rest, frameSections: sections } : rest) as ProjectSettings, ['geometry']);
  } },
  { key: 'type', label: 'Tipo de elemento', sameCategory: true, offered: (settings, source) => settings.objectTypes?.[source] !== undefined,
    prepare: (document, source, target) => prepareTypeAssign(document, document.settings.objectTypes![source]!, [target]) },
  { key: 'levels', label: 'Niveles', sameCategory: false, offered: () => true,
    prepare: ({ settings: base }, source, target) => prepareObjectLevels(base, target, base.objectLevels?.[source]) },
];

/** What the object can give: its matchable properties, then how the project defines it. */
export function matchOptions(document: ProjectDocument, source: string): MatchOption[] {
  const entity = entityOf(document, source), object = planObjects(document.settings).find((item) => item.handle === source);
  if (!entity || !object) return [];
  return [...service.offered(entity).map(({ key, label }) => ({ key, label })),
    ...ATTRIBUTES.filter((attribute) => attribute.offered(document.settings, source, object.category)).map(({ key, label }) => ({ key, label }))];
}

/**
 * The source's chosen properties given to each target, in one edit undone at once. A target takes what it can: a
 * property it lacks, or a definition of another category, is left as it is.
 */
export function prepareMatch(document: ProjectDocument, source: string, targets: readonly string[], keys: readonly string[]): EditorTransaction {
  const objects = planObjects(document.settings), original = objects.find((item) => item.handle === source);
  if (!original) throw new Error('El elemento de origen ya no existe.');
  let current = document;
  const sections = new Set<InputSection>();
  const take = (transaction: EditorTransaction) => { transaction.sections.forEach((section) => sections.add(section)); current = { ...current, settings: transaction.next }; };
  for (const target of targets) {
    const object = objects.find((item) => item.handle === target);
    if (!object || target === source) continue;
    const from = entityOf(current, source), to = entityOf(current, target);
    // A wall laid with a unit keeps the thickness its bond gives it.
    const own = typeOfObject(current.settings, target)?.bond ? keys.filter((key) => key !== 'thickness') : keys;
    const patch = from && to ? service.patch(from, to, own) : {};
    if (Object.keys(patch).length) take(prepareEntityEdit(current, [objectRef(target)], patch));
    for (const attribute of ATTRIBUTES) {
      if (!keys.includes(attribute.key) || (attribute.sameCategory && object.category !== original.category)) continue;
      if (!attribute.offered(current.settings, source, original.category)) {
        // A type the source does not have is one the target is left without.
        if (attribute.key === 'type' && object.category === original.category && current.settings.objectTypes?.[target] !== undefined) take(prepareTypeRelease(current.settings, [target]));
        continue;
      }
      take(attribute.prepare(current, source, target));
    }
  }
  return { base: document.settings, next: current.settings, sections: [...sections] };
}

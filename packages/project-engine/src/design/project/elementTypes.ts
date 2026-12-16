import type { FrameSectionInput } from '@app-alba/structural-core';
import { findMaterial } from '@app-alba/structural-core/materials/MaterialCatalog';
import { findUnit } from './masonryUnits.js';
import type { EditorTransaction } from './editor/ProjectEditor.js';
import { prepareEntityEdit } from './editor/ProjectEditor.js';
import { objectState, planObjects } from './geometry.js';
import type { InputSection, ProjectDocument, ProjectSettings } from './ProjectDocument.js';

/**
 * What instances share: "Muro 13 cm", "Columna 30×40", "Viga 25×50", a W profile. Materials stay in the catalog and
 * are named by id. An instance keeps where it stands, its levels and its identity; an object without a type keeps
 * its own dimensions, as every object of an older project does.
 */
export interface ElementType {
  id: string;
  name: string;
  category: string;
  /** Plan thickness of the element (a wall's, a beam's width, a column's shorter side). */
  thickness?: number;
  /** Plan length, only of a column. */
  length?: number;
  /** Own material from the catalog; absent, the element's group's. */
  materialId?: string;
  section?: FrameSectionInput;
  /** A masonry wall's unit and bond (E.070: soga or cabeza): its thickness is then the unit's width or length. */
  unitId?: string;
  bond?: MasonryBond;
  /** The mortar joints between its units, m; unset, not given. */
  joint?: number;
}

/** E.070, mano de obra: the joints of mortar are 10 mm thick at least. m. */
export const MIN_JOINT = 0.010;

export type MasonryBond = 'stretcher' | 'header';
export const MASONRY_BONDS: readonly [MasonryBond, string][] = [['stretcher', 'Soga'], ['header', 'Cabeza']];
/** The categories laid of masonry units. */
export const BONDED_CATEGORIES: readonly string[] = ['wall', 'sill'];

/** How thick a type is: by its bond, its unit's width in soga, its length in cabeza; otherwise as it says. */
export function typeThickness(settings: ProjectSettings, type: ElementType): number | undefined {
  if (!type.bond) return type.thickness;
  const unit = findUnit(settings, type.unitId);
  return unit ? (type.bond === 'stretcher' ? unit.width : unit.length) : undefined;
}

export const typesOf = (settings: ProjectSettings): readonly ElementType[] => settings.elementTypes ?? [];
export const typeOfObject = (settings: ProjectSettings, handle: string): ElementType | undefined => { const id = settings.objectTypes?.[handle]; return id === undefined ? undefined : typesOf(settings).find((item) => item.id === id); };

function validate(type: ElementType, settings: ProjectSettings): void {
  if (!type.name.trim()) throw new Error('El tipo necesita un nombre.');
  if (typesOf(settings).some((item) => item.id !== type.id && item.category === type.category && item.name.trim().toLowerCase() === type.name.trim().toLowerCase())) throw new Error(`Ya existe el tipo ${type.name}.`);
  for (const value of [type.thickness, type.length]) if (value !== undefined && !(value > 0 && Number.isFinite(value))) throw new Error(`${type.name}: las dimensiones deben ser positivas.`);
  if (type.materialId !== undefined && !findMaterial(settings.materials, type.materialId)) throw new Error(`${type.name}: el material no existe en el catálogo.`);
  if ((type.bond || type.unitId || type.joint !== undefined) && !BONDED_CATEGORIES.includes(type.category)) throw new Error(`${type.name}: solo un muro o un alféizar tiene unidad y aparejo.`);
  if (!!type.bond !== !!type.unitId) throw new Error(`${type.name}: el aparejo pide su unidad, y la unidad su aparejo.`);
  if (type.unitId && !findUnit(settings, type.unitId)) throw new Error(`${type.name}: la unidad no existe.`);
  if (type.joint !== undefined && !(type.joint >= MIN_JOINT - 1e-9)) throw new Error(`${type.name}: la junta es de 10 mm como mínimo (E.070).`);
}

/** A type as it is saved: with a bond, the thickness its unit gives. */
const resolved = (settings: ProjectSettings, type: ElementType): ElementType => { const thickness = typeThickness(settings, type); return type.bond && thickness !== undefined ? { ...type, thickness } : type; };

const objectRef = (document: ProjectDocument, handle: string) => {
  const object = planObjects(document.settings).find((item) => item.handle === handle);
  if (!object) throw new Error('El elemento ya no existe.');
  return object;
};

/** The shared properties written on these instances, through the same edit every other change of dimensions goes through. */
function applied(document: ProjectDocument, given: ElementType, handles: readonly string[]): ProjectDocument {
  let current = document;
  const type = resolved(document.settings, given);
  for (const handle of handles) {
    const object = objectRef(current, handle);
    if (object.category !== type.category) throw new Error(`${object.name}: el tipo ${type.name} es de otra categoría.`);
    const patch = { ...(type.thickness === undefined ? {} : { thickness: type.thickness }), ...(type.length === undefined ? {} : { length: type.length }) };
    if (Object.keys(patch).length) current = { ...current, settings: prepareEntityEdit(current, [{ kind: 'object', id: handle }], patch).next };
    const { elements: _elements, ...catalog } = current.settings.materials, elements = { ...current.settings.materials.elements };
    if (type.materialId === undefined) delete elements[handle]; else elements[handle] = type.materialId;
    const sections = { ...current.settings.frameSections };
    if (type.section === undefined) delete sections[handle]; else sections[handle] = type.section;
    const { frameSections: _sections, ...rest } = current.settings;
    current = { ...current, settings: { ...rest, materials: Object.keys(elements).length ? { ...catalog, elements } : catalog, ...(Object.keys(sections).length ? { frameSections: sections } : {}) } };
  }
  return current;
}

function transactionOf(base: ProjectSettings, next: ProjectSettings): EditorTransaction {
  const sections: InputSection[] = ['references'];
  if (next.planEdits !== base.planEdits || next.frameSections !== base.frameSections) sections.push('geometry');
  if (next.materials !== base.materials) sections.push('materials');
  return { base, next, sections };
}

const withTypes = (settings: ProjectSettings, types: readonly ElementType[]): ProjectSettings => { const { elementTypes: _previous, ...rest } = settings; return types.length ? { ...rest, elementTypes: types } : rest; };
const withAssignments = (settings: ProjectSettings, assignments: Readonly<Record<string, string>>): ProjectSettings => { const { objectTypes: _previous, ...rest } = settings; return Object.keys(assignments).length ? { ...rest, objectTypes: assignments } : rest; };
const instancesOf = (settings: ProjectSettings, id: string) => Object.entries(settings.objectTypes ?? {}).filter(([, typeId]) => typeId === id).map(([handle]) => handle);

/** Creates a type or changes one: every instance takes the change, and only what the type defines. */
export function prepareTypeSave(document: ProjectDocument, given: ElementType): EditorTransaction {
  let type = given;
  const base = document.settings;
  validate(type, base);
  type = resolved(base, type);
  const known = typesOf(base).some((item) => item.id === type.id), types = known ? typesOf(base).map((item) => item.id === type.id ? type : item) : [...typesOf(base), type];
  const handles = instancesOf(base, type.id).filter((handle) => planObjects(base).some((item) => item.handle === handle));
  return transactionOf(base, applied({ ...document, settings: withTypes(base, types) }, type, handles).settings);
}

export function prepareTypeAssign(document: ProjectDocument, typeId: string, handles: readonly string[]): EditorTransaction {
  const base = document.settings, type = typesOf(base).find((item) => item.id === typeId);
  if (!type) throw new Error('El tipo ya no existe.');
  validate(type, base);
  const next = applied(document, type, handles).settings;
  return transactionOf(base, withAssignments(next, { ...next.objectTypes, ...Object.fromEntries(handles.map((handle) => [handle, typeId])) }));
}

/** The object keeps what it has and stands on its own. */
export function prepareTypeRelease(base: ProjectSettings, handles: readonly string[]): EditorTransaction {
  const assignments = { ...base.objectTypes };
  for (const handle of handles) delete assignments[handle];
  return { base, next: withAssignments(base, assignments), sections: ['references'] };
}

export function prepareTypeRemove(base: ProjectSettings, id: string): EditorTransaction {
  const used = instancesOf(base, id).length;
  if (used) throw new Error(`El tipo tiene ${used} elemento(s): cámbialos de tipo antes de eliminarlo.`);
  return { base, next: withTypes(base, typesOf(base).filter((item) => item.id !== id)), sections: ['references'] };
}

/** A type from what an existing object is, and that object its first instance. */
export function typeFromObject(settings: ProjectSettings, handle: string, name: string, id: string = crypto.randomUUID()): ElementType {
  const object = planObjects(settings).find((item) => item.handle === handle);
  if (!object) throw new Error('El elemento ya no existe.');
  const measure = objectState(settings, handle)?.measure, materialId = settings.materials.elements?.[handle], section = settings.frameSections?.[handle];
  return { id, name, category: object.category, ...(measure ? { thickness: measure.thickness, ...(object.category === 'frame-column' || object.category === 'column' ? { length: measure.length } : {}) } : {}), ...(materialId ? { materialId } : {}), ...(section ? { section } : {}) };
}

/** What of an instance no longer is what its type says (edited by hand since): told, not overwritten. */
export function typeDivergence(settings: ProjectSettings, handle: string): string | undefined {
  const type = typeOfObject(settings, handle), object = objectState(settings, handle);
  if (!type || !object) return undefined;
  const differs = (a: number | undefined, b: number | undefined) => a !== undefined && b !== undefined && Math.abs(a - b) > 1e-6;
  const dimensions = differs(typeThickness(settings, type), object.measure?.thickness) || differs(type.length, object.measure?.length);
  const material = (settings.materials.elements?.[handle]) !== type.materialId;
  const section = JSON.stringify(settings.frameSections?.[handle]) !== JSON.stringify(type.section);
  return dimensions || material || section ? `Difiere del tipo ${type.name}.` : undefined;
}

/** How a wall can be laid: each unit of the project in each bond. */
export function layings(settings: ProjectSettings): { unitId: string; bond: MasonryBond; label: string }[] {
  return (settings.masonryUnits ?? []).flatMap((unit) => MASONRY_BONDS.map(([bond, label]) => ({ unitId: unit.id, bond, label: `${unit.name} · ${label}` })));
}

/**
 * A wall laid with a unit in soga or cabeza: it takes the type of that unit in that bond, of its material, made the
 * first time it is asked for; none, it stands on its own with what it has.
 */
export function prepareLaying(document: ProjectDocument, handle: string, laying: { unitId: string; bond: MasonryBond } | undefined): EditorTransaction {
  const base = document.settings;
  if (!laying) return prepareTypeRelease(base, [handle]);
  const object = objectRef(document, handle), materialId = base.materials.elements?.[handle], unit = findUnit(base, laying.unitId);
  if (!unit) throw new Error('La unidad ya no existe.');
  const known = typesOf(base).find((type) => type.category === object.category && type.unitId === laying.unitId && type.bond === laying.bond && type.materialId === materialId);
  if (known) return prepareTypeAssign(document, known.id, [handle]);
  const name = `${unit.name} ${MASONRY_BONDS.find(([key]) => key === laying.bond)![1]}${object.category === 'sill' ? ' (alféizar)' : ''}`;
  const created: ElementType = { id: crypto.randomUUID(), name, category: object.category, ...laying, ...(materialId ? { materialId } : {}) };
  const saved = prepareTypeSave(document, created), assigned = prepareTypeAssign({ ...document, settings: saved.next }, created.id, [handle]);
  return { base, next: assigned.next, sections: [...new Set([...saved.sections, ...assigned.sections])] };
}

/** Several walls laid with the same unit and bond, or left on their own, as one edit. */
export function prepareLayings(document: ProjectDocument, handles: readonly string[], laying: { unitId: string; bond: MasonryBond } | undefined): EditorTransaction {
  let current = document;
  const sections = new Set<InputSection>();
  for (const handle of handles) {
    const step = prepareLaying(current, handle, laying);
    step.sections.forEach((section) => sections.add(section));
    current = { ...current, settings: step.next };
  }
  return { base: document.settings, next: current.settings, sections: [...sections] };
}

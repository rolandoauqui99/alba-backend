import type { EditorTransaction } from './editor/ProjectEditor.js';
import { planObjects } from './geometry.js';
import type { ProjectSettings } from './ProjectDocument.js';

/**
 * Which storeys an object occupies, from its base to its top level. An object without an entry is of the typical
 * floor and is in every storey, as every object of an older project is: nothing is copied, and nothing migrates.
 * A level id names the storey below it.
 */
export interface ObjectLevels {
  base: string;
  top: string;
  /** Physical offsets at the bottom and at the top; drawn in 3D, not carried to the analytical model. */
  baseOffset?: number;
  topOffset?: number;
}

export const levelIdsOf = (settings: ProjectSettings) => settings.building.levels.map((level) => level.id);

/** The storeys an object occupies, in order. */
export function storeysOf(settings: ProjectSettings, key: string): readonly string[] {
  const ids = levelIdsOf(settings), range = settings.objectLevels?.[key];
  if (!range) return ids;
  return ids.slice(ids.indexOf(range.base), ids.indexOf(range.top) + 1);
}
export const isOnLevel = (settings: ProjectSettings, key: string, levelId: string): boolean => {
  const range = settings.objectLevels?.[key];
  return !range || storeysOf(settings, key).includes(levelId);
};

export function prepareObjectLevels(base: ProjectSettings, key: string, range: ObjectLevels | undefined): EditorTransaction {
  const ids = levelIdsOf(base), entries = { ...base.objectLevels };
  if (range) {
    const from = ids.indexOf(range.base), to = ids.indexOf(range.top);
    if (from < 0 || to < 0) throw new Error('El nivel elegido no existe.');
    if (from > to) throw new Error('El nivel superior debe estar por encima del nivel base.');
    entries[key] = range;
  } else delete entries[key];
  const { objectLevels: _previous, ...rest } = base;
  return { base, next: (Object.keys(entries).length ? { ...rest, objectLevels: entries } : rest) as ProjectSettings, sections: ['geometry'] };
}

/** What the calculations read: the storeys of each object that is not of the typical floor. Nothing for a typical floor. */
export function objectLevelInputs(settings: ProjectSettings): { objectLevels?: Readonly<Record<string, readonly string[]>> } {
  const keys = Object.keys(settings.objectLevels ?? {});
  return keys.length ? { objectLevels: Object.fromEntries(keys.map((key) => [key, storeysOf(settings, key)])) } : {};
}

/** A wall must come up from the foundation: one that starts on an upper floor needs a transfer element the model has not. */
export function objectLevelProblem(settings: ProjectSettings, handle: string): string | undefined {
  const object = planObjects(settings).find((item) => item.handle === handle), range = settings.objectLevels?.[handle];
  if (!object || !range) return undefined;
  return object.category === 'wall' && range.base !== levelIdsOf(settings)[0] ? `${object.name}: un muro debe arrancar desde la base; sobre un piso necesita un elemento de transferencia, que el modelo aún no representa.` : undefined;
}

/** The objects that keep a level from being deleted. */
export function levelDependents(settings: ProjectSettings, id: string): readonly string[] {
  const names = new Map(planObjects(settings).map((item) => [item.handle, item.name]));
  return Object.entries(settings.objectLevels ?? {}).filter(([, range]) => range.base === id || range.top === id).map(([key]) => names.get(key) ?? key);
}

/** A level renamed: what refers to it follows. */
export function withRenamedLevel(settings: ProjectSettings, from: string, to: string): ProjectSettings {
  if (!settings.objectLevels || from === to) return settings;
  return { ...settings, objectLevels: Object.fromEntries(Object.entries(settings.objectLevels).map(([key, range]) => [key, { ...range, base: range.base === from ? to : range.base, top: range.top === from ? to : range.top }])) };
}

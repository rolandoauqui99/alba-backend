import type { ProjectSettings } from './ProjectDocument.js';

/** A masonry unit as it is made: its name, and its length, width and height, m. Its material is the catalog's, apart. */
export interface MasonryUnit { id: string; name: string; length: number; width: number; height: number }

export const unitsOf = (settings: Pick<ProjectSettings, 'masonryUnits'>): readonly MasonryUnit[] => settings.masonryUnits ?? [];
export const findUnit = (settings: Pick<ProjectSettings, 'masonryUnits'>, id: string | undefined): MasonryUnit | undefined => id === undefined ? undefined : unitsOf(settings).find((unit) => unit.id === id);

const withUnits = (settings: ProjectSettings, units: readonly MasonryUnit[]): ProjectSettings => { const { masonryUnits: _previous, ...rest } = settings; return units.length ? { ...rest, masonryUnits: units } : rest; };

export function newUnit(id: string = crypto.randomUUID()): MasonryUnit { return { id, name: '', length: 0, width: 0, height: 0 }; }

/** A unit added or changed: named once, and every measure positive. */
export function saveUnit(settings: ProjectSettings, unit: MasonryUnit): ProjectSettings {
  if (!unit.name.trim()) throw new Error('La unidad necesita un nombre.');
  if (unitsOf(settings).some((item) => item.id !== unit.id && item.name.trim().toLowerCase() === unit.name.trim().toLowerCase())) throw new Error(`Ya existe la unidad ${unit.name}.`);
  if (![unit.length, unit.width, unit.height].every((value) => Number.isFinite(value) && value > 0)) throw new Error(`${unit.name}: las medidas deben ser positivas.`);
  const known = unitsOf(settings).some((item) => item.id === unit.id);
  return withUnits(settings, known ? unitsOf(settings).map((item) => item.id === unit.id ? unit : item) : [...unitsOf(settings), unit]);
}

/** A unit no type is laid with, removed. */
export function removeUnit(settings: ProjectSettings, id: string): ProjectSettings {
  const used = (settings.elementTypes ?? []).filter((type) => type.unitId === id);
  if (used.length) throw new Error(`La unidad está en ${used.map((type) => type.name).join(', ')}.`);
  return withUnits(settings, unitsOf(settings).filter((unit) => unit.id !== id));
}

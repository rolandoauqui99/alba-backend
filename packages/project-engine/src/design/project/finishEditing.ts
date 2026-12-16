import type { ProjectFinish, ProjectFinishes, ProjectFinishKind } from '../../shared/contracts.js';
import type { ProjectSettings } from './ProjectDocument.js';

/** Where the finishes are done other than on the coatings: what each kind of element has. */
export type FinishPlace = 'overWalls' | 'columns' | 'beams' | 'rooms';
export const FINISH_PLACES: readonly FinishPlace[] = ['overWalls', 'columns', 'beams', 'rooms'];

/** Each kind of finish, the name a new one takes, and how thick it starts, m; paint has no thickness. */
export const FINISH_KINDS: readonly { kind: ProjectFinishKind; name: string; thickness?: number }[] = [
  { kind: 'plaster', name: 'Tarrajeo', thickness: 0.015 }, { kind: 'ceiling', name: 'Cielorraso', thickness: 0.015 }, { kind: 'subfloor', name: 'Contrapiso', thickness: 0.05 },
  { kind: 'groundSlab', name: 'Falsopiso', thickness: 0.1 }, { kind: 'paint', name: 'Pintura' },
];
/** What each place can have done on it, as the norm measures it there. */
export const PLACE_KINDS: Readonly<Record<FinishPlace | 'coatings', readonly ProjectFinishKind[]>> = {
  coatings: ['plaster'], overWalls: ['paint'], columns: ['plaster', 'paint'], beams: ['plaster', 'paint'], rooms: ['ceiling', 'subfloor', 'groundSlab', 'paint'],
};

const finishesOf = (settings: ProjectSettings): ProjectFinishes => settings.finishes ?? { types: [] };
const withFinishes = (settings: ProjectSettings, finishes: ProjectFinishes): ProjectSettings => ({ ...settings, finishes });

/** A new finish of a kind, named after it, as thick as the kind starts. */
export function addFinish(settings: ProjectSettings, kind: ProjectFinishKind, id: string = crypto.randomUUID()): ProjectSettings {
  const finishes = finishesOf(settings), spec = FINISH_KINDS.find((item) => item.kind === kind)!;
  const type: ProjectFinish = { id, name: spec.name, kind, ...(spec.thickness ? { thickness: spec.thickness } : {}) };
  return withFinishes(settings, { ...finishes, types: [...finishes.types, type] });
}

/** A finish changed: its name, or its thickness; one without thickness, without it. */
export function updateFinish(settings: ProjectSettings, id: string, patch: Partial<Pick<ProjectFinish, 'name' | 'thickness'>>): ProjectSettings {
  const finishes = finishesOf(settings);
  return withFinishes(settings, { ...finishes, types: finishes.types.map((type) => type.id === id ? { ...type, ...patch } : type) });
}

/** A finish removed, and from wherever it was done: a coating with it is left without a finish, not defined. */
export function removeFinish(settings: ProjectSettings, id: string): ProjectSettings {
  const finishes = finishesOf(settings), next: { -readonly [K in keyof ProjectFinishes]: ProjectFinishes[K] } = { ...finishes, types: finishes.types.filter((type) => type.id !== id) };
  for (const place of FINISH_PLACES) { const ids = finishes[place]; if (ids) next[place] = ids.filter((item) => item !== id); }
  const coatings = settings.building.wallCoatings?.map((coating) => { if (coating.finish !== id) return coating; const { finish: _finish, ...rest } = coating; return rest; });
  return { ...withFinishes(settings, next), building: { ...settings.building, ...(coatings ? { wallCoatings: coatings } : {}) } };
}

/** What a place has: the finishes given, none, or, undefined, not defined. */
export function setPlaceFinishes(settings: ProjectSettings, place: FinishPlace, ids: readonly string[] | undefined): ProjectSettings {
  const { [place]: _previous, ...rest } = finishesOf(settings);
  return withFinishes(settings, ids ? { ...rest, [place]: ids } : rest);
}

/** The finish of a coating, by its place in the list; undefined, none defined. */
export function setCoatingFinish(settings: ProjectSettings, index: number, id: string | undefined): ProjectSettings {
  const coatings = (settings.building.wallCoatings ?? []).map((coating, n) => {
    if (n !== index) return coating;
    const { finish: _finish, ...rest } = coating;
    return id ? { ...rest, finish: id } : rest;
  });
  return { ...withFinishes(settings, finishesOf(settings)), building: { ...settings.building, wallCoatings: coatings } };
}

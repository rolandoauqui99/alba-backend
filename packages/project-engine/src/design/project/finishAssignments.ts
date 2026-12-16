import { wallFaces, type WallFaceId } from '@app-alba/analysis-core/analysis/mass/WallFaceGeometry';
import type { MaterialCatalog } from '@app-alba/structural-core/materials/MaterialCatalog';
import type { ProjectFinish, ProjectFinishes, ProjectWallCoating } from '../../shared/contracts.js';
import { coatedFaces } from './coatingAssignments.js';
import type { PlanObject } from './geometry.js';
import type { ProjectSettings } from './ProjectDocument.js';

/** The finishes of a face or an element: undefined, not defined. */
export type DefinedFinishes = readonly ProjectFinish[] | undefined;

/** A coating of mortar is a plaster: by its material, or by its name where the material does not say. */
const PLASTER = /mortero|tarraj|revoque|enlucido/i;
const centimetres = (thickness: number) => `${Math.round(thickness * 1000) / 10} cm`;

/**
 * The finishes of a project that has none, from its coatings: each coating of mortar a plaster of its thickness, one
 * finish for each thickness. A coating of anything else has no finish: it is listed as not defined. The other elements
 * are left not defined. A project that has its finishes keeps them.
 */
export function finishesFromCoatings<S extends Pick<ProjectSettings, 'finishes'> & { building: { wallCoatings?: readonly ProjectWallCoating[] } }>(settings: S, catalog: MaterialCatalog): S {
  const coatings = settings.building.wallCoatings ?? [];
  if (settings.finishes || !coatings.length) return settings;
  const types = new Map<string, ProjectFinish>();
  const finished = coatings.map((coating) => {
    const material = catalog.materials.find((item) => item.id === coating.materialId);
    if (coating.finish || !(coating.thickness > 0) || !PLASTER.test(`${material?.name ?? ''} ${coating.name}`)) return coating;
    const id = `tarrajeo-${Math.round(coating.thickness * 10000)}`;
    if (!types.has(id)) types.set(id, { id, name: `Tarrajeo ${centimetres(coating.thickness)}`, kind: 'plaster', thickness: coating.thickness });
    return { ...coating, finish: id };
  });
  const finishes: ProjectFinishes = { types: [...types.values()] };
  return { ...settings, finishes, building: { ...settings.building, wallCoatings: finished } };
}

const typesOf = (finishes: ProjectFinishes, ids: readonly string[] | undefined): DefinedFinishes => {
  if (!ids) return undefined;
  const types = ids.map((id) => finishes.types.find((type) => type.id === id));
  return types.every((type) => type) ? types as ProjectFinish[] : undefined;
};

/**
 * The finishes of each face of a wall or a sill, A and B: those of the coatings on it; none, where none is. A face is
 * not defined where a coating on it has no finish, or is on one of its faces without saying which.
 */
export function wallFaceFinishes(settings: Pick<ProjectSettings, 'finishes'> & { building: { wallCoatings?: readonly ProjectWallCoating[] } }, object: PlanObject): Record<WallFaceId, DefinedFinishes> {
  const finishes = settings.finishes;
  if (!finishes) return { positive: undefined, negative: undefined };
  const faces: Record<WallFaceId, ProjectFinish[] | undefined> = { positive: [], negative: [] };
  for (const coating of settings.building.wallCoatings ?? []) {
    const on = coatedFaces(coating, object), type = finishes.types.find((item) => item.id === coating.finish);
    if (on === 'unlocated') { faces.positive = undefined; faces.negative = undefined; continue; }
    for (const face of on) faces[face] = type && faces[face] ? [...faces[face]!, type] : undefined;
  }
  return faces;
}

/** The finishes of every element of a kind, or done over the coatings of the walls; undefined, not defined. */
export function kindFinishes(settings: Pick<ProjectSettings, 'finishes'>, kind: 'columns' | 'beams' | 'rooms' | 'overWalls'): DefinedFinishes {
  return settings.finishes ? typesOf(settings.finishes, settings.finishes[kind]) : undefined;
}

/** The outward normal of a wall's face A in plan, as its coatings name its faces; none where it has no two faces. */
export function faceANormal(object: PlanObject): { x: number; y: number } | undefined {
  try { return wallFaces(object.points)[0]!.segments[0]!.normal; } catch { return undefined; }
}

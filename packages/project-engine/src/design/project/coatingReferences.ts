import type { ProjectBuilding } from '../../shared/contracts.js';
import { planObjects } from './geometry.js';
import { objectCategories } from './objectMaterials.js';
import type { ProjectSettings } from './ProjectDocument.js';

type WallCoating = NonNullable<ProjectBuilding['wallCoatings']>[number];

/** What can carry a coating now: a wall that was deleted, excluded or given another role cannot. */
function coatingHosts(settings: ProjectSettings): ReadonlySet<string> {
  return new Set([...objectCategories(settings)].filter(([, category]) => category === 'wall' || category === 'sill').map(([handle]) => handle));
}

/** What is still in the model, whatever its role: a deleted object is not, and only undo brings it back. */
const standingObjects = (settings: ProjectSettings): ReadonlySet<string> => new Set(planObjects(settings).filter((object) => !object.excluded).map((object) => object.handle));

const hasFaces = (settings: ProjectSettings) => !!settings.geometry && (settings.building.wallCoatings ?? []).some((coating) => coating.faceSelections || coating.faceExclusions);

/** A coating with only the faces of the objects kept. An empty selection stays empty: it does not mean every wall. */
function keepingFaces(coating: WallCoating, kept: ReadonlySet<string>): WallCoating {
  const of = <T extends { handle: string }>(faces: readonly T[]) => faces.filter((face) => kept.has(face.handle));
  return {
    ...coating,
    ...(coating.faceSelections ? { faceSelections: of(coating.faceSelections) } : {}),
    ...(coating.faceExclusions ? { faceExclusions: of(coating.faceExclusions) } : {}),
  };
}

const facesOutside = (coating: WallCoating, kept: ReadonlySet<string>) => [...new Set([...(coating.faceSelections ?? []), ...(coating.faceExclusions ?? [])].map((face) => face.handle))].filter((handle) => !kept.has(handle));

/**
 * The building as the calculations read it: faces of what can no longer carry a coating are left out. The project keeps them,
 * so undoing a deletion brings the coating back.
 */
export function withLiveCoatingFaces(building: ProjectBuilding, settings: ProjectSettings): ProjectBuilding {
  if (!building.wallCoatings || !hasFaces(settings)) return building;
  const hosts = coatingHosts(settings);
  return { ...building, wallCoatings: building.wallCoatings.map((coating) => keepingFaces(coating, hosts)) };
}

/** The coatings without the faces of deleted objects: once there is no undo to bring them back, there is nothing to keep them for. */
export function withoutDeletedCoatingFaces(settings: ProjectSettings): ProjectSettings {
  if (!hasFaces(settings)) return settings;
  const standing = standingObjects(settings), coatings = settings.building.wallCoatings!;
  if (!coatings.some((coating) => facesOutside(coating, standing).length)) return settings;
  return { ...settings, building: { ...settings.building, wallCoatings: coatings.map((coating) => keepingFaces(coating, standing)) } };
}

const missing = new WeakMap<ProjectSettings, readonly { coating: string; wall: string }[]>();

/**
 * The objects a coating names that are still in the model but can no longer carry it, by the name the engineer knows them.
 * A deleted object is not among them: it was taken out on purpose.
 */
export function missingCoatingWalls(settings: ProjectSettings): readonly { coating: string; wall: string }[] {
  const known = missing.get(settings);
  if (known) return known;
  let result: readonly { coating: string; wall: string }[] = [];
  if (hasFaces(settings)) {
    const hosts = coatingHosts(settings), standing = standingObjects(settings), names = new Map(planObjects(settings).map((object) => [object.handle, object.name]));
    result = (settings.building.wallCoatings ?? []).flatMap((coating) => facesOutside(coating, hosts)
      .filter((handle) => standing.has(handle)).map((handle) => ({ coating: coating.name, wall: names.get(handle) ?? handle })));
  }
  missing.set(settings, result);
  return result;
}

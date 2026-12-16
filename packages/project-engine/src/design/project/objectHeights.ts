import { lintelDepthOf } from '@app-alba/analysis-core';
import { planObjects } from './geometry.js';
import type { ProjectSettings } from './ProjectDocument.js';

/** Each lintel of the plan without its depth, with what it lacks: none is typical. */
export function pendingLintelDepths(settings: ProjectSettings): { handle: string; name: string; requirement: string }[] {
  if (!settings.geometry) return [];
  return planObjects(settings).filter((object) => object.category === 'lintel' && !object.excluded && lintelDepthOf(object.handle, settings.building.typicalFloor.lintelDepths) === undefined)
    .map((object) => ({ handle: object.handle, name: object.name, requirement: `Dintel ${object.name}: definir el peralte` }));
}

/** The settings with the sill built with the walls, or isolated from them by its joints; isolated, it leaves the list. */
export function withSillIntegrated(settings: ProjectSettings, handle: string, integrated: boolean): ProjectSettings {
  const current = settings.integratedSills ?? [];
  if (current.includes(handle) === integrated) return settings;
  const { integratedSills: _previous, ...rest } = settings, next = integrated ? [...current, handle] : current.filter((other) => other !== handle);
  return next.length ? { ...rest, integratedSills: next } : rest;
}

/** The settings with the lintel at the depth given, on every level it stands on. */
export function withLintelDepth(settings: ProjectSettings, handle: string, depth: number): ProjectSettings {
  const floor = settings.building.typicalFloor;
  if (floor.lintelDepths?.[handle] === depth) return settings;
  return { ...settings, building: { ...settings.building, typicalFloor: { ...floor, lintelDepths: { ...floor.lintelDepths, [handle]: depth } } } };
}

/**
 * Projects saved with one depth for every lintel: each lintel of theirs takes it as its own, and the typical one goes.
 * Lintels imported or drawn afterwards have none until the engineer gives it.
 */
export function withLintelDepthsOfTheirOwn(settings: ProjectSettings, lintels: readonly string[]): ProjectSettings {
  const { lintelHeight: typical, ...floor } = settings.building.typicalFloor as ProjectSettings['building']['typicalFloor'] & { lintelHeight?: number };
  if (typical === undefined) return settings;
  const lintelDepths = { ...(typical > 0 ? Object.fromEntries(lintels.map((handle) => [handle, typical])) : {}), ...floor.lintelDepths };
  return { ...settings, building: { ...settings.building, typicalFloor: { ...floor, ...(Object.keys(lintelDepths).length ? { lintelDepths } : {}) } } };
}

/** A parapet of the roof with no height of its own: a balustrade's, editable. */
export const PARAPET_HEIGHT = 1.0;

/** The height of a parapet: its own, or the typical one. */
export const parapetHeightOf = (settings: Pick<ProjectSettings, 'parapetHeights'>, handle: string): number => settings.parapetHeights?.[handle] ?? PARAPET_HEIGHT;

/** The settings with the parapet at the height given. */
export function withParapetHeight(settings: ProjectSettings, handle: string, height: number): ProjectSettings {
  if (settings.parapetHeights?.[handle] === height) return settings;
  return { ...settings, parapetHeights: { ...settings.parapetHeights, [handle]: height } };
}

/** The settings with the sill at the height given, on every level it stands on. */
export function withSillHeight(settings: ProjectSettings, handle: string, height: number): ProjectSettings {
  const floor = settings.building.typicalFloor;
  if (floor.sillHeights?.[handle] === height) return settings;
  return { ...settings, building: { ...settings.building, typicalFloor: { ...floor, sillHeights: { ...floor.sillHeights, [handle]: height } } } };
}

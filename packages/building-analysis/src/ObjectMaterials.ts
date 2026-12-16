import type { ObjectMaterial } from '@app-alba/structural-core/materials/MaterialCatalog';
import { frameMember, type FrameCategory } from '@app-alba/structural-core';

/** γ of the objects with a material of their own, by handle. */
export const objectWeights = (objects: Readonly<Record<string, ObjectMaterial>> | undefined): Record<string, number> | undefined =>
  objects && Object.fromEntries(Object.entries(objects).map(([handle, material]) => [handle, material.specificWeight]));

/** Handles of walls that are not masonry (concrete placas): outside every E.070 masonry check. */
export const nonMasonryHandles = (objects: Readonly<Record<string, ObjectMaterial>> | undefined): ReadonlySet<string> =>
  new Set(Object.entries(objects ?? {}).filter(([, material]) => material.kind !== 'masonry').map(([handle]) => handle));

/**
 * Ec/Em of every concrete placa, by handle (E.070 7.1.2b): the factor its thickness is amplified by in the wall
 * density. Em is the masonry's own, the one the model uses; without it a placa cannot be counted, and saying so is
 * the only honest answer.
 */
export function placaFactors(input: { objectMaterials?: Readonly<Record<string, ObjectMaterial>>; masonryElasticModulus?: number }): ReadonlyMap<string, number> {
  const placas = Object.entries(input.objectMaterials ?? {}).filter(([, material]) => material.kind === 'concrete');
  if (!placas.length) return new Map();
  const em = input.masonryElasticModulus;
  if (!(em !== undefined && em > 0)) throw new Error('Placas de concreto: falta el módulo de elasticidad de la albañilería (Em) para la relación Ec/Em.');
  return new Map(placas.map(([handle, material]) => [handle, material.elastic.elasticModulus / em]));
}

/** γ and cross-section area of each drawn frame member: its own material and section, or the concrete and a rectangle. */
export function frameWeights(frames: readonly import('@app-alba/analysis-core').TaggedFloorGeometry[], input: Pick<import('./types.js').BuildingVerificationInput, 'frames' | 'specificWeights'>): Record<string, { specificWeight: number; sectionArea: number }> {
  return Object.fromEntries(frames.map((frame) => {
    const own = input.frames?.[frame.geometry.handle];
    const shape = frameMember(frame.category as FrameCategory, frame.tag ?? frame.geometry.handle, frame.geometry.points, own?.section);
    return [frame.geometry.handle, { specificWeight: own?.material?.specificWeight ?? input.specificWeights.concrete, sectionArea: shape.section.area }];
  }));
}

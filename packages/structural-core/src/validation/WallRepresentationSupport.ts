import type { SpatialStructuralModel } from '../domain/types.js';

/**
 * An engine that models walls only as equivalent piers refuses a model of shells, rather than analyse it without its
 * walls.
 */
export function assertPierWalls(model: SpatialStructuralModel, engine: string): void {
  if (model.shells) throw new Error(`${engine} aún no analiza muros modelados como shells.`);
}

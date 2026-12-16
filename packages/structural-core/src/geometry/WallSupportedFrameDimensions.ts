import { minWidth } from '@app-alba/analysis-core';
import type { Point2 } from '../domain/types.js';

/** Physical dimensions, independent of transformed section widths and solver adapters. */
export class WallSupportedFrameDimensions {
  wallThickness(polygon: readonly Point2[]): number {
    const thickness = Math.round(minWidth([...polygon]) * 1e8) / 1e8;
    if (!(thickness > 0) || !Number.isFinite(thickness)) throw new Error('El muro requiere un espesor fisico positivo.');
    return thickness;
  }
  lintelWidth(wallA: readonly Point2[], wallB: readonly Point2[]): number {
    return Math.max(this.wallThickness(wallA), this.wallThickness(wallB));
  }
}

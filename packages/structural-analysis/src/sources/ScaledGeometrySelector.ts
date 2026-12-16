import {scaleGeometry} from '@app-alba/analysis-core';
import type { GeometryQuery as CadGeometry } from '@app-alba/analysis-core';
import { units, type UnitFor } from '@app-alba/engineering-units';

import type { GeometrySelector, RawGeometry } from '@app-alba/analysis-core';

/** Reads AutoCAD drawing coordinates in their declared length unit and returns meters. */
export class ScaledGeometrySelector implements GeometrySelector {
  private readonly scale: number;

  public constructor(private readonly source: GeometrySelector, drawingLengthUnit: UnitFor<'length'>) {
    this.scale = units.convert(1, drawingLengthUnit, 'm');
  }

  public async resolve(query: CadGeometry): Promise<RawGeometry[]> {
    const geometry = await this.source.resolve(query);
    if (this.scale === 1) return geometry;
    return geometry.map(item=>scaleGeometry(item,this.scale));
  }

  public resolveLabels(query: CadGeometry): Promise<Map<string, string>> {
    return this.source.resolveLabels(query);
  }

  public describe(): string { return this.source.describe(); }
}

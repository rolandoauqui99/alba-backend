import type { GeometryQuery as CadGeometry } from '@app-alba/analysis-core';

import type { GeometrySelector, RawGeometry } from '@app-alba/analysis-core';

/** Coordinates after drawing-unit conversion, in metres. */
export interface PlanBounds { minX: number; minY: number; maxX: number; maxY: number }

/** Freeze a selected plan for an entire run, before adding derived drawings to AutoCAD. */
export class PlanGeometrySelector implements GeometrySelector {
  private snapshot: Promise<RawGeometry[]> | undefined;
  constructor(private readonly source: GeometrySelector, private readonly bounds?: PlanBounds) {
    if (bounds && (!Object.values(bounds).every(Number.isFinite) || bounds.minX >= bounds.maxX || bounds.minY >= bounds.maxY)) {
      throw new RangeError('planBounds requires finite ordered minX/minY/maxX/maxY.');
    }
  }
  resolve(query: CadGeometry): Promise<RawGeometry[]> {
    return this.snapshot ??= this.source.resolve(query).then(items => items.filter(item => {
      const b = this.bounds;
      return !b || (item.points.length > 0 && item.points.every(p =>
        p.x >= b.minX && p.x <= b.maxX && p.y >= b.minY && p.y <= b.maxY));
    }));
  }
  async resolveLabels(query: CadGeometry): Promise<Map<string, string>> {
    const [items, labels] = await Promise.all([this.resolve(query), this.source.resolveLabels(query)]);
    return new Map(items.map(item => [item.handle, labels.get(item.handle) ?? this.source.describe()]));
  }
  describe(): string { return `plan(${this.source.describe()})`; }
}

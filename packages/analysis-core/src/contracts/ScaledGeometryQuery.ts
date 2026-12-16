import type { GeometryQuery, RawGeometry } from "./GeometrySource.js";
import type { LayerReference } from "@app-alba/layers";
/** Pure dimensionless geometry scaling shared by source adapters. */
export function scaleGeometry(item: RawGeometry, scale: number): RawGeometry {
  return scale === 1
    ? item
    : {
        ...item,
        points: item.points.map((p) => ({
          x: p.x * scale,
          y: p.y * scale,
          z: p.z * scale,
        })),
        length: item.length * scale,
        area: item.area * scale * scale,
      };
}
/** Decorates a geometry port; no CAD SDK or unit system is required. */
export class ScaledGeometryQuery implements GeometryQuery {
  constructor(
    private readonly source: GeometryQuery,
    private readonly scale: number,
  ) {
    if (!Number.isFinite(scale) || scale <= 0)
      throw new Error("Geometry scale must be positive");
  }
  async getGeometryByLayer(layer: LayerReference) {
    return (await this.source.getGeometryByLayer(layer)).map((g) =>
      scaleGeometry(g, this.scale),
    );
  }
  async getGeometryByTag(tag: string) {
    return (await this.source.getGeometryByTag(tag)).map((g) =>
      scaleGeometry(g, this.scale),
    );
  }
  getTagsByHandles(handles: string[]) {
    return this.source.getTagsByHandles(handles);
  }
}

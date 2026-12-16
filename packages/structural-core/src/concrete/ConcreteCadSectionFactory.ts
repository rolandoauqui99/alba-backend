import {
  PolygonSectionGeometry,
  PolygonTorsionSolver,
  type SectionPoint,
} from "@app-alba/analysis-core";
import type { ConcreteSection } from "./ConcreteFrameModel.js";
export class ConcreteCadSectionFactory {
  private readonly geometry = new PolygonSectionGeometry();
  private readonly torsion = new PolygonTorsionSolver();
  private readonly cache = new Map<string, ConcreteSection>();
  create(
    contour: readonly SectionPoint[],
    material: string,
    torsionOverride?: number,
  ): ConcreteSection {
    const p = this.geometry.calculate(contour);
    const key = JSON.stringify([p.localContour, material, torsionOverride]);
    const cached = this.cache.get(key);
    if (cached) return { ...cached, rotationDegrees: p.rotationDegrees };
    const isRectangle = Math.abs(p.width * p.depth - p.area) < 1e-8 * p.area;
    const small = Math.min(p.width, p.depth),
      large = Math.max(p.width, p.depth);
    const torsion =
      torsionOverride !== undefined
        ? { value: torsionOverride, relativeChange: 0, resolution: 0 }
        : isRectangle
          ? {
              value:
                large *
                small ** 3 *
                (1 / 3 -
                  ((0.21 * small) / large) *
                    (1 - small ** 4 / (12 * large ** 4))),
              relativeChange: 0,
              resolution: 0,
            }
          : this.torsion.calculate(p.localContour);
    if (!(torsion.value > 0) || !Number.isFinite(torsion.value))
      throw new Error("Invalid Saint-Venant torsion constant");
    const result: ConcreteSection = {
      type: "polygon",
      material,
      width: p.width,
      depth: p.depth,
      rotationDegrees: p.rotationDegrees,
      contour: p.localContour,
      properties: {
        A: p.area,
        AS2: p.as2,
        AS3: p.as3,
        I22: p.i22,
        I33: p.i33,
        J: torsion.value,
      },
      torsionMethod:
        torsionOverride !== undefined
          ? "provided"
          : isRectangle
            ? "rectangle-approximation"
            : "prandtl-fem",
      torsionRelativeChange: torsion.relativeChange,
    };
    this.cache.set(key, result);
    return result;
  }
}

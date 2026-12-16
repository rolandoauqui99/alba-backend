import { units, type UnitFor } from "@app-alba/engineering-units";
import {
  validateInput,
  validateSection,
  validateLayout,
  type DesignElement,
  type DesignSolution,
  type ReinforcementLayout,
  type SectionCandidate,
} from "@rolandoauqui99/masonry-design";
import { validateDesignUnitContext } from "./DesignDocuments.js";
import type { DesignUnitContext } from "./RneDesignParameters.js";
/** A verified design snapshot with source-unit metadata outside the numerical engine. */
export interface DesignDetailSource {
  readonly schema: "masonry-detail-source/1";
  readonly units: DesignUnitContext;
  readonly solution: DesignSolution;
}
/** Geometry only: no mixed-dimensional checks, demands, scores or material strengths are relabelled. */
export interface DesignDetailGeometry {
  readonly schema: "masonry-detail-geometry/1";
  readonly lengthUnit: UnitFor<"length">;
  readonly element: DesignElement;
  readonly section: SectionCandidate;
  readonly reinforcement: ReinforcementLayout;
  readonly designReference: {
    readonly solutionId: string;
    readonly configurationRevision: string;
    readonly catalogRevision: string;
    readonly sourceUnits: DesignUnitContext;
  };
}
export function createDesignDetailSource(
  solution: DesignSolution,
  context: DesignUnitContext,
): DesignDetailSource {
  validateDesignUnitContext(context);
  if (
    solution.validity !== "VERIFIED" ||
    solution.verification.status !== "VERIFIED"
  )
    throw new TypeError("Detail geometry requires a verified design");
  validateInput(solution);
  validateSection(solution.section);
  validateLayout(solution.reinforcement);
  return structuredClone({
    schema: "masonry-detail-source/1",
    units: context,
    solution,
  });
}
/** Explicit one-way conversion from design snapshot to drawing geometry; never recalculates the design. */
export class DesignDetailUnitsAdapter {
  convert(
    source: DesignDetailSource,
    target: UnitFor<"length">,
  ): DesignDetailGeometry {
    if (source?.schema !== "masonry-detail-source/1")
      throw new TypeError(
        "Expected design source, not previously converted drawing geometry",
      );
    const { solution: s, units: context } = createDesignDetailSource(
      source.solution,
      source.units,
    );
    const scale = units.convert(1, context.length, target);
    const length = (n: number) => {
      const result = n * scale;
      if (!Number.isFinite(n) || !Number.isFinite(result))
        throw new RangeError("Nonfinite detail length");
      return result;
    };
    const area = (n: number) => {
      const result = n * scale ** 2;
      if (!Number.isFinite(n) || !Number.isFinite(result))
        throw new RangeError("Nonfinite detail area");
      return result;
    };
    const optionalDiameter = (n: number | undefined) =>
      n === undefined ? {} : { effectiveDiameter: length(n) };
    const r = s.reinforcement,
      t = r.stirrup,
      e = s.demands.element;
    return {
      schema: "masonry-detail-geometry/1",
      lengthUnit: target,
      element: {
        ...e,
        length: length(e.length),
        wallThickness: length(e.wallThickness),
        slabThickness: length(e.slabThickness),
      },
      section: {
        ...s.section,
        width: length(s.section.width),
        depth: length(s.section.depth),
      },
      reinforcement: {
        ...r,
        bars: r.bars.map((b) => ({
          ...b,
          diameter: length(b.diameter),
          ...optionalDiameter(b.effectiveDiameter),
          area: area(b.area),
          x: length(b.x),
          y: length(b.y),
          startExtension: length(b.startExtension),
          endExtension: length(b.endExtension),
        })),
        stirrup: {
          ...t,
          diameter: length(t.diameter),
          ...optionalDiameter(t.effectiveDiameter),
          area: area(t.area),
          hookTail: length(t.hookTail),
          bendInsideDiameter: length(t.bendInsideDiameter),
          centerline: t.centerline.map((p) => ({
            x: length(p.x),
            y: length(p.y),
          })),
          positions: t.positions.map(length),
          startJointPositions: t.startJointPositions.map(length),
          endJointPositions: t.endJointPositions.map(length),
          footingPositions: t.footingPositions.map(length),
          zones: t.zones.map((z) => ({
            ...z,
            from: length(z.from),
            to: length(z.to),
            spacing: length(z.spacing),
          })),
        },
      },
      designReference: {
        solutionId: s.id,
        configurationRevision: s.configurationRevision,
        catalogRevision: s.catalogRevision,
        sourceUnits: { ...context },
      },
    };
  }
}

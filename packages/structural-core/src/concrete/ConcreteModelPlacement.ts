import type { ConcreteAnalysisModel } from "./ConcreteAnalysisModel.js";
import type {
  PhysicalConcreteMember,
  ResolvedConcreteMember,
} from "./ConcreteFrameModel.js";
import {
  ModelCoordinatePlacement,
  type ModelPlacementOptions,
} from "../geometry/ModelCoordinatePlacement.js";

/** Applies the common model translation to concrete nodes and physical-member geometry. */
export class ConcreteModelPlacement {
  place(
    model: ConcreteAnalysisModel,
    options: ModelPlacementOptions,
  ): ConcreteAnalysisModel {
    const columns = model.frames.filter((f) => f.physical.role === "column");
    const masters = new Set(model.diaphragms.map((d) => d.master));
    const points = columns.length
      ? columns.flatMap((f) => [f.physical.start, f.physical.end])
      : model.nodes.filter((n) => !masters.has(n.id)).map((n) => n.position);
    if (!points.length)
      throw new Error("Concrete model placement requires physical nodes.");
    const minimum = points.reduce(
      (a, p) => ({
        x: Math.min(a.x, p.x),
        y: Math.min(a.y, p.y),
        z: Math.min(a.z, p.z),
      }),
      points[0]!,
    );
    const placement = new ModelCoordinatePlacement(minimum, options);
    const moved = new Map<PhysicalConcreteMember, ResolvedConcreteMember>();
    return {
      ...model,
      placement: placement.record(),
      nodes: model.nodes.map((n) => ({
        ...n,
        position: placement.point3(n.position),
      })),
      frames: model.frames.map((f) => {
        let physical = moved.get(f.physical);
        if (!physical) {
          physical = {
            ...f.physical,
            start: placement.point3(f.physical.start),
            end: placement.point3(f.physical.end),
            ...(f.physical.jointStart
              ? { jointStart: placement.point3(f.physical.jointStart) }
              : {}),
            ...(f.physical.jointEnd
              ? { jointEnd: placement.point3(f.physical.jointEnd) }
              : {}),
            ...(f.physical.sectionContour
              ? {
                  sectionContour: f.physical.sectionContour.map((p) =>
                    placement.point2(p),
                  ),
                }
              : {}),
          };
          moved.set(f.physical, physical);
        }
        return { ...f, physical };
      }),
    };
  }
}

import { ConsistentUnitSystem, ConsistentUnitSystems } from "@app-alba/engineering-units";
import type { DesignConfiguration } from "@rolandoauqui99/masonry-design";
import type { DesignUnitContext } from "./RneDesignParameters.js";
export function convertReferenceConfiguration(
  value: unknown,
  context: DesignUnitContext,
): DesignConfiguration {
  if (!context)
    throw new TypeError(
      "Explicit force and length units required at the integration boundary",
    );
  // Reference data: lengths, areas and stresses in N–mm; forces and moments in kN–m.
  const target = new ConsistentUnitSystem(context),
    { N_mm, kN_m } = ConsistentUnitSystems,
    L = N_mm.convertTo(1, "length", target),
    A = N_mm.convertTo(1, "area", target),
    S = N_mm.convertTo(1, "stress", target),
    F = kN_m.convertTo(1, "force", target),
    M = kN_m.convertTo(1, "moment", target);
  const lengths = new Set([
    "length",
    "wallThickness",
    "slabThickness",
    "station",
    "width",
    "depth",
    "cover",
    "aggregateSize",
    "effectiveDepth",
    "buildingHeight",
    "diameter",
    "effectiveDiameter",
    "x",
    "y",
    "startAvailable",
    "endAvailable",
    "startJointLength",
    "endJointLength",
    "footingEmbedment",
    "startExtension",
    "endExtension",
    "hookTail",
    "bendInsideDiameter",
    "from",
    "to",
    "spacing",
  ]);
  const forces = new Set(["tension", "compression", "shear", "axial"]);
  function visit(v: unknown, key = "", parent = ""): unknown {
    if (Array.isArray(v)) return v.map((n) => visit(n, key, parent));
    if (v && typeof v === "object")
      return Object.fromEntries(
        Object.entries(v).map(([k, n]) => [k, visit(n, k, key)]),
      );
    if (typeof v !== "number") return v;
    if (
      lengths.has(key) ||
      key === "spacingOptions" ||
      (["width", "depth"].includes(parent) &&
        ["min", "max", "step"].includes(key))
    )
      return v * L;
    if (key === "massPerLength") return v / L;
    if (key === "area") return v * A;
    if (["fc", "fy", "fyt", "es"].includes(key)) return v * S;
    if (forces.has(key)) return v * F;
    if (key === "moment" || key === "torsion") return v * M;
    return v;
  }
  return visit(value) as DesignConfiguration;
}

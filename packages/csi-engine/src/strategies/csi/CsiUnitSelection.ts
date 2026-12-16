import { eUnits } from "csi-ts";
import type { StructuralUnitSelection } from "@app-alba/structural-core/units/StructuralModelUnits";
/** Native unit selection is an explicit integration concern, never a property of a numerical frame model. */
export function csiUnitSelection(context: StructuralUnitSelection): eUnits {
  if (!context)
    throw new Error(
      "CSI concrete modeling requires explicit units in options.units",
    );
  const force = (
      {
        N: "N",
        kN: "kN",
        tf: "Ton",
        kgf: "kgf",
        kip: "kip",
        lbf: "lb",
      } as Record<string, string>
    )[context.force],
    name = force + "_" + context.length + "_C";
  if (!force || !(name in eUnits))
    throw new Error(
      "Unsupported CSI unit pair: " + context.force + "/" + context.length,
    );
  return eUnits[name as keyof typeof eUnits];
}

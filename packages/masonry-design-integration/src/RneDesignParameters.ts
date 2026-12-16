import type { ForceLengthUnits } from "@app-alba/engineering-units";
import {
  rneUnitScales,
  rectangularBeamParameters,
  type RectangularBeamParameters,
} from "@app-alba/peru-rne";
import type { ConfinementParameters } from "@app-alba/peru-rne/numeric/Confinement";
/** @deprecated Alias of ForceLengthUnits, kept for existing callers. */
export type DesignUnitContext = ForceLengthUnits;
export interface RneDesignParameters {
  beam: RectangularBeamParameters;
  confinement: ConfinementParameters;
  length: Readonly<Record<number, number>>;
  stress: Readonly<Record<number, number>>;
}
/** Dimensional normative limits are prepared once at the integration boundary. */
export function rneDesignParameters(
  context: DesignUnitContext,
): RneDesignParameters {
  if (!context)
    throw new TypeError(
      "Explicit force and length units required at the integration boundary",
    );
  const { length: l, stress: s } = rneUnitScales(context);
  return {
    beam: rectangularBeamParameters(context),
    confinement: {
      minimumDepth: 150 * l,
      minimumSteelArea: (4 * Math.PI * (8 * l) ** 2) / 4,
      minimumTieSpacing: 50 * l,
      maximumTieSpacing: 100 * l,
      endLength: 450 * l,
    },
    length: Object.fromEntries(
      [
        6, 6.35, 8, 9.525, 12.7, 15.875, 19.05, 20, 25, 25.4, 30, 40, 50, 70, 75,
        100, 150, 250, 300, 450, 15000,
      ].map((n) => [n, n * l]),
    ),
    stress: Object.fromEntries([17.15, 420].map((n) => [n, n * s])),
  };
}

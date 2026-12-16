import { ConsistentUnitSystem, ConsistentUnitSystems, type ForceLengthUnits } from "@app-alba/engineering-units";
import type { RectangularBeamParameters } from "../numeric/RectangularBeam.js";
import type { StripFootingParameters } from "../numeric/StripFooting.js";
import type { PlinthParameters } from "../numeric/Plinth.js";
/** @deprecated Alias of ForceLengthUnits, kept for existing callers. */
export type RneUnitContext = ForceLengthUnits;

/** Code coefficients are stated in N, mm and MPa (N/mm²). */
export const RNE_COEFFICIENT_UNITS = ConsistentUnitSystems.N_mm;

/** One code length unit (mm) and one code stress unit (MPa) expressed in the target system. */
export function rneUnitScales(context: ForceLengthUnits): { length: number; stress: number } {
  const target = new ConsistentUnitSystem(context);
  return {
    length: RNE_COEFFICIENT_UNITS.convertTo(1, "length", target),
    stress: RNE_COEFFICIENT_UNITS.convertTo(1, "stress", target),
  };
}
/** Constructs dimensional constants only. No design input is converted inside a numerical kernel. */
export function rectangularBeamParameters(
  context: RneUnitContext,
): RectangularBeamParameters {
  const { length: l, stress: s } = rneUnitScales(context),
    q = Math.sqrt(s);
  return {
    betaStart: 28 * s,
    betaStep: 7 * s,
    minimumSteelCoefficient: 0.22 * q,
    crackingCoefficient: 0.62 * q,
    concreteShearCoefficient: 0.17 * q,
    minimumShearCoefficient: 0.062 * q,
    minimumShearStress: 0.35 * s,
    highShearCoefficient: 0.33 * q,
    maximumShearCoefficient: 0.66 * q,
    maximumSpacing: 600 * l,
    smallBarDiameter: 19.05 * l,
    minimumDevelopment: 300 * l,
    developmentCoefficient: 1.1 * q,
    sqrtStrengthCap: 8.3 * q,
    depthSteelReference: 700 * s,
    hookCoefficient: 0.24 / q,
    minimumHook: 150 * l,
  };
}

/** The E.060 strip footing coefficients in the caller's units. */
export function stripFootingParameters(context: RneUnitContext): StripFootingParameters {
  const { length: l, stress: s } = rneUnitScales(context), q = Math.sqrt(s);
  return {
    plainFlexureCoefficient: 0.42 * q,
    plainShearCoefficient: 0.11 * q,
    plainMinimumStrength: 14 * s,
    plainMinimumThickness: 300 * l,
    castAgainstSoil: 50 * l,
    reinforcedMinimumDepth: 300 * l,
    maximumSpacing: 400 * l,
    steelRatioReference: 420 * s,
    spacingStep: 25 * l,
  };
}

/** The E.050 shallow foundation lengths in the caller's units: the least depth of foundation, 0,80 m. */
export function shallowFoundationParameters(context: RneUnitContext): { minimumDepth: number } {
  return { minimumDepth: 800 * rneUnitScales(context).length };
}

/** The E.060 sobrecimiento coefficients in the caller's units. */
export function plinthParameters(context: RneUnitContext): PlinthParameters {
  const { length: l, stress: s } = rneUnitScales(context);
  return { plainMinimumStrength: 14 * s, foundationWallMinimumThickness: 200 * l, maximumStirrupSpacing: 300 * l, spacingStep: 25 * l };
}

/** The E.060 slab constants in the caller's units. */
export interface SlabParameters {
  /** 8.11.5: least topping of a ribbed slab, 50 mm. */ minimumTopping: number;
  /** 8.11.2: least width of a rib, 100 mm. */ minimumRibWidth: number;
  /** 8.11.3: most clear spacing of ribs, 750 mm. */ maximumRibClearSpacing: number;
  /** Tabla 9.1 and 9.7.2: the yield strength the tables are given for, 420 MPa; and the 700 MPa of the note's (0,4 + fy/700). */
  referenceYield: number; tableYield: number;
  /** 9.6.3.3: the 1400 MPa of (0,8 + fy/1400), and the least thickness of a two-way slab on stiff supports, 90 mm. */
  twoWayYield: number; twoWayMinimumThickness: number;
  /** 8.3.3 and 8.7.4: the 3 m span under which a slab may take 1/12 at every support, or be analysed on its clear spans. */
  shortSpan: number;
  /** 9.7.3, 9.8.1, 10.5.4: spacing at most 400 mm. */ maximumSpacing: number;
  /** Spacings rounded down to a multiple of this, as built (25 mm). */ spacingStep: number;
  /** 9.9.3: the most Z, 26 kN/mm. */ crackLimit: number;
  /** 8.5.2: Ec = 4700 √f'c, and 8.5.4: Es = 200 000 MPa. */ elasticCoefficient: number; steelModulus: number;
  /** A strip of solid slab one metre wide. */ unitWidth: number;
  /** 10.2.7.3: β1 from 28 MPa down 0,05 for each 7 MPa. */ betaStart: number; betaStep: number;
  /** 9.6.2.3 (9-12): fr = 0,62 √f'c, over the units' square root of stress. */ crackingCoefficient: number;
}
export function slabParameters(context: RneUnitContext): SlabParameters {
  const { length: l, stress: s } = rneUnitScales(context), q = Math.sqrt(s);
  return {
    minimumTopping: 50 * l, minimumRibWidth: 100 * l, maximumRibClearSpacing: 750 * l,
    referenceYield: 420 * s, tableYield: 700 * s, twoWayYield: 1400 * s, twoWayMinimumThickness: 90 * l,
    shortSpan: 3000 * l, maximumSpacing: 400 * l, spacingStep: 25 * l, crackLimit: 26000 * s * l,
    elasticCoefficient: 4700 * q, steelModulus: 200000 * s, unitWidth: 1000 * l, betaStart: 28 * s, betaStep: 7 * s, crackingCoefficient: 0.62 * q,
  };
}

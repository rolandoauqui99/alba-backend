import type { WallDemandContext } from "@rolandoauqui99/masonry-design";

/**
 * What a wall gives one of its confinement elements in one case, as the design was prepared from it: the gravity Pg of
 * the wall, its cracking shear Vm, the severe shear Vu and moment Mu of its storey, and the rest of what Table 11 reads.
 * `caseId` is that of the demand point it gave.
 */
export interface ConfinementBasis {
  readonly caseId: string;
  readonly wallGravity: number;
  readonly ultimateShear: number;
  readonly ultimateMoment: number;
  readonly context: Omit<WallDemandContext, "analysisLevel">;
}

/** The steps of the E.070 confinement procedure (A. San Bartolomé's sequence), each one value. */
export type ConfinementStepId =
  | "Pg" | "Vm" | "Vu" | "Mu" | "L" | "Lm" | "Nc" | "h" | "M" | "F" | "Pc" | "Pt" | "T" | "C" | "Vc" | "mu"
  | "AsReq" | "As" | "delta" | "AnReq" | "Acf" | "AcMin" | "Ac" | "An" | "AsMin" | "s1" | "s2" | "s3" | "s4" | "zone" | "s"
  | "Ts" | "fc" | "fy" | "fyt" | "t" | "d" | "tn" | "Av";

/**
 * An element's design worked step by step for the case that asks it most: the values it was verified with, in the
 * units of the design. A column of a cracked wall takes every step; one of a wall that does not crack, and a solera,
 * only theirs.
 */
export interface ConfinementProcedure {
  readonly kind: "column" | "solera";
  readonly regime: "cracked" | "uncracked";
  readonly position?: "edge" | "interior";
  readonly caseId: string;
  readonly values: Readonly<Partial<Record<ConfinementStepId, number>>>;
}

import type {
  DesignInput,
  SectionCandidate,
  DesignRequirements,
  ReinforcementLayout,
  VerificationCheck,
  WallResponse,
  WallDemandContext,
  DemandPoint,
  DesignElement,
} from "./models.js";
/** All normative formulations are supplied through this port; no code-specific coefficient belongs in the core. */
/** Only E.070 wall-derived demand adapters implement this port. */
export interface WallDemandRules {
  prepareWall(
    element: DesignElement,
    response: WallResponse,
    context: WallDemandContext,
  ): { point: DemandPoint; regime: "cracked" | "uncracked" };
}
export interface DesignRules {
  readonly id: string;
  hoopDetail(diameter: number): {
    hookDegrees: 135;
    hookTail: number;
    bendInsideDiameter: number;
    footingSpacing: number;
  };

  requirements(
    input: DesignInput,
    section: SectionCandidate,
  ): DesignRequirements;
  verifyResistance(
    input: DesignInput,
    section: SectionCandidate,
    layout: ReinforcementLayout,
  ): readonly VerificationCheck[];
  verifyDetailing(
    input: DesignInput,
    section: SectionCandidate,
    layout: ReinforcementLayout,
  ): readonly VerificationCheck[];
  stirrupLimits(
    input: DesignInput,
    section: SectionCandidate,
    layout: ReinforcementLayout,
  ): {
    endLength: number;
    endSpacing: number;
    middleSpacing: number;
    firstOffset: number;
    requiresJointTies: boolean;
    requiresFootingTies: boolean;
  };
}
export interface RequirementsCalculator {
  calculate(input: DesignInput, section: SectionCandidate): DesignRequirements;
}
export interface SolutionVerifier {
  verify(
    input: DesignInput,
    section: SectionCandidate,
    layout: ReinforcementLayout,
  ): import("./models.js").VerificationReport;
}

/** Small generation/ranking ports used by the workflow; callers may supply other discrete strategies. */
export interface SectionCandidateSource {
  propose(
    search: import("./models.js").SectionSearch,
    limit: number,
  ): Iterable<SectionCandidate>;
}
export interface ReinforcementCandidateSource {
  propose(
    configuration: import("./models.js").DesignConfiguration,
    section: SectionCandidate,
    requirements: DesignRequirements,
  ): Iterable<ReinforcementLayout | null>;
  /** The cage given, laid out as the proposals are; null when its bars do not fit the section. */
  cage(
    configuration: import("./models.js").DesignConfiguration,
    section: SectionCandidate,
    specification: import("./models.js").CageSpecification,
  ): ReinforcementLayout | null;
}
export interface SolutionRanking {
  score(
    solution: import("./models.js").DesignSolution,
    preferences: import("./models.js").DesignPreferences,
    catalog: import("./models.js").ReinforcementCatalog,
  ): number[];
  compare(
    a: import("./models.js").DesignSolution,
    b: import("./models.js").DesignSolution,
  ): number;
}

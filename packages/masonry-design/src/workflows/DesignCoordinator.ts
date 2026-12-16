import { ProjectVerifier } from "../verification/ProjectVerifier.js";
import { summarize } from "../verification/checks.js";
import type {
  CageSpecification,
  DesignConfiguration,
  DesignInput,
  SectionCandidate,
  ReinforcementLayout,
  DesignSolution,
  DesignWorkflowResult,
  WorkflowControl,
  DesignConstraints,
} from "../contracts/models.js";
import type {
  RequirementsCalculator,
  SolutionVerifier,
  SectionCandidateSource,
  ReinforcementCandidateSource,
  SolutionRanking,
} from "../contracts/ports.js";
import { SectionProposer } from "../sections/SectionProposer.js";
import { ReinforcementProposer } from "../reinforcement/candidates/ReinforcementProposer.js";
import { SolutionRanker } from "../optimization/SolutionRanker.js";
import {
  validateInput,
  validateCatalog,
  parseDesignConfiguration,
} from "../domain/validation.js";
/** Composition root for three independent workflows; no normative formula or SDK belongs here. */
export class DesignCoordinator {
  constructor(
    private readonly engine: RequirementsCalculator,
    private readonly verifier: SolutionVerifier,
    private readonly reinforcement: ReinforcementCandidateSource,
    private readonly sections: SectionCandidateSource = new SectionProposer(),
    private readonly ranker: SolutionRanking = new SolutionRanker(),
  ) {}
  calculateRequirements(input: DesignInput, section: SectionCandidate) {
    return this.engine.calculate(input, section);
  }
  verify(
    input: DesignInput,
    section: SectionCandidate,
    layout: ReinforcementLayout,
  ) {
    const report = this.verifier.verify(input, section, layout);
    return "constraints" in input
      ? summarize([
          ...report.checks,
          ...new ProjectVerifier().verify(
            input as DesignConfiguration,
            section,
            layout,
          ),
        ])
      : report;
  }
  /**
   * A cage the engineer chose, laid out and verified as a proposal would be, with what the section requires;
   * the cage is rejected outright when its bars do not fit the section.
   */
  cage(c: DesignConfiguration, s: SectionCandidate, specification: CageSpecification) {
    parseDesignConfiguration(c);
    const layout = this.reinforcement.cage(c, s, specification);
    if (!layout) throw new RangeError("The bars do not fit the section with its cover and hoop");
    return { layout, report: this.verify(c, s, layout), requirements: this.engine.calculate(c, s) };
  }
  async design(
    c: DesignConfiguration,
    control: WorkflowControl = {},
  ): Promise<DesignWorkflowResult> {
    parseDesignConfiguration(c);
    validateConstraints(c.constraints);
    if (!c.preferences.priorities.length)
      throw new RangeError("Ranking priorities required");
    const alternatives: DesignSolution[] = [],
      rejectedChecks: Record<string, number> = {};
    let explored = 0,
      sectionsExplored = 0,
      incompleteCandidates = 0,
      limited = false,
      cancelled = false;
    outer: for (const s of this.sections.propose(
      c.constraints.sections,
      c.constraints.maxSections + 1,
    )) {
      if (sectionsExplored >= c.constraints.maxSections) {
        limited = true;
        break;
      }
      sectionsExplored++;
      if (control.signal?.aborted) {
        cancelled = true;
        break;
      }
      if (
        s.width <= 2 * c.context.cover ||
        s.depth <= 2 * c.context.cover
      ) {
        rejectedChecks["geometry.core"] =
          (rejectedChecks["geometry.core"] ?? 0) + 1;
        continue;
      }
      const r = this.engine.calculate(c, s);
      for (const l of this.reinforcement.propose(c, s, r)) {
        if (control.signal?.aborted) {
          cancelled = true;
          break outer;
        }
        if (explored >= c.constraints.maxCandidates) {
          limited = true;
          break outer;
        }
        explored++;
        if (l === null) {
          if (explored % 32 === 0)
            await new Promise<void>((resolve) => setTimeout(resolve, 0));
          continue;
        }
        const report = this.verify(c, s, l);
        if (report.status === "INCOMPLETE") incompleteCandidates++;
        for (const v of report.checks)
          if (
            v.mandatory &&
            v.status !== "PASS" &&
            v.status !== "NOT_APPLICABLE"
          )
            rejectedChecks[v.id] = (rejectedChecks[v.id] ?? 0) + 1;
        if (report.status === "VERIFIED") {
          const solution: DesignSolution = {
            id: l.id,
            section: s,
            reinforcement: l,
            demands: c.demands,
            materials: c.materials,
            context: c.context,
            verification: report,
            score: [],
            configurationRevision: JSON.stringify(c),
            catalogRevision: c.catalog.revision,
            validity: report.status,
          };
          alternatives.push({
            ...solution,
            score: this.ranker.score(solution, c.preferences, c.catalog),
          });
          alternatives.sort((a, b) => this.ranker.compare(a, b));
          if (alternatives.length > c.constraints.maxAlternatives)
            alternatives.pop();
        }
        if (explored % 32 === 0) {
          control.onProgress?.({ explored, valid: alternatives.length });
          await new Promise<void>((resolve) => setTimeout(resolve, 0));
        }
      }
      if (control.signal?.aborted) {
        cancelled = true;
        break;
      }
    }
    control.onProgress?.({ explored, valid: alternatives.length });
    return {
      status: cancelled
        ? "CANCELLED"
        : limited
          ? "LIMIT_REACHED"
          : alternatives.length
            ? "COMPLETED"
            : "NO_SOLUTION",
      alternatives,
      explored,
      sectionsExplored,
      exhaustive: !cancelled && !limited,
      diagnostics: [
        ...(!alternatives.length
          ? [
              "No completely verified cage found in the configured search space.",
            ]
          : []),
        ...(limited
          ? ["Exploration limit reached; no global optimum claimed."]
          : []),
        ...(incompleteCandidates
          ? [
              "Mandatory unsupported or unevaluated checks block affected candidates.",
            ]
          : []),
      ],
      rejectedChecks,
      incompleteCandidates,
      ranking: c.preferences.priorities,
    };
  }
}
export function validateConstraints(c: DesignConstraints): void {
  for (const k of [
    "maxBars",
    "maxCandidates",
    "maxSections",
    "maxAlternatives",
  ] as const)
    if (!Number.isInteger(c[k]) || c[k] < 1 || c[k] > 100000)
      throw new RangeError(`Invalid ${k}`);
  if (!(c.maxSteelRatio > 0 && c.maxSteelRatio < 1))
    throw new RangeError("Invalid maximum steel ratio");
  if (
    !c.faceCounts.length ||
    c.faceCounts.length > 20 ||
    !c.spacingOptions.length ||
    c.spacingOptions.length > 100
  )
    throw new RangeError("Invalid discrete reinforcement search");
}

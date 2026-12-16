import type {
  DesignInput,
  SectionCandidate,
  ReinforcementLayout,
  VerificationReport,
} from "../contracts/models.js";
import type { DesignRules, SolutionVerifier } from "../contracts/ports.js";
import {
  validateInput,
  validateSection,
  validateLayout,
} from "../domain/validation.js";
import { GeometryVerifier } from "./GeometryVerifier.js";
import { summarize } from "./checks.js";
/** Independent re-evaluation of the supplied cage; it never changes reinforcement to make it pass. */
export class DesignVerifier implements SolutionVerifier {
  constructor(
    private readonly rules: Pick<
      DesignRules,
      "verifyResistance" | "verifyDetailing"
    >,
    private readonly geometry = new GeometryVerifier(),
  ) {}
  verify(
    i: DesignInput,
    s: SectionCandidate,
    l: ReinforcementLayout,
  ): VerificationReport {
    validateInput(i);
    validateSection(s);
    validateLayout(l);
    return summarize([
      ...this.geometry.verify(i, s, l),
      ...this.rules.verifyResistance(i, s, l),
      ...this.rules.verifyDetailing(i, s, l),
    ]);
  }
}

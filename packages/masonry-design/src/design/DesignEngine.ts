import type {
  DesignInput,
  SectionCandidate,
  DesignRequirements,
} from "../contracts/models.js";
import type {
  DesignRules,
  RequirementsCalculator,
} from "../contracts/ports.js";
import { validateInput, validateSection } from "../domain/validation.js";
/** Calculates code requirements for a fixed physical section; commercial choices belong elsewhere. */
export class DesignEngine implements RequirementsCalculator {
  constructor(private readonly rules: Pick<DesignRules, "requirements">) {}
  calculate(input: DesignInput, section: SectionCandidate): DesignRequirements {
    validateInput(input);
    validateSection(section);
    return this.rules.requirements(input, section);
  }
}

import { sectionArea } from "../sections/sectionGeometry.js";
import type {
  DesignConfiguration,
  SectionCandidate,
  ReinforcementLayout,
  VerificationCheck,
} from "../contracts/models.js";
import { maximum, check } from "./checks.js";
const ref = {
  code: "Project",
  edition: "configuration/1",
  clause: "catalog and constraints",
} as const;
export class ProjectVerifier {
  verify(
    c: DesignConfiguration,
    s: SectionCandidate,
    l: ReinforcementLayout,
  ): VerificationCheck[] {
    const area = l.bars.reduce((a, b) => a + b.area, 0),
      checks = [
        maximum(
          "project.barCount",
          "Configured maximum number of bars",
          l.bars.length,
          c.constraints.maxBars,
          ref,
        ),
        maximum(
          "project.steelRatio",
          "Configured maximum steel ratio (not a normative coefficient)",
          area / sectionArea(s),
          c.constraints.maxSteelRatio,
          ref,
        ),
      ];
    const valid =
      l.bars.every((b) =>
        c.catalog.bars.some(
          (a) =>
            a.id === b.catalogId &&
            a.available &&
            a.longitudinal &&
            a.diameter === b.diameter &&
            a.area === b.area &&
            (a.effectiveDiameter ?? a.diameter) ===
              (b.effectiveDiameter ?? b.diameter),
        ),
      ) &&
      c.catalog.bars.some(
        (a) =>
          a.id === l.stirrup.catalogId &&
          a.available &&
          a.transverse &&
          a.diameter === l.stirrup.diameter &&
          a.area === l.stirrup.area &&
          (a.effectiveDiameter ?? a.diameter) ===
            (l.stirrup.effectiveDiameter ?? l.stirrup.diameter),
      );
    checks.push(
      check(
        "project.catalog",
        "Provided reinforcement matches available project catalog",
        null,
        null,
        valid ? "PASS" : "FAIL",
        ref,
      ),
    );
    return checks;
  }
}

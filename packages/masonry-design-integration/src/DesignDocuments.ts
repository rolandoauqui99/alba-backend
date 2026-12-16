import { units } from "@app-alba/engineering-units";
import {
  parseDesignConfiguration,
  type CageSpecification,
  type DesignConfiguration,
  type DesignRequirements,
  type DesignWorkflowResult,
  type ReinforcementLayout,
  type SectionCandidate,
  type VerificationReport,
} from "@rolandoauqui99/masonry-design";
import type { DesignUnitContext } from "./RneDesignParameters.js";
export type DesignCalculationOutput =
  | { mode: "automatic"; result: DesignWorkflowResult }
  | { mode: "requirements"; requirements: DesignRequirements }
  | {
      mode: "verify";
      report: VerificationReport;
      section: SectionCandidate;
      layout: ReinforcementLayout;
    }
  | {
      mode: "cage";
      cage: CageSpecification;
      section: SectionCandidate;
      layout: ReinforcementLayout;
      report: VerificationReport;
      requirements: DesignRequirements;
    };
export interface DesignConfigurationDocument {
  readonly schema: "masonry-configuration/1";
  readonly units: DesignUnitContext;
  readonly configuration: DesignConfiguration;
}
export interface DesignResultDocument {
  readonly schema: "masonry-result/1";
  readonly units: DesignUnitContext;
  readonly configuration: DesignConfiguration;
  readonly output: DesignCalculationOutput;
}
/** Validate integration metadata; the numerical design engine never receives this envelope. */
export function validateDesignUnitContext(context: DesignUnitContext): void {
  if (!context) throw new TypeError("Explicit design unit context required");
  units.convert(1, context.force, "N");
  units.convert(1, context.length, "m");
}
export function createDesignConfigurationDocument(
  context: DesignUnitContext,
  configuration: DesignConfiguration,
): DesignConfigurationDocument {
  validateDesignUnitContext(context);
  parseDesignConfiguration(configuration);
  return structuredClone({
    schema: "masonry-configuration/1",
    units: context,
    configuration,
  });
}
/** No unit inference is allowed for files imported from another application. */
export function parseDesignConfigurationDocument(
  value: unknown,
): DesignConfigurationDocument {
  if (
    !value ||
    typeof value !== "object" ||
    !("schema" in value) ||
    value.schema !== "masonry-configuration/1"
  )
    throw new TypeError(
      "Expected masonry-configuration/1 with explicit units; bare configurations require an explicit source context",
    );
  const v = value as DesignConfigurationDocument;
  return createDesignConfigurationDocument(v.units, v.configuration);
}
export function createDesignResultDocument(
  context: DesignUnitContext,
  configuration: DesignConfiguration,
  output: DesignCalculationOutput,
): DesignResultDocument {
  validateDesignUnitContext(context);
  parseDesignConfiguration(configuration);
  if (!["automatic", "requirements", "verify", "cage"].includes(output.mode))
    throw new TypeError("Unknown design result mode");
  const calculation: DesignCalculationOutput =
    output.mode === "automatic"
      ? { mode: output.mode, result: output.result }
      : output.mode === "requirements"
        ? { mode: output.mode, requirements: output.requirements }
        : output.mode === "cage"
          ? { mode: output.mode, cage: output.cage, section: output.section, layout: output.layout, report: output.report, requirements: output.requirements }
          : {
              mode: output.mode,
              report: output.report,
              section: output.section,
              layout: output.layout,
            };
  return structuredClone({
    schema: "masonry-result/1",
    units: context,
    configuration,
    output: calculation,
  });
}

import {
  rneDesignParameters,
  type DesignUnitContext,
} from "./RneDesignParameters.js";
import {
  DesignEngine,
  ReinforcementProposer,
  type DesignConfiguration,
  type SectionCandidate,
  type ReinforcementLayout,
} from "@rolandoauqui99/masonry-design";
import { RneMasonryRules } from "./RneMasonryRules.js";
/** Creates an editable cage only. This template carries no verification or approval status. */
export class ManualTemplateService {
  constructor(private readonly context: DesignUnitContext) {}
  create(
    configuration: DesignConfiguration,
    section: SectionCandidate,
  ): ReinforcementLayout {
    const rules = new RneMasonryRules(rneDesignParameters(this.context)),
      requirements = new DesignEngine(rules).calculate(configuration, section),
      c = {
        ...configuration,
        constraints: { ...configuration.constraints, faceCounts: [2] },
      };
    const requirementsForTemplate = {
      ...requirements,
      requiredTotalSteel: 0,
      requiredTopSteel: 0,
      requiredBottomSteel: 0,
    };
    for (const layout of new ReinforcementProposer(rules).propose(
      c,
      section,
      requirementsForTemplate,
    ))
      if (layout) return { ...layout, id: "manual-template" };
    throw new Error(
      "No hay espacio o estribos disponibles para crear la plantilla. Revisa sección, recubrimiento y catálogo.",
    );
  }
}

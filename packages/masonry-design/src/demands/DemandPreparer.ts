import type { WallDemandRules } from "../contracts/ports.js";
import {
  type DesignElement,
  type DemandOrigin,
  type DesignDemandSet,
  type WallDemandContext,
  type WallResponse,
} from "../contracts/models.js";
import { identifier, positive, nonnegative } from "../domain/validation.js";
/** Maps concurrent wall responses to confinement demands through a normative port; never selects reinforcement. */
export class DemandPreparer {
  constructor(private readonly rules: WallDemandRules) {}
  fromWall(
    element: DesignElement,
    responses: readonly WallResponse[],
    context: WallDemandContext,
    origin: DemandOrigin,
  ): DesignDemandSet {
    if (element.kind === "lintel")
      throw new RangeError(
        "Lintels require their own member forces, not equivalent-wall actions",
      );
    if (!responses.length) throw new RangeError("No wall responses provided");
    for (const k of [
      "wallLength",
      "largestPanel",
      "vmCurrent",
      "vmFirst",
    ] as const)
      positive(context[k], k);
    if (
      context.largestPanel > context.wallLength ||
      context.largestPanel < context.wallLength / 2
    )
      throw new RangeError(
        "largestPanel must include the Table 11 lower bound L/2",
      );
    if (
      !Number.isInteger(context.columnCount) ||
      context.columnCount < 2 ||
      !Number.isInteger(context.story) ||
      context.story < 1
    )
      throw new RangeError("Invalid column count or storey");
    for (const n of Object.values(context.gravity))
      nonnegative(n, "gravity component");
    const prepared = responses.map((r) => {
      identifier(r.caseId, "caseId");
      nonnegative(r.shear, "wall shear");
      nonnegative(r.moment, "wall moment");
      if (context.analysisLevel === "moderate")
        positive(r.firstElasticShear, "first elastic shear");
      else nonnegative(r.firstElasticShear, "first elastic shear");
      return this.rules.prepareWall(element, r, context);
    });
    if (new Set(prepared.map((p) => p.regime)).size !== 1)
      throw new RangeError(
        "Cases activate different cracking regimes; prepare and verify each regime separately",
      );
    return {
      element,
      signConvention: "compression-positive;M-positive-bottom-tension",
      coordinateSystem: "element-local",
      points: prepared.map((p) => p.point),
      origin: {
        ...origin,
        procedure: "E.070:2006 27(c), Table 11, 27.3 / 27.4",
      },
      regime: prepared[0]!.regime,
    };
  }
}

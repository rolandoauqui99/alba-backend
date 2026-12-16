import {
  DesignCoordinator,
  DesignEngine,
  DesignVerifier,
  ReinforcementProposer,
  type DesignRules,
  type DesignInput,
  type WallDemandRules,
} from "@rolandoauqui99/masonry-design";
import { RneE070RulesAdapter } from "./RneE070RulesAdapter.js";
import { RneE060RulesAdapter } from "./RneE060RulesAdapter.js";
import {
  rneDesignParameters,
  type RneDesignParameters,
  type DesignUnitContext,
} from "./RneDesignParameters.js";
export class RneMasonryRules implements DesignRules {
  readonly id = "RNE_E070_2006_E060_2009";
  private readonly masonry: RneE070RulesAdapter;
  private readonly concrete: RneE060RulesAdapter;
  constructor(parameters: RneDesignParameters) {
    this.masonry = new RneE070RulesAdapter(parameters);
    this.concrete = new RneE060RulesAdapter(parameters);
  }
  private for(i: DesignInput): DesignRules {
    return i.demands.element.kind === "lintel" ? this.concrete : this.masonry;
  }
  hoopDetail: DesignRules["hoopDetail"] = (d) => this.concrete.hoopDetail(d);
  prepareWall: WallDemandRules["prepareWall"] = (...a) =>
    this.masonry.prepareWall(...a);
  requirements: DesignRules["requirements"] = (i, s) =>
    this.for(i).requirements(i, s);
  verifyResistance: DesignRules["verifyResistance"] = (i, s, l) =>
    this.for(i).verifyResistance(i, s, l);
  verifyDetailing: DesignRules["verifyDetailing"] = (i, s, l) =>
    this.for(i).verifyDetailing(i, s, l);
  stirrupLimits: DesignRules["stirrupLimits"] = (i, s, l) =>
    this.for(i).stirrupLimits(i, s, l);
}
export function createMasonryDesign(parameters: RneDesignParameters) {
  const rules = new RneMasonryRules(parameters);
  return new DesignCoordinator(
    new DesignEngine(rules),
    new DesignVerifier(rules),
    new ReinforcementProposer(rules),
  );
}
export function createMasonryDesignInUnits(context: DesignUnitContext) {
  return createMasonryDesign(rneDesignParameters(context));
}

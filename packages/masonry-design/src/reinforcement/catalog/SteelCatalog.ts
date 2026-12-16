import type {
  ReinforcementCatalog,
  ReinforcementBar,
} from "../../contracts/models.js";
import { validateCatalog } from "../../domain/validation.js";
/** Commercial availability is deliberately separate from normative restrictions. */
export class SteelCatalog {
  constructor(readonly data: ReinforcementCatalog) {
    validateCatalog(data);
  }
  available(use: "longitudinal" | "transverse"): readonly ReinforcementBar[] {
    return this.data.bars
      .filter((b) => b.available && b[use])
      .slice()
      .sort(
        (a, b) =>
          a.preference - b.preference ||
          a.diameter - b.diameter ||
          a.id.localeCompare(b.id),
      );
  }
}

import type { SectionSearch, SectionCandidate } from "../contracts/models.js";
import { validateSection, positive } from "../domain/validation.js";
import { sectionId } from "./sectionGeometry.js";
/** Enumerates only dimensions explicitly admitted by the designer; no hidden rounding or increments. */
export class SectionProposer {
  *propose(search: SectionSearch, limit: number): Generator<SectionCandidate> {
    if (!Number.isInteger(limit) || limit < 1 || limit > 100000)
      throw new RangeError("Invalid section limit");
    const seen = new Set<string>();
    let count = 0;
    function* values(p: { min: number; max: number; step: number }) {
      positive(p.min, "minimum");
      positive(p.step, "step");
      if (!Number.isFinite(p.max) || p.max < p.min)
        throw new RangeError("Invalid dimension interval");
      for (let i = 0; i <= Math.floor((p.max - p.min) / p.step + 1e-10); i++)
        yield p.min + i * p.step;
    }
    const source =
      search.mode === "fixed"
        ? [search.section]
        : search.mode === "list"
          ? search.sections
          : (function* () {
              for (const width of values(search.width))
                for (const depth of values(search.depth))
                  yield { width, depth };
            })();
    for (const s of source) {
      const id = sectionId(s);
      if (seen.has(id)) continue;
      seen.add(id);
      validateSection({ ...s, id });
      yield { ...s, id };
      if (++count >= limit) return;
    }
  }
}

import { sectionArea } from "../sections/sectionGeometry.js";
import type {
  DesignSolution,
  DesignPreferences,
  ReinforcementCatalog,
} from "../contracts/models.js";
/** Lexicographic ranking: normative acceptance is never a weighted trade-off. */
export class SolutionRanker {
  score(
    s: DesignSolution,
    p: DesignPreferences,
    c: ReinforcementCatalog,
  ): number[] {
    const bars = s.reinforcement.bars,
      as = bars.reduce((a, b) => a + b.area, 0),
      area = sectionArea(s.section);
    return p.priorities.map(
      (k) =>
        ({
          "steel-area": as,
          "bar-count": bars.length,
          "section-area": area,
          "diameter-variety": new Set(bars.map((b) => b.diameter)).size,
          congestion: as / area,
          "catalog-preference": bars.reduce(
            (a, b) =>
              a + (c.bars.find((x) => x.id === b.catalogId)?.preference ?? 0),
            0,
          ),
          "hoop-diameter": s.reinforcement.stirrup.diameter,
        })[k],
    );
  }
  compare(a: DesignSolution, b: DesignSolution): number {
    for (let i = 0; i < a.score.length; i++) {
      const d = a.score[i]! - b.score[i]!;
      if (d !== 0) return d;
    }
    return a.id.localeCompare(b.id);
  }
}

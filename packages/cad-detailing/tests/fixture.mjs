import {
  createMasonryDesignInUnits,
  defaultDesignConfiguration,
  createDesignResultDocument,
} from "@app-alba/masonry-design-integration";
const units = { force: "N", length: "mm" };
async function design(kind) {
  const c = defaultDesignConfiguration(units);
  c.demands = {
    ...c.demands,
    element: {
      ...c.demands.element,
      id: { column: "C1", solera: "S1", lintel: "D1" }[kind],
      kind,
    },
  };
  if (kind === "solera")
    c.demands = {
      ...c.demands,
      points: [
        {
          caseId: "U",
          station: 0,
          tension: 30000,
          compression: 0,
          shear: 0,
          moment: 0,
          axial: 0,
          torsion: 0,
        },
      ],
    };
  if (kind === "lintel") {
    c.demands = {
      ...c.demands,
      element: { ...c.demands.element, length: 3000 },
      regime: "ordinary-lintel",
      points: [
        {
          caseId: "U+",
          station: 1500,
          tension: 0,
          compression: 0,
          shear: 30000,
          moment: 25000000,
          axial: 0,
          torsion: 0,
        },
        {
          caseId: "U-",
          station: 0,
          tension: 0,
          compression: 0,
          shear: 30000,
          moment: -15000000,
          axial: 0,
          torsion: 0,
        },
      ],
    };
    c.constraints = {
      ...c.constraints,
      sections: { mode: "fixed", section: { width: 250, depth: 300 } },
      maxCandidates: 1000,
    };
    c.context = { ...c.context, cover: 40, effectiveDepth: 240 };
  }
  const result = await createMasonryDesignInUnits(units).design(c);
  if (!result.alternatives.length)
    throw new Error(kind + " fixture has no verified design");
  return createDesignResultDocument(units, c, { mode: "automatic", result });
}
let cache;
export function documents() {
  return (cache ??= Promise.all(["column", "solera", "lintel"].map(design)));
}

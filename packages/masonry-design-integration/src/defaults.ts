import { convertReferenceConfiguration } from "./ReferenceConfigurationAdapter.js";
import type { DesignUnitContext } from "./RneDesignParameters.js";
import { type DesignConfiguration } from "@rolandoauqui99/masonry-design";
/** Editable illustrative manual input. No analysis result is fabricated or silently imported. */
function referenceConfiguration() {
  return {
    schema: "masonry-design/2",
    demands: {
      element: {
        id: "C1",
        kind: "column",
        wallId: "M1X",
        levelId: "N1",
        length: 2600,
        wallThickness: 150,
        slabThickness: 200,
      },
      signConvention: "compression-positive;M-positive-bottom-tension",
      coordinateSystem: "element-local",
      points: [
        {
          caseId: "MANUAL",
          station: 0,
          tension: 20,
          compression: 80,
          shear: 10,
          moment: 0,
          axial: 0,
          torsion: 0,
        },
      ],
      regime: "cracked",
      origin: {
        engine: "manual",
        modelId: "manual",
        modelRevision: "1",
        analysisRevision: "1",
        representation: "design-actions",
        sourceIds: ["C1"],
        procedure: "User-declared ultimate design demands",
      },
    },
    materials: {
      concrete: { fc: 21, normalWeight: true },
      steel: { fy: 420, fyt: 420, es: 200000 },
    },
    context: {
      cover: 25,
      exposure: "interior",
      aggregateSize: 12.5,
      transverseWall: false,
      wallBraced: true,
      friction: "untreated",
      effectiveDepth: 160,
      lintelSupport: "simple",
      lintelRole: "secondary",
      deflectionSensitive: false,
      story: 1,
      totalStories: 3,
      buildingHeight: 7800,
      anchorage: {
        startAvailable: 1000,
        endAvailable: 1000,
        startJointLength: 200,
        endJointLength: 200,
        footingEmbedment: 600,
        lapSplices: false,
        topCast: false,
        epoxyCoated: false,
      },
    },
    catalog: {
      id: "metric-editable",
      revision: "1",
      bars: [
        {
          id: "6",
          diameter: 6,
          area: 28.274333882308138,
          longitudinal: false,
          transverse: true,
          available: true,
          preference: 0,
        },
        {
          id: "8",
          diameter: 8,
          area: 50.26548245743669,
          longitudinal: true,
          transverse: true,
          available: true,
          preference: 1,
        },
        {
          id: "10",
          diameter: 10,
          area: 78.53981633974483,
          longitudinal: true,
          transverse: true,
          available: true,
          preference: 0,
        },
        {
          id: "12",
          diameter: 12,
          area: 113.09733552923255,
          longitudinal: true,
          transverse: false,
          available: true,
          preference: 0,
        },
        {
          id: "16",
          diameter: 16,
          area: 201.06192982974676,
          longitudinal: true,
          transverse: false,
          available: true,
          preference: 1,
        },
      ],
    },
    constraints: {
      sections: {
        mode: "list",
        sections: [
          { width: 150, depth: 200 },
          { width: 150, depth: 250 },
          { width: 200, depth: 250 },
        ],
      },
      // Up to four bars a face: E.060 7.6.3 (bars.clear) rejects those that leave less than 1.5 db or 40 mm clear.
      faceCounts: [2, 3, 4],
      spacingOptions: [50, 75, 100, 125, 150, 200, 250],
      maxBars: 12,
      maxSteelRatio: 0.04,
      maxCandidates: 2000,
      maxSections: 30,
      maxAlternatives: 8,
    },
    preferences: {
      priorities: [
        "steel-area",
        "bar-count",
        "section-area",
        "hoop-diameter",
        "diameter-variety",
        "catalog-preference",
      ],
    },
  };
}

export function defaultDesignConfiguration(
  context: DesignUnitContext,
): DesignConfiguration {
  return convertReferenceConfiguration(referenceConfiguration(), context);
}

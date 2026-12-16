import {
  rneDesignParameters,
  type DesignUnitContext,
} from "./RneDesignParameters.js";
import { ConsistentUnitSystem } from "@app-alba/engineering-units";
import {
  DemandPreparer,
  type DesignElement,
  type DemandOrigin,
  type WallDemandContext,
  type DesignDemandSet,
} from "@rolandoauqui99/masonry-design";
import type { SpatialStaticAnalysisResult } from "@app-alba/structural-core";
import { RneE070RulesAdapter } from "./RneE070RulesAdapter.js";
/** Explicit units and analysis stage are mandatory: a case name cannot establish either. */
export interface AnalysisImportContext {
  forceUnit: "kN" | "tonf" | "N";
  lengthUnit: "m" | "mm" | "cm";
  modelRevision: string;
  analysisRevision: string;
  caseIds: readonly string[];
  equilibriumTolerance: number;
  actionLevel: "wall-procedure" | "ultimate-member";
}
export class AnalysisResultsAdapter {
  constructor(private readonly target: DesignUnitContext) {}
  private factors(c: AnalysisImportContext) {
    if (!Number.isFinite(c.equilibriumTolerance) || c.equilibriumTolerance < 0)
      throw new RangeError("Declare a finite equilibrium tolerance");
    if (
      !["kN", "tonf", "N"].includes(c.forceUnit) ||
      !["m", "cm", "mm"].includes(c.lengthUnit)
    )
      throw new TypeError("Declare supported analysis units");
    const source = new ConsistentUnitSystem({ force: c.forceUnit === "tonf" ? "tf" : c.forceUnit, length: c.lengthUnit });
    const target = new ConsistentUnitSystem(this.target);
    return {
      f: source.convertTo(1, "force", target),
      l: source.convertTo(1, "length", target),
      m: source.convertTo(1, "moment", target),
    };
  }
  private cases(r: SpatialStaticAnalysisResult, c: AnalysisImportContext) {
    if (!c.caseIds.length)
      throw new RangeError("Select at least one concurrent case");
    return c.caseIds.map((id) => {
      const v = r.cases.find((x) => x.caseId === id);
      if (!v) throw new Error("Unknown analysis case: " + id);
      if (
        !v.converged ||
        !Number.isFinite(v.equilibriumError) ||
        v.equilibriumError > c.equilibriumTolerance
      )
        throw new Error("Unusable analysis case: " + id);
      return v;
    });
  }
  private origin(
    r: SpatialStaticAnalysisResult,
    c: AnalysisImportContext,
    representation: DemandOrigin["representation"],
    ids: string[],
  ): DemandOrigin {
    return {
      engine: r.engine,
      modelId: r.modelId,
      modelRevision: c.modelRevision,
      analysisRevision: c.analysisRevision,
      representation,
      sourceIds: ids,
      procedure: "",
    };
  }
  wall(
    r: SpatialStaticAnalysisResult,
    e: DesignElement,
    c: AnalysisImportContext,
    wall: WallDemandContext,
    firstLevelId: string,
  ): DesignDemandSet {
    const { f, l, m } = this.factors(c);
    const responses = this.cases(r, c).map((v) => {
      const current = v.wallActions.filter(
          (a) => a.wallId === e.wallId && a.levelId === e.levelId,
        ),
        base = v.wallActions.filter(
          (a) => a.wallId === e.wallId && a.levelId === firstLevelId,
        );
      if (
        current.length !== 1 ||
        (wall.analysisLevel === "moderate" && base.length !== 1)
      )
        throw new Error(
          "Missing/ambiguous wall-to-level association for " + v.caseId,
        );
      return {
        caseId: v.caseId,
        shear: current[0]!.shear * f,
        moment: current[0]!.moment * m,
        firstElasticShear: (base[0]?.shear ?? 0) * f,
      };
    });
    return new DemandPreparer(
      new RneE070RulesAdapter(rneDesignParameters(this.target)),
    ).fromWall(
      e,
      responses,
      wall,
      this.origin(r, c, "wall-magnitudes", [e.wallId, e.levelId]),
    );
  }
  /**
   * Wall forces already of the severe earthquake (E.070 Vu, Mu), as the shear check gives them, in the
   * analysis units: they are designed as they are, never amplified again.
   */
  amplifiedWall(
    r: Pick<SpatialStaticAnalysisResult, "engine" | "modelId">,
    e: DesignElement,
    c: AnalysisImportContext,
    wall: Omit<WallDemandContext, "analysisLevel">,
    forces: readonly { caseId: string; shear: number; moment: number }[],
  ): DesignDemandSet {
    const { f, m } = this.factors(c);
    return new DemandPreparer(
      new RneE070RulesAdapter(rneDesignParameters(this.target)),
    ).fromWall(
      e,
      forces.map((v) => ({ caseId: v.caseId, shear: v.shear * f, moment: v.moment * m, firstElasticShear: 0 })),
      { ...wall, analysisLevel: "severe" },
      this.origin(r as SpatialStaticAnalysisResult, c, "wall-magnitudes", [e.wallId, e.levelId]),
    );
  }
  /** Signed CSI station forces: local P tension-positive; caller identifies the in-plane axis and M sign. */
  lintel(
    r: SpatialStaticAnalysisResult,
    e: DesignElement,
    c: AnalysisImportContext,
    frameId: string,
    axis: "m3-v2" | "m2-v3",
    momentSign: 1 | -1,
  ): DesignDemandSet {
    if (c.actionLevel !== "ultimate-member")
      throw new Error(
        "Lintel design requires declared concurrent ultimate member cases",
      );
    if (!["m3-v2", "m2-v3"].includes(axis) || ![1, -1].includes(momentSign))
      throw new TypeError("Declare the local axis and moment sign explicitly");
    const { f, l, m } = this.factors(c),
      points = this.cases(r, c).flatMap((v) => {
        const rows = v.details?.frameStations.filter(
          (a) =>
            a.frameId === frameId &&
            a.kind === "lintel" &&
            a.wallId === e.wallId &&
            a.levelId === e.levelId,
        );
        if (!rows?.length)
          throw new Error(
            "Signed lintel station results missing for " + v.caseId,
          );
        return rows.map((a, n) => {
          if (
            ["max", "min", "maximum", "minimum"].includes(
              a.stepType.toLowerCase(),
            )
          )
            throw new Error(
              "Independent envelope extrema are not concurrent design forces",
            );
          const other = axis === "m3-v2" ? a.m2 : a.m3;
          if (
            Math.abs(other * m) > 1e-8 ||
            Math.abs((axis === "m3-v2" ? a.v3 : a.v2) * f) > 1e-8
          )
            throw new Error("Biaxial lintel bending is unsupported");
          return {
            caseId: v.caseId,
            sourceRecordId:
              a.element + "|" + a.stepType + ":" + a.step + "|" + n,
            station: a.station * l,
            tension: Math.max(0, a.p * f),
            compression: Math.max(0, -a.p * f),
            shear: (axis === "m3-v2" ? a.v2 : a.v3) * f,
            moment: momentSign * (axis === "m3-v2" ? a.m3 : a.m2) * m,
            axial: -a.p * f,
            torsion: a.t * m,
          };
        });
      });
    return {
      element: e,
      signConvention: "compression-positive;M-positive-bottom-tension",
      coordinateSystem: "element-local",
      points,
      origin: {
        ...this.origin(r, c, "signed-local", [frameId]),
        procedure:
          "Concurrent ultimate signed frame forces; no independent extrema",
      },
      regime: "ordinary-lintel",
    };
  }
}

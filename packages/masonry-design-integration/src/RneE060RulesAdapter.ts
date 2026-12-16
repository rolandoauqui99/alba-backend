import type { RneDesignParameters } from "./RneDesignParameters.js";
import { RectangularBeam } from "@app-alba/peru-rne/numeric/RectangularBeam";
import {
  check,
  effectiveDepth,
  maximum,
  minimum,
  type DesignRules,
  type DesignInput,
  type SectionCandidate,
  type ReinforcementLayout,
  type VerificationCheck,
} from "@rolandoauqui99/masonry-design";
import {
  commonDetails,
  e60,
  scope,
  unsupported,
  missing,
  stationChecks,
  hoopDetail,
} from "./common.js";
/**
 * Rectangular lintels: ordinary ones for their gravity loads, and those that couple walls in an earthquake by capacity
 * design (E.060 21.4), their shear from the nominal moments of their ends; torsion and axial interaction are explicit
 * unsupported domains.
 */
export class RneE060RulesAdapter implements DesignRules {
  readonly id = "RNE_E060_2009";
  private readonly code: RectangularBeam;
  constructor(private readonly parameters: RneDesignParameters) {
    this.code = new RectangularBeam(parameters.beam);
  }
  hoopDetail(diameter: number) {
    return hoopDetail(diameter, this.parameters);
  }
  private scopeChecks(
    i: DesignInput,
    s: SectionCandidate,
  ): VerificationCheck[] {
    const out = scope(i, this.parameters);
    // A lintel as deep as a deep beam (E.060 10.7.1) is designed by ordinary flexure and shear all the same, as the
    // project decides: noted, never blocking the design.
    if (i.demands.element.length <= 4 * s.depth)
      out.push(
        check(
          "scope.deep",
          "Clear span within four depths: designed by ordinary flexure and shear",
          i.demands.element.length,
          4 * s.depth,
          "NOT_APPLICABLE",
          e60("10.7"),
          "Clear span within four depths: designed by ordinary flexure and shear",
          null,
          false,
        ),
      );
    if (i.context.deflectionSensitive)
      out.push(
        missing(
          "deflection",
          "Deflection calculation for sensitive partitions is not supplied",
          e60("9.5"),
        ),
      );
    else
      out.push(
        minimum(
          "depth.deflection",
          "Minimum depth in lieu of deflection calculation",
          s.depth,
          this.code.minimumDepth(
            i.demands.element.length,
            i.materials.steel.fy,
            i.context.lintelSupport,
          ),
          e60("Table 9.1"),
        ),
      );
    for (const p of i.demands.points)
      if (
        Math.abs(p.axial) > 1e-9 ||
        p.tension > 0 ||
        p.compression > 0 ||
        Math.abs(p.torsion) > 1e-9
      )
        out.push(
          unsupported(
            "scope.actions." + p.caseId,
            "Axial force or torsion requires an interaction procedure beyond pure lintel bending/shear",
            e60("10–11"),
          ),
        );
    return out;
  }
  private coupling(i: DesignInput) {
    return i.context.lintelRole === "seismic-coupling";
  }
  /**
   * The shear a point is designed for: as the analysis gives it, or, of a lintel that couples walls, by capacity from
   * the nominal moments of its faces as laid out (E.060 21.4.3).
   */
  private designShear(i: DesignInput, s: SectionCandidate, l: ReinforcementLayout | undefined, p: DesignInput["demands"]["points"][number]) {
    if (!this.coupling(i) || !l || p.gravityShear === undefined) return Math.abs(p.shear);
    const fc = i.materials.concrete.fc, fy = i.materials.steel.fy;
    const face = (side: "top" | "bottom") => this.code.nominalFlexure(fc, fy, s.width, effectiveDepth(s, l.bars, side),
      l.bars.filter((b) => b.face === side).reduce((a, b) => a + b.area, 0));
    return this.code.capacityShear({ negativeMoment: face("top"), positiveMoment: face("bottom"), clearSpan: i.demands.element.length,
      gravityShear: p.gravityShear, seismicShear: p.shear - p.gravityShear, analysisShear: p.shear });
  }
  requirements(i: DesignInput, s: SectionCandidate) {
    const fc = i.materials.concrete.fc,
      fy = i.materials.steel.fy,
      d = i.context.effectiveDepth,
      checks = this.scopeChecks(i, s);
    if (!(d > 0 && d < s.depth))
      checks.push(
        missing(
          "depth.assumed",
          "Specify an effective depth for requirements-only design; final verification uses actual bar centroids",
          e60("10.2"),
        ),
      );
    if (!(d > 0 && d < s.depth))
      return {
        elementId: i.demands.element.id,
        section: s,
        effectiveDepth: 0,
        transverse: null,
        requiredTotalSteel: null,
        requiredTopSteel: null,
        requiredBottomSteel: null,
        minimumConcreteArea: 0,
        checks,
        cases: [],
        references: [e60("10.2")],
        scope: ["Effective depth must be declared for requirements-only mode"],
      };
    const depth = d,
      min = this.code.minimumFlexure(fc, fy, s.width, s.depth, depth),
      minimum = Math.max(
        min.area,
        this.code.requiredFlexureSteel(min.moment, fc, fy, s.width, depth) ??
          Infinity,
      );
    const maxV = Math.max(...i.demands.points.map((p) => Math.abs(p.shear))),
      limits = this.code.shearLimits(
        fc,
        i.materials.steel.fyt,
        s.width,
        depth,
        maxV,
      );
    const cases = i.demands.points.map((p) => {
      const req =
        this.code.requiredFlexureSteel(p.moment, fc, fy, s.width, depth) ??
        Infinity;
      return {
        caseId: p.caseId,
        totalSteel: 0,
        topSteel: Math.max(minimum, p.moment < 0 ? req : 0),
        bottomSteel: Math.max(minimum, p.moment >= 0 ? req : 0),
      };
    });
    const top = Math.max(...cases.map((c) => c.topSteel)),
      bottom = Math.max(...cases.map((c) => c.bottomSteel));
    if (!Number.isFinite(top + bottom))
      checks.push(
        missing(
          "section.flexure",
          "No finite flexural solution at the declared effective depth; enlarge the section",
          e60("10.2"),
        ),
      );
    return {
      elementId: i.demands.element.id,
      section: s,
      effectiveDepth: depth,
      transverse: {
        minimumDiameter: this.parameters.length[8]!,
        endLength: 0,
        maximumEndSpacing: limits.spacing,
        maximumMiddleSpacing: limits.spacing,
        minimumAvPerSpacing: limits.requiredAvPerS,
        firstOffset: Math.min(this.parameters.length[50]!, limits.spacing / 2),
        reference: e60("11.5.5–11.5.7"),
      },
      requiredTotalSteel: Number.isFinite(top + bottom) ? top + bottom : null,
      requiredTopSteel: Number.isFinite(top) ? top : null,
      requiredBottomSteel: Number.isFinite(bottom) ? bottom : null,
      minimumConcreteArea: 0,
      checks,
      cases: cases.map((c) => ({
        ...c,
        topSteel: Number.isFinite(c.topSteel) ? c.topSteel : null,
        bottomSteel: Number.isFinite(c.bottomSteel) ? c.bottomSteel : null,
      })),
      references: [e60("9.3, 10.2–10.5, 11.3–11.5, 12.2")],
      scope: [
        "Normal-weight singly reinforced strength, compression steel not credited",
        "Single layer on each face, no torsion/axial/deep beam/seismic coupling",
      ],
    };
  }
  verifyResistance(
    i: DesignInput,
    s: SectionCandidate,
    l: ReinforcementLayout,
  ) {
    const out = this.scopeChecks(i, s),
      fc = i.materials.concrete.fc,
      fy = i.materials.steel.fy,
      ft = i.materials.steel.fyt;
    for (const face of ["top", "bottom"] as const) {
      const d = effectiveDepth(s, l.bars, face),
        as = l.bars
          .filter((b) => b.face === face)
          .reduce((a, b) => a + b.area, 0),
        min = this.code.minimumFlexure(fc, fy, s.width, s.depth, d),
        capacity = this.code.flexureCapacity(fc, fy, s.width, d, as);
      out.push(
        minimum(
          "lintel.minimum." + face,
          "Minimum tension steel " + face,
          as,
          min.area,
          e60("10.5.2"),
        ),
        minimum(
          "lintel.cracking." + face,
          "Minimum flexural strength / cracking " + face,
          capacity,
          min.moment,
          e60("10.5.1"),
        ),
        maximum(
          "lintel.maximum." + face,
          "Maximum tension steel " + face,
          as,
          this.code.maximumTensionSteel(
            fc,
            fy,
            i.materials.steel.es,
            s.width,
            d,
          ),
          e60("10.3.4"),
        ),
      );
      for (const p of i.demands.points)
        if (
          (face === "bottom" && p.moment >= 0) ||
          (face === "top" && p.moment < 0)
        )
          out.push(
            maximum(
              "lintel.flexure." + p.caseId + "." + p.station,
              "Flexural resistance " + face,
              Math.abs(p.moment),
              capacity,
              e60("9.3.2.1, 10.2"),
              p.caseId,
            ),
          );
    }
    const d = Math.min(
      effectiveDepth(s, l.bars, "top"),
      effectiveDepth(s, l.bars, "bottom"),
    );
    const maxGap = Math.max(
      ...l.stirrup.positions
        .slice(1)
        .map((v, n) => v - l.stirrup.positions[n]!),
    );
    for (const p of i.demands.points) {
      const shear = this.designShear(i, s, l, p),
        vs = Math.max(
          0,
          shear / 0.85 - this.code.concreteShear(fc, s.width, d),
        ),
        limits = this.code.shearLimits(fc, ft, s.width, d, shear);
      out.push(
        maximum(
          "lintel.shear." + p.caseId + "." + p.station,
          this.coupling(i) ? "Capacity shear resistance at actual maximum hoop spacing" : "Shear resistance at actual maximum hoop spacing",
          shear,
          this.code.shearCapacity(fc, ft, s.width, d, l.stirrup.area, maxGap),
          e60("11.3, 11.5.7.2"),
          p.caseId,
        ),
        maximum(
          "lintel.vs." + p.caseId + "." + p.station,
          "Maximum steel shear contribution",
          vs,
          limits.maximumVs,
          e60("11.5.7.9"),
          p.caseId,
        ),
        minimum(
          "lintel.avs." + p.caseId + "." + p.station,
          "Minimum and required Av/s",
          (2 * l.stirrup.area) / maxGap,
          limits.requiredAvPerS,
          e60("11.5.6.2"),
          p.caseId,
        ),
      );
    }
    return out;
  }
  stirrupLimits(i: DesignInput, s: SectionCandidate, l: ReinforcementLayout) {
    const d = Math.min(
        effectiveDepth(s, l.bars, "top"),
        effectiveDepth(s, l.bars, "bottom"),
      ),
      v = Math.max(...i.demands.points.map((p) => this.designShear(i, s, l, p))),
      r = this.code.shearLimits(
        i.materials.concrete.fc,
        i.materials.steel.fyt,
        s.width,
        d,
        v,
      );
    const max = Math.min(r.spacing, (2 * l.stirrup.area) / r.requiredAvPerS);
    // A lintel that couples walls is confined at its ends as a beam of an earthquake-resisting system.
    const seismic = this.coupling(i)
      ? this.code.seismicHoops({ depth: s.depth, effectiveDepth: d, smallestBar: Math.min(...l.bars.map((b) => b.diameter)), hoop: l.stirrup.diameter,
          floor: this.parameters.length[150]!, cap: this.parameters.length[300]! })
      : undefined;
    return {
      endLength: seismic?.endLength ?? 0,
      endSpacing: Math.min(max, seismic?.endSpacing ?? max),
      middleSpacing: Math.min(max, seismic?.middleSpacing ?? max),
      firstOffset: Math.min(this.parameters.length[50]!, max / 2),
      requiresJointTies: false,
      requiresFootingTies: false,
    };
  }
  verifyDetailing(i: DesignInput, s: SectionCandidate, l: ReinforcementLayout) {
    const largest = Math.max(...l.bars.map((b) => b.diameter)),
      diameter =
        largest <= this.parameters.length[15.875]!
          ? this.parameters.length[8]!
          : largest <= this.parameters.length[25.4]!
            ? this.parameters.length[9.525]!
            : this.parameters.length[12.7]!;
    return [
      ...commonDetails(i, s, l, false, this.parameters),
      minimum(
        "ties.diameter",
        "Minimum closed tie diameter",
        l.stirrup.diameter,
        diameter,
        e60("7.10.5.1"),
      ),
      ...stationChecks(
        i,
        l,
        this.stirrupLimits(i, s, l),
        e60("11.5.5"),
        this.parameters,
      ),
    ];
  }
}

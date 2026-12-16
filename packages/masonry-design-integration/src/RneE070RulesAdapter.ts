import type { RneDesignParameters } from "./RneDesignParameters.js";
import { Confinement } from "@app-alba/peru-rne/numeric/Confinement";
import {
  maximum,
  minimum,
  sectionProperties,
  type DesignRules,
  type DesignInput,
  type DesignElement,
  type WallResponse,
  type WallDemandContext,
  type SectionCandidate,
  type ReinforcementLayout,
  type SectionShape,
  type VerificationCheck,
} from "@rolandoauqui99/masonry-design";
import type { ConfinementBasis, ConfinementProcedure } from "./ConfinementProcedure.js";
import {
  commonDetails,
  e70,
  scope,
  state,
  unsupported,
  stationChecks,
  totalSteel,
  hoopDetail,
} from "./common.js";
/** E.070 wall-confinement procedure, separate from ordinary RC beam flexure. */
export class RneE070RulesAdapter implements DesignRules {
  readonly id = "RNE_E070_2006";
  private readonly code: Confinement;
  constructor(private readonly parameters: RneDesignParameters) {
    this.code = new Confinement(parameters.confinement);
  }

  hoopDetail(diameter: number) {
    return hoopDetail(diameter, this.parameters);
  }

  /**
   * An element's design worked step by step, as it was verified, by the same rules: for each case it was prepared from,
   * Table 11 and 27.3–27.4 with every value they are worked from; kept, the case that asks the most steel, then the most
   * concrete. Undefined for what is not a column or a solera, or without the bases of its cases.
   */
  procedure(i: DesignInput, s: SectionShape, l: ReinforcementLayout, bases: readonly ConfinementBasis[]): ConfinementProcedure | undefined {
    const kind = i.demands.element.kind;
    if (kind !== "column" && kind !== "solera") return undefined;
    const regime = i.demands.regime === "cracked" ? "cracked" : "uncracked", cracked = regime === "cracked";
    const section = { ...s, id: "procedure" }, p = sectionProperties(s, i.context.cover), as = totalSteel(l);
    const fc = i.materials.concrete.fc, fy = i.materials.steel.fy, h = i.demands.element.length;
    type Step = { caseId: string; position: "edge" | "interior" | undefined; weight: readonly [number, number]; values: ConfinementProcedure["values"] };
    const steps = i.demands.points.flatMap((point): Step[] => {
      const basis = bases.find((item) => item.caseId === point.caseId);
      if (!basis) return [];
      const c = basis.context;
      const wall = { Pg: basis.wallGravity, ...(cracked ? { Vm: c.vmCurrent } : { Vu: basis.ultimateShear }), Mu: basis.ultimateMoment, L: c.wallLength, Lm: c.largestPanel,
        fc, fy, t: i.demands.element.wallThickness, d: p.depth };
      if (kind === "solera")
        return [{ caseId: point.caseId, position: undefined, weight: [point.tension, 0] as const, values: { ...wall, Ts: point.tension,
          AsReq: this.code.tensionSteel(point.tension, fy), Ac: p.area, AsMin: this.code.minimumSteel(fc, p.area, fy), As: as } }];
      const pc = c.gravity.direct + (c.gravity.leftPanel + c.gravity.rightPanel) / 2, pt = c.gravity.transverseTributary;
      const forces = this.code.columnForces({ vm: c.vmCurrent, ultimateMoment: basis.ultimateMoment, height: h, wallLength: c.wallLength, largestPanel: c.largestPanel,
        columnCount: c.columnCount, gravity: pc + pt, position: c.position, cracked });
      const column = this.column(i, section, point), steel = this.code.columnSteelCapacityChecks(column), required = this.code.columnRequirements(column);
      const ties = cracked ? this.code.tieSpacings({ fc, fyt: i.materials.steel.fyt, area: p.area, coreArea: p.coreArea, coreWidth: p.coreWidth, depth: p.depth, legArea: l.stirrup.area }) : undefined;
      const spacing = Math.min(...l.stirrup.zones.map((zone) => zone.spacing));
      return [{ caseId: point.caseId, position: c.position, weight: [required.requiredSteel, required.minimumConcreteArea] as const, values: {
        ...wall, Nc: c.columnCount, h, ...(cracked ? { M: forces.moment } : {}), F: forces.force, Pc: pc, Pt: pt,
        T: point.tension, C: point.compression, ...(cracked ? { Vc: Math.abs(point.shear), mu: column.friction } : {}),
        AsReq: steel.combinedRequired, As: as, delta: i.context.transverseWall ? 1 : 0.8,
        AnReq: this.code.requiredCore(fc, fy, point.compression, as, i.context.transverseWall),
        ...(cracked ? { Acf: this.code.frictionArea(Math.abs(point.shear), fc) } : {}), AcMin: this.code.leastColumnArea(i.demands.element.wallThickness),
        Ac: p.area, An: p.coreArea, AsMin: steel.minimumRequired,
        ...(ties ? { fyt: i.materials.steel.fyt, tn: p.coreWidth, Av: ties.av, s1: ties.s1, s2: ties.s2, s3: ties.s3, s4: ties.s4, zone: ties.endLength } : {}),
        ...(Number.isFinite(spacing) ? { s: spacing } : {}),
      } }];
    });
    const governing = [...steps].sort((a, b) => b.weight[0] - a.weight[0] || b.weight[1] - a.weight[1])[0];
    if (!governing) return undefined;
    return { kind, regime, ...(governing.position ? { position: governing.position } : {}), caseId: governing.caseId, values: governing.values };
  }
  prepareWall(e: DesignElement, r: WallResponse, c: WallDemandContext) {
    const factor =
      c.analysisLevel === "moderate"
        ? this.code.amplification(c.vmFirst, r.firstElasticShear)
        : 1;
    const vu = r.shear * factor,
      mu = r.moment * factor,
      // The building's shear check decides it once for every step; the rule here is only for walls it did not see.
      cracked = c.cracked ?? (c.story === 1 || vu >= c.vmCurrent);
    const pc =
      c.gravity.direct +
      (c.gravity.leftPanel + c.gravity.rightPanel) / 2 +
      c.gravity.transverseTributary;
    const actions =
      !cracked && c.position === "interior" && e.kind === "column"
        ? { shear: 0, tension: 0, compression: pc }
        : e.kind === "solera"
          ? {
              shear: 0,
              tension: this.code.soleraTension(
                cracked ? c.vmCurrent : vu,
                c.largestPanel,
                c.wallLength,
              ),
              compression: 0,
            }
          : this.code.columnActions({
              vm: c.vmCurrent,
              ultimateMoment: mu,
              height: e.length,
              wallLength: c.wallLength,
              largestPanel: c.largestPanel,
              columnCount: c.columnCount,
              gravity: pc,
              position: c.position,
              cracked,
            });
    return {
      point: {
        caseId: r.caseId,
        station: 0,
        ...actions,
        moment: 0,
        axial: 0,
        torsion: 0,
      },
      regime: cracked ? ("cracked" as const) : ("uncracked" as const),
    };
  }
  private column(
    i: DesignInput,
    s: SectionCandidate,
    p: DesignInput["demands"]["points"][number],
  ) {
    return {
      shear: Math.abs(p.shear),
      tension: p.tension,
      compression: p.compression,
      fc: i.materials.concrete.fc,
      fy: i.materials.steel.fy,
      friction: i.context.friction === "roughened" ? 1 : 0.8,
      ...this.areas(i, s),
      wallThickness: i.demands.element.wallThickness,
      transverseWall: i.context.transverseWall,
      cracked: i.demands.regime === "cracked",
    };
  }
  /** Ac and An of the section as the rules take them: of an L or a T, the whole of it and all its hoops confine. */
  private areas(i: DesignInput, s: SectionCandidate) {
    const p = sectionProperties(s, i.context.cover);
    return { area: p.area, coreArea: p.coreArea };
  }
  requirements(i: DesignInput, s: SectionCandidate) {
    const cases = i.demands.points.map((p) => ({
      caseId: p.caseId,
      totalSteel:
        i.demands.element.kind === "column"
          ? this.code.columnRequirements(this.column(i, s, p)).requiredSteel
          : this.code.requiredSoleraSteel(
              p.tension,
              i.materials.concrete.fc,
              this.areas(i, s).area,
              i.materials.steel.fy,
            ),
      topSteel: 0,
      bottomSteel: 0,
    }));
    return {
      elementId: i.demands.element.id,
      section: s,
      effectiveDepth: 0,
      transverse: this.transverse(i, s),
      requiredTotalSteel: Math.max(...cases.map((c) => c.totalSteel)),
      requiredTopSteel: 0,
      requiredBottomSteel: 0,
      minimumConcreteArea:
        i.demands.element.kind === "column"
          ? Math.max(
              ...i.demands.points.map(
                (p) =>
                  this.code.columnRequirements(this.column(i, s, p))
                    .minimumConcreteArea,
              ),
            )
          : 0,
      checks: this.scopeChecks(i, s),
      cases,
      references: [e70("27.3–27.4")],
      scope: [
        "Wall-braced confinement, explicit wall-derived actions",
        "Straight development, one perimeter layer, closed two-leg hoops",
      ],
    };
  }
  private transverse(i: DesignInput, s: SectionCandidate) {
    const cracked =
        i.demands.element.kind === "column" && i.demands.regime === "cracked",
      p = sectionProperties(s, i.context.cover),
      an = p.coreArea,
      tn = p.coreWidth,
      fc = i.materials.concrete.fc,
      fy = i.materials.steel.fyt;
    return {
      minimumDiameter:
        i.demands.regime === "uncracked"
          ? this.parameters.length[6.35]!
          : this.parameters.length[6]!,
      endLength: cracked
        ? Math.max(this.parameters.length[450]!, 1.5 * s.depth)
        : this.parameters.length[450]!,
      maximumEndSpacing: cracked
        ? Math.min(
            Math.max(s.depth / 4, this.parameters.length[50]!),
            this.parameters.length[100]!,
          )
        : this.parameters.length[100]!,
      maximumMiddleSpacing: this.parameters.length[250]!,
      minimumAvPerSpacing: cracked
        ? Math.max(
            (0.3 * tn * fc * (p.area / an - 1)) / fy,
            (0.12 * tn * fc) / fy,
          )
        : 0,
      firstOffset: this.parameters.length[50]!,
      reference: e70("27.3.a.3–27.4.e"),
    };
  }
  private scopeChecks(
    i: DesignInput,
    s: SectionCandidate,
  ): VerificationCheck[] {
    const out = scope(i, this.parameters);
    out.push(
      maximum(
        "scope.stories",
        "E.070 confinement procedure storeys",
        i.context.totalStories,
        5,
        e70("27"),
      ),
      maximum(
        "scope.height",
        "E.070 confinement procedure height",
        i.context.buildingHeight,
        this.parameters.length[15000]!,
        e70("27"),
      ),
      minimum(
        "concrete.minimum",
        "Concrete compressive strength",
        i.materials.concrete.fc,
        this.parameters.stress[17.15]!,
        e70("7.1"),
      ),
      minimum(
        "section.width",
        "Width at least masonry thickness",
        s.width,
        i.demands.element.wallThickness,
        e70("20.5"),
      ),
    );
    out.push(
      minimum(
        "section.depth",
        "Minimum confinement depth",
        s.depth,
        i.demands.element.kind === "column"
          ? this.parameters.length[150]!
          : i.demands.element.slabThickness,
        e70("20.5"),
      ),
    );
    if (!i.context.wallBraced)
      out.push(
        unsupported(
          "scope.bracing",
          "Unbraced RC column interaction/slenderness not covered by the E.070 confinement procedure",
          e70("27.3.a.1"),
        ),
      );
    if (i.demands.regime === "ordinary-lintel")
      out.push(
        unsupported(
          "scope.regime",
          "Confinement requires cracked/uncracked wall regime",
          e70("27.3–27.4"),
        ),
      );
    for (const p of i.demands.points)
      if (
        Math.abs(p.moment) > 1e-9 ||
        Math.abs(p.axial) > 1e-9 ||
        Math.abs(p.torsion) > 1e-9 ||
        (i.demands.element.kind === "solera" &&
          (p.compression > 0 || Math.abs(p.shear) > 1e-9))
      )
        out.push(
          unsupported(
            "scope.actions." + p.caseId,
            "Additional member actions require a separate RC interaction/shear design",
            e70("27.3–27.4"),
          ),
        );
    return out;
  }
  verifyResistance(
    i: DesignInput,
    s: SectionCandidate,
    l: ReinforcementLayout,
  ) {
    const out = this.scopeChecks(i, s),
      as = totalSteel(l),
      fc = i.materials.concrete.fc,
      fy = i.materials.steel.fy,
      ac = this.areas(i, s).area;
    for (const p of i.demands.points) {
      if (i.demands.element.kind === "column") {
        const parameters = this.column(i, s, p),
          r = this.code.columnRequirements(parameters),
          steel = this.code.columnSteelCapacityChecks(parameters, as);
        out.push(
          minimum(
            "column.area." + p.caseId,
            "Actual concrete area",
            ac,
            r.minimumConcreteArea,
            e70("27.3.a.1"),
            p.caseId,
          ),
          minimum(
            "column.steel." + p.caseId,
            "Combined friction and tension reinforcement",
            as,
            steel.combinedRequired,
            e70("27.3.a.2"),
            p.caseId,
          ),
          minimum(
            "column.minimum." + p.caseId,
            "Minimum longitudinal reinforcement",
            as,
            steel.minimumRequired,
            e70("27.3.a.2"),
            p.caseId,
          ),
          maximum(
            "column.compression." + p.caseId,
            "Confined core compression",
            p.compression,
            this.code.columnCompressionCapacity(
              fc,
              fy,
              r.coreArea,
              as,
              i.context.transverseWall,
            ),
            e70("27.3.a.1"),
            p.caseId,
          ),
        );
        if (i.demands.regime === "cracked")
          out.push(
            maximum(
              "column.shear." + p.caseId,
              "Concrete section shear friction",
              Math.abs(p.shear),
              this.code.columnShearCapacity(fc, ac),
              e70("27.3.a.1"),
              p.caseId,
            ),
          );
      } else
        out.push(
          minimum(
            "solera.steel." + p.caseId,
            "Tie beam tension and minimum longitudinal area",
            as,
            this.code.requiredSoleraSteel(p.tension, fc, ac, fy),
            e70("27.3.b–27.4.d"),
            p.caseId,
          ),
        );
    }
    return out;
  }
  stirrupLimits(i: DesignInput, s: SectionCandidate, l: ReinforcementLayout) {
    const isColumn = i.demands.element.kind === "column";
    const p = sectionProperties(s, i.context.cover);
    const r = this.code.confinedTieLimits({
      fc: i.materials.concrete.fc,
      fyt: i.materials.steel.fyt,
      area: p.area,
      coreArea: p.coreArea,
      coreWidth: p.coreWidth,
      depth: p.depth,
      legArea: l.stirrup.area,
    });
    return {
      endLength:
        isColumn && i.demands.regime === "cracked"
          ? r.endLength
          : this.parameters.length[450]!,
      endSpacing:
        isColumn && i.demands.regime === "cracked"
          ? r.maximumSpacing
          : this.parameters.length[100]!,
      middleSpacing: this.parameters.length[250]!,
      firstOffset: this.parameters.length[50]!,
      requiresJointTies: isColumn,
      requiresFootingTies: isColumn && i.context.story === 1,
    };
  }
  verifyDetailing(i: DesignInput, s: SectionCandidate, l: ReinforcementLayout) {
    return [
      ...commonDetails(i, s, l, true, this.parameters),
      minimum(
        "ties.diameter",
        "Minimum closed hoop diameter",
        l.stirrup.diameter,
        i.demands.regime === "uncracked"
          ? this.parameters.length[6.35]!
          : this.parameters.length[6]!,
        e70("27.3.a.3–27.3.b"),
      ),
      ...stationChecks(
        i,
        l,
        this.stirrupLimits(i, s, l),
        e70("27.3.a.3–27.3.b"),
        this.parameters,
      ),
    ];
  }
}

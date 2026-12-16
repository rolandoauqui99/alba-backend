import type {
  CageSpecification,
  DesignConfiguration,
  DesignRequirements,
  SectionCandidate,
  ReinforcementLayout,
  PlacedBar,
  ReinforcementBar,
} from "../../contracts/models.js";
import type { DesignRules } from "../../contracts/ports.js";
import { SteelCatalog } from "../catalog/SteelCatalog.js";
import {
  joinedBars,
  faceBars,
  hoopCenterline,
  positions,
  minimumClearSpacing,
  physicalDiameter,
} from "../constructability/geometry.js";
import { sectionArea, sectionParts } from "../../sections/sectionGeometry.js";

type FaceCounts = readonly { readonly widthBars: number; readonly depthBars: number }[];
/** A cage as the engineer sets it, from the counts on the faces of each rectangle. */
const specification = (bar: string, tie: string, [own, ...joined]: FaceCounts, endSpacing: number, middleSpacing: number): CageSpecification => ({
  bar, tie, widthBars: own!.widthBars, depthBars: own!.depthBars, endSpacing, middleSpacing, ...(joined.length ? { joined } : {}),
});
/** Every way of setting the counts given on the faces of each rectangle of a section. */
function* faceCounts(counts: readonly number[], rectangles: number): Generator<FaceCounts> {
  if (!rectangles) return yield [];
  for (const rest of faceCounts(counts, rectangles - 1))
    for (const widthBars of counts)
      for (const depthBars of counts) yield [{ widthBars, depthBars }, ...rest];
}
/** Proposes real single-layer cages. Unsupported multilayer/crosstie arrangements are never fabricated. */
export class ReinforcementProposer {
  constructor(
    private readonly rules: Pick<DesignRules, "hoopDetail" | "stirrupLimits">,
  ) {}
  *propose(
    c: DesignConfiguration,
    s: SectionCandidate,
    r: DesignRequirements,
  ): Generator<ReinforcementLayout | null> {
    const catalog = new SteelCatalog(c.catalog),
      long = catalog.available("longitudinal"),
      ties = catalog.available("transverse");
    const counts = [...new Set(c.constraints.faceCounts)].sort((a, b) => a - b);
    if (counts.some((n) => !Number.isInteger(n) || n < 2 || n > 100))
      throw new RangeError("faceCounts must contain integers 2–100");
    const rectangles = sectionParts(s).length;
    if (rectangles > 1 && c.demands.element.kind === "lintel")
      throw new RangeError("Lintels are rectangular");
    for (const tie of ties) {
      const detail = this.rules.hoopDetail(tie.diameter);
      const cages = (function* () {
        for (const bar of long)
          for (const faces of faceCounts(counts, rectangles)) {
            if (c.demands.element.kind === "lintel") {
              for (const bottom of long)
                yield { faces: undefined, bar, bars: faceBars(
                  s,
                  c.context.cover,
                  physicalDiameter(tie),
                  bar,
                  bottom,
                  faces[0]!.widthBars,
                  faces[0]!.depthBars,
                  c.context.anchorage.startAvailable,
                  c.context.anchorage.endAvailable,
                  detail.bendInsideDiameter,
                ) };
            } else
              yield { faces, bar, bars: joinedBars(
                s,
                c.context.cover,
                physicalDiameter(tie),
                bar,
                faces,
                c.context.anchorage.startAvailable,
                c.context.anchorage.endAvailable,
                detail.bendInsideDiameter,
              ) };
          }
      })();
      for (const { bars, faces, bar } of cages) {
        if (
          bars.length < 4 ||
          bars.length > c.constraints.maxBars ||
          minimumClearSpacing(bars) <= 0
        ) {
          yield null;
          continue;
        }
        const as = bars.reduce((a, b) => a + b.area, 0);
        if (
          (c.demands.element.kind !== "lintel" &&
            as < (r.requiredTotalSteel ?? 0)) ||
          as > sectionArea(s) * c.constraints.maxSteelRatio
        ) {
          yield null;
          continue;
        }
        const base = this.layout(c, s, bars, tie);
        const limits = this.rules.stirrupLimits(c, s, base);
        const opts = [...new Set(c.constraints.spacingOptions)].sort(
          (a, b) => b - a,
        );
        if (opts.some((n) => !Number.isFinite(n) || n <= 0))
          throw new RangeError("Invalid tie spacing options");
        const end = opts.find((n) => n <= limits.endSpacing),
          middle = opts.find((n) => n <= limits.middleSpacing);
        if (end === undefined || middle === undefined) {
          yield null;
          continue;
        }
        yield this.hoops(c, s, bars, tie, base, limits, end, middle, faces && specification(bar.id, tie.id, faces, end, middle));
      }
    }
  }
  cage(
    c: DesignConfiguration,
    s: SectionCandidate,
    spec: CageSpecification,
  ): ReinforcementLayout | null {
    const catalog = new SteelCatalog(c.catalog),
      bar = catalog.available("longitudinal").find((item) => item.id === spec.bar),
      tie = catalog.available("transverse").find((item) => item.id === spec.tie);
    if (!bar) throw new RangeError(`Bar ${spec.bar} is not an available longitudinal bar`);
    if (!tie) throw new RangeError(`Bar ${spec.tie} is not an available transverse bar`);
    const faces: FaceCounts = [{ widthBars: spec.widthBars, depthBars: spec.depthBars }, ...(spec.joined ?? [])];
    if (faces.length !== sectionParts(s).length)
      throw new RangeError("One count of bars for each rectangle of the section");
    for (const n of faces.flatMap((face) => [face.widthBars, face.depthBars]))
      if (!Number.isInteger(n) || n < 2 || n > 100)
        throw new RangeError("Bars per face must be an integer 2–100");
    if (![spec.endSpacing, spec.middleSpacing].every((n) => Number.isFinite(n) && n > 0))
      throw new RangeError("Tie spacings must be positive");
    if (c.demands.element.kind === "lintel")
      throw new RangeError("Lintel cages are laid out by face, not around the perimeter");
    const detail = this.rules.hoopDetail(tie.diameter);
    const bars = joinedBars(
      s,
      c.context.cover,
      physicalDiameter(tie),
      bar,
      faces,
      c.context.anchorage.startAvailable,
      c.context.anchorage.endAvailable,
      detail.bendInsideDiameter,
    );
    if (!bars.length || minimumClearSpacing(bars) <= 0) return null;
    const base = this.layout(c, s, bars, tie);
    return this.hoops(c, s, bars, tie, base, this.rules.stirrupLimits(c, s, base), spec.endSpacing, spec.middleSpacing, specification(bar.id, tie.id, faces, spec.endSpacing, spec.middleSpacing));
  }
  /** Hoops along the element: closer at both ends, the joints and the footing where the rules ask for them. */
  private hoops(
    c: DesignConfiguration,
    s: SectionCandidate,
    bars: readonly PlacedBar[],
    tie: ReinforcementBar,
    base: ReinforcementLayout,
    limits: ReturnType<DesignRules["stirrupLimits"]>,
    end: number,
    middle: number,
    cage?: CageSpecification,
  ): ReinforcementLayout {
    const detail = this.rules.hoopDetail(tie.diameter);
    const L = c.demands.element.length,
      e = Math.min(L / 2, limits.endLength),
      offset = Math.min(limits.firstOffset, L / 2);
    const zones =
      e >= L / 2
        ? [
            {
              id: "ends",
              from: 0,
              to: L,
              spacing: Math.min(end, middle),
            },
          ]
        : [
            { id: "start", from: 0, to: e, spacing: end },
            { id: "middle", from: e, to: L - e, spacing: middle },
            { id: "end", from: L - e, to: L, spacing: end },
          ].filter((z) => z.to > z.from);
    const stations = [
      ...new Set(
        zones.flatMap((z) =>
          positions(
            Math.max(offset, z.from),
            Math.min(L - offset, z.to),
            z.spacing,
          ),
        ),
      ),
    ].sort((a, b) => a - b);
    const a = c.context.anchorage;
    const joint = (length: number) =>
      limits.requiresJointTies && length > 0
        ? [length / 3, (2 * length) / 3]
        : [];
    return {
      ...base,
      ...(cage ? { specification: cage } : {}),
      id: `${s.id}|${bars.map((b) => b.catalogId + ":" + b.x + ":" + b.y).join(",")}|${tie.id}|${end}|${middle}`,
      stirrup: {
        ...base.stirrup,
        zones,
        positions: stations,
        startJointPositions: joint(a.startJointLength),
        endJointPositions: joint(a.endJointLength),
        footingPositions:
          limits.requiresFootingTies && a.footingEmbedment > 0
            ? positions(0, a.footingEmbedment, detail.footingSpacing)
            : [],
      },
    };
  }
  private layout(
    c: DesignConfiguration,
    s: SectionCandidate,
    bars: PlacedBar[],
    tie: ReinforcementBar,
  ): ReinforcementLayout {
    const detail = this.rules.hoopDetail(tie.diameter);
    const [own, ...joined] = sectionParts(s).map((p) => hoopCenterline(p, c.context.cover, physicalDiameter(tie)));
    return {
      id: "candidate",
      bars,
      stirrup: {
        catalogId: tie.id,
        diameter: tie.diameter,
        ...(tie.effectiveDiameter === undefined
          ? {}
          : { effectiveDiameter: tie.effectiveDiameter }),
        area: tie.area,
        legs: 2,
        hookDegrees: detail.hookDegrees,
        hookTail: detail.hookTail,
        bendInsideDiameter: detail.bendInsideDiameter,
        centerline: own!,
        ...(joined.length ? { joined } : {}),
        positions: [],
        zones: [],
        startJointPositions: [],
        endJointPositions: [],
        footingPositions: [],
      },
    };
  }
}

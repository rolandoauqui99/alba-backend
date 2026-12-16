import type { RneDesignParameters } from "./RneDesignParameters.js";
import {
  faceDistance,
  hoopLegs,
  physicalDiameter,
  check,
  maximum,
  minimum,
  type Citation,
  type VerificationCheck,
  type DesignInput,
  type SectionCandidate,
  type ReinforcementLayout,
} from "@rolandoauqui99/masonry-design";
import { RectangularBeam } from "@app-alba/peru-rne/numeric/RectangularBeam";
export const e70 = (clause: string): Citation => ({
  code: "E.070",
  edition: "2006",
  clause,
});
export const e60 = (clause: string): Citation => ({
  code: "E.060",
  edition: "2009",
  clause,
});
export const state = (
  id: string,
  text: string,
  ok: boolean,
  reference: Citation,
  caseId: string | null = null,
) => check(id, text, null, null, ok ? "PASS" : "FAIL", reference, "", caseId);
export const unsupported = (id: string, text: string, reference: Citation) =>
  check(id, text, null, null, "UNSUPPORTED", reference, text);
export const missing = (id: string, text: string, reference: Citation) =>
  check(id, text, null, null, "NOT_EVALUATED", reference, text);
/**
 * The closed hoop of E.060: 135° hooks with a tail of 6 db, not less than 75 mm (7.1, 21.5), bent round an
 * inside diameter of 4 db up to 5/8" and 6 db above it (7.2). One rule for every element that uses hoops.
 */
export function hoopDetail(diameter: number, parameters: RneDesignParameters) {
  return {
    hookDegrees: 135 as const,
    hookTail: Math.max(6 * diameter, parameters.length[75]!),
    bendInsideDiameter: (diameter <= parameters.length[15.875]! * (1 + 1e-9) ? 4 : 6) * diameter,
    footingSpacing: parameters.length[100]!,
  };
}
export function totalSteel(l: ReinforcementLayout) {
  return l.bars.reduce((a, b) => a + b.area, 0);
}
export function scope(
  i: DesignInput,
  parameters: RneDesignParameters,
): VerificationCheck[] {
  const out: VerificationCheck[] = [];
  if (!i.materials.concrete.normalWeight)
    out.push(
      unsupported(
        "scope.weight",
        "Only normal-weight concrete is supported",
        e60("8.5"),
      ),
    );
  if (i.materials.steel.fyt > parameters.stress[420]!)
    out.push(
      unsupported(
        "scope.fyt",
        "Transverse design strength exceeds supported 420 MPa scope",
        e60("11.5.2"),
      ),
    );
  return out;
}
/** Actual station gaps are evaluated, not the spacing declared in metadata. */
export function stationChecks(
  i: DesignInput,
  l: ReinforcementLayout,
  limits: {
    endLength: number;
    endSpacing: number;
    middleSpacing: number;
    firstOffset: number;
    requiresJointTies: boolean;
    requiresFootingTies: boolean;
  },
  reference: Citation,
  parameters: RneDesignParameters,
): VerificationCheck[] {
  const L = i.demands.element.length,
    p = l.stirrup.positions,
    checks: VerificationCheck[] = [];
  if (p.length < 2)
    return [
      state(
        "ties.missing",
        "At least two actual hoop stations required",
        false,
        reference,
      ),
    ];
  checks.push(
    maximum(
      "ties.first",
      "First and last hoop offsets",
      Math.max(p[0]!, L - p[p.length - 1]!),
      limits.firstOffset,
      reference,
    ),
  );
  for (const zone of [
    {
      id: "start",
      from: 0,
      to: Math.min(L, limits.endLength),
      max: limits.endSpacing,
    },
    {
      id: "middle",
      from: Math.min(L, limits.endLength),
      to: Math.max(0, L - limits.endLength),
      max: limits.middleSpacing,
    },
    {
      id: "end",
      from: Math.max(0, L - limits.endLength),
      to: L,
      max: limits.endSpacing,
    },
  ]) {
    let gap = 0;
    for (let n = 1; n < p.length; n++)
      if (p[n]! > zone.from && p[n - 1]! < zone.to)
        gap = Math.max(gap, p[n]! - p[n - 1]!);
    checks.push(
      maximum(
        "ties." + zone.id,
        "Actual hoop gap in " + zone.id,
        gap,
        zone.max,
        reference,
      ),
    );
  }
  if (limits.requiresJointTies) {
    for (const [name, positions, length] of [
      [
        "start",
        l.stirrup.startJointPositions,
        i.context.anchorage.startJointLength,
      ],
      ["end", l.stirrup.endJointPositions, i.context.anchorage.endJointLength],
    ] as const)
      checks.push(
        state(
          "ties.joint." + name,
          "Two additional hoops inside " + name + " joint",
          length > 0 &&
            positions.length >= 2 &&
            positions.every(
              (x, n) =>
                x > 0 && x < length && (n === 0 || x > positions[n - 1]!),
            ),
          reference,
        ),
      );
  }
  if (limits.requiresFootingTies) {
    const f = l.stirrup.footingPositions,
      length = i.context.anchorage.footingEmbedment;
    checks.push(
      state(
        "ties.footing",
        "Hoops at maximum 100 mm inside footing embedment",
        length > 0 &&
          f.length >= 2 &&
          f[0]! <= parameters.length[50]! &&
          length - f[f.length - 1]! <= parameters.length[50]! &&
          f.every(
            (x, n) =>
              x >= 0 &&
              x <= length &&
              (n === 0 ||
                (x > f[n - 1]! &&
                  x - f[n - 1]! <= parameters.length[100]! + 1e-8)),
          ),
        reference,
      ),
    );
  }
  return checks;
}
/** E.060 straight development is calculated for each supplied bar, Ktr=0; no unspecified hook credit. */
/** How a bar is anchored at one end: straight where the room there holds ld, else with a standard 90° hook. */
export interface BarEndAnchorage { readonly available: number; readonly kind: "straight" | "hook" }
/** A bar's development lengths, straight and hooked, and how each of its ends is anchored. */
export interface BarAnchorage { readonly ld: number; readonly ldh: number; readonly start: BarEndAnchorage; readonly end: BarEndAnchorage }

/**
 * A bar's anchorage by E.060 12.2 and 12.5: ld straight, from its cover and its neighbours (cb), and ldh with a standard
 * hook; at each end, the room the element gives it there (into the footing, the solera or the column it ends in) and
 * whether that room holds it straight or asks for the hook. Whether the hook fits is the check's to say.
 */
export function barAnchorage(i: DesignInput, b: ReinforcementLayout["bars"][number], cb: number, parameters: RneDesignParameters): BarAnchorage {
  const beam = new RectangularBeam(parameters.beam), c = i.context.anchorage;
  const ld = beam.straightDevelopment({ fy: i.materials.steel.fy, fc: i.materials.concrete.fc, diameter: b.diameter, cb, topCast: c.topCast && b.face === "top", epoxyCoated: c.epoxyCoated });
  const ldh = beam.hookedDevelopment({ fy: i.materials.steel.fy, fc: i.materials.concrete.fc, diameter: b.diameter, epoxyCoated: c.epoxyCoated });
  const end = (extension: number, available: number): BarEndAnchorage => {
    const room = Math.min(extension, available);
    return { available: room, kind: room + 1e-9 >= ld ? "straight" : "hook" };
  };
  return { ld, ldh, start: end(b.startExtension, c.startAvailable), end: end(b.endExtension, c.endAvailable) };
}

/** Half the clear distance to the nearest bar or face, the cb of E.060 12.2.3, of each bar of a layout. */
function coverDistances(s: SectionCandidate, l: ReinforcementLayout): number[] {
  return l.bars.map((b, n) => l.bars.reduce((cb, other, k) => k === n ? cb : Math.min(cb, Math.hypot(b.x - other.x, b.y - other.y) / 2), faceDistance(s, b.x, b.y)));
}

/** How every bar of a layout is anchored: what its detail draws and its model builds. */
export function layoutAnchorage(i: DesignInput, s: SectionCandidate, l: ReinforcementLayout, parameters: RneDesignParameters): BarAnchorage[] {
  const cbs = coverDistances(s, l);
  return l.bars.map((b, n) => barAnchorage(i, b, cbs[n]!, parameters));
}

/** E.070 11.5: the lap of the vertical or horizontal bars, 45 times the largest of them. */
export const lapLength = (l: ReinforcementLayout): number => 45 * Math.max(...l.bars.map((b) => b.diameter));

export function commonDetails(
  i: DesignInput,
  s: SectionCandidate,
  l: ReinforcementLayout,
  isConfinement: boolean,
  parameters: RneDesignParameters,
): VerificationCheck[] {
  const c = i.context,
    beam = new RectangularBeam(parameters.beam),
    tie = l.stirrup,
    out = scope(i, parameters),
    reference = isConfinement ? e70("11.10") : e60("7.7.1");
  // E.070 11.10: the confinement elements of plastered walls 20 mm to the ties, of fair-faced ones 30 mm. The other
  // elements (E.060 7.7.1) in a fair-faced wall are as exposed to the weather as they.
  const weathered = c.exposure === "weather" || c.exposure === "fair-faced";
  const requiredCover =
    c.exposure === "cast-against-soil"
      ? parameters.length[70]!
      : isConfinement
        ? c.exposure === "fair-faced"
          ? parameters.length[30]!
          : c.exposure === "weather"
            ? parameters.length[25]!
            : parameters.length[20]!
        : weathered &&
            l.bars.some((b) => b.diameter > parameters.length[15.875]!)
          ? parameters.length[50]!
          : parameters.length[40]!;
  out.push(
    minimum(
      "cover.minimum",
      "Specified clear concrete cover",
      c.cover,
      requiredCover,
      reference,
    ),
  );
  out.push(
    maximum(
      "aggregate.form",
      "Nominal aggregate / minimum form dimension",
      c.aggregateSize,
      Math.min(s.width, s.depth) / 5,
      e60("3.3.2"),
    ),
  );
  let minClear = Infinity,
    spacingValid = true;
  for (let n = 0; n < l.bars.length; n++) {
    const b = l.bars[n]!;
    let cb = faceDistance(s, b.x, b.y);
    for (let k = n + 1; k < l.bars.length; k++) {
      const a = l.bars[k]!,
        distance = Math.hypot(a.x - b.x, a.y - b.y),
        clear = distance - (physicalDiameter(a) + physicalDiameter(b)) / 2;
      minClear = Math.min(minClear, clear);
      const req = Math.max(
        (i.demands.element.kind === "column" ? 1.5 : 1) *
          Math.max(a.diameter, b.diameter),
        i.demands.element.kind === "column"
          ? parameters.length[40]!
          : parameters.length[25]!,
        (4 * c.aggregateSize) / 3,
      );
      if (clear + 1e-8 < req) spacingValid = false;
    }
    for (let k = 0; k < l.bars.length; k++)
      if (k !== n)
        cb = Math.min(
          cb,
          Math.hypot(b.x - l.bars[k]!.x, b.y - l.bars[k]!.y) / 2,
        );
    const own = barAnchorage(i, b, cb, parameters);
    // A confinement element's bars, short of ld straight, need only run straight into what they end in and close there
    // in a 90° hook: a column's into the solera or the footing (E.070 11.9), a solera's into its end column (E.070
    // 20.5); as far in as the bend of that hook takes, its inside radius of 3 db (E.060 7.2.1) and the bar, 4 db.
    // A lintel, a beam of concrete, develops its hook as E.060 12.5 asks.
    const into = i.demands.element.kind === "column" ? "the solera or footing" : "its end column";
    for (const side of ["start", "end"] as const) {
      const end = own[side], id = "anchorage." + n + "." + side;
      out.push(
        end.kind === "straight"
          ? minimum(id, "Bar " + (n + 1) + " straight development at " + side, end.available, own.ld, e60("12.2.1–12.2.4"))
          : isConfinement
            ? minimum(id, "Bar " + (n + 1) + " straight into " + into + ", ending in a 90° hook, at " + side, end.available, 4 * b.diameter, e70(i.demands.element.kind === "column" ? "11.9" : "20.5"))
            : minimum(id, "Bar " + (n + 1) + " development with a standard 90° hook at " + side, end.available, own.ldh, e60("12.5")),
      );
    }
  }
  // E.070 11.5: a vertical bar lapped in this storey, 45 of its diameters, outside the confined zones at the ends.
  if (c.anchorage.lapSplices && l.bars.length) {
    const lap = lapLength(l),
      zones = l.stirrup.zones,
      free = zones.length >= 3 ? zones.at(-1)!.from - zones[0]!.to : i.demands.element.length;
    out.push(minimum("splice.lap", "Lap splice of 45 db between the confined ends", free, lap, e70("11.5")));
  }
  // Closed hoops only, no crossties: along each leg, a bar no hoop holds both ways sits between two that are held,
  // within 150 mm clear of one of them.
  const { legs, held } = hoopLegs(l);
  const restraint = legs.every((leg) =>
    leg.every((k, n) => {
      if (held[k]) return true;
      const before = leg[n - 1], after = leg[n + 1];
      if (before === undefined || after === undefined || !held[before] || !held[after]) return false;
      const b = l.bars[k]!, gap = (m: number) => Math.hypot(l.bars[m]!.x - b.x, l.bars[m]!.y - b.y);
      return Math.min(gap(before), gap(after)) - b.diameter <= parameters.length[150]!;
    }),
  );
  out.push(
    state(
      "bars.clear",
      "Clear spacing including aggregate clearance",
      spacingValid,
      e60(i.demands.element.kind === "column" ? "7.6.3" : "7.6.1–7.6.2"),
    ),
  );
  out.push(
    restraint
      ? state(
          "bars.restraint",
          "Single closed hoop lateral restraint",
          true,
          e60("7.10.5.3"),
        )
      : unsupported(
          "bars.restraint",
          "More than three bars per face requires crossties not supported by this cage",
          e60("7.10.5.3"),
        ),
  );
  out.push(
    state(
      "ties.hooks",
      "Closed 135-degree hoop with explicit tail and bend",
      tie.legs === 2 &&
        tie.hookDegrees === 135 &&
        tie.hookTail >= Math.max(6 * tie.diameter, parameters.length[75]!) &&
        tie.bendInsideDiameter >= 4 * tie.diameter,
      e60("7.1–7.2"),
    ),
  );
  out.push(
    minimum(
      "bars.minimumDiameter",
      "Minimum longitudinal diameter",
      Math.min(...l.bars.map((b) => b.diameter)),
      isConfinement ? parameters.length[8]! : 0,
      isConfinement ? e70("27.3.a.2") : e60("10.5"),
    ),
  );
  return out;
}

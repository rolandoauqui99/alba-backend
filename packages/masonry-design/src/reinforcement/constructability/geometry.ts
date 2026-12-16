import type {
  PlacedBar,
  ReinforcementBar,
  ReinforcementLayout,
  RectangularSection,
  SectionPart,
  SectionShape,
} from "../../contracts/models.js";
import { insideOther, sectionParts } from "../../sections/sectionGeometry.js";
/** Outside envelope used for clearances; resistance uses nominal area. */
export function physicalDiameter(bar: {
  diameter: number;
  effectiveDiameter?: number;
}): number {
  return bar.effectiveDiameter ?? bar.diameter;
}
/**
 * How far a bar's centre sits from the face of the section: a corner bar in the bend of its hoop,
 * touching its inside at 45 degrees; any other bar against the straight leg, as it is tied on site.
 */
function insets(cover: number, tie: number, bar: ReinforcementBar, bendInsideDiameter: number) {
  const r = bendInsideDiameter / 2,
    radius = physicalDiameter(bar) / 2;
  return { corner: cover + tie + r - (r - radius) / Math.SQRT2, face: cover + tie + radius };
}
/** Centers of a perimeter cage. Corner bars belong to top/bottom faces exactly once. */
export function perimeterBars(
  s: RectangularSection,
  cover: number,
  tie: number,
  bar: ReinforcementBar,
  nx: number,
  ny: number,
  start: number,
  end: number,
  bendInsideDiameter: number,
): PlacedBar[] {
  return joinedBars({ width: s.width, depth: s.depth }, cover, tie, bar, [{ widthBars: nx, depthBars: ny }], start, end, bendInsideDiameter);
}

/** The centreline of the closed hoop of a rectangle, its cover in from the faces, corner by corner from the bottom left. */
export function hoopCenterline(p: SectionPart, cover: number, tie: number) {
  const x = p.width / 2 - cover - tie / 2,
    y = p.depth / 2 - cover - tie / 2;
  return [
    { x: p.x - x, y: p.y - y },
    { x: p.x + x, y: p.y - y },
    { x: p.x + x, y: p.y + y },
    { x: p.x - x, y: p.y + y },
  ];
}

/**
 * The single-layer cage of a section, one closed hoop to each of its rectangles: a bar in the bend of every corner of
 * every hoop, one where a leg of a hoop crosses a leg of another, so that both hold it, and on the faces of each
 * rectangle as many as its counts ask (its corners counted), set out evenly between the bars already on the face
 * wherever it is an outer face. Empty when the hoops leave no room for a bar or two bars would overlap.
 */
export function joinedBars(
  s: SectionShape,
  cover: number,
  tie: number,
  bar: ReinforcementBar,
  counts: readonly { readonly widthBars: number; readonly depthBars: number }[],
  start: number,
  end: number,
  bendInsideDiameter: number,
): PlacedBar[] {
  const parts = sectionParts(s),
    inset = insets(cover, tie, bar, bendInsideDiameter),
    size = physicalDiameter(bar);
  if (counts.length !== parts.length)
    throw new RangeError("One count of bars for each rectangle of the section");
  const boxes = parts.map((p) => ({
    p,
    x: p.width / 2 - inset.corner,
    y: p.depth / 2 - inset.corner,
    fx: p.width / 2 - inset.face,
    fy: p.depth / 2 - inset.face,
  }));
  if (boxes.some((b) => b.x <= 0 || b.y <= 0)) return [];
  const spots: { x: number; y: number; face: PlacedBar["face"]; part: number }[] = [];
  const near = (x: number, y: number) => spots.some((q) => Math.hypot(q.x - x, q.y - y) < size);
  const add = (x: number, y: number, face: PlacedBar["face"], part: number) => {
    if (near(x, y)) return false;
    spots.push({ x, y, face, part });
    return true;
  };
  boxes.forEach(({ p, x, y }, n) => {
    for (const sx of [-1, 1])
      for (const sy of [-1, 1]) add(p.x + sx * x, p.y + sy * y, sy < 0 ? "bottom" : "top", n);
  });
  boxes.forEach((a, n) =>
    boxes.forEach((b, m) => {
      if (n === m) return;
      for (const sy of [-1, 1])
        for (const sx of [-1, 1]) {
          const y = a.p.y + sy * a.fy,
            x = b.p.x + sx * b.fx;
          if (Math.abs(x - a.p.x) <= a.x && Math.abs(y - b.p.y) <= b.y)
            add(x, y, sy < 0 ? "bottom" : "top", n);
        }
    }),
  );
  for (const [n, { p, x, y, fx, fy }] of boxes.entries()) {
    const { widthBars, depthBars } = counts[n]!;
    const faces = [
      { count: widthBars, horizontal: true, line: p.y - fy, outer: p.y - p.depth / 2, from: p.x - x, to: p.x + x, face: "bottom" },
      { count: widthBars, horizontal: true, line: p.y + fy, outer: p.y + p.depth / 2, from: p.x - x, to: p.x + x, face: "top" },
      { count: depthBars, horizontal: false, line: p.x - fx, outer: p.x - p.width / 2, from: p.y - y, to: p.y + y, face: "left" },
      { count: depthBars, horizontal: false, line: p.x + fx, outer: p.x + p.width / 2, from: p.y - y, to: p.y + y, face: "right" },
    ] as const;
    for (const f of faces) {
      const along = (q: { x: number; y: number }) => (f.horizontal ? q.x : q.y),
        across = (q: { x: number; y: number }) => (f.horizontal ? q.y : q.x);
      const stops = [
        ...new Set(
          spots
            .filter((q) => Math.abs(across(q) - f.line) < size && along(q) >= f.from - size && along(q) <= f.to + size)
            .map(along),
        ),
      ].sort((a, b) => a - b);
      // Only where the face is outside: a stretch inside another rectangle needs no bars of its own.
      const gaps = stops.slice(1).flatMap((to, k) => {
        const from = stops[k]!, mid = (from + to) / 2;
        return insideOther(s, n, f.horizontal ? mid : f.outer, f.horizontal ? f.outer : mid) ? [] : [{ from, to, bars: 0 }];
      });
      for (let k = 0; k < f.count - 2 && gaps.length; k++)
        gaps.reduce((a, b) => ((b.to - b.from) / (b.bars + 1) > (a.to - a.from) / (a.bars + 1) ? b : a)).bars++;
      for (const gap of gaps)
        for (let k = 1; k <= gap.bars; k++) {
          const at = gap.from + ((gap.to - gap.from) * k) / (gap.bars + 1);
          if (!add(f.horizontal ? at : f.line, f.horizontal ? f.line : at, f.face, n)) return [];
        }
    }
  }
  return spots.map((q) => ({
    catalogId: bar.id,
    diameter: bar.diameter,
    ...(bar.effectiveDiameter === undefined ? {} : { effectiveDiameter: bar.effectiveDiameter }),
    area: bar.area,
    x: q.x,
    y: q.y,
    face: q.face,
    ...(q.part ? { part: q.part } : {}),
    startExtension: start,
    endExtension: end,
  }));
}

/**
 * The straight legs of every hoop of a layout, each with the bars it ties in order along it, and which bars hoops hold
 * both ways: in a hoop's bend, or where legs of two hoops cross.
 */
export function hoopLegs(l: ReinforcementLayout): { legs: number[][]; held: boolean[] } {
  const tie = physicalDiameter(l.stirrup),
    hoops = [l.stirrup.centerline, ...(l.stirrup.joined ?? [])];
  const legs = hoops.flatMap((hoop) =>
    hoop.map((a, n) => {
      const b = hoop[(n + 1) % hoop.length]!,
        length = Math.hypot(b.x - a.x, b.y - a.y),
        ux = (b.x - a.x) / length,
        uy = (b.y - a.y) / length;
      const on = l.bars.flatMap((bar, k) => {
        const reach = tie / 2 + physicalDiameter(bar),
          t = (bar.x - a.x) * ux + (bar.y - a.y) * uy,
          off = Math.abs((bar.x - a.x) * uy - (bar.y - a.y) * ux);
        return off <= reach && t >= -reach && t <= length + reach ? [{ k, t }] : [];
      });
      return { ux, uy, bars: on.sort((p, q) => p.t - q.t).map((p) => p.k) };
    }),
  );
  const held = l.bars.map((_, k) => {
    const mine = legs.filter((leg) => leg.bars.includes(k));
    return mine.some((a) => mine.some((b) => Math.abs(a.ux * b.ux + a.uy * b.uy) < 0.5));
  });
  return { legs: legs.map((leg) => leg.bars), held };
}
/** A singly layered rectangular beam cage, independently configurable on each bending face. */
export function faceBars(
  s: RectangularSection,
  cover: number,
  tie: number,
  top: ReinforcementBar,
  bottom: ReinforcementBar,
  nt: number,
  nb: number,
  start: number,
  end: number,
  bendInsideDiameter: number,
): PlacedBar[] {
  const out: PlacedBar[] = [];
  for (const [bar, n, face, sign] of [
    [top, nt, "top", 1],
    [bottom, nb, "bottom", -1],
  ] as const) {
    const inset = insets(cover, tie, bar, bendInsideDiameter);
    const x = s.width / 2 - inset.corner,
      y = sign * (s.depth / 2 - inset.corner),
      faceY = sign * (s.depth / 2 - inset.face);
    if (x <= 0 || Math.abs(y) >= s.depth / 2) return [];
    for (let i = 0; i < n; i++)
      out.push({
        catalogId: bar.id,
        diameter: bar.diameter,
        ...(bar.effectiveDiameter === undefined
          ? {}
          : { effectiveDiameter: bar.effectiveDiameter }),
        area: bar.area,
        x: -x + (2 * x * i) / (n - 1),
        y: i === 0 || i === n - 1 ? y : faceY,
        face,
        startExtension: start,
        endExtension: end,
      });
  }
  return out;
}
export function minimumClearSpacing(bars: readonly PlacedBar[]): number {
  let min = Infinity;
  for (let i = 0; i < bars.length; i++)
    for (let j = i + 1; j < bars.length; j++) {
      const a = bars[i]!,
        b = bars[j]!;
      min = Math.min(
        min,
        Math.hypot(a.x - b.x, a.y - b.y) -
          (physicalDiameter(a) + physicalDiameter(b)) / 2,
      );
    }
  return min;
}
export function effectiveDepth(
  section: RectangularSection,
  bars: readonly PlacedBar[],
  face: "top" | "bottom",
): number {
  const row = bars.filter((b) => b.face === face),
    a = row.reduce((s, b) => s + b.area, 0);
  return a === 0
    ? 0
    : section.depth / 2 +
        ((face === "bottom" ? -1 : 1) *
          row.reduce((s, b) => s + b.area * b.y, 0)) /
          a;
}
export function positions(from: number, to: number, spacing: number): number[] {
  if (to < from) return [];
  if (![from, to, spacing].every(Number.isFinite) || spacing <= 0)
    throw new RangeError("Finite stations and positive spacing required");
  const ratio = (to - from) / spacing;
  const nearest = Math.round(ratio);
  // Division and subtraction can put an exact interval count a few ULP above an integer.
  // This dimensionless tolerance follows the operands, preserving counts across unit systems.
  const tolerance = 16 * Number.EPSILON * Math.max(1, Math.abs(ratio), Math.abs(from / spacing), Math.abs(to / spacing));
  const n = to === from ? 0 : Math.max(1, Math.abs(ratio - nearest) <= tolerance ? nearest : Math.ceil(ratio));
  if (n > 100000) throw new RangeError("Tie spacing exceeds resource limit");
  return n === 0
    ? [from]
    : Array.from({ length: n + 1 }, (_, i) => from + ((to - from) * i) / n);
}

import type { SectionPart, SectionShape } from "../contracts/models.js";

/** The rectangles of a section, the element's own first, centred on the origin. */
export function sectionParts(s: SectionShape): SectionPart[] {
  return [{ x: 0, y: 0, width: s.width, depth: s.depth }, ...(s.joined ?? [])];
}

/** The cells the edges of the rectangles cut the plane into, each inside the union or not. */
function cells(parts: readonly SectionPart[]) {
  const edges = (along: (p: SectionPart) => [number, number]) =>
    [...new Set(parts.flatMap(along))].sort((a, b) => a - b);
  const xs = edges((p) => [p.x - p.width / 2, p.x + p.width / 2]),
    ys = edges((p) => [p.y - p.depth / 2, p.y + p.depth / 2]);
  const inside = (x: number, y: number) =>
    parts.some(
      (p) =>
        Math.abs(x - p.x) < p.width / 2 && Math.abs(y - p.y) < p.depth / 2,
    );
  const filled = xs
    .slice(1)
    .map((x, i) =>
      ys.slice(1).map((y, j) => inside((xs[i]! + x) / 2, (ys[j]! + y) / 2)),
    );
  return { xs, ys, filled };
}

/** Area of the union of the rectangles. */
function unionArea(parts: readonly SectionPart[]): number {
  const { xs, ys, filled } = cells(parts);
  let area = 0;
  filled.forEach((column, i) =>
    column.forEach((full, j) => {
      if (full) area += (xs[i + 1]! - xs[i]!) * (ys[j + 1]! - ys[j]!);
    }),
  );
  return area;
}

/** The edges of the outline of the section, as segments. */
function outline(s: SectionShape) {
  const { xs, ys, filled } = cells(sectionParts(s));
  const at = (i: number, j: number) => filled[i]?.[j] ?? false,
    out: { ax: number; ay: number; bx: number; by: number }[] = [];
  filled.forEach((column, i) =>
    column.forEach((full, j) => {
      if (!full) return;
      const [x0, x1, y0, y1] = [xs[i]!, xs[i + 1]!, ys[j]!, ys[j + 1]!];
      if (!at(i - 1, j)) out.push({ ax: x0, ay: y0, bx: x0, by: y1 });
      if (!at(i + 1, j)) out.push({ ax: x1, ay: y0, bx: x1, by: y1 });
      if (!at(i, j - 1)) out.push({ ax: x0, ay: y0, bx: x1, by: y0 });
      if (!at(i, j + 1)) out.push({ ax: x0, ay: y1, bx: x1, by: y1 });
    }),
  );
  return out;
}

/**
 * How far a point inside the section is from its nearest outer face: the cover a bar centred there has, plus its
 * radius and hoop. Zero or less outside the section.
 */
export function faceDistance(s: SectionShape, x: number, y: number): number {
  if (!s.joined?.length)
    return Math.min(s.width / 2 - Math.abs(x), s.depth / 2 - Math.abs(y));
  const inside = sectionParts(s).some(
    (p) => Math.abs(x - p.x) <= p.width / 2 && Math.abs(y - p.y) <= p.depth / 2,
  );
  if (!inside) return 0;
  return Math.min(
    ...outline(s).map(({ ax, ay, bx, by }) => {
      const dx = bx - ax,
        dy = by - ay,
        t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)));
      return Math.hypot(x - ax - t * dx, y - ay - t * dy);
    }),
  );
}

/** Whether a point lies strictly inside another rectangle of the section than the one given. */
export function insideOther(s: SectionShape, part: number, x: number, y: number, eps = 0): boolean {
  return sectionParts(s).some(
    (p, n) =>
      n !== part &&
      Math.abs(x - p.x) < p.width / 2 - eps &&
      Math.abs(y - p.y) < p.depth / 2 - eps,
  );
}

/**
 * What the rules ask of a section, whatever its shape: its gross area, the area its hoops confine (the union of the
 * cores, each its rectangle less the cover), and, of the element's own rectangle, the width of its core and its depth.
 */
export interface SectionProperties {
  readonly area: number;
  readonly coreArea: number;
  readonly coreWidth: number;
  readonly depth: number;
}
export function sectionProperties(s: SectionShape, cover: number): SectionProperties {
  const parts = sectionParts(s),
    cores = parts
      .map((p) => ({ ...p, width: p.width - 2 * cover, depth: p.depth - 2 * cover }))
      .filter((p) => p.width > 0 && p.depth > 0);
  return {
    area: parts.length > 1 ? unionArea(parts) : s.width * s.depth,
    coreArea:
      parts.length > 1
        ? unionArea(cores)
        : (s.width - 2 * cover) * (s.depth - 2 * cover),
    coreWidth: s.width - 2 * cover,
    depth: s.depth,
  };
}

/** The gross area of a section. */
export const sectionArea = (s: SectionShape) => sectionProperties(s, 0).area;

/** A name for a section that tells its shape apart: "250x400", or "250x400+400x250@75,-75" when joined. */
export function sectionId(s: SectionShape): string {
  return [
    `${s.width}x${s.depth}`,
    ...(s.joined ?? []).map((p) => `${p.width}x${p.depth}@${p.x},${p.y}`),
  ].join("+");
}

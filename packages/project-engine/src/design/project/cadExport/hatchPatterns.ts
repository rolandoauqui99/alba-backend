import type { HATCH_PATTERNS } from './cadExportSettings.js';

export type HatchPattern = typeof HATCH_PATTERNS[number];

/** One family of parallel lines of a pattern, as acad.pat writes it: angle, origin, offset between lines, dashes. */
interface PatternLine { angle: number; origin: readonly [number, number]; offset: readonly [number, number]; dashes: readonly number[] }

const line = (angle: number, x: number, y: number, dx: number, dy: number, ...dashes: number[]): PatternLine => ({ angle, origin: [x, y], offset: [dx, dy], dashes });

/**
 * The patterns offered, copied from acadiso.pat of AutoCAD 2024: the file a metric drawing hatches with, in millimetres
 * (acad.pat, for drawings in inches, has the same patterns 25.4 times smaller). SOLID is a fill, not lines.
 */
const PATTERN_LINES: Readonly<Record<HatchPattern, 'solid' | readonly PatternLine[]>> = {
  SOLID: 'solid',
  ANSI31: [line(45, 0, 0, 0, 3.175)],
  ANSI32: [line(45, 0, 0, 0, 9.525), line(45, 4.49013, 0, 0, 9.525)],
  DOTS: [line(0, 0, 0, 0.79375, 1.5875, 0, -1.5875)],
  CROSS: [line(0, 0, 0, 6.35, 6.35, 3.175, -9.525), line(90, 1.5875, -1.5875, 6.35, 6.35, 3.175, -9.525)],
  NET: [line(0, 0, 0, 0, 3.175), line(90, 0, 0, 0, 3.175)],
  'AR-CONC': [
    line(50, 0, 0, 104.896, -149.807, 19.05, -209.55),
    line(355, 0, 0, -51.76101082, 187.25814969, 15.24, -167.64058417),
    line(100.4514447, 15.182007, -1.3282535, 145.5569059, -176.270089, 16.1900088, -178.0902446),
    line(46.1842, 0, 50.8, 157.343, -224.71, 28.575, -314.325),
    line(96.63555761, 22.5899, 47.2965, 218.33577212, -264.40480444, 24.28502314, -267.13560816),
    line(351.18415117, 0, 50.8, 196.67912063, 280.88740361, 22.85996707, -251.45973192),
    line(21, 25.4, 38.1, 104.89565868, -149.80652586, 19.05, -209.55),
    line(326, 25.4, 38.1, -51.7604, 187.258, 15.24, -167.64),
    line(71.451445, 38.0345326, 29.5779001, 145.5567546, -176.2700748, 16.1900088, -178.0899376),
    line(37.5, 0, 0, 53.9242, 65.2018, 0, -165.608, 0, -170.18, 0, -168.275),
    line(7.5, 0, 0, 79.3242, 90.6018, 0, -97.028, 0, -161.798, 0, -64.135),
    line(-32.5, -56.642, 0, 117.434, 68.0212, 0, -63.5, 0, -198.12, 0, -262.89),
    line(-42.5, -82.042, 0, 92.0344, 118.821, 0, -82.55, 0, -131.572, 0, -186.69),
  ],
  BRICK: [line(0, 0, 0, 0, 6.35), line(90, 0, 0, 0, 12.7, 6.35, -6.35), line(90, 6.35, 0, 0, 12.7, -6.35, 6.35)],
  'AR-B816': [line(0, 0, 0, 0, 203.2), line(90, 0, 0, 203.2, 203.2, 203.2, -203.2)],
  'AR-BRSTD': [line(0, 0, 0, 0, 67.7418), line(90, 0, 0, 67.7418, 101.6, 67.7418, -67.7418)],
};

type Point = { x: number; y: number };
/** What a pattern draws over a square: a fill, or its strokes and dots; too fine to tell apart, a tone. */
export type HatchSample = { kind: 'solid' } | { kind: 'dense' } | { kind: 'lines'; segments: readonly (readonly [Point, Point])[]; dots: readonly Point[] };

/** More than this and the lines merge into a tone, as on screen. */
const MOST_STROKES = 4000;
const EPSILON = 1e-12;

/** The part of the line p + t·u inside the square [0, extent]², as its range of t; undefined when it misses it. */
function insideSquare(p: Point, u: Point, extent: number): readonly [number, number] | undefined {
  let low = -Infinity, high = Infinity;
  for (const [start, step] of [[p.x, u.x], [p.y, u.y]] as const) {
    if (Math.abs(step) < EPSILON) { if (start < 0 || start > extent) return undefined; continue; }
    const a = (0 - start) / step, b = (extent - start) / step;
    low = Math.max(low, Math.min(a, b)); high = Math.min(high, Math.max(a, b));
  }
  return low < high ? [low, high] : undefined;
}

/**
 * What a hatch draws over a square of the drawing, in drawing units from its lower-left corner, as AutoCAD lays it:
 * every family turned by the hatch angle and scaled with its origin, offsets and dashes.
 */
export function hatchSample(pattern: string, scale: number, angle: number, extent: number): HatchSample {
  const families = PATTERN_LINES[pattern as HatchPattern] as (typeof PATTERN_LINES)[HatchPattern] | undefined;
  if (families === 'solid') return { kind: 'solid' };
  // A pattern this list does not know is drawn by AutoCAD alone: nothing to show.
  if (!families) return { kind: 'lines', segments: [], dots: [] };
  if (!(scale > 0) || !(extent > 0)) return { kind: 'dense' };
  const turn = (angle * Math.PI) / 180, segments: (readonly [Point, Point])[] = [], dots: Point[] = [];
  const corners = [{ x: 0, y: 0 }, { x: extent, y: 0 }, { x: 0, y: extent }, { x: extent, y: extent }];
  for (const family of families) {
    const direction = turn + (family.angle * Math.PI) / 180;
    const u = { x: Math.cos(direction), y: Math.sin(direction) }, n = { x: -u.y, y: u.x };
    const origin = { x: scale * (family.origin[0] * Math.cos(turn) - family.origin[1] * Math.sin(turn)), y: scale * (family.origin[0] * Math.sin(turn) + family.origin[1] * Math.cos(turn)) };
    const along = family.offset[0] * scale, across = family.offset[1] * scale;
    if (Math.abs(across) < EPSILON) continue;
    const reach = corners.map((corner) => (corner.x - origin.x) * n.x + (corner.y - origin.y) * n.y);
    const [first, last] = [Math.ceil(Math.min(...reach.map((r) => r / across))), Math.floor(Math.max(...reach.map((r) => r / across)))];
    const dashes = family.dashes.map((dash) => dash * scale), period = dashes.reduce((sum, dash) => sum + Math.abs(dash), 0);
    for (let k = first; k <= last; k += 1) {
      const p = { x: origin.x + k * (along * u.x + across * n.x), y: origin.y + k * (along * u.y + across * n.y) };
      const span = insideSquare(p, u, extent);
      if (!span) continue;
      const at = (t: number): Point => ({ x: p.x + t * u.x, y: p.y + t * u.y });
      if (!dashes.length || period < EPSILON) { segments.push([at(span[0]), at(span[1])]); }
      else {
        for (let start = Math.floor(span[0] / period) * period; start < span[1]; start += period) {
          let t = start;
          for (const dash of dashes) {
            if (dash === 0) { if (t >= span[0] && t <= span[1]) dots.push(at(t)); }
            else if (dash > 0) { const from = Math.max(t, span[0]), to = Math.min(t + dash, span[1]); if (from < to) segments.push([at(from), at(to)]); }
            t += Math.abs(dash);
          }
          if (segments.length + dots.length > MOST_STROKES) return { kind: 'dense' };
        }
      }
      if (segments.length + dots.length > MOST_STROKES) return { kind: 'dense' };
    }
  }
  return { kind: 'lines', segments, dots };
}

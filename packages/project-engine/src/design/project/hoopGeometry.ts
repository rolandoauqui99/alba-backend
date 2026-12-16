/** A point of a section, in mm from its centre, y upwards. */
export type SectionPoint = readonly [number, number];

/** What the hoop drawing needs of a design. */
export interface HoopShape {
  diameter: number;
  bendInsideDiameter: number;
  hookDegrees?: number | undefined;
  hookTail?: number | undefined;
  centerline: readonly { x: number; y: number }[];
  /** Of an L or a T, the hoop of each other rectangle, alike. */
  joined?: readonly (readonly { x: number; y: number }[])[] | undefined;
}

/** Every hoop of a section, its own first: one closed round each of its rectangles. */
export const hoopsOf = (stirrup: HoopShape): HoopShape[] => [stirrup, ...(stirrup.joined ?? []).map((centerline) => ({ ...stirrup, centerline, joined: undefined }))];

const ARC = 10;
function arc(cx: number, cy: number, r: number, from: number, to: number): SectionPoint[] {
  return Array.from({ length: ARC + 1 }, (_, n) => { const t = (from + (to - from) * n / ARC) * Math.PI / 180; return [cx + r * Math.cos(t), cy + r * Math.sin(t)] as const; });
}

/**
 * The closed hoop along its inner face, the line the bars bear on: legs, the bends at the inside diameter, and at
 * the upper left corner both ends wrapped round the corner bar by the hook angle with their straight tails into the core.
 */
export function hoopLines(stirrup: HoopShape): { loop: readonly SectionPoint[]; hooks: readonly (readonly SectionPoint[])[] } {
  const low = stirrup.centerline[0], corner = stirrup.centerline[2];
  if (!low || !corner) return { loop: [], hooks: [] };
  // Round its own centre: a hoop of an L or a T stands off the centre of the section.
  const ox = (low.x + corner.x) / 2, oy = (low.y + corner.y) / 2;
  const a = (corner.x - low.x) / 2 - stirrup.diameter / 2, b = (corner.y - low.y) / 2 - stirrup.diameter / 2, r = stirrup.bendInsideDiameter / 2;
  const loop = [...arc(ox + a - r, oy + b - r, r, 0, 90), ...arc(ox - a + r, oy + b - r, r, 90, 180), ...arc(ox - a + r, oy - b + r, r, 180, 270), ...arc(ox + a - r, oy - b + r, r, 270, 360)];
  const degrees = stirrup.hookDegrees ?? 135, tail = stirrup.hookTail ?? 0, cx = ox - a + r, cy = oy + b - r;
  // One end comes along the top leg and keeps turning the same way; the other comes up the left leg the other way.
  const hook = (from: number, to: number, turn: 1 | -1): SectionPoint[] => {
    const points = arc(cx, cy, r, from, to), [x, y] = points.at(-1)!, t = to * Math.PI / 180;
    const [dx, dy] = turn === 1 ? [-Math.sin(t), Math.cos(t)] : [Math.sin(t), -Math.cos(t)];
    return [...points, [x + dx * tail, y + dy * tail]];
  };
  return { loop, hooks: [hook(90, 90 + degrees, 1), hook(180, 180 - degrees, -1)] };
}

import type { WallStoryAction } from '@app-alba/structural-core/domain/types';
import { sameTag, wallMoment, wallShear } from './selectors.js';

/** One story of a wall, with what the analysis gave at its base. */
export interface WallStory {
  levelId: string;
  base: number;
  top: number;
  shear: number;
  moment: number;
}

export interface DiagramPoint {
  value: number;
  z: number;
}

const CURVE_STEPS = 16;

/** The stories of a wall from the bottom up. The first level rises from the base of the model, at 0. */
export function wallStories(levels: readonly { id: string; elevation: number }[], actions: readonly WallStoryAction[], wall: string): WallStory[] {
  const ordered = [...levels].sort((a, b) => a.elevation - b.elevation);
  return ordered.flatMap((level, index) => {
    const action = actions.find((item) => item.levelId === level.id && sameTag(item.wallId, wall));
    return action ? [{ levelId: level.id, base: ordered[index - 1]?.elevation ?? 0, top: level.elevation, shear: wallShear(action), moment: wallMoment(action) }] : [];
  });
}

/** Constant within each story, so it steps at the floors. */
export function shearOutline(stories: readonly WallStory[]): DiagramPoint[] {
  return stories.flatMap((story) => [{ value: story.shear, z: story.base }, { value: story.shear, z: story.top }]);
}

/**
 * Parabolas through the moments at the base of each story, closing at zero on the roof. Only the values
 * at the bases come from the analysis: the rest is for reading, and stays within the two values it joins.
 */
export function momentCurve(stories: readonly WallStory[]): DiagramPoint[] {
  const roof = stories.at(-1);
  const known = [...stories.map((story) => ({ value: story.moment, z: story.base })), ...(roof ? [{ value: 0, z: roof.top }] : [])];
  if (known.length < 3) return known;
  return known.slice(0, -1).flatMap((from, index) => {
    const to = known[index + 1]!;
    const [a, b, c] = known.slice(Math.min(index, known.length - 3)) as [DiagramPoint, DiagramPoint, DiagramPoint];
    const low = Math.min(from.value, to.value);
    const high = Math.max(from.value, to.value);
    const steps = Array.from({ length: CURVE_STEPS + (index === known.length - 2 ? 1 : 0) }, (_, step) => from.z + (to.z - from.z) * step / CURVE_STEPS);
    return steps.map((z) => {
      const parabola = a.value * (z - b.z) * (z - c.z) / ((a.z - b.z) * (a.z - c.z))
        + b.value * (z - a.z) * (z - c.z) / ((b.z - a.z) * (b.z - c.z))
        + c.value * (z - a.z) * (z - b.z) / ((c.z - a.z) * (c.z - b.z));
      return { value: Math.min(high, Math.max(low, parabola)), z };
    });
  });
}

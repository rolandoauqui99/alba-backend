import type { PushoverResult, PushoverWallResult } from '@app-alba/structural-core/domain/Pushover';
import type { FloorMotionHistory } from '@app-alba/structural-core/domain/TimeHistory';

/**
 * A push as a motion of the floors the replay of the records can play: one frame per point of the capacity curve,
 * after the building at rest. Its "time" is the point: frame k is point k − 1.
 */
export function pushoverHistory(run: PushoverResult): FloorMotionHistory {
  const rest = run.levelIds.flatMap(() => [0, 0, 0]);
  return { levelIds: run.levelIds, start: 0, step: 1, values: [...rest, ...run.curve.flatMap((point) => point.motion)] };
}

/** The point of the curve a frame of that motion stands for; undefined at rest. */
export const pushoverPointAt = (frame: number): number | undefined => frame >= 1 ? Math.round(frame) - 1 : undefined;

export type PushoverWallState = 'elastic' | 'cracking' | 'peak' | 'ultimate' | 'last';
const ORDER: readonly Exclude<PushoverWallState, 'elastic'>[] = ['cracking', 'peak', 'ultimate', 'last'];

/** How far along its envelope a wall has gone at a point of the curve. */
export function wallStateAt(wall: PushoverWallResult, point: number | undefined): PushoverWallState {
  if (point === undefined) return 'elastic';
  return ORDER.reduce<PushoverWallState>((state, name) => (wall.reached[name] ?? Infinity) <= point ? name : state, 'elastic');
}

/** The walls of the direction pushed by their state at a point. */
export function wallStatesAt(run: PushoverResult, point: number | undefined): Record<PushoverWallState, number> {
  const counts: Record<PushoverWallState, number> = { elastic: 0, cracking: 0, peak: 0, ultimate: 0, last: 0 };
  for (const wall of run.walls) if (wall.direction === run.direction) counts[wallStateAt(wall, point)]++;
  return counts;
}

/** The states in the order a wall goes through them, as named to the engineer, with the colour each is drawn in. */
export const WALL_STATES: readonly { state: PushoverWallState; label: string; color: string }[] = [
  { state: 'elastic', label: 'Elástico', color: '#5b9bd5' },
  { state: 'cracking', label: 'Agrietado', color: '#f2c12e' },
  { state: 'peak', label: 'En su máximo', color: '#f08a24' },
  { state: 'ultimate', label: 'Último', color: '#d9342b' },
  { state: 'last', label: 'Final', color: '#7b1f3a' },
];
const COLOR = new Map(WALL_STATES.map((item) => [item.state, item.color]));

/**
 * The colour of each shape of a wall of the direction pushed, by its state at each point; the shapes of a wall are
 * what the scene draws it with, which only the scene knows. Each point is worked out once.
 */
export function pushoverColors(run: PushoverResult, shapesOf: (wall: PushoverWallResult) => readonly string[]): (point: number | undefined) => ReadonlyMap<string, string> {
  const walls = run.walls.filter((wall) => wall.direction === run.direction).map((wall) => ({ wall, shapes: shapesOf(wall) }));
  const shown = new Map<number | undefined, ReadonlyMap<string, string>>();
  return (point) => {
    let colors = shown.get(point);
    if (!colors) {
      colors = new Map(walls.flatMap(({ wall, shapes }) => { const color = COLOR.get(wallStateAt(wall, point))!; return shapes.map((id) => [id, color] as const); }));
      shown.set(point, colors);
    }
    return colors;
  };
}

/** The points of a push worth marking on its curve: the first wall to crack, the peak and where it stopped. */
export function pushoverEvents(run: PushoverResult): readonly { point: number; label: string }[] {
  if (!run.curve.length) return [];
  const pushed = run.walls.filter((wall) => wall.direction === run.direction);
  const cracked = Math.min(...pushed.map((wall) => wall.reached.cracking ?? Infinity));
  const peak = run.curve.reduce((best, item, i) => item.baseShear > run.curve[best]!.baseShear ? i : best, 0);
  return [
    ...(Number.isFinite(cracked) ? [{ point: cracked, label: 'Primer muro agrietado' }] : []),
    { point: peak, label: 'Cortante basal máximo' },
    { point: run.curve.length - 1, label: `Fin: ${run.stopReason}` },
  ];
}

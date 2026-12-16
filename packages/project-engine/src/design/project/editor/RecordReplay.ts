import type { SceneBar, SceneDisplacements, SceneMarker, SceneTimeline, SolidEntity } from './sceneTypes.js';
import type { FloorMotionHistory } from '@app-alba/structural-core/domain/TimeHistory';
import type { EngineCaseSummary } from '../../../shared/contracts.js';

type Levels = EngineCaseSummary['levels'];
/** The shapes the plan or the analytical model draws for a motion of the floors. */
export interface ReplayShapes { solids: readonly SolidEntity[]; bars: readonly SceneBar[]; markers: readonly SceneMarker[] }

const frames = (history: FloorMotionHistory) => history.values.length / (3 * history.levelIds.length);
const levelsOf = (history: FloorMotionHistory, value: (index: number) => number): Levels => history.levelIds.map((levelId, floor) => ({ levelId, ux: value(3 * floor), uy: value(3 * floor + 1), rz: value(3 * floor + 2) }));
/** Seconds from the first frame to the last. */
const span = (history: FloorMotionHistory) => (frames(history) - 1) * history.step;

/** The floors at an instant, between the two frames around it. */
export function levelsAt(history: FloorMotionHistory, time: number): Levels {
  const last = frames(history) - 1, position = Math.min(last, Math.max(0, (time - history.start) / history.step)), before = Math.floor(position), after = Math.min(last, before + 1), t = position - before;
  const size = 3 * history.levelIds.length;
  return levelsOf(history, (index) => history.values[before * size + index]! * (1 - t) + history.values[after * size + index]! * t);
}

/** The frame in which the top floor is farthest away: what the amplification of the drawing is fitted to. */
export function peakLevels(history: FloorMotionHistory): Levels {
  const size = 3 * history.levelIds.length, top = size - 3;
  let peak = 0, reach = -1;
  for (let frame = 0; frame < frames(history); frame++) {
    const distance = Math.hypot(history.values[frame * size + top]!, history.values[frame * size + top + 1]!);
    if (distance > reach) { reach = distance; peak = frame; }
  }
  return levelsOf(history, (index) => history.values[peak * size + index]!);
}

/** A motion of the floors as a case the scene can draw. */
export const recordCase = (levels: Levels): EngineCaseSummary => ({ caseId: 'Registro', converged: true, equilibriumError: 0, levels, wallActions: [], drifts: [] });

/** The roof X and Y, at most one point per sample, each the largest of the frames it stands for. */
export function roofHistory(history: FloorMotionHistory, samples: number): { x: number[]; y: number[] } {
  const count = frames(history), size = 3 * history.levelIds.length, top = size - 3, length = Math.min(samples, count);
  const of = (offset: number) => Array.from({ length }, (_, sample) => {
    let largest = 0;
    for (let frame = Math.floor(sample * count / length); frame < Math.floor((sample + 1) * count / length); frame++) {
      const value = history.values[frame * size + top + offset]!;
      if (Math.abs(value) > Math.abs(largest)) largest = value;
    }
    return largest;
  });
  return { x: of(0), y: of(1) };
}

/** A kind of shape, its displacements combined from what each unit motion gives it. */
function combination<D>(perMotion: readonly (readonly { id: string; displacement?: D }[])[], read: (displacement: D) => number[], write: (values: Float64Array, at: number) => D) {
  const moving = perMotion.map((items) => items.filter((item) => item.displacement !== undefined));
  const ids = moving[0]?.map((item) => item.id) ?? [], matrix = moving.map((items) => Float64Array.from(items.flatMap((item) => read(item.displacement!))));
  const size = ids.length ? matrix[0]!.length / ids.length : 0;
  return (weights: readonly number[]): ReadonlyMap<string, D> => {
    const total = new Float64Array(ids.length * size);
    matrix.forEach((row, motion) => { const weight = weights[motion]!; if (weight !== 0) for (let i = 0; i < total.length; i++) total[i]! += weight * row[i]!; });
    return new Map(ids.map((id, index) => [id, write(total, index * size)]));
  };
}

/**
 * The displacement of every shape for any motion of the floors. It is linear in that motion, so the shapes are
 * built once for a unit motion of each degree of freedom and each frame only combines them.
 */
export function floorPoses(levelIds: readonly string[], shapesFor: (levels: Levels) => ReplayShapes): (levels: Levels) => SceneDisplacements {
  const unit = (floor: number, dof: number): Levels => levelIds.map((levelId, i) => ({ levelId, ux: i === floor && dof === 0 ? 1 : 0, uy: i === floor && dof === 1 ? 1 : 0, rz: i === floor && dof === 2 ? 1 : 0 }));
  const shapes = levelIds.flatMap((_, floor) => [0, 1, 2].map((dof) => shapesFor(unit(floor, dof))));
  const solids = combination(shapes.map((shape) => shape.solids), (d) => [d.bottom.x, d.bottom.y, d.top.x, d.top.y, d.bottomRotation ?? 0, d.topRotation ?? 0],
    (v, at) => ({ bottom: { x: v[at]!, y: v[at + 1]! }, top: { x: v[at + 2]!, y: v[at + 3]! }, bottomRotation: v[at + 4]!, topRotation: v[at + 5]! }));
  const bars = combination(shapes.map((shape) => shape.bars), (d) => [d.start.x, d.start.y, d.start.z, d.end.x, d.end.y, d.end.z],
    (v, at) => ({ start: { x: v[at]!, y: v[at + 1]!, z: v[at + 2]! }, end: { x: v[at + 3]!, y: v[at + 4]!, z: v[at + 5]! } }));
  const markers = combination(shapes.map((shape) => shape.markers), (d) => [d.x, d.y, d.z], (v, at) => ({ x: v[at]!, y: v[at + 1]!, z: v[at + 2]! }));
  return (levels) => {
    const weights = levelIds.flatMap((levelId) => { const level = levels.find((item) => item.levelId === levelId)!; return [level.ux, level.uy, level.rz]; });
    return { solids: solids(weights), bars: bars(weights), markers: markers(weights) };
  };
}

/** The clock of a replay: where it is, how fast it goes, and what the scene shows at that moment. It starts over at the end. */
export class RecordPlayer implements SceneTimeline {
  public playing = true;
  public speed = 0.25;
  public time: number;
  public readonly start: number;
  public readonly end: number;
  private lastTick: number | undefined;
  private shown: { time: number; pose: SceneDisplacements } | undefined;

  /** The pose is of the floors' motion at a time, and of the time itself for what changes with it besides. */
  public constructor(private readonly history: FloorMotionHistory, private readonly pose: (levels: Levels, time: number) => SceneDisplacements, private readonly clock: () => number = () => performance.now()) {
    this.start = history.start;
    this.end = history.start + span(history);
    this.time = history.start;
  }

  public current(): SceneDisplacements {
    const now = this.clock();
    if (this.playing && this.lastTick !== undefined && this.end > this.start) {
      this.time += (now - this.lastTick) / 1000 * this.speed;
      if (this.time > this.end) this.time = this.start;
    }
    this.lastTick = now;
    if (this.shown?.time !== this.time) this.shown = { time: this.time, pose: this.pose(levelsAt(this.history, this.time), this.time) };
    return this.shown.pose;
  }

  public seek(time: number): void { this.time = Math.min(this.end, Math.max(this.start, time)); }
}

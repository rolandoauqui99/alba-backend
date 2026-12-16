import type { SpatialLevelResponse, SpatialStructuralModel } from '../domain/types.js';

/** Displacement of a point of a floor and its drift over the storey below. m and m/m. */
export interface StoryMotion { ux: number; uy: number; driftX: number; driftY: number }

/** One storey: the centre of mass where the master node is, and the largest values over the floor. */
export interface StoryDisplacementRow {
  levelId: string;
  /** Between this floor and the one below, or the base. */
  storyHeight: number;
  master: StoryMotion;
  maximum: StoryMotion;
  /**
   * Drift at the two ends of the building along each direction: Δx/h at the least and greatest y of the floor's
   * points, Δy/h at the least and greatest x, as E.030 Table 12 compares them. Results saved earlier do not have it.
   */
  ends?: { x: readonly [number, number]; y: readonly [number, number] };
}

/** Wall drift read where its top node is, over the same point of the floor below. */
export interface RigidWallDrift { wallId: string; levelId: string; height: number; driftX: number; driftY: number }

/** Master motion of every floor, three values each (ux, uy, rz), in the order of the floor constraints. */
export type FloorMotion = readonly number[];

/**
 * Reads, from the motion of the diaphragms only, what every engine can give: each floor moves as a rigid
 * body, so a point moves with its master and the floor below is read at the same point of the plan.
 * Static cases read it once; a modal case reads it mode by mode and combines each value.
 */
export class StoryDisplacementSampler {
  private readonly floors: readonly { levelId: string; master: { x: number; y: number; z: number }; points: readonly { x: number; y: number }[]; storyHeight: number }[];
  private readonly walls: readonly { wallId: string; levelId: string; level: number; top: { x: number; y: number }; height: number }[];

  constructor(model: SpatialStructuralModel) {
    const nodes = new Map(model.nodes.map((node) => [node.id, node]));
    let below = model.baseElevation;
    this.floors = model.floorConstraints.map((floor) => {
      const master = nodes.get(floor.masterNodeId);
      if (!master) throw new Error(`Diafragma ${floor.levelId}: falta su nodo maestro.`);
      const points = [master, ...floor.constrainedNodeIds.flatMap((id) => { const node = nodes.get(id); return node ? [node] : []; })];
      const storyHeight = master.z - below;
      below = master.z;
      return { levelId: floor.levelId, master, points, storyHeight };
    });
    const levels = new Map(this.floors.map((floor, index) => [floor.levelId, index]));
    const levelOf = (id: string, levelId: string) => {
      const level = levels.get(levelId);
      if (level === undefined) throw new Error(`Elemento vertical en un nivel sin diafragma: ${id}/${levelId}`);
      return level;
    };
    // A wall of shells, where its cut's centroid is, its storey high; its columns are pieces of its edge, not of a storey.
    if (model.shells) {
      this.walls = model.shells.cuts.map((cut) => { const level = levelOf(cut.wallId, cut.levelId); return { wallId: cut.wallId, levelId: cut.levelId, level, top: cut.centroid, height: this.floors[level]!.storyHeight }; });
      return;
    }
    // Every vertical element of a storey: wall piers, and frame columns, by their own id.
    const verticals = [...model.wallPiers.map((pier) => ({ id: pier.wallId, levelId: pier.levelId, startNodeId: pier.startNodeId, endNodeId: pier.endNodeId })),
      ...(model.frames ?? []).filter((frame) => frame.role === 'column').map((column) => ({ id: column.frameId, levelId: column.levelId, startNodeId: column.startNodeId, endNodeId: column.endNodeId }))];
    this.walls = verticals.map((pier) => {
      const top = nodes.get(pier.endNodeId)!, bottom = nodes.get(pier.startNodeId)!;
      return { wallId: pier.id, levelId: pier.levelId, level: levelOf(pier.id, pier.levelId), top, height: Math.abs(top.z - bottom.z) };
    });
  }

  /** The motion of the floors from what an engine reports for them. */
  motionOf(levels: readonly SpatialLevelResponse[]): FloorMotion {
    return this.floors.flatMap((floor) => {
      const level = levels.find((item) => item.levelId === floor.levelId);
      return level ? [level.ux, level.uy, level.rz] : [0, 0, 0];
    });
  }

  /** Per floor, four values per point (ux, uy, Δx/h, Δy/h), the master first. Signed: ready to be combined. */
  storyValues(motion: FloorMotion): readonly (readonly number[])[] {
    return this.floors.map((floor, level) => floor.points.flatMap((point) => {
      const upper = this.at(motion, level, point), lower = this.at(motion, level - 1, point);
      return [upper[0], upper[1], (upper[0] - lower[0]) / floor.storyHeight, (upper[1] - lower[1]) / floor.storyHeight];
    }));
  }

  /** Per wall pier, its drifts (Δx/h, Δy/h). Signed: ready to be combined. */
  wallValues(motion: FloorMotion): readonly (readonly [number, number])[] {
    return this.walls.map((wall) => {
      const upper = this.at(motion, wall.level, wall.top), lower = this.at(motion, wall.level - 1, wall.top);
      return [(upper[0] - lower[0]) / wall.height, (upper[1] - lower[1]) / wall.height] as const;
    });
  }

  /** Rows from values already read, or combined, as magnitudes. */
  storyRows(values: readonly (readonly number[])[]): StoryDisplacementRow[] {
    return this.floors.map((floor, level) => {
      const row = values[level] ?? [];
      const pick = (offset: number, point: number) => Math.abs(row[4 * point + offset] ?? 0);
      const largest = (offset: number) => Math.max(...floor.points.map((_, point) => pick(offset, point)));
      return {
        levelId: floor.levelId, storyHeight: floor.storyHeight,
        master: { ux: pick(0, 0), uy: pick(1, 0), driftX: pick(2, 0), driftY: pick(3, 0) },
        maximum: { ux: largest(0), uy: largest(1), driftX: largest(2), driftY: largest(3) },
        ends: { x: this.ends(floor.points, 'y').map((point) => pick(2, point)) as [number, number], y: this.ends(floor.points, 'x').map((point) => pick(3, point)) as [number, number] },
      };
    });
  }

  wallRows(values: readonly (readonly [number, number])[]): RigidWallDrift[] {
    return this.walls.map((wall, index) => ({ wallId: wall.wallId, levelId: wall.levelId, height: wall.height, driftX: Math.abs(values[index]?.[0] ?? 0), driftY: Math.abs(values[index]?.[1] ?? 0) }));
  }

  /** A static case: what its own motion gives. */
  storyDisplacements(levels: readonly SpatialLevelResponse[]): StoryDisplacementRow[] {
    return this.storyRows(this.storyValues(this.motionOf(levels)));
  }

  /** The points of a floor with the least and the greatest coordinate. */
  private ends(points: readonly { x: number; y: number }[], axis: 'x' | 'y'): [number, number] {
    let least = 0, greatest = 0;
    points.forEach((point, index) => { if (point[axis] < points[least]![axis]) least = index; if (point[axis] > points[greatest]![axis]) greatest = index; });
    return [least, greatest];
  }

  private at(motion: FloorMotion, level: number, point: { x: number; y: number }): readonly [number, number] {
    const floor = this.floors[level];
    if (!floor) return [0, 0];
    const ux = motion[3 * level] ?? 0, uy = motion[3 * level + 1] ?? 0, rz = motion[3 * level + 2] ?? 0;
    return [ux - rz * (point.y - floor.master.y), uy + rz * (point.x - floor.master.x)];
  }
}

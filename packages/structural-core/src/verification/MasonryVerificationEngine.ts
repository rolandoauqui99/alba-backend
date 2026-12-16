import type {CalculationProcedure} from './CalculationProcedure.js';
/** Unit-independent numbers. Use consistent force/length/area/strength inputs; no conversions occur here. */
export interface VerificationWall {
  id: string;
  tag: string;
  direction: "x" | "y";
  length: number;
  thickness: number;
}
export interface ServiceLoadRow {
  wallId: string;
  levelId: string;
  deadLoad: number;
  liveLoad: number;
  tributaryArea: number;
}
export interface VerificationLevel {
  id: string;
  clearHeight: number;
  walls: readonly VerificationWall[];
}
export interface AxialRuleInput {
  deadLoad: number;
  liveLoad: number;
  length: number;
  thickness: number;
  clearHeight: number;
  fm: number;
}
export interface DensityRuleInput {
  walls: readonly { length: number; thickness: number }[];
  floorArea: number;
  stories: number;
  zoneFactor: number;
  useFactor: number;
  soilFactor: number;
  areaConfirmed?: boolean;
}
export interface AxialRuleResult<R> {
  procedure?: CalculationProcedure;
  stress: number;
  allowable: number | null;
  utilization: number | null;
  status: "PASS" | "FAIL" | "NOT_EVALUATED";
  report: R;
}
export interface DensityRuleResult<R> {
  procedure?: CalculationProcedure;
  provided: number;
  required: number;
  report: R;
}
export interface AxialRule<R> {
  evaluateAxial(input: AxialRuleInput): AxialRuleResult<R>;
}
export interface DensityRule<R> {
  evaluateDensity(input: DensityRuleInput): DensityRuleResult<R>;
}
export interface BuildingVerificationModel {
  levels: readonly VerificationLevel[];
  loads: readonly ServiceLoadRow[];
  fm: number;
  density?: Omit<DensityRuleInput, "walls"> & {
    /** Concrete placas, their thickness already amplified by Ec/Em (E.070 7.1.2b): counted in the density only. */
    transformedWalls?: readonly VerificationWall[];
  };
}
function positive(n: number, name: string) {
  if (!Number.isFinite(n) || n <= 0)
    throw new RangeError(name + " must be finite and positive");
}
/** One accumulation and verification engine for desktop, project workflows and numerical examples. */
export class MasonryVerificationEngine<R> {
  constructor(
    private readonly axialRule: AxialRule<R>,
    private readonly densityRule: DensityRule<R>,
  ) {}
  /** Density can be checked independently, without axial loads or an analysis model. */
  verifyDensity(
    walls: readonly VerificationWall[],
    options: Omit<DensityRuleInput, "walls">,
  ) {
    const seen = new Set<string>();
    for (const wall of walls) {
      if (!["x", "y"].includes(wall.direction) || seen.has(wall.id))
        throw new Error("Invalid/duplicate density wall");
      seen.add(wall.id);
      positive(wall.length, "wall length");
      positive(wall.thickness, "wall thickness");
    }
    return (["x", "y"] as const).map((direction) => {
      const selected = walls.filter((w) => w.direction === direction);
      return {
        direction,
        wallCount: selected.length,
        providedWallArea: selected.reduce(
          (sum, w) => sum + w.length * w.thickness,
          0,
        ),
        floorArea: options.floorArea,
        ...this.densityRule.evaluateDensity({ ...options, walls: selected }),
      };
    });
  }
  verify(input: BuildingVerificationModel) {
    if (!input.levels.length)
      throw new Error("At least one physical level required");
    if (!Number.isFinite(input.fm) || input.fm < 0)
      throw new Error("Invalid masonry strength");
    const ids = new Set<string>(),
      rows = new Map<string, ServiceLoadRow>();
    for (const level of input.levels) {
      if (!level.id.trim() || ids.has(level.id))
        throw new Error("Missing/duplicate level ID");
      ids.add(level.id);
      positive(level.clearHeight, "clearHeight");
      const tags = new Set<string>(),
        walls = new Set<string>();
      for (const w of level.walls) {
        if (
          !w.id.trim() ||
          !w.tag.trim() ||
          walls.has(w.id) ||
          tags.has(w.tag.toUpperCase())
        )
          throw new Error("Duplicate/empty wall ID or tag at " + level.id);
        walls.add(w.id);
        tags.add(w.tag.toUpperCase());
        if (!["x", "y"].includes(w.direction))
          throw new Error("Unknown wall direction");
        positive(w.length, "wall length");
        positive(w.thickness, "wall thickness");
      }
    }
    for (const row of input.loads) {
      const level = input.levels.find((l) => l.id === row.levelId);
      if (!level?.walls.some((w) => w.id === row.wallId))
        throw new Error(
          "Unknown physical load owner: " + row.levelId + "/" + row.wallId,
        );
      for (const n of [row.deadLoad, row.liveLoad, row.tributaryArea])
        if (!Number.isFinite(n) || n < 0)
          throw new Error("Invalid service load");
      const key = row.levelId + "|" + row.wallId;
      if (rows.has(key)) throw new Error("Duplicate service load row: " + key);
      rows.set(key, row);
    }
    const accumulated = new Map<
      string,
      { deadLoad: number; liveLoad: number; area: number }
    >();
    const all: ({
      wall: VerificationWall;
      levelId: string;
      clearHeight: number;
      deadLoad: number;
      liveLoad: number;
      tributaryArea: number;
      accumulatedArea: number;
    } & AxialRuleResult<R>)[] = [];
    for (let index = input.levels.length - 1; index >= 0; index--) {
      const level = input.levels[index]!;
      for (const id of accumulated.keys())
        if (!level.walls.some((w) => w.id === id))
          throw new Error(
            "Discontinuous wall " +
              id +
              " requires an explicit load-transfer model at " +
              level.id,
          );
      for (const wall of level.walls) {
        const own = rows.get(level.id + "|" + wall.id);
        if (!own)
          throw new Error(
            "Missing service loads for " + level.id + "/" + wall.id,
          );
        const upper = accumulated.get(wall.id) ?? {
            deadLoad: 0,
            liveLoad: 0,
            area: 0,
          },
          total = {
            deadLoad: upper.deadLoad + own.deadLoad,
            liveLoad: upper.liveLoad + own.liveLoad,
            area: upper.area + own.tributaryArea,
          };
        accumulated.set(wall.id, total);
        all.push({
          wall,
          levelId: level.id,
          clearHeight: level.clearHeight,
          deadLoad: total.deadLoad,
          liveLoad: total.liveLoad,
          tributaryArea: own.tributaryArea,
          accumulatedArea: total.area,
          ...this.axialRule.evaluateAxial({
            deadLoad: total.deadLoad,
            liveLoad: total.liveLoad,
            length: wall.length,
            thickness: wall.thickness,
            clearHeight: level.clearHeight,
            fm: input.fm,
          }),
        });
      }
    }
    const order = new Map(input.levels.map((l, n) => [l.id, n]));
    all.sort(
      (a, b) =>
        order.get(a.levelId)! - order.get(b.levelId)! ||
        a.wall.tag.localeCompare(b.wall.tag),
    );
    const first = input.levels[0]!,
      density = input.density
        ? (({ transformedWalls, ...rule }) => this.verifyDensity([...first.walls, ...(transformedWalls ?? [])], rule))(input.density)
        : [];
    return {
      axial: all.filter((a) => a.levelId === first.id),
      axialByLevel: all,
      density,
    };
  }
}

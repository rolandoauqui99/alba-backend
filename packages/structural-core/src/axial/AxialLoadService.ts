import {buildingMassProperties,type BuildingWeightResult,type FloorWeightResult} from '@app-alba/analysis-core';
import {wallExternalPlanAreas} from '../metering/WallExternalPlanAreas.js';
import {MasonryVerificationUnitsAdapter} from "../verification/MasonryVerificationUnitsAdapter.js";
import type {
  DensityRuleInput,
  ServiceLoadRow,
} from "../verification/MasonryVerificationEngine.js";
import {
  BuildingWeightService,
  RotationalMassInertia,
  Polygon,
  toRing,
  EndElementDetector,
  computeLocalFrame,
  type AreaWeightItem,
  type BuildingCenterOfMassOptions,
  type BuildingCenterOfMassResult,
  type FloorCenterOfMassResult,
  type FloorMassContribution,
  type FloorMassGeometryLoadResult,
  type TributaryAnalysisResult,
  type RawGeometry,
} from "@app-alba/analysis-core";
import type { GeometryQuery } from "@app-alba/analysis-core";
import {
  aggregateWallWeights,
  compareMeteringSupports,
  type MeteringSupport,
} from "../metering/WallWeightAggregation.js";

export interface RoofParapetLoad {
  name: string;
  /** Wall receiving this length of parapet; lengths assigned to different walls must not overlap. */
  wallTag: string;
  length: number;
  height: number;
  thickness: number;
  /** kN/m3. Omit to inherit masonry specific weight. */
  weightPerVolume?: number;
  /** Optional coating on both faces; metres. Omit to exclude it. */
  plasterThickness?: number;
  /** Original CAD coordinates in metres; omit for a parapet centred on its supporting wall. */
  centroid?: { x: number; y: number };
}

export interface AxialVerificationOptions {
  enabled: boolean;
  /** Optional explicit gross typical-plan area and seismic factors for density verification. */
  density?: Omit<DensityRuleInput,'walls'|'floorArea'> & {floorAreaM2:number};
  /** Characteristic masonry strength, kN/m2 internally. Zero means pending input, never a passing check. */
  fm: number;
  /** Independent roof finishes; typical-floor area items are not inherited at the roof. */
  roofAreaWeights?: readonly Omit<AreaWeightItem, "levels">[];
  /** Explicit roof service live load; omitted means no additional roof action. */
  roofLiveLoadPerArea?: number;
  /**
   * Concrete placas among the walls, by handle, with their Ec/Em: no E.070 masonry check is made on them, and the
   * density counts them with their thickness amplified by Ec/Em (E.070 7.1.2b).
   */
  placas?: Readonly<Record<string, number>>;
  /** The storeys of the walls that are not on all of them: checked only where they stand. */
  objectLevels?: Readonly<Record<string, readonly string[]>>;
}

/** E.070 length includes real end confinements, independently of their excluded metering weight. */
export function axialWallLengths(
  loaded: FloorMassGeometryLoadResult,
  columns: RawGeometry[],
  tolerance: number,
): ReadonlyMap<string, number> {
  return new Map(
    loaded.geometry.walls.map((wall) => {
      const frame = computeLocalFrame(wall.geometry);
      const ends = EndElementDetector.findAtEnds(
        wall.geometry,
        columns,
        tolerance,
        frame,
      );
      return [
        wall.geometry.handle,
        Math.max(frame.refBox.xMax, ...ends.map((e) => e.localXMax)) -
          Math.min(frame.refBox.xMin, ...ends.map((e) => e.localXMin)),
      ];
    }),
  );
}

function floorResult(base:FloorWeightResult,contributions:FloorMassContribution[]):FloorWeightResult {
 return {strategy:base.strategy,liveLoadFactor:base.liveLoadFactor,warnings:base.warnings,contributions,totalWeight:contributions.reduce((sum,c)=>sum+c.weight,0)};
}

/** Explicit permanent roof loads, owned by walls; no fictitious analytical section area is used. */
/** The weight of a load on the roof (kN): its volume by its specific weight, and its plaster on both faces. */
export function roofParapetWeight(item: RoofParapetLoad, weights: { masonry: number; plaster: number }): number {
  const volume = item.length * item.thickness * item.height;
  return volume * (item.weightPerVolume ?? weights.masonry) + 2 * item.length * item.height * (item.plasterThickness ?? 0) * weights.plaster;
}

export function parapetContributions(
  items: readonly RoofParapetLoad[],
  loaded: FloorMassGeometryLoadResult,
  weights: { masonry: number; plaster: number },
): FloorMassContribution[] {
  return items.flatMap((item) => {
    const wall = loaded.geometry.walls.find(
      (wall) => wall.tag?.toUpperCase() === item.wallTag.trim().toUpperCase(),
    );
    if (!wall)
      throw new Error(
        `Parapeto ${item.name}: no existe el muro ${item.wallTag}.`,
      );
    const gamma = item.weightPerVolume ?? weights.masonry;
    if (
      !item.name.trim() ||
      [item.length, item.height, item.thickness, gamma].some(
        (v) => !Number.isFinite(v) || v <= 0,
      ) ||
      (item.plasterThickness !== undefined &&
        (!Number.isFinite(item.plasterThickness) ||
          item.plasterThickness < 0)) ||
      (item.centroid &&
        (!Number.isFinite(item.centroid.x) ||
          !Number.isFinite(item.centroid.y)))
    ) {
      throw new Error(
        `Parapeto ${item.name}: dimensiones y peso especifico deben ser positivos.`,
      );
    }
    const p = new Polygon(toRing(wall.geometry));
    const common = {
      kind: "area-load" as const,
      sourceHandle: wall.geometry.handle,
      sourceTag: wall.tag,
      centroid: item.centroid ?? { x: p.Cx(), y: p.Cy() },
      planArea: item.length * item.thickness,
    };
    const volume = item.length * item.thickness * item.height;
    const contributions: FloorMassContribution[] = [
      {
        ...common,
        itemName: "Parapetos",
        volume,
        specificWeight: gamma,
        weight: volume * gamma,
      },
    ];
    if (item.plasterThickness)
      contributions.push({
        ...common,
        itemName: "Tarrajeo de parapetos",
        weight:
          2 *
          item.length *
          item.height *
          item.plasterThickness *
          weights.plaster,
      });
    return contributions;
  });
}

/** Used by both seismic and service metering: permanent parapet weight is included once, at the roof. */
export function addRoofPermanentLoads(mass:BuildingCenterOfMassResult,extra:readonly FloorMassContribution[]):BuildingCenterOfMassResult;
export function addRoofPermanentLoads(mass:BuildingWeightResult,extra:readonly FloorMassContribution[]):BuildingWeightResult;
export function addRoofPermanentLoads(mass:BuildingWeightResult,extra:readonly FloorMassContribution[]):BuildingWeightResult {
 if(!extra.length)return mass;
 const levels=mass.levels.map((level,i)=>i===mass.levels.length-1?{...level,result:floorResult(level.result,[...level.result.contributions,...extra])}:level);
 const weights={levels,totalWeight:levels.reduce((s,l)=>s+l.result.totalWeight,0),warnings:mass.warnings};
 return 'centerOfMass' in mass?buildingMassProperties(weights):weights;
}

export class AxialLoadService {
  static async calculate(
    query: GeometryQuery,
    prepared: {
      loaded: FloorMassGeometryLoadResult;
      tributary: TributaryAnalysisResult;
    },
    building: BuildingCenterOfMassOptions,
    supports: readonly MeteringSupport[],
    options: AxialVerificationOptions,
    roofLoads: readonly FloorMassContribution[] = [],
    verificationLengths?: ReadonlyMap<string, number>,
    verifyAxial=true,
  ) {
    if (!Number.isFinite(options.fm) || options.fm < 0)
      throw new Error(
        "axial.fm debe ser no negativo; 0 indica dato pendiente.",
      );
    const roofIndex = building.levels.length - 1;
    // The last storey's slab is the roof: with a live load of its own, it carries that one alone, added below as the
    // roof's surface, and not the typical floor's besides.
    const roofLiveGiven = options.roofLiveLoadPerArea !== undefined;
    const physical = await BuildingWeightService.calculate(
      query, { ...building, levels: roofLiveGiven ? building.levels.map((level, index) => index === roofIndex ? { ...level, liveLoadPerArea: 0 } : level) : building.levels, metering: { type: "axial" } }, prepared,
    );
    const lastPhysical = physical.levels[roofIndex]!;
    const roofContributions = [...roofLoads];
    const roofLiveLoad = options.roofLiveLoadPerArea ?? 0;
    if (!Number.isFinite(roofLiveLoad) || roofLiveLoad < 0)
      throw new RangeError("roofLiveLoadPerArea must be finite and non-negative.");
    if (roofLiveLoad > 0 || options.roofAreaWeights?.some(item => item.enabled !== false)) {
      // Reuse the same metering engine on the same prepared geometry; retain only
      // explicitly configured surface actions, never a second slab or solera.
      const roofSurface = await BuildingWeightService.calculate(query, {
        ...building,
        levels: [{ ...building.levels[roofIndex]!, liveLoadPerArea: roofLiveLoad }],
        areaWeights: (options.roofAreaWeights ?? []).map(item => ({...item, levels: [lastPhysical.id]})),
        // The stairs are the physical storey's, already metered there.
        wallCoatings: [], stairs: [], metering: {type: "axial"},
      }, prepared);
      roofContributions.push(...roofSurface.levels[0]!.result.contributions.filter(
        item => item.kind === "area-load" || item.kind === "live-load",
      ));
    }
    const whole = addRoofPermanentLoads(physical, roofContributions);
    const last = whole.levels[roofIndex]!;
    let roofId = "Azotea";
    while (whole.levels.some((level) => level.id === roofId))
      roofId += " (cubierta)";
    const mass: BuildingWeightResult = {
      ...whole,
      levels: [
        ...whole.levels.slice(0, roofIndex),
        {
          ...last,
          result: floorResult(
            last.result,
            lastPhysical.result.contributions,
          ),
        },
        {
          ...last,
          id: roofId,
          index: roofIndex + 1,
          wallHeight: 0,
          effectiveVerticalHeight: 0,
          result: floorResult(
            last.result,
            roofContributions,
          ),
        },
      ],
    };
    const metering = aggregateWallWeights(mass, prepared.tributary, supports);
    for (const row of metering.filter((row) => row.levelId === roofId)) {
      // The roof surface reuses the last slab geometry; count the physical area only once.
      row.tributaryArea = 0;
    }
    return this.verifyMetered({mass,metering,roofId},building,supports,options,prepared.loaded,verificationLengths,verifyAxial);
  }

  /** Consumes existing service weights; never partitions geometry or recalculates weight. */
  static verifyMetered(
    metered:{mass:BuildingWeightResult;metering:ReturnType<typeof aggregateWallWeights>;roofId:string},
    building:{levels:readonly {id:string;wallHeight:number}[]},
    supports:readonly MeteringSupport[],options:AxialVerificationOptions,
    loaded:FloorMassGeometryLoadResult,verificationLengths?:ReadonlyMap<string,number>,verifyAxial=true,
  ) {
    const {mass,metering,roofId}=metered;
    // Frame members own weight in the metering; the E.070 checks are of walls alone.
    supports=supports.filter(s=>s.category==='Muros X'||s.category==='Muros Y');
    const last=building.levels[building.levels.length-1]!;
    const engine = new MasonryVerificationUnitsAdapter();
    const placas = new Map(Object.entries(options.placas ?? {}));
    const all = [...supports]
      .sort(compareMeteringSupports)
      .map((s) => ({
        id: s.handle,
        tag: s.tag,
        direction: s.category === "Muros X" ? ("x" as const) : ("y" as const),
        length: verificationLengths?.get(s.handle) ?? s.length,
        thickness: s.thickness,
      }));
    const walls = all.filter((wall) => !placas.has(wall.id));
    const transformedWalls = all.filter((wall) => placas.has(wall.id)).map((wall) => ({ ...wall, thickness: wall.thickness * placas.get(wall.id)! }));
    const loads: ServiceLoadRow[] = building.levels.flatMap((level) =>
      supports.filter((s) => !placas.has(s.handle) && (!options.objectLevels?.[s.handle] || options.objectLevels[s.handle]!.includes(level.id))).map((s) => {
        const rows = metering.filter(
          (row) =>
            row.handle === s.handle &&
            (row.levelId === level.id ||
              (level.id === last.id && row.levelId === roofId)),
        );
        return {
          wallId: s.handle,
          levelId: level.id,
          deadLoad: rows.reduce(
            (sum, row) => sum + row.total - row.liveWeight,
            0,
          ),
          liveLoad: rows.reduce((sum, row) => sum + row.liveWeight, 0),
          tributaryArea: rows.reduce(
            (sum, row) => sum + row.tributaryArea,
            0,
          ),
        };
      }),
    );
    const verification = verifyAxial ? engine.verify({
      levels: building.levels.map((level) => ({
        id: level.id,
        clearHeight: level.wallHeight,
        walls: walls.filter((wall) => !options.objectLevels?.[wall.id] || options.objectLevels[wall.id]!.includes(level.id)),
      })),
      loads,
      fm: options.fm,
      ...(options.density ? { density:{...options.density,floorArea:options.density.floorAreaM2,...(transformedWalls.length?{transformedWalls}:{})} } : {}),
    },{force:"kN",length:"m"}) : {axial:[],axialByLevel:[],density:[]};
    const externalAreas=wallExternalPlanAreas(loaded);
    const mapCheck = (row: (typeof verification.axial)[number]) => {
      const support = supports.find((s) => s.handle === row.wall.id)!;
      return {
        ...support,
        length: row.wall.length,
        levelId: row.levelId,
        height: row.clearHeight,
        area: row.wall.length * row.wall.thickness,
        dead: row.deadLoad,
        live: row.liveLoad,
        total: row.deadLoad + row.liveLoad,
        fm: options.fm,
        stress: row.stress,
        allowable:
          row.allowable === null ? undefined : row.allowable,
        utilization: row.utilization ?? undefined,
        status:
          row.status === "NOT_EVALUATED"
            ? "DEFINIR fm"
            : row.status === "PASS"
              ? "CUMPLE"
              : "NO CUMPLE",
        result: row.report,
        ...(row.procedure ? {procedure:row.procedure} : {}),
        externalPlanArea: externalAreas.get(row.wall.id) ?? 0,
        accumulatedExternalPlanArea: building.levels.slice(building.levels.findIndex(level=>level.id===row.levelId)).reduce(sum=>sum+(externalAreas.get(row.wall.id)??0),0),
        tributaryArea: row.tributaryArea,
        accumulatedTributaryArea: row.accumulatedArea,
      };
    };
    const checks = verification.axial.map(mapCheck),
      checksByLevel = verification.axialByLevel.map(mapCheck);

    return {
      mass,
      metering,
      checks,
      checksByLevel,
      density: verification.density,
      totalDead: metering.reduce((sum,row)=>sum+row.total-row.liveWeight,0),
      totalLive: metering.reduce((sum,row)=>sum+row.liveWeight,0),
      roofId,
    };
  }
}
export type AxialLoadResult = Awaited<
  ReturnType<typeof AxialLoadService.calculate>
>;

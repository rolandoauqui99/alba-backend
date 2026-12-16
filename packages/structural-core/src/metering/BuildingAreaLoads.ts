import type {
  AreaWeightItem,
  BuildingCenterOfMassOptions,
} from "@app-alba/analysis-core";
/** Typical-floor finishes are not silently inherited at the roof. Shared by service/seismic consumers. */
export function resolveBuildingAreaLoads(
  building: Pick<BuildingCenterOfMassOptions, "levels" | "areaWeights">,
  roofItems: readonly Omit<AreaWeightItem, "levels">[] = [],
): AreaWeightItem[] {
  return building.levels.flatMap((level, index) =>
    index === building.levels.length - 1
      ? roofItems.map((item) => ({ ...item, levels: [level.id] }))
      : (building.areaWeights ?? [])
          .filter((item) => !item.levels || item.levels.includes(level.id))
          .map((item) => ({ ...item, levels: [level.id] })),
  );
}

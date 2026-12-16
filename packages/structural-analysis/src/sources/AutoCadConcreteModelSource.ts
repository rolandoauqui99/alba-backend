import type { GeometryQuery, GeometrySelector } from "@app-alba/analysis-core";
import {
  ConcreteFrameAssembler,
  ConcretePropertyResolver,
  type ConcreteConfiguration,
  type PhysicalConcreteMember,
  type ConcreteFrameModel,
} from "@app-alba/structural-core/concrete/ConcreteFrameModel";
export interface ConcreteAxisSource {
  selector: GeometrySelector;
  layer: string;
  level: string;
  role: "beam" | "column";
  /** Optional elevation added to the native 3D axis. */
  elevationOffset?: number;
}
/** Reads explicitly drawn analytical axes; does not infer axes from section contours. */
export class AutoCadConcreteModelSource {
  async load(
    query: GeometryQuery,
    sources: readonly ConcreteAxisSource[],
    configuration: ConcreteConfiguration,
  ): Promise<ConcreteFrameModel> {
    const members: PhysicalConcreteMember[] = [];
    for (const source of sources) {
      const geometries = await source.selector.resolve(query);
      const labels = await query.getTagsByHandles(
        geometries.map((g) => g.handle),
      );
      if (!source.level.trim() || !source.layer.trim())
        throw new Error("Specify layer and level for every source");
      const offset = source.elevationOffset ?? 0;
      if (!Number.isFinite(offset)) throw new Error("Invalid elevation offset");
      for (const g of geometries) {
        if (g.closed || g.points.length !== 2)
          throw new Error(
            `Concrete axis ${g.handle}: draw an open two-point axis`,
          );
        const tag = labels[g.handle];
        if (!tag)
          throw new Error(`Concrete axis ${g.handle}: missing stable tag`);
        const start = { ...g.points[0]!, z: g.points[0]!.z + offset },
          end = { ...g.points[1]!, z: g.points[1]!.z + offset };
        members.push({
          id: `${tag}:${source.level}`,
          tag,
          layer: source.layer,
          level: source.level,
          role: source.role,
          start,
          end,
          sourceHandle: g.handle,
        });
      }
    }
    if (!members.length) throw new Error("No concrete frame axes selected");
    const resolved = new ConcretePropertyResolver().resolve(
      members,
      configuration,
    );
    return new ConcreteFrameAssembler().assemble(
      resolved,
      configuration.tolerance,
    );
  }
}

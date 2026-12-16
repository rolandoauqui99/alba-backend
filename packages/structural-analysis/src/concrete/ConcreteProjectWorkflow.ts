import type {StructuralUnitSelection} from '@app-alba/structural-core/units/StructuralModelUnits';
import { mkdir, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import type { GeometryQuery } from "@app-alba/analysis-core";
import { ConcreteModelPlacement } from "@app-alba/structural-core/concrete/ConcreteModelPlacement";
import type { ModelPlacementOptions } from "@app-alba/structural-core/geometry/ModelCoordinatePlacement";
import {
  ConcreteBoundaryAssembler,
  type ConcreteAnalysisOptions,
  type ConcreteAnalysisModel,
} from "@app-alba/structural-core/concrete/ConcreteAnalysisModel";
import type { ConcreteConfiguration } from "@app-alba/structural-core/concrete/ConcreteFrameModel";
import {
  AutoCadConcretePlanSource,
  type ConcretePlanLevel,
} from "../sources/AutoCadConcretePlanSource.js";
export interface ConcreteProjectOptions {
  /** Required by CSI integration; the numerical model does not own unit metadata. */
  unitContext?:StructuralUnitSelection;
  properties: ConcreteConfiguration;
  levels: readonly ConcretePlanLevel[];
  analysis: ConcreteAnalysisOptions;
  outputDirectory: string;
  engine: "opensees" | "etabs" | "sap2000";
  mode: "prepare" | "model" | "analyze";
  /** Defaults to a local origin at (0,0,0). false explicitly preserves CAD coordinates. */
  placement?: ModelPlacementOptions | false;
  csi?: { sectionDefinition: "general" | "section-designer" };
}
/** Orchestrates independent source, properties, topology, boundaries and engine adapters. */
export class ConcreteProjectWorkflow {
  async prepare(query: GeometryQuery, options: ConcreteProjectOptions) {
    const geometry = await new AutoCadConcretePlanSource().load(
      query,
      options.levels,
      options.properties,
    );
    const model = new ConcreteBoundaryAssembler().assemble(
      geometry,
      options.analysis,
      options.properties.tolerance,
    );
    return options.placement === false
      ? model
      : new ConcreteModelPlacement().place(
          model,
          options.placement ?? { origin: { x: 0, y: 0, z: 0 } },
        );
  }
  async run(query: GeometryQuery, options: ConcreteProjectOptions) {
    if(options.engine!=="opensees"&&options.mode!=="prepare"&&!options.unitContext)throw new TypeError("CSI integration requires explicit ConcreteProjectOptions.unitContext");
    const model = await this.prepare(query, options),
      folder = resolve(options.outputDirectory);
    await mkdir(folder, { recursive: true });
    await writeFile(
      join(folder, "model-placement.json"),
      JSON.stringify(model.placement ?? { mode: "cad-coordinates" }, null, 2),
    );
    await writeFile(
      join(folder, "concrete-model.json"),
      JSON.stringify(model, null, 2),
    );
    await writeFile(
      join(folder, "assignments.json"),
      JSON.stringify(
        model.frames.map((f) => ({
          element: f.id,
          physical: f.physical.id,
          level: f.physical.level,
          tag: f.physical.tag,
          sourceHandle: f.physical.sourceHandle,
          section: f.physical.sectionId,
          material: f.physical.section.material,
          rotationDegrees: f.physical.rotationDegrees,
          modifiers: f.physical.modifiers,
          rules: f.physical.appliedRules,
          jointOffsets: f.jointOffsets,
          physicalStart: f.physical.start,
          physicalEnd: f.physical.end,
        })),
        null,
        2,
      ),
    );
    if (options.mode === "prepare") return { model };
    let results: unknown;
    if (options.engine === "opensees") {
      if (options.mode === "model") return { model };
      const { OpenSeesConcreteStrategy } =
        await import("@app-alba/opensees-engine");
      results = await new OpenSeesConcreteStrategy().analyze(model);
    } else {
      const { connectToEtabs, connectToSap2000 } = await import("csi-ts");
      const { CsiConcreteStrategy } = await import("@app-alba/csi-engine");
      const client =
        options.engine === "etabs"
          ? await connectToEtabs()
          : await connectToSap2000();
      try {
        const strategy = new CsiConcreteStrategy(
          client,
          options.engine,
          join(
            folder,
            options.engine === "etabs" ? "concrete.edb" : "concrete.sdb",
          ),
          {...options.csi,units:options.unitContext!},
        );
        results =
          options.mode === "model"
            ? await strategy.createModel(model)
            : await strategy.analyze(model);
      } finally {
        client.close();
      }
    }
    await writeFile(
      join(folder, "concrete-results.json"),
      JSON.stringify(
        results,
        (_key, v) => (v instanceof Map ? Object.fromEntries(v) : v),
        2,
      ),
    );
    return { model, results };
  }
}

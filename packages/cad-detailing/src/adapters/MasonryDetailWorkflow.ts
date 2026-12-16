import type { UnitFor } from "@app-alba/engineering-units";
import type { DesignDetailSource, DesignResultDocument, } from "@app-alba/masonry-design-integration";
import type { DrawingOptions, DrawingScene, PlanPlacement, } from "../core/types.js";
import { DetailDrawingGenerator } from "../core/DetailDrawingGenerator.js";
import { MasonryResultsAdapter } from "./MasonryResultsAdapter.js";
/** Input adaptation and drawing generation compose through a numeric boundary, not a solver. */
export class MasonryDetailWorkflow {
    constructor(private readonly adapter = new MasonryResultsAdapter(), private readonly generator = new DetailDrawingGenerator()) { }
    prepare(sources: readonly DesignDetailSource[], drawingUnit: UnitFor<"length">, options: DrawingOptions, placements: ReadonlyMap<string, PlanPlacement> = new Map()): DrawingScene {
        return this.generator.generate(sources.map((source) => {
            const key = JSON.stringify([
                source.solution.demands.element.levelId,
                source.solution.demands.element.kind,
                source.solution.demands.element.id,
            ]);
            return this.adapter.fromSource(source, drawingUnit, placements.get(key));
        }), options);
    }
    prepareDocuments(documents: readonly DesignResultDocument[], drawingUnit: UnitFor<"length">, options: DrawingOptions, alternatives: readonly number[] = [], placements: ReadonlyMap<string, PlanPlacement> = new Map()): DrawingScene {
        return this.prepare(documents.map((d, i) => this.adapter.sourceFromDocument(d, alternatives[i] ?? 0)), drawingUnit, options, placements);
    }
}

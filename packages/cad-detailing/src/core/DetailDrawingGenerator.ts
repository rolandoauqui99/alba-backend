import { validateMember } from "./DetailGeometryValidator.js";
import type { DetailMember, DrawingOptions, DrawingScene, DetailView, ViewKind, } from "./types.js";
import { SectionViewGenerator, ProfileViewGenerator, PlanViewGenerator, ConstructionViewGenerator, assemblyView, type ViewGenerator, } from "./ViewGenerators.js";
import { LayoutPlanner } from "./LayoutPlanner.js";
import { sceneBounds } from "./graphics.js";
/** Composes view generators; no design, code, unit or CAD-host dependency. */
export class DetailDrawingGenerator {
    private readonly generators: ReadonlyMap<ViewKind, ViewGenerator>;
    constructor(generators: readonly ViewGenerator[] = [
        new PlanViewGenerator(),
        new ProfileViewGenerator(),
        new SectionViewGenerator(),
        new ConstructionViewGenerator(),
    ], private readonly layout = new LayoutPlanner()) {
        this.generators = new Map(generators.map((g) => [g.kind, g]));
    }
    generate(members: readonly DetailMember[], options: DrawingOptions): DrawingScene {
        if (!options.id.trim() || !members.length || !options.views.length)
            throw new Error("Drawing id, members and views are required");
        for (const n of [
            options.textHeight,
            options.gap,
            options.rowWidth,
            options.dimensionOffset,
            ...Object.values(options.scales),
        ])
            if (!Number.isFinite(n) || n <= 0)
                throw new RangeError("Positive finite drawing sizes/scales required");
        if (!Number.isInteger(options.maxPrimitives) || options.maxPrimitives < 1)
            throw new RangeError("Invalid primitive limit");
        for (const value of Object.values(options.elementScales ?? {}))
            for (const scale of Object.values(value))
                if (!Number.isFinite(scale) || scale <= 0)
                    throw new RangeError('Invalid element view scale');
        for (const style of Object.values(options.appearance ?? {}))
            if (!Number.isFinite(style.width) || style.width <= 0 || style.dash?.some(n => !Number.isFinite(n) || n <= 0))
                throw new RangeError('Invalid graphic appearance');
        const ids = new Set<string>(), diagnostics: string[] = [], views: DetailView[] = [];
        for (const m of members) {
            validateMember(m);
            if (ids.has(m.id))
                throw new Error("Duplicate drawing member " + m.id);
            ids.add(m.id);
            for (const kind of new Set(options.views)) {
                if (kind === 'details' && !m.tie && !m.connections.length) {
                    diagnostics.push('Elemento ' + m.label + ': no se suministraron ganchos ni conexiones para una vista constructiva.');
                    continue;
                }
                const generator = this.generators.get(kind);
                if (!generator)
                    throw new Error("No generator for " + kind);
                views.push(generator.generate(m, options));
            }
        }
        if (options.views.includes("plan")) {
            const view = assemblyView(members, options);
            if (view)
                views.unshift(view);
            if (members.some((m) => !m.placement))
                diagnostics.push("Planta de conjunto: solo se incluyen elementos con ubicacion real suministrada; las otras plantas son locales.");
        }
        if (!views.length)
            throw new Error("No supplied geometry for the requested views");
        const placed = this.layout.place(views, options.rowWidth, options.gap), primitives = placed.flatMap((v) => v.primitives);
        if (primitives.length > options.maxPrimitives)
            throw new RangeError("Drawing exceeds configured primitive limit");
        if (new Set(primitives.map((p) => p.id)).size !== primitives.length)
            throw new Error("Duplicate graphic identity");
        for (const v of placed)
            if (v.bounds.max.x - v.bounds.min.x > options.rowWidth)
                diagnostics.push("Vista " +
                    v.memberId +
                    "/" +
                    v.kind +
                    " excede el ancho de fila; se conserva su escala.");
        return {
            schema: "cad-detail-scene/1",
            id: options.id,
            views: placed,
            primitives,
            bounds: sceneBounds(primitives),
            diagnostics,
            ...(options.appearance ? { appearance: options.appearance } : {}),
        };
    }
}

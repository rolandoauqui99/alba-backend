import { readFile, mkdir, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { AutoCad, APoint, type LayerDefinition } from "cad-ts";
import type { UnitFor } from "@app-alba/engineering-units";
import { readDrawingLengthUnit, type DesignResultDocument, } from "@app-alba/masonry-design-integration";
import { MasonryDetailWorkflow } from "./adapters/MasonryDetailWorkflow.js";
import { defaultDetailOptions, detailFormatter, } from "./adapters/DetailPresentation.js";
import { CadTsDrawingAdapter, defaultDetailLayers, type DetailLayers, type CadRenderOptions, } from "./adapters/CadTsDrawingAdapter.js";
import { SvgSceneRenderer } from "./core/SvgSceneRenderer.js";
import type { DrawingOptions, PlanPlacement, Point } from "./core/types.js";
interface Configuration {
    cad?: Partial<Omit<CadRenderOptions, "layers" | "insertion">>;
    drawing?: Partial<Omit<DrawingOptions, "formatter" | "id">>;
    displayUnit?: UnitFor<"length">;
    decimals?: number;
    layers?: Partial<DetailLayers>;
    placements?: Readonly<Record<string, PlanPlacement>>;
    insertion?: Point;
}
/** Entry point for the existing APP-ALBA command-line flow; no Electron dependency. */
async function main() {
    const args = process.argv.slice(2), values = new Map<string, string[]>();
    let live = false;
    for (let i = 0; i < args.length; i++) {
        const key = args[i]!;
        if (key === "--cad") {
            live = true;
            continue;
        }
        if (key === "--help") {
            console.log("details:draw --input resultado.json [--input otro.json] --id detalle-estable --output carpeta (--drawing-unit mm | --cad) [--config dibujo.json] [--alternative 0,0]");
            return;
        }
        if (![
            "--input",
            "--id",
            "--output",
            "--drawing-unit",
            "--config",
            "--alternative",
        ].includes(key) ||
            !args[i + 1] ||
            args[i + 1]!.startsWith("--"))
            throw new Error("Invalid argument " + key);
        values.set(key, [...(values.get(key) ?? []), args[++i]!]);
    }
    const required = (key: string) => {
        const value = values.get(key)?.[0];
        if (!value)
            throw new Error("Required " + key + "; use --help");
        return value;
    }, inputs = values.get("--input");
    if (!inputs?.length)
        throw new Error("Required --input");
    const id = required("--id"), out = resolve(required("--output")), configPath = values.get("--config")?.[0], configuration: Configuration = configPath
        ? JSON.parse(await readFile(resolve(configPath), "utf8"))
        : {}, documents = await Promise.all(inputs.map(async (file) => JSON.parse(await readFile(resolve(file), "utf8")) as DesignResultDocument)), alternatives = (values.get("--alternative")?.[0] ?? "")
        .split(",")
        .filter(Boolean)
        .map(Number);
    const cad = live ? new AutoCad({ requestTimeoutMs: 0 }) : undefined;
    try {
        if (cad)
            await cad.connect();
        const session = cad ? await cad.currentDocument() : undefined, target = session
            ? await readDrawingLengthUnit(() => session.doc.call<number>("GetVariable", "INSUNITS"))
            : (required("--drawing-unit") as UnitFor<"length">);
        const defaults = defaultDetailOptions(id, target), options: DrawingOptions = {
            ...defaults,
            ...configuration.drawing,
            scales: { ...defaults.scales, ...configuration.drawing?.scales },
            id,
            formatter: detailFormatter(target, configuration.displayUnit ?? "mm", configuration.decimals ?? 2),
        }, placements = new Map(Object.entries(configuration.placements ?? {})), scene = new MasonryDetailWorkflow().prepareDocuments(documents, target, options, alternatives, placements);
        await mkdir(out, { recursive: true });
        await writeFile(join(out, "details.scene.json"), JSON.stringify({ drawingUnit: target, scene }, null, 2), "utf8");
        await writeFile(join(out, "details.svg"), new SvgSceneRenderer().render(scene), "utf8");
        if (session) {
            let insertion = configuration.insertion;
            if (!insertion) {
                const p = await session.utility.call<[
                    number,
                    number,
                    number
                ]>("GetPoint", new APoint(0, 0, 0), "Selecciona el punto de insercion de los detalles: ");
                if (Math.abs(p[2]) > Number.EPSILON)
                    throw new Error("Select an insertion point in WCS Z=0");
                insertion = { x: p[0], y: p[1] };
            }
            const result = await new CadTsDrawingAdapter().draw(session, scene, {
                ...configuration.cad,
                insertion,
                layers: { ...defaultDetailLayers(), ...configuration.layers },
            });
            await writeFile(join(out, "details.cad.json"), JSON.stringify(result, null, 2), "utf8");
            console.log("AutoCAD: " +
                result.handles.length +
                " insercion; reemplazadas " +
                result.replaced);
        }
        console.log(scene.views.length +
            " vistas; " +
            scene.primitives.length +
            " entidades. " +
            out);
        for (const diagnostic of scene.diagnostics)
            console.log(diagnostic);
    }
    finally {
        await cad?.close();
    }
}
main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
});

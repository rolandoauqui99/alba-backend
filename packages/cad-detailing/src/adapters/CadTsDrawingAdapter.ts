import { APoint, type AutoCadObject } from "cad-ts";
import { createHash } from "node:crypto";
import type { CadSession, LayerDefinition, BlockGeometryCommand } from "cad-ts";
import type { DrawingScene, Point, Primitive, Role } from "../core/types.js";
export type DetailLayers = Readonly<Record<Role, LayerDefinition>>;
export function defaultDetailLayers(): DetailLayers {
    return {
        titles: { name: 'DET_TITULOS', color: 7 }, symbols: { name: 'DET_SIMBOLOS', color: 7 }, schedule: { name: 'DET_CUADROS', color: 7 }, hidden: { name: 'DET_OCULTAS', color: 8 },
        concrete: { name: "DET_CONCRETO", color: 7 },
        steel: { name: "DET_ACERO", color: 1 },
        ties: { name: "DET_ESTRIBOS", color: 3 },
        axes: { name: "DET_EJES", color: 8 },
        dimensions: { name: "DET_COTAS", color: 4 },
        labels: { name: "DET_TEXTOS", color: 7 },
    };
}
export interface CadRenderOptions {
    readonly insertion: Point;
    readonly layers: DetailLayers;
    readonly lineweights?: Readonly<Partial<Record<Role, number>>>;
    readonly linetypes?: Readonly<Partial<Record<Role, string>>>;
    readonly textStyle?: string;
    readonly dimensionStyle?: string;
}
export interface CadRenderResult {
    readonly drawingId: string;
    readonly blockName: string;
    readonly handles: readonly string[];
    readonly replaced: number;
    readonly nativeEntities: number;
    readonly diagnostics: readonly string[];
}
const hash = (s: string) => createHash("sha256").update(s).digest("hex");
/** Owns only native translation and atomic replacement. Geometry/annotations are already prepared. */
export class CadTsDrawingAdapter {
    private static readonly queues = new WeakMap<object, Map<string, Promise<unknown>>>();
    async draw(session: CadSession, scene: DrawingScene, options: CadRenderOptions): Promise<CadRenderResult> {
        const cad = session.documentId ? session : await session.currentDocument(), key = JSON.stringify([cad.documentId, scene.id]);
        let queue = CadTsDrawingAdapter.queues.get(cad.connectionIdentity);
        if (!queue) {
            queue = new Map();
            CadTsDrawingAdapter.queues.set(cad.connectionIdentity, queue);
        }
        const pending = (queue.get(key) ?? Promise.resolve())
            .catch(() => { })
            .then(() => this.drawScoped(cad, scene, options));
        queue.set(key, pending);
        try {
            return await pending;
        }
        finally {
            if (queue.get(key) === pending)
                queue.delete(key);
        }
    }
    private async drawScoped(session: CadSession, scene: DrawingScene, options: CadRenderOptions): Promise<CadRenderResult> {
        if (scene.schema !== "cad-detail-scene/1" ||
            !scene.id ||
            !scene.primitives.length)
            throw new Error("Invalid/empty CAD detail scene");
        if (![options.insertion.x, options.insertion.y].every(Number.isFinite))
            throw new Error("Invalid insertion point");
        const cad = session.documentId ? session : await session.currentDocument();
        const geometry: BlockGeometryCommand[] = [];
        const dimensions: {
            index: number;
            p: Extract<Primitive, {
                kind: 'dimension';
            }>;
        }[] = [];
        for (const p of scene.primitives) {
            if (p.kind === 'dimension')
                dimensions.push({ index: geometry.length, p });
            geometry.push(this.command(p, options.layers));
            if ((p.kind === 'circle' || p.kind === 'polyline') && p.filled) {
                const points = p.kind === 'polyline' ? p.points : Array.from({ length: 32 }, (_, i) => ({ x: p.center.x + p.radius * Math.cos(i * Math.PI / 16), y: p.center.y + p.radius * Math.sin(i * Math.PI / 16) }));
                geometry.push({ type: 'hatch', boundaries: [points], pattern: 'SOLID', scale: 1, angle: 0, layer: options.layers[p.role] });
            }
        }
        const prefix = "DTL_" + hash(scene.id).slice(0, 24) + "_", name = prefix + hash(JSON.stringify([geometry, scene.primitives.filter(p => p.kind === 'dimension'), options.textStyle, options.dimensionStyle])).slice(0, 24);
        // Ownership is in deterministic block names, not structural TAGENTITY metadata.
        await cad.doc.set({ ActiveSpace: 1 });
        const old = await cad.selection.select({
            mode: "all",
            types: ["INSERT"],
            dxf: [{ code: 2, value: prefix + "*" }],
        });
        if (old.status === "cancelled")
            throw new Error("Detail update selection cancelled");
        if (old.entities.length > 9998)
            throw new Error("Too many previous instances to replace atomically");
        const weights: Record<Role, number> = { concrete: 35, steel: 50, ties: 30, axes: 13, dimensions: 13, labels: 18, titles: 35, symbols: 18, schedule: 13, hidden: 13, ...options.lineweights };
        for (const [role, layer] of Object.entries(options.layers)) {
            await cad.layers.create(layer);
            const object = await cad.layers.get(layer);
            await object.set({ Lineweight: weights[role as Role] });
            const linetype = options.linetypes?.[role as Role] ?? (role === 'axes' ? 'CENTER' : role === 'hidden' ? 'HIDDEN' : undefined);
            if (linetype) {
                const types = await cad.doc.get<AutoCadObject>('Linetypes');
                try {
                    await types.call('Item', linetype);
                }
                catch {
                    await types.call('Load', linetype, 'acad.lin');
                }
            }
            if (linetype)
                await object.set({ Linetype: linetype });
        }
        // Configure dimensions in an unreferenced definition before replacing the visible instance.
        // A failed preparation leaves the previous visible drawing intact.
        await cad.blocks.define(name, geometry);
        const blocks = await cad.doc.get<AutoCadObject>('Blocks'), block = await blocks.call<AutoCadObject>('Item', name);
        for (const { index, p } of dimensions) {
            const entity = await block.call<AutoCadObject>('Item', index);
            await entity.set({ ...(options.dimensionStyle ? { StyleName: options.dimensionStyle } : {}), TextOverride: p.text, LinearScaleFactor: p.measurement / Math.hypot(p.b.x - p.a.x, p.b.y - p.a.y), TextHeight: p.textHeight, ArrowheadSize: p.arrowSize, TextGap: p.textHeight * .3, ExtensionLineOffset: p.extensionOffset, ExtensionLineExtend: p.textHeight * .5, TextPosition: new APoint(p.textPosition), ...(options.textStyle ? { TextStyle: options.textStyle } : {}) });
        }
        // Define is a no-op if a content-identical block already exists. A changed design gets a new definition.
        // Creation and erasure share one native DB transaction: on failure the previous drawing survives.
        const result = await cad.transactions.execute([
            {
                kind: "draw",
                command: {
                    type: "insertBlock",
                    blockName: name,
                    position: { ...options.insertion, z: 0 },
                    scale: 1,
                    rotation: 0,
                    layer: options.layers.concrete,
                },
            },
            ...old.entities.map((e) => ({
                kind: "erase" as const,
                handle: e.handle,
            })),
        ], { undoGroup: true });
        const diagnostics = [...scene.diagnostics];
        try {
            await cad.doc.call("Regen", 1);
        }
        catch {
            diagnostics.push("El dibujo fue actualizado; regenera la vista de AutoCAD.");
        }
        return {
            drawingId: scene.id,
            blockName: name,
            handles: result.handles,
            replaced: old.entities.length,
            nativeEntities: geometry.length,
            diagnostics,
        };
    }
    private command(p: Primitive, layers: DetailLayers): BlockGeometryCommand {
        const layer = layers[p.role];
        if (!layer?.name.trim())
            throw new Error("Missing layer for " + p.role);
        switch (p.kind) {
            case 'dimension': return { type: 'dimLinear', p1: p.a, p2: p.b, dimLinePoint: p.lineA, layer };
            case "line":
                return { type: "line", p1: p.a, p2: p.b, layer };
            case "polyline":
                return { type: "polyline", points: p.points, closed: p.closed, layer };
            case "circle":
                return { type: "circle", center: p.center, radius: p.radius, layer };
            case "arc":
                return {
                    type: "arc",
                    center: p.center,
                    radius: p.radius,
                    startAngle: p.start,
                    endAngle: p.end,
                    layer,
                };
            case "text":
                return {
                    type: "text",
                    position: p.position,
                    height: p.height,
                    content: p.text,
                    layer,
                };
        }
    }
}

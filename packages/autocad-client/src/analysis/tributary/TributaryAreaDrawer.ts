import { Layer } from 'cad-ts';
import type { LayerReference } from 'cad-ts';
import { CadDrawing } from '../../cad/CadDrawing.js';
import { HatchPatterns, type HatchPattern } from '../../cad/HatchPatterns.js';
import { centroid, mainAxisAngle } from '../geometryMath.js';
import { PolygonDrawer } from '../PolygonDrawer.js';
import type { TributaryAnalysisResult, TributaryCell } from './types.js';
import { AutoCadColorAdapter, AutoCadColorPalette, type AutoCadColor } from '../../cad/AutoCadColorAdapter.js';
import { TributaryPlanDrawer, type TributaryPlanOptions, type TributaryPlanQuery } from './TributaryPlanDrawer.js';

export interface TributaryPositionOptions {
    offsetX?: number;
    offsetY?: number;
}

export interface TributaryBoundaryOptions {
    enabled?: boolean;
    layer?: LayerReference;
    color?: AutoCadColor;
    /** @deprecated Prefer color. */
    colorIndex?: AutoCadColor;
}

export interface TributaryLabelOptions {
    enabled?: boolean;
    showSupportTag?: boolean;
    layer?: LayerReference;
    color?: AutoCadColor;
    /** @deprecated Prefer color. */
    colorIndex?: AutoCadColor;
    height?: number;
    alignToLongestSide?: boolean;
    decimals?: number;
    /** Display suffix only; no area conversion. Empty string hides it. */
    unit?: string;
}

export interface TributaryHatchOptions {
    enabled?: boolean;
    layer?: LayerReference;
    pattern?: HatchPattern;
    scale?: number;
    angleDegrees?: number;
    /** Named palette or custom colors, cycled once per support. Legacy ACI numbers remain valid. */
    colors?: string | readonly AutoCadColor[];
}

/** Drawing inputs grouped by responsibility; no analysis or CSV parameters. */
export interface DrawTributaryOptions {
    position?: TributaryPositionOptions;
    boundary?: TributaryBoundaryOptions;
    labels?: TributaryLabelOptions;
    hatch?: TributaryHatchOptions;
    plan?: TributaryPlanOptions;
}

function readableTextAngle(angle: number): number {
    const halfTurn = ((angle % Math.PI) + Math.PI) % Math.PI;
    return halfTurn > Math.PI / 2 ? halfTurn - Math.PI : halfTurn;
}

/** Draws calculated cells without participating in their geometry. */
export class TributaryAreaDrawer {
    static async draw(cad: CadDrawing, result: TributaryAnalysisResult, options: DrawTributaryOptions = {}, query?: TributaryPlanQuery, formatArea?: (value: number) => string): Promise<void> {
        const { position = {}, boundary = {}, labels = {}, hatch = {} } = options;
        const adapter = new AutoCadColorAdapter();
        for(const role of [boundary,labels,hatch])if(role.layer!==undefined){
            Layer.name(role.layer);
            const color=Layer.color(role.layer);
            if(color!==undefined)adapter.resolve(color);
        }
        if (boundary.color !== undefined || boundary.colorIndex !== undefined) adapter.resolve(boundary.color ?? boundary.colorIndex!);
        if (labels.color !== undefined || labels.colorIndex !== undefined) adapter.resolve(labels.color ?? labels.colorIndex!);
        const decimals = labels.decimals ?? 3;
        if (labels.enabled && (!Number.isInteger(decimals) || decimals < 0 || decimals > 100)) {
            throw new Error('labels.decimals debe ser un entero entre 0 y 100.');
        }
        if (hatch.enabled) {
            new AutoCadColorPalette(hatch.colors ?? 'categorical');
            if (!Number.isFinite(hatch.scale ?? 1) || (hatch.scale ?? 1) <= 0
                || !Number.isFinite(hatch.angleDegrees ?? 0) || !(hatch.pattern ?? HatchPatterns.SOLID).trim()) {
                throw new Error('Indica un patron, escala positiva y angulo valido en hatch.');
            }
        }
        const cells = result.slabs.flatMap(slab => slab.cells);
        const layer = boundary.layer ?? 'AREAS_TRIBUTARIAS';
        const plan = await TributaryPlanDrawer.prepare(query, options.plan);

        if (hatch.enabled) await this.drawHatches(cad, cells, position, hatch, layer);
        if (boundary.enabled !== false) {
            await PolygonDrawer.draw(cad, cells.map(cell => cell.polygon), {
                ...position, layer, color: boundary.color ?? boundary.colorIndex ?? 7,
            });
        }
        await TributaryPlanDrawer.draw(cad, plan, position, options.plan);
        if (labels.enabled) await this.drawLabels(cad, cells, position, labels, layer, boundary.color ?? boundary.colorIndex ?? 7, formatArea);
    }

    private static async drawHatches(
        cad: CadDrawing, cells: TributaryCell[], position: TributaryPositionOptions,
        hatch: TributaryHatchOptions, boundaryLayer: LayerReference,
    ): Promise<void> {
        const layer = hatch.layer ?? Layer.name(boundaryLayer) + '_HATCH';
        const colors = new AutoCadColorPalette(hatch.colors ?? 'categorical');
        const supportColors = new Map([...new Set(cells.map(cell => cell.supportHandle))].sort()
            .map((handle, index) => [handle, colors.at(index)]));
        await cad.createLayer(layer, 7);
        // One hatch entity per support: all of its areas, across slabs, are loops of the same hatch.
        const boundaries = new Map<string, { x: number; y: number; z: number }[][]>();
        for (const cell of cells) {
            const boundary = cell.polygon.map(point => ({
                x: point.x + (position.offsetX ?? 0), y: point.y + (position.offsetY ?? 0), z: 0,
            }));
            boundaries.set(cell.supportHandle, [...(boundaries.get(cell.supportHandle) ?? []), boundary]);
        }
        for (const [handle, loops] of boundaries) {
            const color = supportColors.get(handle)!;
            await cad.hatch(loops.length === 1 ? loops[0]! : loops, hatch.pattern ?? HatchPatterns.SOLID, hatch.scale ?? 1, {
                layer, ...(typeof color === 'number' ? { colorIndex: color } : { color }), angle: (hatch.angleDegrees ?? 0) * Math.PI / 180,
            });
        }
    }

    private static async drawLabels(
        cad: CadDrawing, cells: TributaryCell[], position: TributaryPositionOptions,
        labels: TributaryLabelOptions, boundaryLayer: LayerReference, boundaryColor: AutoCadColor, formatArea?: (value: number) => string,
    ): Promise<void> {
        const layer = labels.layer ?? Layer.name(boundaryLayer) + '_AREAS';
        const unit = (labels.unit ?? 'm2').trim();
        await cad.createLayer(layer, Layer.color(layer, labels.color ?? labels.colorIndex ?? boundaryColor));
        for (const cell of cells) {
            const center = centroid(cell.polygon);
            const areaText = (formatArea ? formatArea(cell.area) : cell.area.toFixed(labels.decimals ?? 3)) + (unit ? ' ' + unit : '');
            const label = labels.showSupportTag === false ? areaText : (cell.supportTag ?? cell.supportHandle) + ': ' + areaText;
            const rotation = labels.alignToLongestSide === false ? 0 : readableTextAngle(mainAxisAngle(cell.polygon));
            await cad.text(
                { x: center.x + (position.offsetX ?? 0), y: center.y + (position.offsetY ?? 0), z: 0 },
                labels.height ?? 0.10, label, { layer, alignment: 'middle-center', rotation },
            );
        }
    }
}

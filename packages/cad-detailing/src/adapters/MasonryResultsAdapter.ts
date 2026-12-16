import { units, type UnitFor } from "@app-alba/engineering-units";
import { DesignDetailUnitsAdapter, createDesignDetailSource, type DesignDetailSource, type DesignResultDocument, } from "@app-alba/masonry-design-integration";
import type { DesignSolution } from "@rolandoauqui99/masonry-design";
import type { DetailMember, PlanPlacement } from "../core/types.js";
import { rectangle } from "../core/graphics.js";
/** This boundary alone knows the design schema and the unit adapter. */
export class MasonryResultsAdapter {
    constructor(private readonly geometry = new DesignDetailUnitsAdapter()) { }
    fromSource(source: DesignDetailSource, target: UnitFor<"length">, placement?: PlanPlacement): DetailMember {
        const g = this.geometry.convert(source, target), e = g.element, r = g.reinforcement, t = r.stirrup;
        return {
            id: masonryDetailId(e.levelId, e.kind, e.id),
            label: `${e.id}, ${e.wallId}, ${e.levelId}`,
            kind: e.kind,
            identification: { elementId: e.id, level: e.levelId, host: e.wallId },
            materialNotes: ['f’c = ' + (source.solution.materials.concrete.fc * units.convert(1, source.units.force, 'N') / units.convert(1, source.units.length, 'mm') ** 2).toFixed(2) + ' MPa; fy = ' + (source.solution.materials.steel.fy * units.convert(1, source.units.force, 'N') / units.convert(1, source.units.length, 'mm') ** 2).toFixed(0) + ' MPa'],
            steelArea: r.bars.reduce((sum, b) => sum + b.area, 0),
            steelRatio: r.bars.reduce((sum, b) => sum + b.area, 0) / (g.section.width * g.section.depth),
            length: e.length,
            width: g.section.width,
            depth: g.section.depth,
            outline: rectangle(g.section.width, g.section.depth),
            cover: units.convert(source.solution.context.cover, source.units.length, target),
            bars: r.bars.map((b, i) => ({
                id: b.catalogId + "/" + i,
                catalogId: b.catalogId,
                diameter: b.diameter,
                physicalDiameter: b.effectiveDiameter ?? b.diameter,
                position: { x: b.x, y: b.y },
                face: b.face,
                ...Object.fromEntries(['start', 'end'].flatMap(end => { const check = source.solution.verification.checks.find(c => c.id === 'anchorage.' + i + '.' + end); return check && check.demand !== null ? [['development' + (end === 'start' ? 'Start' : 'End'), units.convert(check.demand, source.units.length, target)]] : []; })),
                startExtension: b.startExtension,
                endExtension: b.endExtension,
            })),
            tie: {
                catalogId: t.catalogId,
                diameter: t.diameter,
                physicalDiameter: t.effectiveDiameter ?? t.diameter,
                path: t.centerline,
                bendInsideDiameter: t.bendInsideDiameter,
                hookAngle: t.hookDegrees,
                hookTail: t.hookTail,
                stations: t.positions,
                startJointStations: t.startJointPositions,
                endJointStations: t.endJointPositions,
                footingStations: t.footingPositions,
                zones: t.zones,
            },
            ...(placement ? { placement: structuredClone(placement) } : {}),
            splices: [],
            connections: [],
        };
    }
    sourceFromDocument(document: DesignResultDocument, alternative = 0): DesignDetailSource {
        if (document?.schema !== "masonry-result/1")
            throw new TypeError("Expected masonry-result/1 with explicit unit context");
        const c = document.configuration, o = document.output;
        let solution: DesignSolution;
        if (o.mode === "automatic") {
            if (!Number.isInteger(alternative) ||
                alternative < 0 ||
                !o.result.alternatives[alternative])
                throw new RangeError("Selected design alternative does not exist");
            solution = o.result.alternatives[alternative]!;
        }
        else if (o.mode === "verify") {
            if (o.report.status !== "VERIFIED")
                throw new Error("Manual design is not verified");
            solution = {
                id: "manual/" + c.demands.element.id,
                section: o.section,
                reinforcement: o.layout,
                demands: c.demands,
                materials: c.materials,
                context: c.context,
                verification: o.report,
                score: [],
                configurationRevision: c.demands.origin.modelRevision,
                catalogRevision: c.catalog.revision,
                validity: "VERIFIED",
            };
        }
        else
            throw new Error("Requirements alone contain no verified reinforcement to draw");
        return createDesignDetailSource(solution, document.units);
    }
}
export function masonryDetailId(levelId: string, kind: DetailMember["kind"], elementId: string): string {
    return JSON.stringify([levelId, kind, elementId]);
}

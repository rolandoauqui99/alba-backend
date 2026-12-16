import { peruBarDesignation } from "@app-alba/masonry-design-integration";
import { units, type UnitFor } from "@app-alba/engineering-units";
import type { DrawingOptions, DetailFormatter } from "../core/types.js";
export function detailFormatter(drawingUnit: UnitFor<"length">, display: UnitFor<"length">, decimals: number): DetailFormatter {
    if (!Number.isInteger(decimals) || decimals < 0 || decimals > 12)
        throw new RangeError("Decimals must be in 0..12");
    units.convert(1, drawingUnit, display);
    const format = new Intl.NumberFormat("es-PE", {
        maximumFractionDigits: decimals,
        useGrouping: false,
    }), value = (n: number) => format.format(units.convert(n, drawingUnit, display)) + " " + display;
    return {
        area: n => format.format(units.convert(Math.sqrt(n), drawingUnit, display) ** 2) + ' ' + display + '²',
        ratio: n => format.format(n * 100) + '%',
        length: value,
        diameter: value,
        spacing: value,
        bar: (diameter, id) => "Ø" + (peruBarDesignation(id, diameter, drawingUnit) ?? value(diameter)),
    };
}
/** Explicit presentation preset in drawing units; the numerical core has no defaults tied to a unit. */
export function defaultDetailOptions(id: string, drawingUnit: UnitFor<"length">): DrawingOptions {
    const length = (n: number) => units.convert(n, "mm", drawingUnit);
    return {
        id,
        views: ["plan", "profile", "section", "details"],
        scales: { plan: 1 / 25, profile: 1 / 25, section: 1 / 10, details: 1 / 2 },
        appearance: Object.fromEntries(Object.entries({ concrete: .35, steel: .5, ties: .3, axes: .13, dimensions: .13, labels: .18, titles: .35, symbols: .18, schedule: .13, hidden: .13 }).map(([role, w]) => [role, { width: length(w), ...(['axes', 'hidden'].includes(role) ? { dash: [length(4), length(1), length(.5), length(1)] } : {}) }])),
        symbols: { radius: length(2.5), arrowSize: length(1.8), leaderLanding: length(6) },
        dimensionStyle: { textHeight: length(2.1), arrowSize: length(1.5), extensionOffset: length(1) },
        textHeight: length(2.5),
        gap: length(12),
        rowWidth: length(360),
        dimensionOffset: length(7),
        formatter: detailFormatter(drawingUnit, "mm", 2),
        maxPrimitives: 50000,
    };
}

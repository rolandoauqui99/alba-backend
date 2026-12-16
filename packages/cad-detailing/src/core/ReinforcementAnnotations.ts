import type { Bar, DetailMember } from './types.js';
import { ViewGraphics, point } from './graphics.js';
/** Deterministic drawing marks group only physically identical supplied bars. */
export function barMarks(m: DetailMember): {
    mark: string;
    bars: Bar[];
}[] {
    const groups = new Map<string, Bar[]>();
    for (const b of m.bars) {
        const key = JSON.stringify([b.catalogId, b.diameter, b.face, b.startExtension, b.endExtension]);
        const group = groups.get(key) ?? [];
        group.push(b);
        groups.set(key, group);
    }
    return [...groups.values()].map((bars, i) => ({ mark: 'B' + String(i + 1).padStart(2, '0'), bars }));
}
export function designation(g: ViewGraphics, b: {
    diameter: number;
    catalogId: string;
}) { return g.format.bar?.(b.diameter, b.catalogId) ?? 'Ø' + g.format.diameter(b.diameter); }
/** The schedule reports actual quantities and provided anchorage, never calculates a design. */
export function reinforcementSchedule(m: DetailMember, g: ViewGraphics, x: number, y: number) {
    const h = g.textHeight, row = h * 2.1, cols = [0, 11, 22, 46, 72].map(v => v * h / 2.5);
    const rows = [['MARCA', 'CANT.', 'DIÁMETRO', 'L. RECTA', 'PROL. i / j'], ...barMarks(m).map(({ mark, bars }) => { const b = bars[0]!; return [mark, String(bars.length), designation(g, b), g.format.length(m.length + b.startExtension + b.endExtension), g.format.length(b.startExtension) + ' / ' + g.format.length(b.endExtension)]; })];
    rows.forEach((values, i) => { const Y = y - i * row; values.forEach((v, j) => g.text(v, point(x + cols[j]!, Y), 'schedule', h * (i === 0 ? .78 : .85))); g.sheetLine(point(x, Y - h * .5), point(x + cols[4]! + h * 20, Y - h * .5), 'schedule'); });
    let Y = y - rows.length * row - h;
    if (m.tie) {
        g.text('E01  ' + designation(g, m.tie) + '   ' + m.tie.stations.length + ' estribos en elemento; juntas i/j: ' + m.tie.startJointStations.length + '/' + m.tie.endJointStations.length + '; cimentación: ' + m.tie.footingStations.length, point(x, Y), 'labels', h * .85);
        Y -= row;
    }
    for (const note of [...(m.materialNotes ?? []), ...(m.technicalNotes ?? [])]) {
        g.text(note, point(x, Y), 'labels', h * .85);
        Y -= row;
    }
    if (m.steelArea !== undefined) {
        g.text('As = ' + (g.format.area?.(m.steelArea) ?? m.steelArea) + (m.steelRatio !== undefined ? '   ρ = ' + (g.format.ratio?.(m.steelRatio) ?? m.steelRatio) : ''), point(x, Y), 'labels', h * .85);
    }
}

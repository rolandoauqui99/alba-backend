import type { DetailMember, ViewKind, DrawingOptions, DetailView, Point, } from "./types.js";
import { ViewGraphics, point, rectangle, sceneBounds, roundedTie, bounds, translatePrimitive, } from "./graphics.js";
import { barMarks, designation, reinforcementSchedule } from './ReinforcementAnnotations.js';
export interface ViewGenerator {
    readonly kind: ViewKind;
    generate(member: DetailMember, options: DrawingOptions): DetailView;
}
function graphics(m: DetailMember, o: DrawingOptions, k: ViewKind) {
    return new ViewGraphics(JSON.stringify([m.id, k]), o.elementScales?.[m.kind]?.[k] ?? o.scales[k], o.textHeight, o.dimensionOffset, o.formatter, o);
}
function finish(m: DetailMember, g: ViewGraphics, kind: ViewKind, title: string): DetailView {
    const names = { column: 'COLUMNA', solera: 'VIGA SOLERA', lintel: 'DINTEL', beam: 'VIGA', wall: 'MURO' };
    const i = m.identification;
    g.title(names[m.kind] + ' ' + (i?.elementId ?? m.label) + ' / ' + title, [i?.level, i?.axis ? 'EJE ' + i.axis : undefined, i?.host ? 'MURO ' + i.host : undefined, 'ESC. 1:' + Number((1 / g.scale).toPrecision(8))].filter(Boolean).join(' | '));
    return {
        id: g.id,
        memberId: m.id,
        kind,
        scale: g.scale,
        primitives: g.items,
        bounds: sceneBounds(g.items),
    };
}
function barNotes(m: DetailMember, g: ViewGraphics) { for (const { mark, bars } of barMarks(m))
    g.note(mark + '   ' + bars.length + ' ' + designation(g, bars[0]!)); }
function tieLabel(m: DetailMember, g: ViewGraphics) {
    if (!m.tie)
        return '';
    return (g.format.bar?.(m.tie.diameter, m.tie.catalogId) ??
        "Ø" + g.format.diameter(m.tie.diameter));
}
export class SectionViewGenerator implements ViewGenerator {
    readonly kind = "section" as const;
    generate(m: DetailMember, o: DrawingOptions, title = "SECCION A-A") {
        const g = graphics(m, o, this.kind);
        g.path(m.outline, true);
        if (m.tie) {
            const r = (m.tie.bendInsideDiameter + m.tie.physicalDiameter) / 2;
            if (!roundedTie(g, m.tie.path, r))
                throw new Error("Hoop bend cannot be represented by the supplied contour");
        }
        for (const b of m.bars)
            g.circle(b.position, b.physicalDiameter / 2);
        g.dimension(point(-m.width / 2, -m.depth / 2), point(m.width / 2, -m.depth / 2), "x");
        g.dimension(point(-m.width / 2, -m.depth / 2), point(-m.width / 2, m.depth / 2), "y");
        const bottom = -m.depth / 2 * g.scale;
        g.dimension(point(-m.width / 2, -m.depth / 2), point(-m.width / 2 + m.cover, -m.depth / 2), 'x', 'c = ' + g.format.length(m.cover), bottom - o.dimensionOffset * 2.2);
        g.line(point(-m.width * .65, 0), point(m.width * .65, 0), 'axes');
        g.line(point(0, -m.depth * .65), point(0, m.depth * .65), 'axes');
        const right = m.width / 2 * g.scale + o.textHeight * 7;
        const groups = barMarks(m);
        groups.forEach(({ mark, bars }, i) => g.leader(bars[0]!.position, point(right, m.depth / 2 * g.scale - i * o.textHeight * 3), mark + '  ' + bars.length + ' ' + designation(g, bars[0]!)));
        if (m.tie)
            g.leader(m.tie.path[1]!, point(right, -m.depth / 2 * g.scale - o.textHeight * 3), 'E01  ' + tieLabel(m, g));
        if (m.steelArea !== undefined)
            g.text('As = ' + (g.format.area?.(m.steelArea) ?? m.steelArea), point(right, -m.depth / 2 * g.scale - o.textHeight * 6));
        return finish(m, g, this.kind, title);
    }
}
export class PlanViewGenerator implements ViewGenerator {
    readonly kind = "plan" as const;
    generate(m: DetailMember, o: DrawingOptions) {
        if (m.kind === "column" || m.kind === "wall") {
            const view = new SectionViewGenerator().generate(m, {
                ...o,
                scales: { ...o.scales, section: o.scales.plan },
            }, "PLANTA LOCAL");
            return {
                ...view,
                id: JSON.stringify([m.id, this.kind]),
                kind: this.kind,
                primitives: view.primitives.map((p, i) => ({
                    ...p,
                    id: JSON.stringify([m.id, this.kind, i]),
                })),
            };
        }
        const g = graphics(m, o, this.kind);
        g.path([
            point(0, -m.width / 2),
            point(m.length, -m.width / 2),
            point(m.length, m.width / 2),
            point(0, m.width / 2),
        ], true);
        const positions = [...new Set(m.bars.map((b) => b.position.x))];
        for (const x of positions)
            g.line(point(0, x), point(m.length, x));
        for (const s of m.tie?.stations ?? [])
            g.line(point(s, Math.min(...m.tie!.path.map((p) => p.x))), point(s, Math.max(...m.tie!.path.map((p) => p.x))), "ties");
        g.dimension(point(0, -m.width / 2), point(m.length, -m.width / 2), "x");
        g.dimension(point(0, -m.width / 2), point(0, m.width / 2), "y");
        return finish(m, g, this.kind, "PLANTA LOCAL");
    }
}
export class ProfileViewGenerator implements ViewGenerator {
    readonly kind = "profile" as const;
    generate(m: DetailMember, o: DrawingOptions) {
        const g = graphics(m, o, this.kind), vertical = m.kind === "column" || m.kind === "wall", depth = vertical ? m.width : m.depth, map = (s: number, t: number): Point => vertical ? point(t, s) : point(s, t);
        g.path([
            map(0, -depth / 2),
            map(m.length, -depth / 2),
            map(m.length, depth / 2),
            map(0, depth / 2),
        ], true);
        const seen = new Set<string>();
        for (const b of m.bars) {
            const offset = vertical ? b.position.x : b.position.y, key = [offset, b.startExtension, b.endExtension].join("|");
            if (seen.has(key))
                continue;
            seen.add(key);
            g.line(map(-b.startExtension, offset), map(m.length + b.endExtension, offset));
        }
        if (m.tie) {
            const transverse = vertical
                ? m.tie.path.map((p) => p.x)
                : m.tie.path.map((p) => p.y), low = Math.min(...transverse), high = Math.max(...transverse);
            for (const s of m.tie?.stations ?? [])
                g.line(map(s, low), map(s, high), "ties");
            for (const s of m.tie.startJointStations)
                g.line(map(-s, low), map(-s, high), "ties");
            for (const s of m.tie.endJointStations)
                g.line(map(m.length + s, low), map(m.length + s, high), "ties");
            for (const s of m.tie.footingStations)
                g.line(map(-s, low), map(-s, high), "ties");
        }
        for (const b of m.transverseBars ?? [])
            g.line(map(b.station, b.from), map(b.station, b.to), "steel");
        g.dimension(map(0, -depth / 2), map(m.length, -depth / 2), vertical ? "y" : "x", undefined, -depth / 2 * g.scale - o.dimensionOffset * ((m.tie?.zones.length ?? 0) > 1 ? 4 : 1.5));
        const lane = -depth / 2 * g.scale - o.dimensionOffset * 2;
        const ends = [...new Set([0, m.length, ...(m.tie?.zones ?? []).flatMap(z => [z.from, z.to])])].sort((a, b) => a - b);
        for (let i = 1; ends.length > 2 && i < ends.length; i++)
            g.dimension(map(ends[i - 1]!, -depth / 2), map(ends[i]!, -depth / 2), vertical ? 'y' : 'x', undefined, lane);
        // One line of zone labels, outside the concrete and independent of dimension lanes.
        for (const z of m.tie?.zones ?? []) {
            const mid = (z.from + z.to) / 2, p = g.map(map(mid, depth / 2));
            const label = 'E01 ' + tieLabel(m, g) + ' @ ' + g.format.spacing(z.spacing);
            if (vertical)
                g.text(label, point(p.x + o.textHeight * 3, p.y));
            else
                g.text(label, point(p.x - label.length * o.textHeight * .22, p.y + o.textHeight * 3), 'labels', o.textHeight * .85);
        }
        g.sectionCut(map(m.length * .4, -depth * .8), map(m.length * .4, depth * .8), 'A');
        const body = sceneBounds(g.items), sx = vertical ? body.max.x + o.textHeight * 5 : body.min.x, sy = vertical ? body.max.y : body.min.y - o.textHeight * 3;
        reinforcementSchedule(m, g, sx, sy);
        const requirements = barMarks(m).map(({ mark, bars }) => { const b = bars[0]!; return b.developmentStart === undefined || b.developmentEnd === undefined ? undefined : mark + '  ld req. i / j: ' + g.format.length(b.developmentStart) + ' / ' + g.format.length(b.developmentEnd); }).filter((v): v is string => v !== undefined);
        for (const note of requirements)
            g.note(note);
        for (const splice of m.splices) {
            const b = m.bars.find((b) => b.id === splice.barId);
            if (!b)
                throw new Error("Unknown splice bar " + splice.barId);
            const offset = (vertical ? b.position.x : b.position.y) + b.physicalDiameter;
            g.line(map(splice.from, offset), map(splice.to, offset));
            g.dimension(map(splice.from, offset), map(splice.to, offset), "aligned", "EMP. " + splice.id + " " + g.format.length(splice.to - splice.from));
            g.note("Empalme " +
                splice.id +
                ": " +
                g.format.length(splice.to - splice.from));
        }
        return finish(m, g, this.kind, "ELEVACION / PERFIL");
    }
}
export class ConstructionViewGenerator implements ViewGenerator {
    readonly kind = "details" as const;
    generate(m: DetailMember, o: DrawingOptions) {
        const g = graphics(m, o, this.kind);
        const t = m.tie;
        if (t) {
            const r = (t.bendInsideDiameter + t.physicalDiameter) / 2, angle = (t.hookAngle * Math.PI) / 180;
            // A developed hook is presented separately; its orientation on the sheet is not a new bar assignment.
            const incoming = Math.max(0, Math.hypot(t.path[1]!.x - t.path[0]!.x, t.path[1]!.y - t.path[0]!.y) -
                2 * r);
            const hoop = new ViewGraphics(g.id + '/hoop', g.scale, g.textHeight, g.offset, g.format, o);
            roundedTie(hoop, t.path, r);
            const hb = sceneBounds(hoop.items), dx = hb.max.x + o.gap + incoming * g.scale;
            g.items.push(...hoop.items);
            const hook = new ViewGraphics(g.id + '/hook', g.scale, g.textHeight, g.offset, g.format, o);
            hook.line(point(-incoming, 0), point(0, 0), 'ties');
            hook.arc(point(0, r), r, -Math.PI / 2, -Math.PI / 2 + angle);
            const end = point(r * Math.sin(angle), r - r * Math.cos(angle));
            const tailEnd = point(end.x + t.hookTail * Math.cos(angle), end.y + t.hookTail * Math.sin(angle));
            hook.line(end, tailEnd, 'ties');
            hook.dimension(end, tailEnd, 'aligned');
            g.items.push(...hook.items.map(p => translatePrimitive(p, dx, 0)));
            g.dimension(t.path[0]!, t.path[1]!, 'x');
            g.dimension(t.path[0]!, t.path[3]!, 'y');
            g.note("GANCHO " + t.hookAngle + "°; cola " + g.format.length(t.hookTail));
            g.note(tieLabel(m, g) +
                "; doblez interior " +
                g.format.diameter(t.bendInsideDiameter));
        }
        for (const connection of m.connections) {
            const b = sceneBounds(g.items), connectionBounds = bounds(connection.paths.flat()), dx = b.max.x / g.scale + o.gap / g.scale - connectionBounds.min.x;
            for (const path of connection.paths)
                g.path(path.map((p) => point(p.x + dx, p.y)), false, "steel");
            g.note(connection.label);
        }
        return finish(m, g, this.kind, m.tie ? "ESTRIBO E01 / GANCHO Y DOBLEZ" : "CONEXIONES SUMINISTRADAS");
    }
}
/** Global distribution exists only when actual plan placements are supplied. */
export function assemblyView(members: readonly DetailMember[], o: DrawingOptions): DetailView | undefined {
    const placed = members.filter((m) => m.placement);
    if (!placed.length)
        return undefined;
    const g = new ViewGraphics("assembly", o.scales.plan, o.textHeight, o.dimensionOffset, o.formatter, o);
    const vertices: Point[] = [], labels: {
        label: string;
        position: Point;
    }[] = [];
    for (const m of placed) {
        const p = m.placement!, rotate = (v: Point) => point(p.origin.x + v.x * Math.cos(p.rotation) - v.y * Math.sin(p.rotation), p.origin.y + v.x * Math.sin(p.rotation) + v.y * Math.cos(p.rotation));
        const outline = (m.kind === "column" || m.kind === "wall")
            ? m.outline
            : [
                point(0, -m.width / 2),
                point(m.length, -m.width / 2),
                point(m.length, m.width / 2),
                point(0, m.width / 2),
            ];
        const footprint = outline.map(rotate);
        vertices.push(...footprint);
        g.path(footprint, true);
        labels.push({
            label: m.label,
            position: rotate((m.kind === "column" || m.kind === "wall") ? point(0, 0) : point(m.length / 2, 0)),
        });
        if (m.kind === "column" || m.kind === "wall") {
            if (m.tie)
                g.path(m.tie.path.map(rotate), true, "ties");
            for (const b of m.bars)
                g.circle(rotate(b.position), b.physicalDiameter / 2);
        }
        else {
            for (const x of new Set(m.bars.map((b) => b.position.x)))
                g.line(rotate(point(0, x)), rotate(point(m.length, x)));
            for (const s of m.tie?.stations ?? [])
                g.line(rotate(point(s, Math.min(...m.tie!.path.map((p) => p.x)))), rotate(point(s, Math.max(...m.tie!.path.map((p) => p.x)))), "ties");
        }
    }
    const extents = bounds(vertices);
    g.dimension(extents.min, point(extents.max.x, extents.min.y), "x");
    g.dimension(extents.min, point(extents.min.x, extents.max.y), "y");
    for (const label of labels) {
        const p = g.note(label.label);
        g.line(label.position, point(p.x / g.scale, p.y / g.scale), "labels");
    }
    g.note("PLANTA DE CONJUNTO | 1:" + 1 / g.scale);
    return {
        id: g.id,
        memberId: "assembly",
        kind: "assembly",
        primitives: g.items,
        bounds: sceneBounds(g.items),
        scale: g.scale,
    };
}

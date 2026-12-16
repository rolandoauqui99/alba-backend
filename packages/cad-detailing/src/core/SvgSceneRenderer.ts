import type { DrawingScene, Point, Role } from "./types.js";
const escape = (s: string) => s.replace(/[&<>"']/g, (c) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&apos;",
})[c]!);
/** Offline preview of exactly the same scene sent to CAD. It performs no geometric or structural calculations. */
export class SvgSceneRenderer {
    render(scene: DrawingScene, options: {
        width?: number;
        lineWidth?: number;
        colors?: Partial<Record<Role, string>>;
    } = {}): string {
        const b = scene.bounds, pad = Math.max(b.max.x - b.min.x, b.max.y - b.min.y) * 0.02, w = b.max.x - b.min.x + 2 * pad, h = b.max.y - b.min.y + 2 * pad, stroke = options.lineWidth ?? Math.max(w, h) / 2500, colors: Record<Role, string> = {
            titles: '#20262B', symbols: '#20262B', schedule: '#20262B', hidden: '#666666',
            concrete: "#404B55",
            steel: "#9C3030",
            ties: "#246D66",
            axes: "#8A9299",
            dimensions: "#526C90",
            labels: "#20262B",
            ...options.colors,
        }, xy = (p: Point) => `${p.x},${-p.y}`;
        const content = scene.primitives
            .map((p) => {
            const color = escape(colors[p.role]), base = `data-id="${escape(p.id)}" stroke="${color}" stroke-width="${scene.appearance?.[p.role]?.width ?? stroke}" ${scene.appearance?.[p.role]?.dash ? `stroke-dasharray="${scene.appearance[p.role]!.dash!.join(' ')}"` : ""} fill="${(p.kind === 'circle' || p.kind === 'polyline') && p.filled ? color : 'none'}"`;
            if (p.kind === 'dimension') {
                const line = (a: Point, b: Point) => `<line x1="${a.x}" y1="${-a.y}" x2="${b.x}" y2="${-b.y}"/>`;
                const tick = (a: Point) => line({ x: a.x - p.arrowSize * .5, y: a.y - p.arrowSize * .5 }, { x: a.x + p.arrowSize * .5, y: a.y + p.arrowSize * .5 });
                return `<g ${base}>${line(p.a, p.lineA)}${line(p.b, p.lineB)}${line(p.lineA, p.lineB)}${tick(p.lineA)}${tick(p.lineB)}<text x="${p.textPosition.x}" y="${-p.textPosition.y}" font-family="Arial,sans-serif" font-size="${p.textHeight}" stroke="none" fill="${color}">${escape(p.text)}</text></g>`;
            }
            if (p.kind === "line")
                return `<line ${base} x1="${p.a.x}" y1="${-p.a.y}" x2="${p.b.x}" y2="${-p.b.y}"/>`;
            if (p.kind === "polyline")
                return `<${p.closed ? "polygon" : "polyline"} ${base} points="${p.points.map(xy).join(" ")}"/>`;
            if (p.kind === "circle")
                return `<circle ${base} cx="${p.center.x}" cy="${-p.center.y}" r="${p.radius}"/>`;
            if (p.kind === "text")
                return `<text data-id="${escape(p.id)}" x="${p.position.x}" y="${-p.position.y}" font-family="Arial,sans-serif" font-size="${p.height}" fill="${color}">${escape(p.text)}</text>`;
            const a = {
                x: p.center.x + p.radius * Math.cos(p.start),
                y: p.center.y + p.radius * Math.sin(p.start),
            }, z = {
                x: p.center.x + p.radius * Math.cos(p.end),
                y: p.center.y + p.radius * Math.sin(p.end),
            }, delta = (((p.end - p.start) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
            return `<path ${base} d="M${xy(a)} A${p.radius},${p.radius} 0 ${delta > Math.PI ? 1 : 0} 0 ${xy(z)}"/>`;
        })
            .join("");
        return `<svg xmlns="http://www.w3.org/2000/svg" width="${options.width ?? 1400}" viewBox="${b.min.x - pad} ${-b.max.y - pad} ${w} ${h}"><rect x="${b.min.x - pad}" y="${-b.max.y - pad}" width="${w}" height="${h}" fill="white"/>${content}</svg>`;
    }
}

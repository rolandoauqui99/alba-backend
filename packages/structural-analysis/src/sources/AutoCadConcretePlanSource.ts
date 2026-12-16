import { PolygonSectionGeometry } from "@app-alba/analysis-core";
import { ConcretePlanJointResolver } from "./ConcretePlanJointResolver.js";
import type {
  GeometryQuery,
  GeometrySelector,
  RawGeometry,
} from "@app-alba/analysis-core";
import {
  ConcretePropertyResolver,
  ConcreteFrameAssembler,
  type ConcreteConfiguration,
  type PhysicalConcreteMember,
  type FramePoint,
} from "@app-alba/structural-core/concrete/ConcreteFrameModel";
export interface ConcretePlanGeometrySource {
  selector: GeometrySelector;
  layer: string;
}
export interface ConcretePlanLevel {
  id: string;
  bottom: number;
  top: number;
  columns: ConcretePlanGeometrySource;
  beams: ConcretePlanGeometrySource | readonly ConcretePlanGeometrySource[];
  /** Explicitly use a CAD handle for untagged entities, without writing to CAD. */
  missingTagPolicy?: "error" | "handle";
  /** Beam ends may be snapped to a column centre within this explicit distance. */
  beamEndSnapDistance?: number;
  /** Keep CAD beam axes and model their eccentric connection to the column centroid. */
  beamConnection?: "rigid-offsets" | "centroid";
}
function rectangle(g: RawGeometry, tol: number) {
  const pts = [...g.points];
  if (
    pts.length === 5 &&
    Math.hypot(pts[0]!.x - pts[4]!.x, pts[0]!.y - pts[4]!.y) <= tol
  )
    pts.pop();
  if (
    !g.closed ||
    pts.length !== 4 ||
    pts.some((p) => !Object.values(p).every(Number.isFinite))
  )
    throw new Error(`Expected rectangular footprint: ${g.handle}`);
  const edges = pts.map((p, i) => ({
    x: pts[(i + 1) % 4]!.x - p.x,
    y: pts[(i + 1) % 4]!.y - p.y,
  }));
  const lengths = edges.map((e) => Math.hypot(e.x, e.y));
  for (let i = 0; i < 4; i++) {
    const a = edges[i]!,
      b = edges[(i + 1) % 4]!;
    if (
      lengths[i]! <= tol ||
      Math.abs(a.x * b.x + a.y * b.y) >
        tol * lengths[i]! * lengths[(i + 1) % 4]!
    )
      throw new Error(`Nonrectangular footprint ${g.handle}`);
  }
  if (
    Math.abs(lengths[0]! - lengths[2]!) > tol ||
    Math.abs(lengths[1]! - lengths[3]!) > tol
  )
    throw new Error(`Invalid footprint ${g.handle}`);
  const center = {
    x: pts.reduce((s, p) => s + p.x, 0) / 4,
    y: pts.reduce((s, p) => s + p.y, 0) / 4,
    z: 0,
  };
  const i = lengths[0]! >= lengths[1]! ? 0 : 1;
  return {
    center,
    long: lengths[i]!,
    short: lengths[(i + 1) % 2]!,
    angle: (Math.atan2(edges[i]!.y, edges[i]!.x) * 180) / Math.PI,
  };
}
/** Each level supplies its actual plan; identical selectors can be reused explicitly. */
export class AutoCadConcretePlanSource {
  async load(
    query: GeometryQuery,
    levels: readonly ConcretePlanLevel[],
    config: ConcreteConfiguration,
  ) {
    const tol = config.tolerance ?? 1e-6,
      members: PhysicalConcreteMember[] = [],
      angles = new Map<string, number>(),
      ids = new Set<string>();
    if (!levels.length) throw new Error("At least one level required");
    for (const l of levels) {
      if (
        !l.id.trim() ||
        ids.has(l.id) ||
        !Number.isFinite(l.bottom) ||
        !Number.isFinite(l.top) ||
        l.top <= l.bottom
      )
        throw new Error(`Invalid level ${l.id}`);
      ids.add(l.id);
      if (
        l.beamConnection !== undefined &&
        !["centroid", "rigid-offsets"].includes(l.beamConnection)
      )
        throw new Error(`Invalid beamConnection for level ${l.id}`);
      if (
        l.missingTagPolicy !== undefined &&
        !["error", "handle"].includes(l.missingTagPolicy)
      )
        throw new Error(`Invalid missingTagPolicy for level ${l.id}`);
      const beamSources = "selector" in l.beams ? [l.beams] : l.beams;
      const [cols, beamGroups] = await Promise.all([
        l.columns.selector.resolve(query),
        Promise.all(
          beamSources.map(async (source) => ({
            source,
            geometries: await source.selector.resolve(query),
          })),
        ),
      ]);
      const seenBeamLayers = new Map<string, string>();
      const beamEntries = beamGroups
        .flatMap(({ source, geometries }) =>
          geometries.map((geometry) => ({ geometry, layer: source.layer })),
        )
        .filter(({ geometry, layer }) => {
          const previous = seenBeamLayers.get(geometry.handle);
          if (previous !== undefined && previous !== layer)
            throw new Error(
              `Beam ${geometry.handle}: selected under conflicting layers ${previous} and ${layer}`,
            );
          if (previous !== undefined) return false;
          seenBeamLayers.set(geometry.handle, layer);
          return true;
        });
      const beams = beamEntries.map(({ geometry }) => geometry);
      if (!cols.length && !beams.length)
        throw new Error(
          `Level "${l.id}": no CAD geometry selected. Columns: ${l.columns.selector.describe()} (0); ` +
            `beams: ${beamSources.map((s) => s.selector.describe()).join(", ")} (0). Check the active drawing and configured layer names.`,
        );
      const tags = await query.getTagsByHandles(
        [...cols, ...beams].map((g) => g.handle),
      );
      const centres: FramePoint[] = [];
      const footprints: RawGeometry[] = [];
      for (const g of cols) {
        const tag =
          tags[g.handle] ||
          (l.missingTagPolicy === "handle" ? `COLUMN:${g.handle}` : undefined);
        if (!tag) throw new Error(`Missing column tag ${g.handle}`);
        if (!g.closed)
          throw new Error(`Column ${g.handle}: expected closed CAD contour`);
        if (g.points.some((p) => Math.abs(p.z - g.points[0]!.z) > tol))
          throw new Error(`Column ${g.handle}: footprint must be planar`);
        const calculated = new PolygonSectionGeometry().calculate(g.points);
        const r = {
            center: { ...calculated.centroid, z: 0 },
            angle: calculated.rotationDegrees,
          },
          id = `${tag}:${l.id}`;
        centres.push({ ...r.center, z: l.top });
        footprints.push(g);
        angles.set(id, r.angle);
        members.push({
          id,
          tag,
          layer: l.columns.layer,
          level: l.id,
          role: "column",
          sourceHandle: g.handle,
          sectionContour: g.points.map((p) => ({ x: p.x, y: p.y })),
          start: { ...r.center, z: l.bottom },
          end: { ...r.center, z: l.top },
        });
      }
      const snap = l.beamEndSnapDistance ?? tol;
      if (!Number.isFinite(snap) || snap < tol)
        throw new Error("Invalid beam snap distance");
      const endpoint = (p: FramePoint) => {
        const contacts = (g: RawGeometry) => {
          let inside = false;
          for (
            let i = 0, j = g.points.length - 1;
            i < g.points.length;
            j = i++
          ) {
            const a = g.points[j]!,
              b = g.points[i]!;
            const dx = b.x - a.x,
              dy = b.y - a.y,
              L2 = dx * dx + dy * dy;
            const t = L2
              ? Math.max(
                  0,
                  Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / L2),
                )
              : 0;
            if (Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy) <= tol)
              return true;
            if (
              a.y > p.y !== b.y > p.y &&
              p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x
            )
              inside = !inside;
          }
          return inside;
        };
        const found = centres.filter(
          (c, i) =>
            contacts(footprints[i]!) ||
            Math.hypot(c.x - p.x, c.y - p.y) <= snap,
        );
        if (found.length > 1)
          throw new Error("Ambiguous column connection; reduce snap distance");
        return found[0] ?? p;
      };
      for (const { geometry: g, layer } of beamEntries) {
        const tag =
          tags[g.handle] ||
          (l.missingTagPolicy === "handle" ? `BEAM:${g.handle}` : undefined);
        if (!tag) throw new Error(`Missing beam tag ${g.handle}`);
        let a: FramePoint, b: FramePoint, cadWidth: number | undefined;
        if (!g.closed && g.points.length === 2) {
          a = { ...g.points[0]!, z: l.top };
          b = { ...g.points[1]!, z: l.top };
        } else {
          const r = rectangle(g, tol),
            rad = (r.angle * Math.PI) / 180,
            dx = (Math.cos(rad) * r.long) / 2,
            dy = (Math.sin(rad) * r.long) / 2;
          cadWidth = r.short;
          a = { x: r.center.x - dx, y: r.center.y - dy, z: l.top };
          b = { x: r.center.x + dx, y: r.center.y + dy, z: l.top };
        }
        members.push({
          id: `${tag}:${l.id}`,
          tag,
          layer,
          level: l.id,
          role: "beam",
          sourceHandle: g.handle,
          ...(cadWidth !== undefined ? { cadWidth } : {}),
          ...(l.beamConnection === "centroid"
            ? { start: endpoint(a), end: endpoint(b) }
            : {
                start: a,
                end: b,
                jointStart: endpoint(a),
                jointEnd: endpoint(b),
              }),
        });
      }
    }
    new ConcretePlanJointResolver().resolve(members, tol);
    const resolved = new ConcretePropertyResolver().resolve(members, config);
    // Geometry-derived column orientation is used only when no matching explicit rule sets it.
    for (const m of resolved)
      if (
        m.role === "column" &&
        m.section.type === "rectangle" &&
        !config.assignments.some(
          (r) =>
            r.rotationDegrees !== undefined &&
            (!r.select.layer || r.select.layer === m.layer) &&
            (!r.select.role || r.select.role === m.role) &&
            (!r.select.tags || r.select.tags.includes(m.tag)) &&
            (!r.select.levels || r.select.levels.includes(m.level)),
        )
      )
        m.rotationDegrees =
          angles.get(m.id)! + (m.section.depth < m.section.width ? 90 : 0);
    return new ConcreteFrameAssembler().assemble(resolved, tol);
  }
}

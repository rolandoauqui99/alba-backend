import { rectangleTorsionConstant } from '../geometry/RectangleTorsion.js';
import {
  TORSION_FREE_FACTOR, type SpatialFrameMember, type SpatialFrameSection, type SpatialLintelFrameElement, type SpatialNode, type SpatialSillFrame, type SpatialStairInput,
  type SpatialStructuralModel, type SpatialWideColumnAnalysisInput, type SpatialWallPierElement,
} from '../domain/types.js';
import { wallFrameSection } from './SillModelAssembler.js';

/**
 * The stairs in the model of the walls (San Bartolomé, 2006, §7.4 and Fig. 15): in each storey, each strip a chain of
 * bars along its centre line, a landing level, a flight inclined, of a rectangle as wide as the stair and as thick as
 * its waist. At each end it rests on its wall through a rigid link without torsion, as a beam that arrives across a
 * wall does; at the height of a floor, on the wall's node there; between floors, on a node the wall is split at, the
 * wall above it a continuation of the same wall, as a sill splits it. At a floor it may rest on a lintel, as on the
 * central beam of axis A: on a node the lintel is split at under it, by the same link; at the base, on the ground, held
 * there. The bars add stiffness only: the stair's weight is metered and in the diaphragms' masses already, the only
 * masses the engines take.
 */
export function addStairs(model: SpatialStructuralModel, input: SpatialWideColumnAnalysisInput): SpatialStructuralModel {
  if (!input.stairs?.length) return model;
  const tolerance = input.geometryTolerance ?? 1e-8, factor = input.rigidArmStiffnessFactor ?? 1e4;
  const levels = [...input.levels].sort((a, b) => a.elevation - b.elevation);
  const nodes = [...model.nodes], byId = new Map(nodes.map((node) => [node.id, node]));
  const piers: SpatialWallPierElement[] = [...model.wallPiers], continuations: SpatialSillFrame[] = [...model.sillFrames ?? []];
  const members: SpatialFrameMember[] = [...model.frames ?? []];
  const add = (node: SpatialNode) => { nodes.push(node); byId.set(node.id, node); return node.id; };

  /** The node of a wall at a height of a storey: its own at a floor, else one it is split at there. */
  const wallNode = (stair: string, wallId: string, levelId: string, z: number): string => {
    const pier = piers.find((item) => item.wallId === wallId && item.levelId === levelId);
    if (!pier) throw new Error(`Escalera ${stair}: el muro ${wallId} no está en el piso ${levelId}.`);
    const segments: { start: string; end: string; split(at: string): void }[] = [
      { start: pier.startNodeId, end: pier.endNodeId, split: (at) => {
        const index = piers.indexOf(pier), end = pier.endNodeId;
        piers[index] = { ...pier, endNodeId: at, storyEndNodeId: pier.storyEndNodeId ?? end };
        continuations.push(continuation(`${pier.id}:STAIR:${at}`, pier, at, end));
      } },
      ...continuations.filter((frame) => frame.role === 'wall-continuation' && frame.wallId === wallId && frame.levelId === levelId).map((frame) => ({
        start: frame.startNodeId, end: frame.endNodeId, split: (at: string) => {
          continuations.splice(continuations.indexOf(frame), 1, { ...frame, endNodeId: at }, { ...frame, id: `${frame.id}:STAIR:${at}`, startNodeId: at });
        },
      })),
    ];
    for (const segment of segments) {
      const bottom = byId.get(segment.start)!, top = byId.get(segment.end)!;
      if (Math.abs(z - bottom.z) <= tolerance) return bottom.id;
      if (Math.abs(z - top.z) <= tolerance) return top.id;
      if (z > bottom.z && z < top.z) {
        const at = add({ id: `NODE:${levelId}:STAIR:${wallId}:${z.toFixed(6)}`, x: top.x, y: top.y, z, role: 'stair', levelId, wallId });
        segment.split(at);
        return at;
      }
    }
    throw new Error(`Escalera ${stair}: su apoyo en el muro ${wallId} queda fuera de la altura del piso ${levelId}.`);
  };

  const lintels: SpatialLintelFrameElement[] = [...model.lintels], fixed = [...model.fixedNodeIds];
  /** The node of a lintel of a floor at a point: its end where the point is there, else one it is split at. */
  const lintelNode = (stair: string, ids: readonly string[], levelId: string, point: { x: number; y: number }): string => {
    const index = lintels.findIndex((item) => ids.includes(item.id) && item.levelId === levelId);
    if (index < 0) throw new Error(`Escalera ${stair}: su dintel no está en el nivel ${levelId}.`);
    const lintel = lintels[index]!, a = byId.get(lintel.startNodeId)!, b = byId.get(lintel.endNodeId)!;
    const dx = b.x - a.x, dy = b.y - a.y, length = Math.hypot(dx, dy), along = (node: SpatialNode) => ((node.x - a.x) * dx + (node.y - a.y) * dy) / length;
    const t = along({ ...a, x: point.x, y: point.y });
    if (t < -tolerance || t > length + tolerance) throw new Error(`Escalera ${stair}: su apoyo queda fuera del dintel ${lintel.id}.`);
    if (t <= tolerance) return a.id;
    if (t >= length - tolerance) return b.id;
    const id = `NODE:${levelId}:STAIR-LINTEL:${lintel.id}:${(t / length).toFixed(6)}`;
    if (!byId.has(id)) {
      add({ id, x: a.x + dx * t / length, y: a.y + dy * t / length, z: a.z, role: 'stair', levelId });
      lintels[index] = { ...lintel, throughNodeIds: [...lintel.throughNodeIds ?? [], id].sort((p, q) => along(byId.get(p)!) - along(byId.get(q)!)) };
    }
    return id;
  };

  for (const stair of input.stairs) {
    validate(stair);
    const section = stairSection(stair), link: SpatialFrameSection = { area: section.area * factor, as2: section.as2 * factor, as3: section.as3 * factor,
      i22: section.i22 * factor, i33: section.i33 * factor, torsion: section.torsion * TORSION_FREE_FACTOR };
    const material = stair.material;
    for (const levelId of stair.levels) {
      const index = levels.findIndex((level) => level.id === levelId);
      if (index < 0) throw new Error(`Escalera ${stair.id}: el nivel ${levelId} no existe.`);
      const bottom = index ? levels[index - 1]!.elevation : model.baseElevation, height = levels[index]!.elevation - bottom;
      /** The floor a point of the storey is at: the one under it (the base, under the first), the one over it, or none. */
      const floorAt = (rise: number) => Math.abs(rise) * height <= tolerance ? (index ? levels[index - 1]!.id : 'BASE') : Math.abs(1 - rise) * height <= tolerance ? levelId : undefined;
      stair.strips.forEach((strip, s) => {
        const common = { kind: 'spatial-frame' as const, frameId: stair.id, levelId, material, pinned: false };
        const points = strip.points.map((point) => ({ x: point.x, y: point.y, z: bottom + point.rise * height, rise: point.rise }));
        // What each end rests on: the ground holds its own node; a wall or a lintel, one of theirs, which the end reaches by a link.
        const anchors = ([[strip.start, points[0]!, 'inicio'], [strip.end, points.at(-1)!, 'fin']] as const).map(([support, point, side]) => {
          const floor = floorAt(point.rise);
          if ('ground' in support) {
            if (floor !== 'BASE') throw new Error(`Escalera ${stair.id}: su ${side} se apoya en el terreno solo en la base del edificio.`);
            return undefined;
          }
          if ('wallId' in support) return wallNode(stair.id, support.wallId, levelId, point.z);
          if (!floor || floor === 'BASE') throw new Error(`Escalera ${stair.id}: un dintel sostiene su ${side} solo a la altura de un piso.`);
          return lintelNode(stair.id, support.lintelIds, floor, point);
        });
        const near = (id: string | undefined, point: { x: number; y: number; z: number }) => {
          const node = id ? byId.get(id) : undefined;
          return !!node && Math.hypot(node.x - point.x, node.y - point.y, node.z - point.z) <= tolerance;
        };
        // An end on its support's very node is that node: no link of no length.
        const ids = points.map((point, k) => (k === 0 && near(anchors[0], point)) ? anchors[0]! : (k === points.length - 1 && near(anchors[1], point)) ? anchors[1]!
          : add({ id: `NODE:${levelId}:STAIR:${stair.id}:${s}:${k}`, x: point.x, y: point.y, z: point.z, role: 'stair', levelId }));
        ids.slice(1).forEach((end, k) => members.push({ ...common, id: `STAIR:${stair.id}:${levelId}:${s}:${k}`, role: 'stair', startNodeId: ids[k]!, endNodeId: end, section }));
        ([[ids[0]!, anchors[0], 'A', strip.start], [ids.at(-1)!, anchors[1], 'B', strip.end]] as const).forEach(([own, anchor, side, support]) => {
          if ('ground' in support) { if (!fixed.includes(own)) fixed.push(own); return; }
          if (anchor && anchor !== own) members.push({ ...common, id: `STAIR-LINK:${stair.id}:${levelId}:${s}:${side}`, role: 'rigid-link', startNodeId: anchor, endNodeId: own, section: link });
        });
      });
    }
  }
  return { ...model, nodes, wallPiers: piers, lintels, fixedNodeIds: fixed, frames: members, ...(continuations.length ? { sillFrames: continuations } : {}) };
}

/** A strip's bar: a rectangle as wide as the stair and as thick as its waist, bending in its vertical plane about its thickness. */
export function stairSection(stair: Pick<SpatialStairInput, 'id' | 'width' | 'waist'>): SpatialFrameSection {
  const { width: b, waist: t } = stair, area = b * t;
  return { area, as2: area * 5 / 6, as3: area * 5 / 6, i33: b * t ** 3 / 12, i22: t * b ** 3 / 12, torsion: rectangleTorsionConstant(b, t) };
}

function validate(stair: SpatialStairInput): void {
  for (const value of [stair.width, stair.waist, stair.material.elasticModulus, stair.material.shearModulus])
    if (!(Number.isFinite(value) && value > 0)) throw new RangeError(`Escalera ${stair.id}: ancho, garganta, E y G deben ser positivos.`);
  if (!stair.levels.length || !stair.strips.length) throw new Error(`Escalera ${stair.id}: no tiene pisos o tramos.`);
  for (const strip of stair.strips) {
    if (strip.points.length < 2) throw new Error(`Escalera ${stair.id}: un tramo necesita al menos dos puntos.`);
    if (strip.points.some((point) => !(point.rise >= 0 && point.rise <= 1))) throw new Error(`Escalera ${stair.id}: su altura sale del piso.`);
  }
}

function continuation(id: string, pier: SpatialWallPierElement, start: string, end: string): SpatialSillFrame {
  return { id, role: 'wall-continuation', wallId: pier.wallId, levelId: pier.levelId, startNodeId: start, endNodeId: end,
    material: pier.section.material, direction: pier.direction, width: pier.section.displayThickness, depth: pier.section.displayLength,
    section: wallFrameSection(pier.section, pier.direction, pier.outOfPlaneStiffnessRatio), wallSection: pier.section };
}

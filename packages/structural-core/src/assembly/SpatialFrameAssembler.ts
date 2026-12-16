import { rectangleTorsionConstant } from '../geometry/RectangleTorsion.js';
import {
  TORSION_FREE_FACTOR, type ElasticMaterial, type Point2, type SpatialFrameInput, type SpatialFrameMember, type SpatialFrameSection, type SpatialLevelInput, type SpatialNode,
} from '../domain/types.js';

/**
 * Frame members in the model of the walls, one system of equations: a column in every storey, from its point at the
 * floor below (the base, fixed, for the first) to its point at the level; a beam at every level between two column
 * points or a column point and a wall, which it reaches through a rigid link from the wall's node; a brace in every
 * storey, pinned, from its start at the floor below to its end at the level. Every frame node of a level is tied to
 * its diaphragm. Frame elements, not shells: a member whose length governs its section (Euler-Bernoulli/Timoshenko
 * bar); a wall stays a wide column.
 */
export interface FrameAssembly {
  nodes: SpatialNode[];
  members: SpatialFrameMember[];
  fixedNodeIds: string[];
  /** Frame nodes of each level, for its diaphragm. */
  constrained: ReadonlyMap<string, string[]>;
}

/** Where a beam end meets a wall: the wall's node at the level, the wall's own section centre and the way it runs. */
export type WallConnection = (wallId: string, levelId: string) => { nodeId: string; center: Point2; direction: 'x' | 'y' };

export function assembleFrames(frames: readonly SpatialFrameInput[], levels: readonly SpatialLevelInput[], baseElevation: number,
  wallAt: WallConnection, rigidLinkFactor: number, tolerance: number): FrameAssembly {
  const nodes = new Map<string, SpatialNode>(), members: SpatialFrameMember[] = [], fixed = new Set<string>();
  const constrained = new Map<string, string[]>(levels.map((level) => [level.id, []]));
  const key = (value: number) => (Math.round(value / tolerance) * tolerance).toFixed(9);
  const node = (point: Point2, levelId: string | 'BASE', z: number): string => {
    const id = `NODE:${levelId}:FRAME:${key(point.x)}:${key(point.y)}`;
    if (!nodes.has(id)) {
      nodes.set(id, { id, x: point.x, y: point.y, z, role: 'frame', levelId });
      if (levelId === 'BASE') fixed.add(id); else constrained.get(levelId)!.push(id);
    }
    return id;
  };
  const columnPoints = frames.filter((frame) => frame.role === 'column').map((frame) => frame.start);
  const onColumn = (point: Point2) => columnPoints.some((column) => Math.hypot(column.x - point.x, column.y - point.y) <= tolerance);
  for (const frame of frames) {
    validateSection(frame.id, frame.section, frame.material);
    const own = levels.filter((level) => !frame.levels || frame.levels.includes(level.id));
    if (!own.length) throw new Error(`Pórtico ${frame.id}: no ocupa ningún piso.`);
    const first = levels.indexOf(own[0]!);
    if (own.some((level, index) => levels[first + index] !== level)) throw new Error(`Pórtico ${frame.id}: debe ocupar pisos contiguos.`);
    let below: { id: string | 'BASE'; z: number } = first === 0 ? { id: 'BASE', z: baseElevation } : { id: levels[first - 1]!.id, z: levels[first - 1]!.elevation };
    for (const level of own) {
      const at = (point: Point2, where: { id: string | 'BASE'; z: number }) => node(point, where.id, where.z);
      const common = { kind: 'spatial-frame' as const, frameId: frame.id, role: frame.role, levelId: level.id, section: frame.section, material: frame.material };
      if (frame.role === 'column') {
        members.push({ ...common, id: `FRAME:${frame.id}:${level.id}`, startNodeId: at(frame.start, below), endNodeId: at(frame.start, { id: level.id, z: level.elevation }),
          ...(frame.angle === undefined ? {} : { angle: frame.angle }), pinned: false });
      } else if (frame.role === 'brace') {
        const end = frame.end!;
        // A pinned bar needs a node that something else holds in rotation: a column, or the base.
        for (const [point, where] of [[frame.start, below], [end, { id: level.id, z: level.elevation }]] as const) {
          if (where.id !== 'BASE' && !onColumn(point)) throw new Error(`Arriostre ${frame.id}: su extremo (${point.x.toFixed(3)}, ${point.y.toFixed(3)}) no llega a una columna del pórtico.`);
        }
        members.push({ ...common, id: `FRAME:${frame.id}:${level.id}`, startNodeId: at(frame.start, below), endNodeId: at(end, { id: level.id, z: level.elevation }), pinned: true });
      } else {
        const ends = [[frame.start, frame.startWallId], [frame.end!, frame.endWallId]] as const;
        const ids = ends.map(([point, wallId], index) => {
          const id = at(point, { id: level.id, z: level.elevation });
          if (wallId) {
            // The wall's node and this end move as one rigid body: a link far stiffer than the beam. A beam that
            // arrives across the wall is not built into it out of its plane: the link has no torsion (San Bartolomé).
            const wall = wallAt(wallId, level.id);
            if (Math.hypot(wall.center.x - point.x, wall.center.y - point.y) > tolerance) {
              const k = rigidLinkFactor, s = frame.section, other = ends[1 - index]![0];
              const across = Math.abs(other.x - point.x) > Math.abs(other.y - point.y) ? wall.direction !== 'x' : wall.direction !== 'y';
              members.push({ ...common, id: `LINK:${frame.id}:${index}:${level.id}`, role: 'rigid-link', startNodeId: wall.nodeId, endNodeId: id, pinned: false,
                section: { area: s.area * k, as2: s.as2 * k, as3: s.as3 * k, i22: s.i22 * k, i33: s.i33 * k, torsion: s.torsion * (across ? TORSION_FREE_FACTOR : k) } });
            } else return wall.nodeId;
          } else if (!onColumn(point)) throw new Error(`Viga ${frame.id}: su extremo (${point.x.toFixed(3)}, ${point.y.toFixed(3)}) no apoya en una columna ni en un muro.`);
          return id;
        });
        members.push({ ...common, id: `FRAME:${frame.id}:${level.id}`, startNodeId: ids[0]!, endNodeId: ids[1]!, pinned: false });
      }
      below = { id: level.id, z: level.elevation };
    }
  }
  // A column or brace that starts on an upper floor stands on something, or it hangs: said, not solved singular.
  const degree = new Map<string, number>();
  for (const member of members) for (const id of [member.startNodeId, member.endNodeId]) degree.set(id, (degree.get(id) ?? 0) + 1);
  for (const member of members) if ((member.role === 'column') && !fixed.has(member.startNodeId) && degree.get(member.startNodeId) === 1)
    throw new Error(`Pórtico ${member.frameId}: arranca en un piso sin viga ni columna que lo reciba.`);
  // A beam end tied to a wall's own node was not kept as a frame node: drop frame nodes no member uses.
  const used = new Set(members.flatMap((member) => [member.startNodeId, member.endNodeId]));
  const kept = [...nodes.values()].filter((item) => used.has(item.id));
  return { nodes: kept, members, fixedNodeIds: [...fixed].filter((id) => used.has(id)),
    constrained: new Map([...constrained].map(([level, ids]) => [level, ids.filter((id) => used.has(id))])) };
}

function validateSection(id: string, section: SpatialFrameSection, material: ElasticMaterial): void {
  if (Object.values(section).some((value) => !(value > 0) || !Number.isFinite(value))) throw new Error(`Pórtico ${id}: propiedades de sección no válidas.`);
  if (!(material.elasticModulus > 0 && material.shearModulus > 0)) throw new Error(`Pórtico ${id}: material sin E o G.`);
}

/** A solid rectangle b (across) by h (along the local 2-axis): A, shear areas 5/6 A, I33 = b·h³/12, I22 = h·b³/12, J. */
export function rectangularFrameSection(b: number, h: number): SpatialFrameSection {
  if (!(b > 0 && h > 0)) throw new RangeError('La sección rectangular requiere ancho y peralte positivos.');
  const area = b * h;
  return { area, as2: area * 5 / 6, as3: area * 5 / 6, i33: b * h ** 3 / 12, i22: h * b ** 3 / 12, torsion: rectangleTorsionConstant(b, h) };
}

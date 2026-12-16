import { METRADOS_2010, type MeteringGroup, type MeteringItem, type MeteringUnit } from '@app-alba/peru-rne';
import type { BimBeam, BimColumn, BimData, BimFinish, BimFloor, BimModel, BimWall, Point2 } from '../../../shared/bim.js';
import { insideRing as inside, netArea, openRing as open, ringArea as area, slabConcrete } from '../../../shared/ribbedSlab.js';
import { cutLength, unitWeight } from '../bim/rebarSchedule.js';
import { earthworks, interiorLevelling } from './earthworks.js';
import { finishes } from './finishes.js';

/** One line of the bill of quantities: so much of one item, of one concrete, on one level. Model units: m³, m², m, kg, units. */
export interface PartidaLine { level: string; code: string; name: string; group: string; unit: MeteringUnit; concrete?: number; /** The finish it is of, for a finish. */ finish?: { id: string; name: string }; quantity: number }

/**
 * What one element of the model gives to one item: the element by a key that stays from one model to the next
 * (`column:<id>`, `beam:<id>`, …), its name, its level, and the item, concrete and quantity as in PartidaLine. The steel of
 * an element is given by the element that holds it, all its bars of one item together.
 */
export interface MeteringContribution extends PartidaLine { element: string; elementName: string }

const GROUPS: readonly MeteringGroup[] = Object.values(METRADOS_2010);
/** The item group an element goes in, by the code its data gives. */
const groupOf = (data: BimData | undefined) => data?.itemCode ? GROUPS.find((group) => group.code === data.itemCode) : undefined;

const perimeter = (ring: readonly Point2[]) => ring.reduce((sum, p, n) => { const q = ring[(n + 1) % ring.length]!; return sum + Math.hypot(q.x - p.x, q.y - p.y); }, 0);
const lengthOf = (item: { start: Point2; end: Point2 }) => Math.hypot(item.end.x - item.start.x, item.end.y - item.start.y);

/**
 * What each element of the model gives to the items of the Norma Técnica de Metrados (R.D. N° 073-2010-VIVIENDA/VMCS-DNC),
 * measured as the norm says, with its level and, for concrete, its f'c (the norm asks it be said for each):
 * - strip footings: their volume, crossings once, as the footings are drawn as one (OE.2.2.1, OE.2.3.1); no formwork,
 *   cast against the trench;
 * - sobrecimientos: their pieces between the columns, so without the columns' bases; formwork both faces (OE.2.2.6, OE.2.3.5);
 * - columns: from the top of the foundation in the first storey, sobrecimiento not included, from floor to floor above;
 *   formwork their perimeter less the faces the masonry walls are against (OE.2.3.7);
 * - beams, soleras and lintels: between the faces of the columns; formwork their faces in contact, a side the slab is
 *   against only below it, the soffit of those not on a wall (OE.2.3.8), as foundation beams (OE.2.3.3);
 * - solid slabs: area by thickness; formwork net area and the edges of their openings (OE.2.3.9.1);
 * - ribbed slabs: as if solid less their blocks; formwork their whole area; their blocks (OE.2.3.9.2);
 * - confined masonry walls, sills with them: net area, the openings taken out (OE.3.1.9);
 * - reinforcement: each bar's length with its hooks, bends and laps by its weight per metre, in the part for the steel of
 *   its host's item.
 * Where the model does not say (toothing of columns into walls, crossings of beams without a column), it is not counted.
 */
export function meteringContributions(model: BimModel): MeteringContribution[] {
  const elevation = new Map(model.levels.map((level) => [level.id, level.elevation]));
  const storeys = [...model.levels].sort((a, b) => a.elevation - b.elevation);
  // A wall stands on a level and belongs to the storey above it.
  const storeyOf = (base: string) => storeys[storeys.findIndex((level) => level.id === base) + 1]?.id ?? base;
  const lines = new Map<string, MeteringContribution>();
  // The element being measured: what each quantity below is added to.
  let element = '', elementName = '';
  const measuring = (key: string, name: string) => { element = key; elementName = name; };
  const add = (level: string, group: MeteringGroup, item: MeteringItem | undefined, quantity: number, concrete?: number, finish?: BimFinish) => {
    if (!item || !(quantity > 0)) return;
    const key = `${element}|${item.code}|${concrete ?? ''}|${finish?.id ?? ''}`, line = lines.get(key) ?? { element, elementName, level, code: item.code, name: item.name, group: group.name, unit: item.unit, ...(concrete !== undefined ? { concrete } : {}), ...(finish ? { finish: { id: finish.id, name: finish.name } } : {}), quantity: 0 };
    line.quantity += quantity; lines.set(key, line);
  };
  /** A group measured as a whole: its own code and unit. */
  const whole = (group: MeteringGroup): MeteringItem | undefined => group.unit ? { code: group.code, name: group.name, unit: group.unit } : undefined;
  const concreteOf = (group: MeteringGroup) => group.concrete ?? whole(group);

  // Columns: each part from its base level to its top; less the faces masonry walls of its storey are against.
  const masonry = model.walls.filter((wall) => wall.material === 'masonry');
  const embedded = (column: BimColumn) => {
    const { at, size } = column, half = { x: size.x / 2, y: size.y / 2 }, near = 0.01;
    return masonry.filter((wall) => wall.base === column.base).reduce((sum, wall) => sum + [wall.start, wall.end].reduce((faces, p) => {
      const onX = Math.abs(Math.abs(p.x - at.x) - half.x) < near && Math.abs(p.y - at.y) <= half.y + near;
      const onY = Math.abs(Math.abs(p.y - at.y) - half.y) < near && Math.abs(p.x - at.x) <= half.x + near;
      return faces + (onX ? Math.min(size.y, wall.thickness) : onY ? Math.min(size.x, wall.thickness) : 0) * wall.height;
    }, 0), 0);
  };
  for (const column of model.columns) {
    const group = groupOf(column.data);
    if (!group) continue;
    const height = (elevation.get(column.top) ?? 0) - (elevation.get(column.base) ?? 0);
    measuring(`column:${column.id}`, column.name);
    add(column.top, group, concreteOf(group), column.size.x * column.size.y * height, column.data?.concrete);
    add(column.top, group, group.formwork, Math.max(0, 2 * (column.size.x + column.size.y) * height - embedded(column)));
  }

  // Beams: a side the slab of its level is against, formed only below the slab; the soffit of one not on a wall.
  const slabAt = (beam: BimBeam, side: 1 | -1) => {
    const length = lengthOf(beam), axis = { x: (beam.end.x - beam.start.x) / length, y: (beam.end.y - beam.start.y) / length };
    const probe = { x: (beam.start.x + beam.end.x) / 2 - axis.y * side * (beam.width / 2 + 0.05), y: (beam.start.y + beam.end.y) / 2 + axis.x * side * (beam.width / 2 + 0.05) };
    return model.floors.find((floor) => floor.level === beam.level && inside(open(floor.outline), probe));
  };
  for (const beam of model.beams) {
    const group = groupOf(beam.data);
    if (!group || beam.role === 'vigueta') continue;
    const length = lengthOf(beam), level = beam.level;
    measuring(`beam:${beam.id}`, beam.name);
    add(level, group, concreteOf(group), length * beam.width * beam.depth, beam.data?.concrete);
    const sides = ([1, -1] as const).reduce((sum, side) => sum + length * Math.max(0, beam.depth - (slabAt(beam, side)?.thickness ?? 0)), 0);
    add(level, group, group.formwork, sides + (beam.role === 'solera' || beam.role === 'cimentacion' ? 0 : length * beam.width));
  }

  // Slabs.
  for (const floor of model.floors) {
    const group = groupOf(floor.data);
    if (!group) continue;
    const net = netArea(floor), edges = floor.holes.reduce((sum, hole) => sum + perimeter(open(hole)), 0), height = floor.data?.ribbed?.height ?? floor.thickness;
    measuring(`floor:${floor.id}`, floor.name);
    add(floor.level, group, concreteOf(group), slabConcrete(floor), floor.data?.concrete);
    add(floor.level, group, group.formwork, net + edges * height);
    if (floor.data?.blocks) add(floor.level, group, group.blocks, floor.data.blocks);
  }
  // Strip footings, one ring each, their crossings already one.
  for (const footing of model.footings) {
    const group = groupOf(footing.data);
    if (!group) continue;
    measuring(`footing:${footing.id}`, footing.name);
    add(footing.level, group, concreteOf(group), (area(open(footing.outline)) - footing.holes.reduce((sum, hole) => sum + area(open(hole)), 0)) * footing.thickness, footing.data?.concrete);
  }
  // The earthworks of the foundation, each footing's and each foundation beam's out of them: what is dug, what fills it
  // back of what was dug, what is carried away swollen, where the swell of the soil is given; and the blinding.
  if (model.site) {
    const { simpleExcavation, ownFill, interiorLevelling: levelling, surplusDisposal, blinding } = METRADOS_2010, swell = model.site.swell;
    const owners = new Map<string, { name: string; level: string }>([
      ...model.footings.map((item) => [`footing:${item.id}`, { name: item.name, level: item.level }] as const),
      ...model.beams.map((item) => [`beam:${item.id}`, { name: item.name, level: item.level }] as const),
    ]);
    for (const [key, work] of earthworks(model, model.site)) {
      const owner = owners.get(key)!;
      measuring(key, owner.name);
      add(owner.level, simpleExcavation, whole(simpleExcavation), work.excavation);
      add(owner.level, ownFill, whole(ownFill), work.excavation - work.buried);
      if (swell) add(owner.level, surplusDisposal, whole(surplusDisposal), work.buried * swell);
      add(owner.level, blinding, whole(blinding), work.blinding);
    }
    // Levelled within the foundation, as a whole: the rooms it closes are not of one footing.
    const footing = model.footings[0];
    if (footing) { measuring('cimentacion:nivelacion', 'Cimentación'); add(footing.level, levelling, whole(levelling), interiorLevelling(model)); }
  }
  // The finishes, only those the project gives each face and element, each a partida of its own: each wall's plaster,
  // inside and out, and its reveals; each column's and beam's; each storey's floors and ceilings; and the paint.
  {
    const { interiorPlaster, exteriorPlaster, concreteWallPlaster, columnPlaster, beamPlaster, reveals, ceilingPlaster, subfloor, groundSlab, paint } = METRADOS_2010, done = finishes(model);
    // So much of a surface, in the item its plaster goes to; its paint as paint.
    const finished = (level: string, plaster: MeteringGroup, area: number, on: readonly BimFinish[] | undefined) => {
      for (const finish of on ?? []) {
        const group = finish.kind === 'plaster' ? plaster : finish.kind === 'paint' ? paint : undefined;
        if (group) add(level, group, whole(group), area, undefined, finish);
      }
    };
    const plasterOf = (on: readonly BimFinish[] | undefined) => on?.find((finish) => finish.kind === 'plaster');
    const overWalls = model.finishes?.overWalls ?? [];
    for (const wall of model.walls) {
      const finish = done.walls.get(wall.id);
      if (!finish) continue;
      measuring(`wall:${wall.id}`, wall.name);
      const level = storeyOf(wall.base), faces = [wall.finishes?.left, wall.finishes?.right];
      finish.looks.forEach((onto, side) => {
        const on = faces[side];
        if (onto === 'solid' || !on || !plasterOf(on)) return;
        finished(level, wall.material === 'concrete' ? concreteWallPlaster : onto === 'room' ? interiorPlaster : exteriorPlaster, finish.face, [...on, ...overWalls]);
      });
      // Its reveals, plastered as its faces are.
      const plaster = plasterOf(faces[0]) ?? plasterOf(faces[1]);
      if (plaster) add(level, reveals, whole(reveals), finish.reveals, undefined, plaster);
    }
    for (const column of model.columns) { const area = done.columns.get(column.id); if (area) { measuring(`column:${column.id}`, column.name); finished(column.top, columnPlaster, area, column.finishes); } }
    for (const beam of model.beams) {
      const area = done.beams.get(beam.id), head = done.lintels.get(beam.id), plaster = plasterOf(beam.finishes);
      if (!area && !head) continue;
      measuring(`beam:${beam.id}`, beam.name);
      if (area) finished(beam.level, beamPlaster, area, beam.finishes);
      if (head && plaster) add(beam.level, reveals, whole(reveals), head, undefined, plaster);
    }
    for (const room of done.rooms) {
      measuring(`ambientes:${room.level}`, `Ambientes ${room.level}`);
      for (const finish of model.finishes?.rooms ?? []) {
        const group = finish.kind === 'ceiling' ? ceilingPlaster : finish.kind === 'subfloor' ? subfloor : finish.kind === 'paint' ? paint : finish.kind === 'groundSlab' && room.first ? groundSlab : undefined;
        if (group) add(room.level, group, whole(group), room.area, undefined, finish);
      }
    }
  }
  // Walls: sobrecimientos and placas by volume, masonry by net area.
  const openingArea = (wall: BimWall) => (wall.openings ?? []).reduce((sum, item) => sum + lengthOf(item) * (item.top - item.bottom), 0);
  for (const wall of model.walls) {
    const group = groupOf(wall.data);
    if (!group) continue;
    const length = lengthOf(wall), level = wall.role === 'sobrecimiento' ? wall.base : storeyOf(wall.base), faces = length * wall.height - openingArea(wall);
    measuring(`wall:${wall.id}`, wall.name);
    if (group.unit === 'm2') { add(level, group, whole(group), faces); continue; }
    add(level, group, concreteOf(group), faces * wall.thickness, wall.data?.concrete);
    add(level, group, group.formwork, 2 * faces);
  }
  // Reinforcement: by its host's level, in the part for the steel of the host's item.
  const levelOf = new Map<string, string>([
    ...model.columns.map((item) => [`column:${item.id}`, item.top] as const), ...model.beams.map((item) => [`beam:${item.id}`, item.level] as const),
    ...model.floors.map((item) => [`floor:${item.id}`, item.level] as const), ...model.footings.map((item) => [`footing:${item.id}`, item.level] as const),
    ...model.walls.map((item) => [`wall:${item.id}`, item.role === 'sobrecimiento' ? item.base : storeyOf(item.base)] as const),
  ]);
  const types = new Map(model.barTypes.map((type) => [type.name, type]));
  const names = new Map<string, string>([
    ...model.columns.map((item) => [`column:${item.id}`, item.name] as const), ...model.beams.map((item) => [`beam:${item.id}`, item.name] as const),
    ...model.floors.map((item) => [`floor:${item.id}`, item.name] as const), ...model.footings.map((item) => [`footing:${item.id}`, item.name] as const),
    ...model.walls.map((item) => [`wall:${item.id}`, item.name] as const),
  ]);
  for (const rebar of model.rebars) {
    const host = `${rebar.host.kind}:${rebar.host.id}`, steel = rebar.data?.itemCode, group = GROUPS.find((item) => item.steel?.code === steel);
    if (!group) continue;
    measuring(host, names.get(host) ?? host);
    add(levelOf.get(host) ?? '', group, group.steel, cutLength(rebar, types.get(rebar.bar)) * (rebar.repeat?.count ?? 1) * unitWeight(types.get(rebar.bar)));
  }
  return [...lines.values()].sort((a, b) => order(a.code).localeCompare(order(b.code)) || (a.concrete ?? 0) - (b.concrete ?? 0) || a.element.localeCompare(b.element));
}

const order = (code: string) => code.split(/[.]/).map((part) => /^\d+$/.test(part) ? part.padStart(3, '0') : part).join('.');

/** The bill of quantities by level, item and concrete: the contributions of the elements added together. */
export function partidaQuantities(model: BimModel): PartidaLine[] {
  const lines = new Map<string, PartidaLine>();
  for (const { element: _element, elementName: _name, ...line } of meteringContributions(model)) {
    const key = `${line.level}|${line.code}|${line.concrete ?? ''}|${line.finish?.id ?? ''}`, known = lines.get(key);
    lines.set(key, known ? { ...known, quantity: known.quantity + line.quantity } : line);
  }
  return [...lines.values()].sort((a, b) => order(a.code).localeCompare(order(b.code)) || (a.concrete ?? 0) - (b.concrete ?? 0) || (a.finish?.name ?? '').localeCompare(b.finish?.name ?? ''));
}

/** What the finishes of the model leave not defined, by element: what is seen of it, and has no finishes said. */
export function finishGaps(model: BimModel): { element: string; what: string }[] {
  const done = finishes(model), gaps = new Map<string, { element: string; what: string }>();
  const gap = (element: string, what: string) => { if (!gaps.has(`${what}|${element}`)) gaps.set(`${what}|${element}`, { element, what }); };
  let plastered = false;
  for (const wall of model.walls) {
    const finish = done.walls.get(wall.id), faces = [wall.finishes?.left, wall.finishes?.right];
    finish?.looks.forEach((onto, side) => {
      const on = faces[side];
      if (onto === 'solid') return;
      if (!on) gap(wall.name, wall.role === 'alfeizar' ? 'Alféizar' : 'Muro');
      else if (on.some((item) => item.kind === 'plaster')) plastered = true;
    });
  }
  if (plastered && !model.finishes?.overWalls) gap('Caras tarrajeadas', 'Sobre los muros');
  for (const column of model.columns) if (done.columns.get(column.id) && !column.finishes) gap(column.name, 'Columna');
  for (const beam of model.beams) if ((done.beams.get(beam.id) || done.lintels.get(beam.id)) && !beam.finishes) gap(beam.name, beam.role === 'dintel' ? 'Dintel' : beam.role === 'solera' ? 'Solera' : 'Viga');
  if (!model.finishes?.rooms) for (const room of done.rooms) if (room.area > 0) gap(`Ambientes ${room.level}`, 'Ambientes');
  return [...gaps.values()];
}

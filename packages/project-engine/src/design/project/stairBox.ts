import type { RoofParapetLoad } from '@app-alba/structural-core';
import type { BuildingVerificationInput } from '../../shared/contracts.js';
import { measured, planObjects, type PlanObject } from './geometry.js';
import { storeysOf } from './objectLevels.js';
import type { ProjectSettings } from './ProjectDocument.js';
import { planPanels } from './slabPanels.js';
import { parapetHeightOf } from './objectHeights.js';

/**
 * A stair box on the roof (caja de escalera) is no storey of the building: the E.030 weighs the roof as such (art. 31 d)
 * and leaves it out of the mass and geometry irregularities, and the E.070 counts its storeys in N. Its level is the
 * last one, marked; everything on it alone is carried to the roof as permanent loads, as parapets are, on the walls of
 * the house beneath.
 */
export function stairBoxLevel(settings: Pick<ProjectSettings, 'building'>): ProjectSettings['building']['levels'][number] | undefined {
  const levels = settings.building.levels, last = levels.at(-1);
  return levels.length > 1 && last?.stairBox ? last : undefined;
}

/** The storeys of the building as the calculations take them: a stair box's left out. */
export function analysisLevels<T extends { id: string }>(settings: Pick<ProjectSettings, 'building'>, levels: readonly T[]): readonly T[] {
  const box = stairBoxLevel(settings);
  return box ? levels.filter((level) => level.id !== box.id) : levels;
}

type Box = { x0: number; x1: number; y0: number; y1: number };
const boxOf = (object: Pick<PlanObject, 'points'>): Box => {
  const xs = object.points.map((point) => point.x), ys = object.points.map((point) => point.y);
  return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
};
const centreOf = (box: Box) => ({ x: (box.x0 + box.x1) / 2, y: (box.y0 + box.y1) / 2 });
/** How much two rectangles share, a contact counted as a sliver. */
const shared = (a: Box, b: Box, reach = 0.02) => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) + reach) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) + reach);

/**
 * The wall of a storey that carries a piece standing on it: the one it shares most with; failing that, the nearest.
 * Undefined where the storey has no wall.
 */
function carrierOn(settings: ProjectSettings, objects: readonly PlanObject[], levelId: string): ((piece: Box) => PlanObject) | undefined {
  const beneath = objects.filter((object) => object.category === 'wall' && storeysOf(settings, object.handle).includes(levelId)).map((wall) => ({ wall, box: boxOf(wall) }));
  if (!beneath.length) return undefined;
  return (piece) => {
    const best = beneath.map((item) => ({ ...item, area: shared(item.box, piece) })).sort((a, b) => b.area - a.area)[0]!;
    if (best.area > 0) return best.wall;
    const centre = centreOf(piece), distance = (item: Box) => Math.hypot(centreOf(item).x - centre.x, centreOf(item).y - centre.y);
    return [...beneath].sort((a, b) => distance(a.box) - distance(b.box))[0]!.wall;
  };
}

/** The roof's parapets that stand on no wall of the last storey: drawn over nothing, their weight has no wall to reach. */
export function unsupportedParapets(settings: ProjectSettings): readonly PlanObject[] {
  const roof = analysisLevels(settings, settings.building.levels).at(-1);
  if (!roof) return [];
  const objects = planObjects(settings).filter((object) => !object.excluded);
  const walls = objects.filter((object) => object.category === 'wall' && storeysOf(settings, object.handle).includes(roof.id)).map(boxOf);
  return objects.filter((object) => object.category === 'parapet' && !walls.some((wall) => shared(wall, boxOf(object), 0) > 0));
}

/**
 * The roof's parapets as the calculations take them: each a permanent load on the roof, on the wall of the last storey
 * it stands on, as high as it is; masonry, with its plaster (E.030 art. 31: permanent load of the roof).
 */
function roofParapets(settings: ProjectSettings, input: BuildingVerificationInput): RoofParapetLoad[] {
  const roof = analysisLevels(settings, settings.building.levels).at(-1);
  const objects = planObjects(settings).filter((object) => !object.excluded), parapets = objects.filter((object) => object.category === 'parapet');
  if (!roof || !parapets.length) return [];
  const carrier = carrierOn(settings, objects, roof.id);
  if (!carrier) throw new Error(`La azotea ${roof.id} no tiene muros que sostengan sus parapetos.`);
  const plaster = input.typicalFloor.plasterThickness > 0 ? { plasterThickness: input.typicalFloor.plasterThickness } : {};
  return parapets.flatMap((parapet) => {
    const measure = measured(parapet), outline = boxOf(parapet);
    return measure ? [{ name: parapet.name, wallTag: carrier(outline).name, length: measure.length, thickness: measure.thickness, height: parapetHeightOf(settings, parapet.handle), ...plaster, centroid: centreOf(outline) }] : [];
  });
}

/** What the calculations read the plan from: the roof's parapets they take as loads, not as objects of a storey. */
export function withoutRoofSources<T extends { parapets?: unknown }>(sources: T): Omit<T, 'parapets'> {
  const { parapets: _parapets, ...rest } = sources;
  return rest;
}

/** The building's input with its roof's parapets and its stair box carried to the roof as loads. */
export function foldRoof(settings: ProjectSettings, input: BuildingVerificationInput): BuildingVerificationInput {
  const parapets = roofParapets(settings, input), folded = foldStairBox(settings, input);
  return {
    ...folded, typicalFloor: { ...folded.typicalFloor, sources: withoutRoofSources(folded.typicalFloor.sources) },
    ...(parapets.length ? { roof: { ...folded.roof, parapets: [...(folded.roof?.parapets ?? []), ...parapets] } } : {}),
  };
}

/**
 * The building's input with its stair box carried to the roof: the box's level left out, and each of its walls (with
 * its solera), columns, lintels and slab a roof load on the wall of the storey below it shares most with. The walls of
 * masonry by its weight; the concrete and the slab by the catalog's concrete and the slab's own weight per area.
 */
export function foldStairBox(settings: ProjectSettings, input: BuildingVerificationInput): BuildingVerificationInput {
  const box = stairBoxLevel(settings);
  if (!box) return input;
  return {
    ...input, levels: input.levels.filter((level) => level.id !== box.id),
    roof: { ...input.roof, parapets: [...(input.roof?.parapets ?? []), ...stairBoxLoads(settings, input).map((item) => item.load)] },
  };
}

/** A load of the stair box, with the wall of the box it is (its walls, their solera and its slab's share); none for its columns and lintels. */
export interface StairBoxLoad { load: RoofParapetLoad; boxWall?: PlanObject }

/** The stair box as loads on the walls of the storey below; none without a box. */
export function stairBoxLoads(settings: ProjectSettings, input: BuildingVerificationInput): StairBoxLoad[] {
  const box = stairBoxLevel(settings);
  if (!box) return [];
  const levels = settings.building.levels, below = levels[levels.length - 2]!;
  const only = (key: string) => { const storeys = storeysOf(settings, key); return storeys.length === 1 && storeys[0] === box.id; };
  const objects = planObjects(settings).filter((object) => !object.excluded);
  const onBox = objects.filter((object) => only(object.handle));
  const carrier = carrierOn(settings, objects, below.id);
  if (!carrier) throw new Error(`La caja de escalera ${box.id} no tiene muros debajo, en ${below.id}, que la sostengan.`);
  const concrete = input.specificWeights.concrete, floor = input.typicalFloor, loads: StairBoxLoad[] = [];
  const plaster = floor.plasterThickness > 0 ? { plasterThickness: floor.plasterThickness } : {};
  const solera = box.bondBeamDepth ?? input.slabThickness;
  const walls = onBox.filter((object) => object.category === 'wall');
  for (const wall of walls) {
    const measure = measured(wall), outline = boxOf(wall);
    if (!measure) continue;
    const common = { wallTag: carrier(outline).name, length: measure.length, thickness: measure.thickness, centroid: centreOf(outline) };
    loads.push({ load: { name: `Caja ${box.id} ${wall.name}`, ...common, height: box.wallHeight, ...plaster }, boxWall: wall });
    if (solera > 0) loads.push({ load: { name: `Caja ${box.id} solera ${wall.name}`, ...common, height: solera, weightPerVolume: concrete }, boxWall: wall });
  }
  for (const piece of onBox.filter((object) => object.category === 'column' || object.category === 'frame-column' || object.category === 'lintel')) {
    const outline = boxOf(piece), height = piece.category === 'lintel' ? floor.lintelDepths?.[piece.handle] ?? solera : box.wallHeight;
    if (!(height > 0)) continue;
    loads.push({ load: { name: `Caja ${box.id} ${piece.name}`, wallTag: carrier(outline).name, length: outline.x1 - outline.x0, thickness: outline.y1 - outline.y0, height, weightPerVolume: concrete, centroid: centreOf(outline) } });
  }
  // Its slab by its own weight per area, shared among the box's walls by their length.
  const lengths = walls.map((wall) => ({ wall, length: measured(wall)?.length ?? 0 })).filter((item) => item.length > 0), total = lengths.reduce((sum, item) => sum + item.length, 0);
  for (const panel of planPanels(settings).filter((item) => only(item.id))) {
    const regime = floor.slabAssignments?.find((item) => item.panelId === panel.id)?.regime;
    const perArea = regime?.type === 'unidirectional' && regime.construction !== 'solid' ? regime.selfWeightPerArea : (regime?.thickness ?? input.slabThickness) * concrete;
    const centroid = centreOf(boxOf(panel));
    for (const { wall, length } of total > 0 ? lengths : [{ wall: undefined, length: 1 }]) {
      const share = total > 0 ? length / total : 1, carried = wall ? carrier(boxOf(wall)) : carrier(boxOf(panel));
      loads.push({ load: { name: `Caja ${box.id} losa ${panel.label}${wall ? ` ${wall.name}` : ''}`, wallTag: carried.name, length: panel.area * share, thickness: 1, height: 1, weightPerVolume: perArea, centroid }, ...(wall ? { boxWall: wall } : {}) });
    }
  }
  return loads;
}

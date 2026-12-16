import { assignedMaterial } from '@app-alba/structural-core/materials/MaterialCatalog';
import { METRADOS_2010, type MeteringGroup } from '@app-alba/peru-rne';
import type { BimData, BimModel } from '../../../shared/bim.js';
import { catalogSteel, chosenBarCatalog } from '../barCatalogs.js';
import { confinementCriteria } from '../confinementCriteria.js';
import { confinementTypes, finalDesigns } from '../confinementLayout.js';
import { footingOf, foundationBeamOf, plinthOf, soilOf } from '../foundations/soil.js';
import { sameTag } from '../geometry.js';
import type { ConfinementElementRecord, ProjectSettings } from '../ProjectDocument.js';
import { slabMaterials } from '../slabs/slabSettings.js';
import { fromDesign } from '../designUnits.js';
import { cutLength, unitWeight } from './rebarSchedule.js';
import { meteringContributions } from '../metering/partidaQuantities.js';

/** How a design came out, as its tables say it. */
const STATUS: Readonly<Record<ConfinementElementRecord['status'], string>> = { VERIFIED: 'Cumple', REJECTED: 'Sin solución', INCOMPLETE: 'Falta' };

/** The items each element goes in, of the Norma Técnica de Metrados (peru-rne), and how the steel of what has none is told. */
const ITEMS = METRADOS_2010;

/**
 * The model with what each element is (BimData): its kind and the item of the Norma Técnica de Metrados it goes in
 * (R.D. N° 073-2010-VIVIENDA/VMCS-DNC), the code and the outcome of its design where it has one, its concrete's f'c
 * and its steel's fy. Confinement columns are COLUMNAS (OE.2.3.7); soleras and lintels, VIGAS (OE.2.3.8), which «comprende
 * … vigas de amarre y dinteles»; the masonry walls and their sills, MUROS DE ALBAÑILERÍA CONFINADA (OE.3.1.9), the sill
 * being of the wall's area as only the window's opening is taken out of it. The bars go in the part for the steel of
 * their host's item. Where the values come from: the confinement designs and the material and bar catalogs for walls,
 * columns and beams; the slab settings for slabs; the soil settings for the foundation. The geometry does not change.
 */
export function withBimData(model: BimModel, settings: ProjectSettings, records: readonly ConfinementElementRecord[]): BimModel {
  const concrete = tryOr(() => assignedMaterial(settings.materials, 'concrete').compressiveStrength);
  const steel = tryOr(() => catalogSteel(chosenBarCatalog(settings, confinementCriteria(settings).barCatalog), settings.materials).yieldStrength);
  const slab = tryOr(() => slabMaterials(settings)), soil = soilOf(settings), footing = footingOf(soil), plinth = plinthOf(soil), tie = foundationBeamOf(soil);
  const final = finalDesigns(records, confinementTypes(records));
  const status = (record: ConfinementElementRecord | undefined) => record ? STATUS[record.status] : undefined;
  const footingOfWall = (wall: string) => records.find((record) => record.kind === 'footing' && sameTag(record.wallId, wall));
  const slabOf = (levelId: string, panelId: string) => records.find((record) => record.kind === 'slab' && record.id === `${levelId}/slab/${panelId}`);
  // Each element's item group, by its key, for its bars.
  const groups = new Map<string, MeteringGroup>();
  const data = (key: string, element: string, group: MeteringGroup, extra: Loose = {}): BimData => { groups.set(key, group); return clean({ element, item: group.name, itemCode: group.code, ...extra }); };

  const walls = model.walls.map((wall) => {
    if (wall.role === 'sobrecimiento') {
      const own = wall.id.slice(wall.id.indexOf(':') + 1).replace(/#\d+$/, ''), reinforced = plinth.kind === 'reinforced';
      return { ...wall, data: data(`wall:${wall.id}`, 'Sobrecimiento', reinforced ? ITEMS.reinforcedPlinths : ITEMS.plainPlinths, { status: status(footingOfWall(own)), concrete: plinth.concreteStrength, ...(reinforced ? { steel: plinth.steelYield } : {}) }) };
    }
    if (wall.role === 'alfeizar') return { ...wall, data: data(`wall:${wall.id}`, 'Alféizar', ITEMS.confinedMasonry) };
    return { ...wall, data: wall.material === 'concrete' ? data(`wall:${wall.id}`, 'Placa', ITEMS.concreteWalls, { concrete, steel }) : data(`wall:${wall.id}`, 'Muro de albañilería', ITEMS.confinedMasonry) };
  });
  const columns = model.columns.map((column) => {
    const designed = final.columns.find((item) => item.levelId === column.top && sameTag(item.name, column.name));
    return { ...column, data: data(`column:${column.id}`, column.role === 'confinement' ? 'Columna de confinamiento' : 'Columna', ITEMS.columns, { code: designed?.code, status: status(designed?.record), concrete, steel }) };
  });
  const beams = model.beams.map((beam) => {
    switch (beam.role) {
      case 'solera': {
        const designed = final.soleras.find((item) => item.levelId === beam.level && sameTag(item.wallId, beam.name.replace(/^S-/, '')));
        return { ...beam, data: data(`beam:${beam.id}`, 'Solera', ITEMS.beams, { code: designed?.code, status: status(designed?.record), concrete, steel }) };
      }
      case 'dintel': {
        const designed = final.lintels.find((item) => item.levelId === beam.level && sameTag(item.name, beam.name));
        return { ...beam, data: data(`beam:${beam.id}`, 'Dintel', ITEMS.beams, { code: designed?.code, status: status(designed?.record), concrete, steel }) };
      }
      case 'cimentacion': {
        const from = beam.name.replace(/^Viga de cimentación /, '').split('-')[0] ?? '';
        return { ...beam, data: data(`beam:${beam.id}`, 'Viga de cimentación', ITEMS.foundationBeams, { status: status(footingOfWall(from)), concrete: tie.concreteStrength, steel: tie.steelYield }) };
      }
      case 'vigueta': {
        const [levelId, panelId] = beam.id.split('/');
        return { ...beam, data: data(`beam:${beam.id}`, 'Vigueta', ITEMS.ribbedSlabs, { status: status(slabOf(levelId!, panelId!)), concrete: slab?.concreteStrength, steel: slab?.steelYield }) };
      }
      default: return { ...beam, data: data(`beam:${beam.id}`, 'Viga', ITEMS.beams, { concrete, steel }) };
    }
  });
  const floors = model.floors.map((floor) => {
    const [levelId, panelId] = floor.id.split('/'), record = slabOf(levelId!, panelId!), ribbed = record?.slab?.kind === 'ribbed';
    return { ...floor, data: data(`floor:${floor.id}`, ribbed ? 'Losa aligerada' : 'Losa maciza', ribbed ? ITEMS.ribbedSlabs : ITEMS.solidSlabs, { code: floor.name, status: status(record), concrete: slab?.concreteStrength, steel: slab?.steelYield,
      ...(record?.slab?.kind === 'ribbed' && record.slab.blocks !== undefined ? { blocks: record.slab.blocks } : {}),
      ...(record?.slab?.kind === 'ribbed' && record.slab.ribSpacing && record.slab.ribWidth && record.slab.topping ? { ribbed: ribbedOf(record.slab) } : {}) }) };
  });
  const reinforced = footing.kind === 'reinforced';
  const footings = model.footings.map((item) => ({ ...item, data: data(`footing:${item.id}`, 'Cimiento corrido', reinforced ? ITEMS.reinforcedFootings : ITEMS.plainStripFootings, { concrete: footing.concreteStrength, ...(reinforced ? { steel: footing.steelYield } : {}) }) }));
  // The bars: the steel of what holds them.
  const held = new Map<string, BimData | undefined>([
    ...walls.map((item) => [`wall:${item.id}`, item.data] as const), ...columns.map((item) => [`column:${item.id}`, item.data] as const),
    ...beams.map((item) => [`beam:${item.id}`, item.data] as const), ...floors.map((item) => [`floor:${item.id}`, item.data] as const),
    ...footings.map((item) => [`footing:${item.id}`, item.data] as const),
  ]);
  const sizes = new Map(model.barTypes.map((type) => [type.name, type]));
  const rebars = model.rebars.map((rebar) => {
    const host = held.get(`${rebar.host.kind}:${rebar.host.id}`), size = sizes.get(rebar.bar);
    const weight = size ? cutLength(rebar, size) * (rebar.repeat?.count ?? 1) * unitWeight(size) : undefined;
    // The part for the steel of its host's item: «PARA LA ARMADURA DE ACERO».
    const part = groups.get(`${rebar.host.kind}:${rebar.host.id}`)?.steel;
    return { ...rebar, data: clean({ element: rebar.style === 'tie' ? 'Estribo' : 'Barra', item: part?.name ?? 'PARA LA ARMADURA DE ACERO', itemCode: part?.code, code: host?.code, status: host?.status, steel: host?.steel, weight }) };
  });
  return withStoreys({ ...model, walls, columns, beams, floors, footings, rebars });
}

/**
 * Each element with the storey it is built in, as the metering gives it (a wall the storey above the level it stands on,
 * a column the one it reaches); one the metering leaves out, the level it is on; a bar, its host's.
 */
function withStoreys(model: BimModel): BimModel {
  const names = new Map(model.levels.map((level) => [level.id, level.name])), measured = new Map<string, string>();
  for (const line of meteringContributions(model)) if (!measured.has(line.element)) measured.set(line.element, line.level);
  const storey = (key: string, fallback: string | undefined) => { const level = measured.get(key) ?? fallback; return level === undefined ? undefined : names.get(level) ?? level; };
  const tagged = <T extends { id: string; data?: BimData }>(kind: string, items: readonly T[], fallback: (item: T) => string | undefined) =>
    items.map((item) => { const value = item.data && storey(`${kind}:${item.id}`, fallback(item)); return value && item.data ? { ...item, data: { ...item.data, storey: value } } : item; });
  const walls = tagged('wall', model.walls, () => undefined), columns = tagged('column', model.columns, (item) => item.top), beams = tagged('beam', model.beams, (item) => item.level);
  const floors = tagged('floor', model.floors, (item) => item.level), footings = tagged('footing', model.footings, (item) => item.level);
  const rebars = model.rebars.map((rebar) => { const value = rebar.data && storey(`${rebar.host.kind}:${rebar.host.id}`, undefined); return value && rebar.data ? { ...rebar, data: { ...rebar.data, storey: value } } : rebar; });
  return { ...model, walls, columns, beams, floors, footings, rebars };
}

/** An aligerado's height and the volume of one of its blocks: as wide as the bay between ribs, as long as set, as high as below the topping. */
function ribbedOf(slab: Extract<NonNullable<ConfinementElementRecord['slab']>, { kind: 'ribbed' | 'solid' }>): { height: number; blockVolume: number } {
  const height = fromDesign(slab.height, 'length'), topping = fromDesign(slab.topping!, 'length');
  const width = fromDesign(slab.ribSpacing!, 'length') - fromDesign(slab.ribWidth!, 'length'), length = slab.blockLength === undefined ? 0.3 : fromDesign(slab.blockLength, 'length');
  return { height, blockVolume: width * length * (height - topping) };
}
/** The optional fields of BimData as they are read, any of them perhaps without a value. */
type Loose = { [K in Exclude<keyof BimData, 'element' | 'item' | 'itemCode'>]?: BimData[K] | undefined };
/** A value read from what the project sets, or none where it cannot be read. */
function tryOr<T>(read: () => T): T | undefined {
  try { return read(); } catch { return undefined; }
}
/** Data without the fields it has no value for. */
function clean(data: Loose & Pick<BimData, 'element' | 'item'> & { itemCode?: string | undefined }): BimData {
  return Object.fromEntries(Object.entries(data).filter(([, value]) => value !== undefined && value !== '')) as unknown as BimData;
}

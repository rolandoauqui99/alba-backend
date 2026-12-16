import { compareWallTags } from '@app-alba/analysis-core/utils/compareWallTags';
import { maxWidth, minWidth } from '@app-alba/analysis-core';
import type { NumberCategory } from '@app-alba/engineering-units';
import type { BuildingPlanGeometry, LevelVerificationResult, WeightContributionDetail } from '@app-alba/building-analysis';
import type { SheetUnits } from './timeHistorySheets.js';

/** A cell: a text, a number, or a number with the formula it comes from (`{c:N}`, column N of the same row, from 0). */
type Row = (string | number | null | { value: number; formula: string })[];
/** A sheet, split in blocks each with its title or not, and the decimals each column is shown with. */
export interface MeteringSheet { name: string; headers: string[]; rows: Row[]; sections?: { title: string; rows: Row[] }[]; decimals: (number | null)[]; thousands: boolean }

/** What the metering keeps that the workbook reads: each level's loads by owner and component, and the plan. */
export interface MeteringSource {
  levels: readonly Pick<LevelVerificationResult, 'id' | 'index' | 'serviceContributions' | 'seismicContributions'>[];
  plan?: Pick<BuildingPlanGeometry, 'walls'>;
}

/** How many decimals each kind of number is shown with, as the project sets it, and whether thousands are grouped. */
export interface SheetNumbers { decimals(category?: NumberCategory): number; thousands: boolean }

/** The parts of the metering workbook the engineer may choose. */
export const METERING_PARTS = [
  { id: 'service-levels', group: 'Metrado de servicio', label: 'Por nivel y azotea' },
  { id: 'service-summary', group: 'Metrado de servicio', label: 'Peso que llega al primer nivel' },
  { id: 'seismic-levels', group: 'Peso sísmico', label: 'Por entrepiso' },
  { id: 'seismic-summary', group: 'Peso sísmico', label: 'Resumen por entrepiso' },
] as const;
export type MeteringPart = (typeof METERING_PARTS)[number]['id'];

/** Dead loads first, in the order a wall is built up, then whatever else was loaded on it, then the live load. */
const ORDER = ['Muro', 'Tarrajeo', 'Solera', 'Dintel', 'Alfeizar', 'Losa'];
const BLOCKS = [{ key: 'x', title: 'Muros en X' }, { key: 'y', title: 'Muros en Y' }, { key: 'other', title: 'Otros elementos' }] as const;
const clean = (value: number) => Number(value.toPrecision(10));
const key = (tag: string) => tag.trim().toUpperCase();

/** One metering, service or seismic: which loads it reads and what its live load is called. */
interface Metering { prefix: string; loads(level: MeteringSource['levels'][number]): readonly WeightContributionDetail[] | undefined; live: string }
const SERVICE: Metering = { prefix: 'Servicio', loads: (level) => level.serviceContributions, live: 'Carga viva' };
const SEISMIC: Metering = { prefix: 'Sísmico', loads: (level) => level.seismicContributions, live: 'Carga viva participante' };

/**
 * The metering as a workbook, the parts chosen of it:
 * - the service metering, live load at its full value: a sheet per level, N1 to the top one, and one for the roof,
 *   which it keeps as a level of its own; and the load that reaches the first level on each wall, that level included;
 * - the seismic weight of E.030, live load at the share it takes, by storey as it is computed: a sheet per storey, the
 *   roof with the top one; and a summary of the dead, live and total weight of each storey.
 * On each sheet by level, a block for the walls along X and another for those along Y, a row per wall with a column
 * for every component that loads it there (wall, plaster, solera, lintel, sill, slab, area loads, parapets, live load),
 * its dead load and its total. Area loads and parapets are permanent: dead load. Lengths and thicknesses are those the
 * metering measured on the wall's outline; lengths and forces in the units and with the decimals of the project.
 */
export function meteringSheets(source: MeteringSource, units: SheetUnits, numbers: SheetNumbers, parts: readonly MeteringPart[]): MeteringSheet[] {
  const levels = [...source.levels].sort((a, b) => a.index - b.index);
  const walls = new Map((source.plan?.walls ?? []).map((wall) => [key(wall.tag), wall]));
  const blockOf = (owner: string) => walls.get(key(owner))?.direction ?? 'other';
  const force = (value: number) => clean(units.toDisplay(value, 'force')), length = (value: number) => clean(units.toDisplay(value, 'length'));
  const f = units.unit('force'), l = units.unit('length');
  // As the metering measures a wall: its longest side and its shortest.
  const measure = (owner: string): Row => {
    const wall = walls.get(key(owner));
    return wall && wall.points.length >= 3 ? [length(maxWidth([...wall.points])), length(minWidth([...wall.points]))] : [null, null];
  };
  const decimalsFor = (lengths: number, forces: number) => [null, ...Array<number>(lengths).fill(numbers.decimals('length')), ...Array<number>(forces).fill(numbers.decimals('force'))];
  const blocks = (owners: Iterable<string>, row: (owner: string) => Row) => {
    const list = [...owners];
    return BLOCKS.flatMap((block) => {
      const names = list.filter((owner) => blockOf(owner) === block.key).sort(compareWallTags);
      return names.length ? [{ title: block.title, rows: names.map(row) }] : [];
    });
  };
  const rank = (name: string, live: boolean) => (live ? 2000 : 0) + (ORDER.includes(name) ? ORDER.indexOf(name) : 1000);

  /** The loads of one metering on each level it has, the roof included where it keeps it apart: by owner and component. */
  const loadsOf = (metering: Metering) => {
    if (levels.some((level) => !metering.loads(level))) throw new Error('Los metrados guardados no tienen el desglose por muro: ejecuta de nuevo los Metrados.');
    const all = levels.flatMap((level) => metering.loads(level)!);
    const nameOf = (item: { component: string; live: boolean }) => item.live ? metering.live : item.component;
    return [...new Set([...levels.map((level) => level.id), ...all.map((item) => item.levelId)])].map((id) => {
      const items = all.filter((item) => item.levelId === id);
      // Columns: the components that load this level, as a wall is built up, then the rest, then the live load.
      const seen = [...new Map(items.map((item) => [nameOf(item), item.live])).entries()];
      const components = seen.map(([name, live], n) => ({ name, live, rank: rank(name, live) * 1000 + n })).sort((a, b) => a.rank - b.rank);
      const owners = new Map<string, Map<string, number>>();
      for (const item of items) {
        const own = owners.get(item.owner) ?? new Map<string, number>();
        own.set(nameOf(item), (own.get(nameOf(item)) ?? 0) + item.weight);
        owners.set(item.owner, own);
      }
      const part = (owner: string | undefined, live: boolean) => components.filter((item) => item.live === live)
        .reduce((sum, item) => sum + [...owners].filter(([name]) => owner === undefined || name === owner).reduce((total, [, own]) => total + (own.get(item.name) ?? 0), 0), 0);
      return { id, components, owners, part };
    });
  };
  type Loads = ReturnType<typeof loadsOf>;

  const levelSheets = (metering: Metering, loads: Loads) => loads.map(({ id, components, owners, part }): MeteringSheet => {
    const headers = ['Muro', `L (${l})`, `t (${l})`, ...components.map((item) => `${item.name} (${f})`), `Muerta (${f})`, `Total (${f})`];
    const sections = blocks(owners.keys(), (owner) => {
      const own = owners.get(owner)!, dead = part(owner, false);
      // The dead load, the sum of the components before the live ones; the total, it and the live ones.
      const deadCount = components.filter((item) => !item.live).length, deadAt = 3 + components.length;
      const live = components.map((item, n) => item.live ? `+{c:${3 + n}}` : '').join('');
      return [owner, ...measure(owner), ...components.map((item) => force(own.get(item.name) ?? 0)),
        { value: force(dead), formula: deadCount ? `SUM({c:3}:{c:${2 + deadCount}})` : '0' }, { value: force(dead + part(owner, true)), formula: `{c:${deadAt}}${live}` }];
    });
    return { name: `${metering.prefix} ${id}`, headers, rows: sections.flatMap((section) => section.rows), sections, decimals: decimalsFor(2, components.length + 2), thousands: numbers.thousands };
  });

  // What reaches the first level on each wall: its own load there and all it bears above, up to the roof.
  const serviceSummary = (loads: Loads): MeteringSheet => {
    const owners = new Set(loads.flatMap((level) => [...level.owners.keys()]));
    const carried = (owner: string, live: boolean) => loads.reduce((sum, level) => sum + level.part(owner, live), 0);
    const headers = ['Muro', `L (${l})`, `t (${l})`, `Muerta (${f})`, `${SERVICE.live} (${f})`, `Total (${f})`];
    const sections = blocks(owners, (owner) => { const dead = carried(owner, false), live = carried(owner, true); return [owner, ...measure(owner), force(dead), force(live), { value: force(dead + live), formula: '{c:3}+{c:4}' }]; });
    return { name: `${SERVICE.prefix} resumen`, headers, rows: sections.flatMap((section) => section.rows), sections, decimals: decimalsFor(2, 3), thousands: numbers.thousands };
  };

  // The weight of each storey, as the seismic analysis takes it.
  const seismicSummary = (loads: Loads): MeteringSheet => ({
    name: `${SEISMIC.prefix} resumen`, headers: ['Entrepiso', `Muerta (${f})`, `${SEISMIC.live} (${f})`, `Peso (${f})`],
    rows: loads.map(({ id, part }) => { const dead = part(undefined, false), live = part(undefined, true); return [id, force(dead), force(live), { value: force(dead + live), formula: '{c:1}+{c:2}' }]; }),
    decimals: decimalsFor(0, 3), thousands: numbers.thousands,
  });

  const service = parts.some((item) => item.startsWith('service')) ? loadsOf(SERVICE) : [];
  const seismic = parts.some((item) => item.startsWith('seismic')) ? loadsOf(SEISMIC) : [];
  return [
    ...(parts.includes('service-levels') ? levelSheets(SERVICE, service) : []),
    ...(parts.includes('service-summary') ? [serviceSummary(service)] : []),
    ...(parts.includes('seismic-levels') ? levelSheets(SEISMIC, seismic) : []),
    ...(parts.includes('seismic-summary') ? [seismicSummary(seismic)] : []),
  ];
}

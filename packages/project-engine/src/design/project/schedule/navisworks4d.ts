import { METRADOS_2010, type MeteringGroup, type MeteringItem } from '@app-alba/peru-rne';
import type { BimModel } from '../../../shared/bim.js';
import { meteringContributions } from '../metering/partidaQuantities.js';

/**
 * The 4D of the structure for Navisworks: a task for each item group of each storey, in the order it is built, as long
 * as its quantities take at the daily outputs given; and a search set of the same name for each, that finds its
 * elements by the parameters the Revit export writes («ALBA Nivel», «ALBA Código de partida»), so that TimeLiner
 * attaches each task to its set by name.
 */

const { plainStripFootings, reinforcedFootings, foundationBeams, plainPlinths, reinforcedPlinths, confinedMasonry, concreteWalls, columns, beams, solidSlabs, ribbedSlabs } = METRADOS_2010;
/** The groups of the structure in the order a storey is built: the foundation, then the walls, their columns, the beams and the slab over them. */
export const BUILD_ORDER: readonly MeteringGroup[] = [plainStripFootings, reinforcedFootings, foundationBeams, plainPlinths, reinforcedPlinths, confinedMasonry, concreteWalls, columns, beams, solidSlabs, ribbedSlabs];

/** An output a crew makes in a day, of one item, in its unit: the reference values, the engineer's to change. */
export interface DailyOutput { code: string; group: string; item: string; unit: string; perDay: number }

/** Reference daily outputs of a crew, in the line of CAPECO's tables for building in Peru; each the engineer's to change. */
const REFERENCE: Readonly<Record<string, { concrete?: number; formwork?: number; steel?: number; blocks?: number; whole?: number }>> = {
  [plainStripFootings.code]: { whole: 25 },
  [reinforcedFootings.code]: { concrete: 25, formwork: 12, steel: 250 },
  [foundationBeams.code]: { concrete: 20, formwork: 12, steel: 250 },
  [plainPlinths.code]: { concrete: 20, formwork: 12 },
  [reinforcedPlinths.code]: { concrete: 20, formwork: 12, steel: 250 },
  [confinedMasonry.code]: { whole: 8.5 },
  [concreteWalls.code]: { concrete: 15, formwork: 12, steel: 250 },
  [columns.code]: { concrete: 12, formwork: 12, steel: 250 },
  [beams.code]: { concrete: 15, formwork: 10, steel: 250 },
  [solidSlabs.code]: { concrete: 25, formwork: 14, steel: 250 },
  [ribbedSlabs.code]: { concrete: 25, formwork: 14, steel: 250, blocks: 1000 },
};

/** Each item of the groups of the structure with its reference output. */
export const DEFAULT_OUTPUTS: readonly DailyOutput[] = BUILD_ORDER.flatMap((group) => {
  const reference = REFERENCE[group.code] ?? {}, of = (item: MeteringItem | undefined, perDay: number | undefined): DailyOutput[] =>
    item && perDay ? [{ code: item.code, group: group.name, item: item.name, unit: item.unit, perDay }] : [];
  return group.unit ? of({ code: group.code, name: group.name, unit: group.unit }, reference.whole)
    : [...of(group.concrete, reference.concrete), ...of(group.formwork, reference.formwork), ...of(group.steel, reference.steel), ...of(group.blocks, reference.blocks)];
});

/** A task of the 4D: its name, which is its set's; the storey and group it is of; its quantities; its working days and dates. */
export interface ScheduleTask { name: string; storey: string; group: MeteringGroup; quantities: readonly { code: string; quantity: number; unit: string }[]; days: number; start: string; end: string }

/** A date as the schedule writes it, year-month-day. */
const isoDate = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const parseDate = (text: string) => { const [y, m, d] = text.split('-').map(Number); return new Date(y!, (m ?? 1) - 1, d ?? 1); };
/** Whether a day is worked: Monday to Saturday for six days a week, to Friday for five. */
const worked = (date: Date, perWeek: 5 | 6) => date.getDay() !== 0 && (perWeek === 6 || date.getDay() !== 6);
/** The first worked day from a date on. */
function onWorkday(date: Date, perWeek: 5 | 6): Date {
  const day = new Date(date);
  while (!worked(day, perWeek)) day.setDate(day.getDate() + 1);
  return day;
}

/**
 * The tasks of the structure, one after the other: storey by storey from the lowest, in each its groups in the order
 * they are built; each as many worked days as its items take at their outputs, one at least. Quantities measured as the
 * Norma Técnica de Metrados measures them, of the storey the metering gives each element to.
 */
export function scheduleTasks(model: BimModel, outputs: readonly DailyOutput[], start: string, perWeek: 5 | 6): ScheduleTask[] {
  const levels = [...model.levels].sort((a, b) => a.elevation - b.elevation), names = new Map(levels.map((level) => [level.id, level.name]));
  const perDay = new Map(outputs.map((output) => [output.code, output.perDay]));
  const totals = new Map<string, Map<string, { quantity: number; unit: string }>>();
  for (const line of meteringContributions(model)) {
    const group = BUILD_ORDER.find((item) => item.name === line.group);
    if (!group) continue;
    const key = `${line.level}|${group.code}`, items = totals.get(key) ?? new Map<string, { quantity: number; unit: string }>();
    const item = items.get(line.code) ?? { quantity: 0, unit: line.unit };
    item.quantity += line.quantity; items.set(line.code, item); totals.set(key, items);
  }
  const tasks: ScheduleTask[] = [];
  let day = onWorkday(parseDate(start), perWeek);
  for (const level of levels) for (const group of BUILD_ORDER) {
    const items = totals.get(`${level.id}|${group.code}`);
    if (!items) continue;
    const quantities = [...items].map(([code, { quantity, unit }]) => ({ code, quantity, unit }));
    const days = Math.max(1, Math.ceil(quantities.reduce((sum, { code, quantity }) => sum + (perDay.get(code) ? quantity / perDay.get(code)! : 0), 0) - 1e-9));
    const first = new Date(day);
    let last = new Date(day);
    for (let n = 1; n < days; n++) { last.setDate(last.getDate() + 1); last = onWorkday(last, perWeek); }
    tasks.push({ name: `${names.get(level.id) ?? level.id} - ${group.name}`, storey: names.get(level.id) ?? level.id, group, quantities, days, start: isoDate(first), end: isoDate(last) });
    day = new Date(last); day.setDate(day.getDate() + 1); day = onWorkday(day, perWeek);
  }
  return tasks;
}

/** A field of the CSV, quoted when it has a separator, a quote or a line break. */
const field = (value: string | number) => { const text = String(value); return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text; };
/**
 * The tasks as TimeLiner imports them from a CSV: an id that stays from one export to the next (its storey and its
 * group's code), for TimeLiner to synchronize by; its name, start, end, kind of task and days.
 */
export function timelinerCsv(tasks: readonly ScheduleTask[]): string {
  const rows = [['Id', 'Nombre', 'Inicio', 'Fin', 'Tipo', 'Dias'], ...tasks.map((task) => [`${task.storey}-${task.group.code}`, task.name, task.start, task.end, 'Construct', task.days])];
  return `${rows.map((row) => row.map(field).join(',')).join('\r\n')}\r\n`;
}

const escapeXml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** A condition of a search set: a property of the tab where the IFC keeps the parameters of ALBA. */
const condition = (property: string, test: 'equals' | 'wildcard', value: string) => `          <condition test="${test}" flags="10">
            <category><name internal="Data">Data</name></category>
            <property><name internal="${escapeXml(property)}">${escapeXml(property)}</name></property>
            <value><data type="wstring">${escapeXml(value)}</data></value>
          </condition>`;
/**
 * A search set for each task, of its name: the elements of its storey and of its group, its bars with them (their
 * code is the group's, followed by that of the part for the steel).
 */
export function searchSetsXml(tasks: readonly ScheduleTask[]): string {
  const sets = tasks.map((task) => `    <selectionset name="${escapeXml(task.name)}">
      <findspec mode="all" disjoint="0">
        <conditions>
${condition('ALBA Nivel', 'equals', task.storey)}
${condition('ALBA Código de partida', 'wildcard', `${task.group.code}*`)}
        </conditions>
        <locator>/</locator>
      </findspec>
    </selectionset>`);
  return `<?xml version="1.0" encoding="UTF-8" ?>
<exchange xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:noNamespaceSchemaLocation="http://download.autodesk.com/us/navisworks/schemas/nw-exchange-12.0.xsd" units="m">
  <selectionsets>
${sets.join('\n')}
  </selectionsets>
</exchange>
`;
}

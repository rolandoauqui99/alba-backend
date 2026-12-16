import { planObjects, withObjectEdit, type PlanObject } from './geometry.js';
import { renamedObject } from './objectEditing.js';
import type { PlanEdits } from '@app-alba/analysis-core/geometry/ProjectGeometry';
import type { ProjectSettings } from './ProjectDocument.js';

/**
 * What can be numbered, each type with its own sequence: the walls of each direction apart (M1X, M2X… and M1Y…), as
 * the plans name them; the rest by their usual letters.
 */
export const NUMBERED_TYPES = [
  { key: 'wall-x', category: 'wall', direction: 'x', label: 'Muros X', prefix: 'M', suffix: 'X' },
  { key: 'wall-y', category: 'wall', direction: 'y', label: 'Muros Y', prefix: 'M', suffix: 'Y' },
  { key: 'column', category: 'column', label: 'Columnas', prefix: 'C', suffix: '' },
  { key: 'lintel', category: 'lintel', label: 'Dinteles', prefix: 'D', suffix: '' },
  { key: 'sill', category: 'sill', label: 'Alféizares', prefix: 'A', suffix: '' },
  { key: 'slab', category: 'slab', label: 'Losas', prefix: 'L', suffix: '' },
  { key: 'frame-column', category: 'frame-column', label: 'Columnas de pórtico', prefix: 'CP', suffix: '' },
  { key: 'beam', category: 'beam', label: 'Vigas', prefix: 'VP', suffix: '' },
  { key: 'brace', category: 'brace', label: 'Arriostres', prefix: 'AR', suffix: '' },
] as const;

export type NumberedType = (typeof NUMBERED_TYPES)[number];
export type NumberedKey = NumberedType['key'];
/** How each type is named: what goes before its number and what after. */
export type NumberingFormats = Readonly<Record<NumberedKey, { prefix: string; suffix: string }>>;

export const DEFAULT_FORMATS = Object.fromEntries(NUMBERED_TYPES.map(({ key, prefix, suffix }) => [key, { prefix, suffix }])) as NumberingFormats;
/** Whether an object is of a type: its category, and for a wall its direction. */
export const isOfType = (type: NumberedType, object: Pick<PlanObject, 'category' | 'direction'>) => object.category === type.category && (!('direction' in type) || object.direction === type.direction);

/** Elements whose centres differ by less than this, in metres, are read as one row even when they are very thin. */
const MIN_ROW_TOLERANCE = 0.25;

function box({ points }: Pick<PlanObject, 'points'>) {
  const xs = points.map((point) => point.x), ys = points.map((point) => point.y);
  const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  return { x: (minX + maxX) / 2, y: (minY + maxY) / 2, height: maxY - minY };
}

/** As a plan is read: rows from the top down, each from left to right; the tolerance grows with the size of the elements. */
function readingOrder(objects: readonly PlanObject[]): PlanObject[] {
  const placed = objects.map((object) => ({ object, ...box(object) })).sort((a, b) => b.y - a.y);
  const tolerance = Math.max(MIN_ROW_TOLERANCE, placed.reduce((sum, item) => sum + item.height, 0) / (2 * Math.max(1, placed.length)));
  const rows: (typeof placed)[] = [];
  for (const item of placed) {
    const row = rows.at(-1);
    if (row && row[0]!.y - item.y <= tolerance) row.push(item); else rows.push([item]);
  }
  return rows.flatMap((row) => row.sort((a, b) => a.x - b.x).map(({ object }) => object));
}

/** The highest number already written between this prefix and suffix: new elements continue from it. */
function lastNumber(names: readonly string[], prefix: string, suffix: string): number {
  const start = prefix.toUpperCase(), end = suffix.toUpperCase();
  const numberOf = (name: string) => name.startsWith(start) && name.endsWith(end) && name.length > start.length + end.length ? name.slice(start.length, name.length - end.length) : '';
  return Math.max(0, ...names.map((name) => numberOf(name.trim().toUpperCase())).filter((digits) => /^\d+$/.test(digits)).map(Number));
}

/**
 * The name each element would receive, by handle. An element still called by its CAD handle has no name of its own;
 * only those are numbered unless asked to number them all. A type without a prefix is left as it is.
 */
export function elementNumbers(settings: ProjectSettings, formats: NumberingFormats, numberAll: boolean): ReadonlyMap<string, string> {
  const objects = planObjects(settings), names = new Map<string, string>();
  for (const type of NUMBERED_TYPES) {
    const prefix = formats[type.key].prefix.trim(), suffix = formats[type.key].suffix.trim();
    if (!prefix && !suffix) continue;
    const own = objects.filter((object) => isOfType(type, object));
    const pending = own.filter((object) => !object.excluded && (numberAll || object.name === object.handle));
    const kept = own.filter((object) => !pending.includes(object)).map((object) => object.name);
    let number = lastNumber(kept, prefix, suffix);
    for (const object of readingOrder(pending)) names.set(object.handle, `${prefix}${++number}${suffix}`);
  }
  return names;
}

export function withElementNames(settings: ProjectSettings, names: ReadonlyMap<string, string>): PlanEdits {
  return planObjects(settings).reduce((edits, object) => {
    const name = names.get(object.handle);
    return name === undefined ? edits : withObjectEdit(edits, renamedObject(object.edit, name));
  }, settings.planEdits);
}

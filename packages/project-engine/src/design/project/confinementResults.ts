import type { ConfinementElementRecord } from './ProjectDocument.js';

/** The kinds of element a confined wall has, as the results show them. */
export const CONFINEMENT_KINDS = [
  { key: 'solera', title: 'Solera', match: (record: ConfinementElementRecord) => record.kind === 'solera' },
  { key: 'edge', title: 'Columnas de extremo', match: (record: ConfinementElementRecord) => record.kind === 'column' && (record.id.endsWith('/edge') || record.id.includes('/edge/')) },
  { key: 'interior', title: 'Columnas interiores', match: (record: ConfinementElementRecord) => record.kind === 'column' && (record.id.endsWith('/interior') || record.id.includes('/interior/')) },
] as const;

export interface WallResult {
  wallId: string;
  /** Why the wall has no design. */
  missing?: string;
  /** The governing result of each kind, in the order of CONFINEMENT_KINDS. */
  cells: readonly (ConfinementElementRecord | undefined)[];
}

/** The element common to walls that meet at a column, apart from the elements of each wall. */
export const isCommon = (record: ConfinementElementRecord) => record.kind === 'common-column';

/** How large a design is: steel first, then concrete. A result without design is the largest of all. */
const weight = (record: ConfinementElementRecord) => record.status !== 'VERIFIED' ? [Infinity, Infinity] as const
  : [record.steelArea ?? 0, (record.section?.width ?? 0) * (record.section?.depth ?? 0)] as const;
const larger = (a: ConfinementElementRecord, b: ConfinementElementRecord) => { const [steelA, areaA] = weight(a), [steelB, areaB] = weight(b); return steelB - steelA || areaB - areaA; };

/** Of the variants of one element (cracked or not), the one that governs: any without a design, else the largest. */
export function governing(records: readonly ConfinementElementRecord[]): ConfinementElementRecord | undefined {
  return [...records].sort(larger)[0];
}

/**
 * The elements as finally designed, one result each: a column once per level, the element common to its walls where
 * there is one, else its walls' governing design; everything else as it is. What the summary counts and the tables show.
 */
const finalByRecords = new WeakMap<readonly ConfinementElementRecord[], ConfinementElementRecord[]>();
export function finalRecords(records: readonly ConfinementElementRecord[]): ConfinementElementRecord[] {
  const known = finalByRecords.get(records);
  if (known) return known;
  const isColumn = (record: ConfinementElementRecord) => record.kind === 'column' || isCommon(record);
  const columns = new Map<string, { own: ConfinementElementRecord[]; common: ConfinementElementRecord[] }>();
  for (const record of records.filter(isColumn)) for (const name of isCommon(record) ? record.columns?.slice(0, 1) ?? [] : record.columns ?? []) {
    const key = `${record.levelId}/${name}`, group = columns.get(key) ?? { own: [], common: [] };
    (isCommon(record) ? group.common : group.own).push(record);
    columns.set(key, group);
  }
  const final = [...records.filter((record) => !isColumn(record)),
    ...[...columns.values()].flatMap(({ own, common }) => { const record = governing(common.length ? common : own); return record ? [record] : []; })];
  finalByRecords.set(records, final);
  return final;
}

/**
 * The final design of a wall's group of columns, level by level: where a column is common to walls that meet, the
 * element common to them replaces the wall's own design, which then governs only the columns the wall alone has.
 */
function finalColumns(group: readonly ConfinementElementRecord[], commons: readonly ConfinementElementRecord[]): ConfinementElementRecord[] {
  return [...new Set(group.map((record) => record.levelId))].flatMap((levelId) => {
    const own = group.filter((record) => record.levelId === levelId), columns = [...new Set(own.flatMap((record) => record.columns ?? []))];
    const shared = commons.filter((record) => record.levelId === levelId && columns.includes(record.columns?.[0] ?? ''));
    return columns.every((column) => shared.some((record) => record.columns?.[0] === column)) && shared.length ? shared : [...own, ...shared];
  });
}

/** One row per wall of a level, each element reduced to the result that governs it: its final design. */
export function wallResults(records: readonly ConfinementElementRecord[], levelId: string | undefined): WallResult[] {
  const inLevel = records.filter((record) => !levelId || record.levelId === levelId);
  const level = inLevel.filter((record) => record.kind !== 'lintel' && !isCommon(record)), commons = inLevel.filter(isCommon);
  return [...new Set(level.map((record) => record.wallId))].map((wallId) => {
    const own = level.filter((record) => record.wallId === wallId);
    const missing = own.find((record) => record.status === 'INCOMPLETE' && record.id.endsWith('/muro'))?.message;
    return { wallId, ...(missing ? { missing } : {}), cells: CONFINEMENT_KINDS.map((kind) => {
      const group = own.filter(kind.match), chosen = governing(kind.key === 'solera' ? group : finalColumns(group, commons));
      // A common element stands where the wall's own group of columns does: it takes their place along this wall.
      const place = chosen && !chosen.place ? group.find((record) => record.place)?.place : undefined;
      return chosen && place ? { ...chosen, place } : chosen;
    }) };
  });
}

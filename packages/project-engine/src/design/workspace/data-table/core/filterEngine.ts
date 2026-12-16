/** Generic row filtering. No React, units, project model or solver dependencies. */
export type FilterValue = string | number | boolean | null | undefined;
export type FilterKind = 'text' | 'number' | 'category';
export type FilterOperator = 'eq' | 'contains' | 'starts' | 'in' | 'gt' | 'lt' | 'between' | 'empty' | 'present';
export interface FilterDefinition {key: string; label: string; type: FilterKind}
export interface FilterField<T> extends FilterDefinition {read(row: T): FilterValue}
export interface FilterRule {
  column: string;
  operator: FilterOperator;
  value?: string | number;
  upper?: number;
  values?: readonly (string | number | boolean)[];
}
export interface TableFilter { mode: 'all' | 'any'; rules: readonly FilterRule[] }
export const EMPTY_FILTER: TableFilter = {mode: 'all', rules: []};
export const OPERATORS: Readonly<Record<FilterKind, readonly FilterOperator[]>> = {
  text: ['eq','contains','starts','empty','present'],
  number: ['eq','gt','lt','between','empty','present'],
  category: ['in','empty','present'],
};
const missing = (value: FilterValue) => value === undefined || value === null || value === '' || typeof value === 'number' && !Number.isFinite(value);
const text = (value: FilterValue) => String(value ?? '').toLocaleLowerCase('es');

export function filterError(fields: readonly FilterDefinition[], filter: TableFilter): string | undefined {
  if (!['all','any'].includes(filter.mode)) return 'Selecciona Todas o Cualquiera.';
  for (const rule of filter.rules) {
    const field = fields.find(field => field.key === rule.column);
    if (!field) return `Columna no disponible: ${rule.column}. Revisa el filtro.`;
    if (!OPERATORS[field.type].includes(rule.operator)) return `Condición no válida para ${field.label}.`;
    if (rule.operator === 'empty' || rule.operator === 'present') continue;
    if (rule.operator === 'in') {
      if (!rule.values?.length) return `Selecciona valores para ${field.label}.`;
    } else if (field.type === 'number') {
      if (typeof rule.value !== 'number' || !Number.isFinite(rule.value)) return `Introduce un número para ${field.label}.`;
      if (rule.operator === 'between' && (typeof rule.upper !== 'number' || !Number.isFinite(rule.upper) || rule.upper < rule.value)) return `Intervalo no válido para ${field.label}.`;
    } else if (typeof rule.value !== 'string' || !rule.value.length) return `Introduce un valor para ${field.label}.`;
  }
}

function matches(value: FilterValue, rule: FilterRule): boolean {
  if (rule.operator === 'empty') return missing(value);
  if (rule.operator === 'present') return !missing(value);
  if (missing(value)) return false;
  switch (rule.operator) {
    case 'eq': return typeof value === 'number' ? value === rule.value : text(value) === text(rule.value);
    case 'contains': return text(value).includes(text(rule.value));
    case 'starts': return text(value).startsWith(text(rule.value));
    case 'in': return rule.values!.some(candidate => candidate === value);
    case 'gt': return typeof value === 'number' && value > (rule.value as number);
    case 'lt': return typeof value === 'number' && value < (rule.value as number);
    case 'between': return typeof value === 'number' && value >= (rule.value as number) && value <= rule.upper!;
  }
}

export function filterRows<T>(rows: readonly T[], fields: readonly FilterField<T>[], filter: TableFilter): readonly T[] {
  const error = filterError(fields, filter);
  if (error) throw new Error(error);
  if (!filter.rules.length) return rows;
  const conditions = filter.rules.map(rule => ({rule, field: fields.find(field => field.key === rule.column)!}));
  return rows.filter(row => filter.mode === 'all'
    ? conditions.every(({rule,field}) => matches(field.read(row),rule))
    : conditions.some(({rule,field}) => matches(field.read(row),rule)));
}

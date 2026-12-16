/**
 * How the report writes the numbers of a procedure and its steps worked out: each value with its unit, as the model
 * keeps it, and the step as an equation and as a live formula another program works again.
 */
import { NumberFormatter, type ConsistentDimension } from '@app-alba/engineering-units';
import { procedureEquation, type ProcedureStep } from '@app-alba/calculation-report';
import { modelValueIn } from '../../../shared/units.js';
import type { Formatter } from '../format.js';

/** What a report writes numbers with: the project's units and its separators. */
export interface ReportNumbers { format: Formatter; numbers: NumberFormatter }

/** Numbers with as many decimals as asked, with the separators of the project. */
export function fixedNumbers(numbers: NumberFormatter): (value: number, decimals: number) => string {
  const formatters = new Map<number, NumberFormatter>();
  return (value, decimals) => {
    if (!formatters.has(decimals)) formatters.set(decimals, new NumberFormatter({ ...numbers.settings, decimals, categoryDecimals: {} }));
    return formatters.get(decimals)!.format(value);
  };
}
/**
 * A number without a unit as it tells itself: with the decimals of the project, and more where it is small, so that
 * at least three figures show (0,0369, not 0,037); far smaller, in powers of ten.
 */
export function figures({ numbers }: Pick<ReportNumbers, 'numbers'>, value: number): string {
  if (!Number.isFinite(value) || value === 0) return numbers.format(value);
  const magnitude = Math.floor(Math.log10(Math.abs(value)));
  if (magnitude < -4) return numbers.format(value, { keepMagnitude: true });
  return fixedNumbers(numbers)(value, Math.max(numbers.decimals(), Math.min(6, 2 - magnitude)));
}

/** How far one value is from another it is checked against, in percent with two decimals: blank where there is nothing to compare. */
export function difference({ numbers }: Pick<ReportNumbers, 'numbers'>, own: number | undefined, base: number | undefined): string {
  if (own === undefined || base === undefined || !(Math.abs(base) > 0)) return '';
  const percent = Math.round((own - base) / base * 1e4) / 100;
  return fixedNumbers(numbers)(percent === 0 ? 0 : percent, 2);
}

/** Sections in cm and cm², the strengths of concrete and steel in MPa, whatever the project shows: the dimension, the unit, its label and decimals. */
const FIXED = { cm: ['length', 'cm', 'cm', 1], cm2: ['area', 'cm2', 'cm²', 2], MPa: ['stress', 'MPa', 'MPa', 1] } as const;
/** What a value measures, in the units of the model; none for a number. */
export type Measure = ConsistentDimension | keyof typeof FIXED | undefined;
/** A value in the units of the model and what it measures. */
export type Quantity = readonly [number, Measure];

/** How a report shows a value of the model: as text, as a number in the unit shown, the unit's label, and both. */
export function measures(context: ReportNumbers) {
  const { format } = context, fixed = fixedNumbers(context.numbers);
  const fixedOf = (own: Measure) => own && own in FIXED ? FIXED[own as keyof typeof FIXED] : undefined;
  const raw = (amount: number, own: Measure) => { const set = fixedOf(own); return set ? modelValueIn(amount, set[0], set[1]) : own ? format.toDisplay(amount, own as ConsistentDimension) : amount; };
  const shown = (amount: number, own: Measure) => { const set = fixedOf(own); return set ? fixed(raw(amount, own), set[3]) : own ? format.quantity(amount, own as ConsistentDimension) : figures(context, amount); };
  const unit = (own: Measure) => fixedOf(own)?.[2] ?? (own ? format.unit(own as ConsistentDimension) : '');
  return { raw, shown, unit, value: (amount: number, own: Measure) => `${shown(amount, own)} ${unit(own)}`.trim() };
}

/**
 * A step worked out: its formula with the values put in, each with its unit, and its result; and the same, unrounded in
 * the units shown, for another program to work again.
 */
export function liveStep(context: ReportNumbers, label: string, symbol: string, expression: string, quantities: Readonly<Record<string, Quantity>>, result: number, measure: Measure): ProcedureStep {
  const own = measures(context), shown = own.shown(result, measure), unit = own.unit(measure);
  const values = Object.fromEntries(Object.entries(quantities).map(([name, [amount, dimension]]) => [name, own.value(amount, dimension)]));
  const raw = ([amount, dimension]: Quantity) => ({ value: own.raw(amount, dimension), unit: own.unit(dimension) });
  const equation = procedureEquation({ expression, values, result: { symbol, value: shown, unit } });
  return { label, ...(equation ? { equation } : {}), symbolic: `${symbol} = ${expression.replace(/[{}]/g, '')}`, numeric: '', result: `${shown} ${unit}`.trim(),
    live: { expression, values: Object.fromEntries(Object.entries(quantities).map(([name, quantity]) => [name, raw(quantity)])), result: { symbol, ...raw([result, measure]) } } };
}

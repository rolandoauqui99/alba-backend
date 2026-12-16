/**
 * How numbers are shown, and nothing else: it neither converts units nor changes any value that is
 * calculated, compared or stored. Whoever needs a number on screen or on paper asks here.
 */
export const NUMBER_CATEGORIES = ['force', 'moment', 'length', 'area', 'stress', 'displacement', 'drift', 'section'] as const;
export type NumberCategory = typeof NUMBER_CATEGORIES[number];

export const DECIMAL_SEPARATORS = ['.', ','] as const;
export const THOUSANDS_SEPARATORS = ['', ' ', ',', '.'] as const;
export const MAX_DECIMALS = 12;

export interface NumberFormatSettings {
  /** Decimals of anything without its own. */
  decimals: number;
  categoryDecimals: Readonly<Partial<Record<NumberCategory, number>>>;
  decimalSeparator: typeof DECIMAL_SEPARATORS[number];
  thousandsSeparator: typeof THOUSANDS_SEPARATORS[number];
  trailingZeros: boolean;
}

export const DEFAULT_NUMBER_FORMAT: NumberFormatSettings = {
  decimals: 3,
  // A drift has its first digit around the third decimal; section inertias vary by orders of magnitude.
  categoryDecimals: { drift: 5, section: 4 },
  decimalSeparator: '.',
  thousandsSeparator: '',
  trailingZeros: true,
};

const validDecimals = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 0 && (value as number) <= MAX_DECIMALS;

/** A saved format as far as it is valid; anything else takes its default, so a project always opens. */
export function normalizeNumberFormat(saved: Partial<NumberFormatSettings> | undefined): NumberFormatSettings {
  const decimalSeparator = DECIMAL_SEPARATORS.includes(saved?.decimalSeparator as never) ? saved!.decimalSeparator! : DEFAULT_NUMBER_FORMAT.decimalSeparator;
  const thousands = THOUSANDS_SEPARATORS.includes(saved?.thousandsSeparator as never) ? saved!.thousandsSeparator! : DEFAULT_NUMBER_FORMAT.thousandsSeparator;
  return {
    decimals: validDecimals(saved?.decimals) ? saved!.decimals! : DEFAULT_NUMBER_FORMAT.decimals,
    categoryDecimals: saved?.categoryDecimals
      ? Object.fromEntries(Object.entries(saved.categoryDecimals).filter(([key, value]) => NUMBER_CATEGORIES.includes(key as NumberCategory) && validDecimals(value)))
      : DEFAULT_NUMBER_FORMAT.categoryDecimals,
    decimalSeparator,
    thousandsSeparator: thousands === decimalSeparator ? '' : thousands,
    trailingZeros: typeof saved?.trailingZeros === 'boolean' ? saved.trailingZeros : DEFAULT_NUMBER_FORMAT.trailingZeros,
  };
}

export interface NumberFormatOptions {
  category?: NumberCategory | undefined;
  /** A value too small for the decimals keeps its order of magnitude instead of reading as zero. */
  keepMagnitude?: boolean;
}

const EMPTY = '—';

export class NumberFormatter {
  public readonly settings: NumberFormatSettings;

  public constructor(settings: Partial<NumberFormatSettings> = DEFAULT_NUMBER_FORMAT) {
    this.settings = normalizeNumberFormat({ ...DEFAULT_NUMBER_FORMAT, ...settings });
  }

  public decimals(category?: NumberCategory): number {
    return (category && this.settings.categoryDecimals[category]) ?? this.settings.decimals;
  }

  public format(value: number | null | undefined, { category, keepMagnitude = false }: NumberFormatOptions = {}): string {
    if (value === null || value === undefined || !Number.isFinite(value)) return EMPTY;
    const decimals = this.decimals(category);
    if (keepMagnitude && decimals > 0 && value !== 0 && Math.abs(value) < 10 ** -decimals) {
      return this.exponential(value, decimals);
    }
    return this.fixed(value, decimals);
  }

  /** A ratio shown as a percentage. */
  public percent(ratio: number | null | undefined, category?: NumberCategory): string {
    return ratio === null || ratio === undefined || !Number.isFinite(ratio) ? EMPTY : `${this.fixed(ratio * 100, this.decimals(category))} %`;
  }

  /** The value for a numeric field: same rounding, but in the only notation such a field accepts. */
  public editable(value: number, category?: NumberCategory): string {
    return Number(value.toFixed(this.decimals(category))).toString();
  }

  /** The number behind a formatted text, to order what is already on screen. */
  public parse(text: string): number {
    const { thousandsSeparator, decimalSeparator } = this.settings;
    const plain = thousandsSeparator ? text.split(thousandsSeparator).join('') : text;
    return Number.parseFloat(plain.replace(decimalSeparator, '.'));
  }

  /**
   * The cell format of a spreadsheet, whose numbers stay numbers. The separators there are those of
   * the computer that opens it, so only grouping, decimals and trailing zeros apply.
   */
  public spreadsheet(category?: NumberCategory, scientific = false): string {
    const decimals = this.decimals(category);
    const whole = !scientific && this.settings.thousandsSeparator ? '#,##0' : '0';
    const fraction = decimals ? `.${(this.settings.trailingZeros ? '0' : '#').repeat(decimals)}` : '';
    return `${whole}${fraction}${scientific ? 'E+00' : ''}`;
  }

  /** The same decimals and notation as any other value, on the digits before the exponent. */
  private exponential(value: number, decimals: number): string {
    const [mantissa = '', exponent = ''] = value.toExponential(decimals).split('e');
    const [whole = '', fraction = ''] = mantissa.split('.');
    const kept = this.settings.trailingZeros ? fraction : fraction.replace(/0+$/, '');
    return `${whole}${kept ? `${this.settings.decimalSeparator}${kept}` : ''}e${exponent}`;
  }

  private fixed(value: number, decimals: number): string {
    const digits = Math.abs(value).toFixed(decimals);
    const [whole = '0', fraction = ''] = digits.split('.');
    const kept = this.settings.trailingZeros ? fraction : fraction.replace(/0+$/, '');
    const grouped = this.settings.thousandsSeparator ? whole.replace(/\B(?=(\d{3})+(?!\d))/g, this.settings.thousandsSeparator) : whole;
    const text = kept ? `${grouped}${this.settings.decimalSeparator}${kept}` : grouped;
    // Rounding can leave nothing but zeros, which carry no sign.
    return value < 0 && /[1-9]/.test(digits) ? `-${text}` : text;
  }
}

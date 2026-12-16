export interface RgbComponents { readonly r: number; readonly g: number; readonly b: number }
export type ColorInput = string | RgbComponents | readonly [number, number, number] | { palette: string; index: number };
export type ColorPaletteInput = string | readonly ColorInput[];

const names: Readonly<Record<string, string>> = {
  black: '000000', white: 'ffffff', red: 'ff0000', green: '008000', lime: '00ff00', blue: '0000ff',
  yellow: 'ffff00', cyan: '00ffff', aqua: '00ffff', magenta: 'ff00ff', fuchsia: 'ff00ff',
  orange: 'ffa500', purple: '800080', gray: '808080', grey: '808080', silver: 'c0c0c0',
  navy: '000080', teal: '008080', olive: '808000', maroon: '800000', pink: 'ffc0cb',
  brown: 'a52a2a', gold: 'ffd700', violet: 'ee82ee', indigo: '4b0082',
  amarillo: 'ffff00', azul: '0000ff', verde: '008000', rojo: 'ff0000', blanco: 'ffffff',
  negro: '000000', gris: '808080', naranja: 'ffa500', morado: '800080', rosa: 'ffc0cb',
};

/** Immutable value object. All destinations share the same parsing and validation. */
export class RgbColor implements RgbComponents {
  constructor(public readonly r: number, public readonly g: number, public readonly b: number) {
    if (![r, g, b].every(c => Number.isInteger(c) && c >= 0 && c <= 255)) {
      throw new RangeError('Cada componente RGB debe ser un entero entre 0 y 255.');
    }
    Object.freeze(this);
  }
  static from(input: ColorInput): RgbColor {
    if (typeof input === 'string') {
      const text = input.trim().toLowerCase();
      const named = Object.hasOwn(names, text) ? names[text] : undefined;
      const hex = named ?? (/^#[\da-f]{6}$/.test(text) ? text.slice(1)
        : /^#[\da-f]{3}$/.test(text) ? [...text.slice(1)].map(c => c + c).join('') : undefined);
      if (hex) return new RgbColor(parseInt(hex.slice(0, 2), 16), parseInt(hex.slice(2, 4), 16), parseInt(hex.slice(4, 6), 16));
      const match = /^rgb\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)$/.exec(text);
      if (match) return new RgbColor(Number(match[1]), Number(match[2]), Number(match[3]));
      throw new Error(`Color desconocido "${input}". Usa yellow, green, blue; #RRGGBB; o rgb(255, 200, 0).`);
    }
    if (Array.isArray(input)) {
      if (input.length !== 3) throw new Error('El color RGB requiere tres componentes.');
      return new RgbColor(input[0], input[1], input[2]);
    }
    if (!input || typeof input !== 'object') throw new Error('Indica un color por nombre, hexadecimal o RGB.');
    if ('palette' in input) return ColorPalette.from(input.palette).at(input.index);
    const rgb = input as RgbComponents;
    return new RgbColor(rgb.r, rgb.g, rgb.b);
  }
  toHex(): string { return '#' + [this.r, this.g, this.b].map(c => c.toString(16).padStart(2, '0')).join(''); }
}

/** Registry and cyclic palette selection, independent of any drawing engine. */
export class ColorPalette {
  private static readonly catalog: Readonly<Record<string, readonly string[]>> = {
    categorical: ['red', 'yellow', 'lime', 'cyan', 'blue', 'magenta'],
    pastel: ['#8dd3c7', '#ffffb3', '#bebada', '#fb8072', '#80b1d3', '#fdb462'],
    contrast: ['#0072b2', '#e69f00', '#009e73', '#cc79a7', '#d55e00', '#56b4e9'],
  };
  private constructor(private readonly colors: readonly RgbColor[]) {}
  static names(): string[] { return Object.keys(this.catalog); }
  static from(input: ColorPaletteInput): ColorPalette {
    const values = typeof input === 'string'
      ? (Object.hasOwn(this.catalog, input) ? this.catalog[input] : undefined) : input;
    if (!Array.isArray(values) || !values.length) throw new Error(`Paleta de colores invalida: ${String(input)}.`);
    return new ColorPalette(Object.freeze(values.map(value => RgbColor.from(value))));
  }
  at(index: number): RgbColor {
    if (!Number.isInteger(index) || index < 0) throw new RangeError('El indice de color de la paleta debe ser un entero no negativo.');
    return this.colors[index % this.colors.length];
  }
  get length(): number { return this.colors.length; }
}

/** Strategy contract: concrete engines own their wire representation. */
export interface ColorAdapter<T> { resolve(input: ColorInput): T }

/** ETABS and SAP2000 use Windows COLORREF (R + 256*G + 65536*B). */
export class CsiColorAdapter implements ColorAdapter<number> {
  resolve(input: ColorInput | number): number {
    if (typeof input === 'number') {
      if (Number.isInteger(input) && (input === -1 || input >= 0 && input <= 0xffffff)) return input;
      throw new RangeError('El color numerico CSI debe ser un entero entre 0 y 16777215, o -1.');
    }
    const { r, g, b } = RgbColor.from(input);
    return r + 256 * g + 65536 * b;
  }
}

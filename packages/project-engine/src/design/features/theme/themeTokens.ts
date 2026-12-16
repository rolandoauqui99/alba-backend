/** The colours a theme gives the application: each is a CSS variable on `:root`, named after its id. */
export const THEME_TOKENS = [
  { id: 'bg', group: 'Superficies', label: 'Fondo' },
  { id: 'surface', group: 'Superficies', label: 'Paneles' },
  { id: 'surface-2', group: 'Superficies', label: 'Paneles secundarios' },
  { id: 'text', group: 'Texto', label: 'Texto' },
  { id: 'muted', group: 'Texto', label: 'Texto secundario' },
  { id: 'border', group: 'Bordes', label: 'Borde' },
  { id: 'border-strong', group: 'Bordes', label: 'Borde de controles' },
  { id: 'accent', group: 'Acento', label: 'Acento' },
  { id: 'accent-soft', group: 'Acento', label: 'Acento suave' },
  { id: 'pass', group: 'Estados', label: 'Cumple' },
  { id: 'fail', group: 'Estados', label: 'No cumple' },
  { id: 'warn', group: 'Estados', label: 'Advertencia' },
  { id: 'stale', group: 'Estados', label: 'Desactualizado' },
  { id: 'negative', group: 'Estados', label: 'Negativo' },
  { id: 'x', group: 'Plano', label: 'Dirección X' },
  { id: 'y', group: 'Plano', label: 'Dirección Y' },
  { id: 'canvas', group: 'Plano', label: 'Fondo del plano' },
  { id: 'slab', group: 'Plano', label: 'Losa' },
  { id: 'viewer', group: 'Modelo 3D', label: 'Fondo 3D' },
  { id: 'selection', group: 'Modelo 3D', label: 'Selección' },
  { id: 'selection-analytical', group: 'Modelo 3D', label: 'Selección analítica' },
  { id: 'uncovered', group: 'Modelo 3D', label: 'Fuera del resultado' },
] as const;

export type ThemeTokenId = (typeof THEME_TOKENS)[number]['id'];
/** Every colour of a theme, as `#rrggbb`. */
export type ThemeTokens = Readonly<Record<ThemeTokenId, string>>;
/** The colours the user changed over a theme. */
export type ThemeOverrides = Readonly<Partial<Record<ThemeTokenId, string>>>;

const IDS: ReadonlySet<string> = new Set(THEME_TOKENS.map((token) => token.id));
export const isThemeTokenId = (value: string): value is ThemeTokenId => IDS.has(value);
export const themeVariable = (id: ThemeTokenId): `--${ThemeTokenId}` => `--${id}`;

const HEX = /^#[0-9a-f]{6}$/;
/** A colour as the theme keeps it: `#rrggbb` in lower case, `#rgb` widened; anything else is not one. */
export function parseHexColor(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const text = value.trim().toLowerCase();
  const wide = /^#[0-9a-f]{3}$/.test(text) ? `#${[...text.slice(1)].map((digit) => digit + digit).join('')}` : text;
  return HEX.test(wide) ? wide : undefined;
}

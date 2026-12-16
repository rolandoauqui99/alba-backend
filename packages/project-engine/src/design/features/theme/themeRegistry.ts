import { THEME_PRESETS } from './themePresets.js';
import { THEME_TOKENS, isThemeTokenId, parseHexColor, type ThemeOverrides, type ThemeTokenId, type ThemeTokens } from './themeTokens.js';

export type ColorScheme = 'light' | 'dark';

/** A theme is data: its name, whether it is light or dark for the controls the system draws, and every colour. */
export interface ThemeDefinition {
  readonly id: string;
  readonly label: string;
  readonly scheme: ColorScheme;
  readonly tokens: ThemeTokens;
}

/** The themes the application can show, by id. */
export interface ThemeRegistry {
  register(theme: ThemeDefinition): void;
  get(id: string): ThemeDefinition | undefined;
  list(): readonly ThemeDefinition[];
}

/** Follows the light or dark setting of the operating system. */
export const SYSTEM_THEME = 'system';
/** The colours the user changed, by theme id. */
export type ThemeColors = Readonly<Record<string, ThemeOverrides>>;
export interface ThemePreference { readonly theme: string; readonly themeColors: ThemeColors }
export interface ResolvedTheme extends ThemeDefinition { readonly base: ThemeDefinition }

export const LIGHT_THEME: ThemeDefinition = {
  id: 'light', label: 'Claro', scheme: 'light',
  tokens: {
    bg: '#eef0f1', surface: '#ffffff', 'surface-2': '#f6f7f8', text: '#1c2228', muted: '#66707a', border: '#d4d8dc', 'border-strong': '#b7bec5',
    accent: '#2563a6', 'accent-soft': '#dbe7f5', pass: '#2f7d4f', fail: '#c0392b', warn: '#a77100', stale: '#7a5cc2', negative: '#e11d2e',
    x: '#2563a6', y: '#b4532a', canvas: '#fbfbfc', slab: '#e9edf1',
    viewer: '#fafbfc', selection: '#2463a9', 'selection-analytical': '#d6249f', uncovered: '#c8cdd2',
  },
};

export const DARK_THEME: ThemeDefinition = {
  id: 'dark', label: 'Oscuro', scheme: 'dark',
  tokens: {
    bg: '#15191d', surface: '#1d2227', 'surface-2': '#22282e', text: '#e3e7eb', muted: '#9aa4ae', border: '#333b43', 'border-strong': '#46505a',
    accent: '#6aa5e8', 'accent-soft': '#233446', pass: '#5fbf85', fail: '#ef6b5e', warn: '#e0b04a', stale: '#a58ce6', negative: '#ff5a67',
    x: '#6aa5e8', y: '#e48a5f', canvas: '#171b1f', slab: '#232a31',
    viewer: '#fafbfc', selection: '#2463a9', 'selection-analytical': '#d6249f', uncovered: '#c8cdd2',
  },
};

/** A theme missing a colour, or with one that is not `#rrggbb`, is refused whole. */
function validTheme(theme: ThemeDefinition): ThemeDefinition {
  if (!theme.id || theme.id === SYSTEM_THEME) throw new Error(`Tema sin identificador válido: «${theme.id}».`);
  const wrong = THEME_TOKENS.filter(({ id }) => { const color = theme.tokens[id]; return !color || parseHexColor(color) !== color; }).map(({ id }) => id);
  if (wrong.length) throw new Error(`Tema «${theme.id}»: colores no válidos en ${wrong.join(', ')}.`);
  return theme;
}

export function createThemeRegistry(themes: readonly ThemeDefinition[] = []): ThemeRegistry {
  const byId = new Map<string, ThemeDefinition>();
  const registry: ThemeRegistry = {
    register(theme) {
      if (byId.has(theme.id)) throw new Error(`El tema «${theme.id}» ya está registrado.`);
      byId.set(theme.id, validTheme(theme));
    },
    get: (id) => byId.get(id),
    list: () => [...byId.values()],
  };
  themes.forEach(registry.register);
  return registry;
}

/** The themes of the application: light and dark, as they always were, then the presets. */
export const THEMES: ThemeRegistry = createThemeRegistry([LIGHT_THEME, DARK_THEME, ...THEME_PRESETS]);

/** The theme to show: the one chosen, or the system's when following it or when the one chosen no longer exists, with the user's colours over it. */
export function resolveTheme(preference: ThemePreference, systemDark: boolean, registry: ThemeRegistry = THEMES): ResolvedTheme {
  const system = registry.get(systemDark ? DARK_THEME.id : LIGHT_THEME.id) ?? (systemDark ? DARK_THEME : LIGHT_THEME);
  const base = (preference.theme === SYSTEM_THEME ? undefined : registry.get(preference.theme)) ?? system;
  return { ...base, base, tokens: { ...base.tokens, ...preference.themeColors[base.id] } };
}

/** The user's colours as stored: only known tokens with a valid colour stay; a theme left with none is dropped. */
export function parseThemeColors(stored: unknown): ThemeColors | undefined {
  if (!isRecord(stored)) return undefined;
  const themes = Object.entries(stored).flatMap(([theme, colors]) => {
    if (!isRecord(colors)) return [];
    const valid = Object.entries(colors).flatMap(([token, color]) => {
      const parsed = parseHexColor(color);
      return isThemeTokenId(token) && parsed ? [[token, parsed] as const] : [];
    });
    return valid.length ? [[theme, Object.fromEntries(valid) as ThemeOverrides] as const] : [];
  });
  return Object.fromEntries(themes);
}

/** The colours of a theme with one changed, or put back to the theme's own when it is the same. */
export function withThemeColor(colors: ThemeColors, theme: ThemeDefinition, token: ThemeTokenId, color: string): ThemeColors {
  const { [token]: _previous, ...others } = colors[theme.id] ?? {};
  const parsed = parseHexColor(color);
  const next: ThemeOverrides = parsed && parsed !== theme.tokens[token] ? { ...others, [token]: parsed } : others;
  const { [theme.id]: _theme, ...rest } = colors;
  return Object.keys(next).length ? { ...rest, [theme.id]: next } : rest;
}

/** The theme as it is defined, without the user's colours. */
export function withoutThemeColors(colors: ThemeColors, themeId: string): ThemeColors {
  const { [themeId]: _theme, ...rest } = colors;
  return rest;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

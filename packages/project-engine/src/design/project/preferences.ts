import { SYSTEM_THEME, parseThemeColors, type ThemeColors } from '../features/theme/themeRegistry.js';

/** How the user likes to work, the same in every project: kept on this computer, never in a project file. */
export interface Preferences {
  wallSectionOnSelect: boolean;
  dimensionsOnSelect: boolean;
  slabDirectionOnSelect: boolean;
  startScreen: boolean;
  grid: boolean;
  adjustConnected: boolean;
  /** The undeformed model drawn behind a response or an animation. */
  originalGeometry: boolean;
  /** What the transformed section shows, by property id. */
  sectionProperties: readonly string[];
  /** The theme by id, or following the system. */
  theme: string;
  /** The colours the user changed, by theme. */
  themeColors: ThemeColors;
  /** A sound when a long piece of work ends well or fails. */
  sounds: boolean;
  /** A notice of the system when it ends while the window is behind. */
  desktopNotices: boolean;
}

/** The preferences that are a single yes or no. */
export type PreferenceToggle = { [Key in keyof Preferences]: Preferences[Key] extends boolean ? Key : never }[keyof Preferences];

export const DEFAULT_PREFERENCES: Preferences = {
  wallSectionOnSelect: false,
  dimensionsOnSelect: true,
  slabDirectionOnSelect: true,
  startScreen: true,
  grid: true,
  adjustConnected: true,
  originalGeometry: true,
  sectionProperties: ['area', 'as2', 'as3', 'i22', 'i33'],
  theme: SYSTEM_THEME,
  themeColors: {},
  sounds: true,
  desktopNotices: true,
};

const STORAGE_KEY = 'alba.preferences/1';

const sameKind = (stored: unknown, fallback: unknown): boolean => Array.isArray(fallback)
  ? Array.isArray(stored) && stored.every((item) => typeof item === 'string')
  : typeof stored === typeof fallback;
/** Preferences whose stored value is read field by field rather than by its type alone. */
const PARSERS: Partial<Record<keyof Preferences, (stored: unknown) => unknown>> = { themeColors: parseThemeColors };
const readValue = (key: string, stored: unknown, fallback: unknown): unknown => {
  const parse = PARSERS[key as keyof Preferences];
  return parse ? parse(stored) ?? fallback : sameKind(stored, fallback) ? stored : fallback;
};

/** What is stored over the defaults: anything unreadable or of another type is left at its default. */
export function readPreferences(read: (key: string) => string | null): Preferences {
  try {
    const stored = JSON.parse(read(STORAGE_KEY) ?? '{}') as Record<string, unknown>;
    return Object.fromEntries(Object.entries(DEFAULT_PREFERENCES).map(([key, value]) => [key, readValue(key, stored[key], value)])) as unknown as Preferences;
  } catch { return DEFAULT_PREFERENCES; }
}

export function writePreferences(preferences: Preferences, write: (key: string, value: string) => void): void {
  try { write(STORAGE_KEY, JSON.stringify(preferences)); } catch { /* storage unavailable */ }
}

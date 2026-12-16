import { DEFAULT_SNAP_SETTINGS, SNAP_KINDS, type SnapKind, type SnapSettings } from '@app-alba/editor-core';

const KEY = 'alba.snap/1';

export const DEFAULT_PLAN_SNAP_SETTINGS: SnapSettings = {
  ...DEFAULT_SNAP_SETTINGS,
  kinds: [...DEFAULT_SNAP_SETTINGS.kinds, 'grid'],
};

export const SNAP_LABELS: Readonly<Partial<Record<SnapKind, string>>> = {
  close: 'Cerrar', draft: 'Punto del trazo', endpoint: 'Extremo', intersection: 'Intersección', midpoint: 'Punto medio',
  center: 'Centro', perpendicular: 'Perpendicular', nearest: 'Cercano', grid: 'Cuadrícula',
};

/** What was chosen before; anything unreadable falls back to the defaults. */
export function readSnapSettings(read: (key: string) => string | null): SnapSettings {
  try {
    const saved = JSON.parse(read(KEY) ?? 'null') as Partial<SnapSettings> | null;
    if (!saved) return DEFAULT_PLAN_SNAP_SETTINGS;
    const known = new Set<SnapKind>(SNAP_KINDS);
    return {
      enabled: saved.enabled !== false,
      kinds: Array.isArray(saved.kinds) ? saved.kinds.filter((kind) => known.has(kind)) : DEFAULT_PLAN_SNAP_SETTINGS.kinds,
      grid: typeof saved.grid === 'number' && Number.isFinite(saved.grid) && saved.grid > 0 ? saved.grid : DEFAULT_SNAP_SETTINGS.grid,
      ...(typeof saved.gridY === 'number' && Number.isFinite(saved.gridY) && saved.gridY > 0 ? { gridY: saved.gridY } : {}),
    };
  } catch {
    return DEFAULT_PLAN_SNAP_SETTINGS;
  }
}

export function writeSnapSettings(settings: SnapSettings, write: (key: string, value: string) => void): void {
  try { write(KEY, JSON.stringify(settings)); } catch { /* a preference that cannot be kept lasts this session */ }
}

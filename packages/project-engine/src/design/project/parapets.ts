import type { WallSupportCase } from '@app-alba/peru-rne';
import type { ProjectSettings } from './ProjectDocument.js';

/**
 * How a non-bearing wall (a parapet of the roof, a sill built apart from the walls) is braced: free on top (a
 * cantilever), under a solera, between columns (columnetas), or both.
 */
export type ParapetSupport = 'cantilever' | 'solera' | 'columns' | 'columns-solera';
/** E.030 Tabla 15 for a non-bearing wall inside the building: one that may fall outward (3,0) or one within it (2,0). */
export type NonBearingElement = 'fallingHazard' | 'interiorWall';
/** A columneta of the bracing: its width along the wall and its bars; its depth, the wall's thickness. */
export type ColumnetaId = '10-2x6' | '10-2x8' | '15-4x8';
export interface ParapetBracing {
  support: ParapetSupport;
  /** Between its columns (m), where it has them. */
  spacing?: number;
  /** For a sill: the element of E.030 Tabla 15 it is; absent, one that may fall outward. */
  element?: NonBearingElement;
  /** Its columnetas, where it has them; absent, COLUMNETA. */
  columneta?: ColumnetaId;
}

/** One drawn, with nothing said, stands free: the case most demanding. */
export const PARAPET_BRACING: ParapetBracing = { support: 'cantilever' };
/** The columns of a parapet, where none are said apart (m). */
export const PARAPET_SPACING = 3.0;
export const PARAPET_SUPPORTS: readonly { id: ParapetSupport; label: string }[] = [
  { id: 'cantilever', label: 'Voladizo' }, { id: 'solera', label: 'Solera' }, { id: 'columns', label: 'Columnas' }, { id: 'columns-solera', label: 'Columnas y solera' },
];
export const NON_BEARING_ELEMENTS: readonly { id: NonBearingElement; label: string }[] = [
  { id: 'fallingHazard', label: 'Puede caer al exterior (C1 = 3,0)' }, { id: 'interiorWall', label: 'Interior (C1 = 2,0)' },
];
/** The columnetas offered: width (m), number of bars and their diameter (m). */
export const COLUMNETAS: Readonly<Record<ColumnetaId, { label: string; width: number; bars: number; diameter: number }>> = {
  '10-2x6': { label: '10 cm, 2 Ø 6 mm', width: 0.10, bars: 2, diameter: 0.006 },
  '10-2x8': { label: '10 cm, 2 Ø 8 mm', width: 0.10, bars: 2, diameter: 0.008 },
  '15-4x8': { label: '15 cm, 4 Ø 8 mm', width: 0.15, bars: 4, diameter: 0.008 },
};
export const COLUMNETA: ColumnetaId = '10-2x8';

/** The case of E.070 Tabla 12 the bracing makes. */
export const SUPPORT_CASE: Readonly<Record<ParapetSupport, WallSupportCase>> = { 'columns-solera': 1, columns: 2, solera: 3, cantilever: 4 };
export const hasColumns = (support: ParapetSupport): boolean => support === 'columns' || support === 'columns-solera';

export const parapetBracingOf = (settings: Pick<ProjectSettings, 'parapetBracing'>, handle: string): ParapetBracing => settings.parapetBracing?.[handle] ?? PARAPET_BRACING;

/** The settings with the parapets braced as given. */
export function withParapetBracing(settings: ProjectSettings, handles: readonly string[], bracing: ParapetBracing): ProjectSettings {
  return { ...settings, parapetBracing: { ...settings.parapetBracing, ...Object.fromEntries(handles.map((handle) => [handle, bracing])) } };
}

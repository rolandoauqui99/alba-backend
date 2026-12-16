import type { ProjectSettings } from '../project/ProjectDocument.js';

/** The colours of the force diagram of a wall the engineer chose: its moments, its shears and what is negative of either. */
export interface WallForceColors { moment?: string; shear?: string; negative?: string }
export type WallForceColor = keyof WallForceColors;

const NONE: WallForceColors = {};
export const wallForceColors = (settings: ProjectSettings): WallForceColors => settings.wallForceColors ?? NONE;

/** The project with one colour changed, or with none of its own: then the diagram takes those of the theme. */
export function withWallForceColor(settings: ProjectSettings, part?: WallForceColor, color?: string): ProjectSettings {
  const { wallForceColors: previous, ...rest } = settings;
  return part && color ? { ...rest, wallForceColors: { ...previous, [part]: color } } : rest;
}

import { centroid, mainAxisAngle, maxWidth, minWidth } from '@app-alba/analysis-core';
import type { Point2, SpatialFrameSection } from '../domain/types.js';
import { rectangularFrameSection } from './SpatialFrameAssembler.js';

export type FrameCategory = 'frame-column' | 'beam' | 'brace';

/**
 * The section of a drawn frame member: a solid rectangle read from the drawing (a column's two sides; a beam's
 * drawn width and its depth; a brace's drawn width, square unless a depth is given), or a general section whose
 * properties the engineer gives (a steel profile). Model units.
 */
export type FrameSectionInput =
  | { kind: 'rectangular'; depth?: number }
  | ({ kind: 'general' } & SpatialFrameSection);

export interface FrameMemberGeometry {
  section: SpatialFrameSection;
  /** A column's 2-axis (its long side, the depth) in plan, radians. */
  angle?: number;
  /** A beam's or a brace's ends: its axis between the two ends of the drawn shape. */
  start: Point2;
  end?: Point2;
}

export function frameMember(category: FrameCategory, tag: string, ring: readonly Point2[], input: FrameSectionInput = { kind: 'rectangular' }): FrameMemberGeometry {
  const points = [...ring], angle = mainAxisAngle(points), center = centroid(points), long = maxWidth(points), short = minWidth(points);
  const general = input.kind === 'general' ? (({ kind: _kind, ...section }) => section)(input) : undefined;
  if (category === 'frame-column') return { section: general ?? rectangularFrameSection(short, long), angle, start: center };
  const half = long / 2, axis = { x: Math.cos(angle), y: Math.sin(angle) };
  const ends = { start: { x: center.x - axis.x * half, y: center.y - axis.y * half }, end: { x: center.x + axis.x * half, y: center.y + axis.y * half } };
  if (general) return { section: general, ...ends };
  const depth = input.kind === 'rectangular' ? input.depth : undefined;
  if (category === 'beam' && !(depth !== undefined && depth > 0)) throw new Error(`Viga ${tag}: falta su peralte.`);
  return { section: rectangularFrameSection(short, depth ?? short), ...ends };
}

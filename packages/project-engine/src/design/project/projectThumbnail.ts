import { effectiveGeometry } from './geometry.js';
import { roleLayers } from './planDefinitions.js';
import type { ProjectSettings } from './ProjectDocument.js';

const WIDTH = 160, HEIGHT = 100, MARGIN = 6;
/** Slabs under, walls over, lintels as lines: how each role is drawn small. */
const STYLE: Readonly<Record<string, { fill: string; stroke: string; order: number }>> = {
  slabs: { fill: '#dbe7f3', stroke: 'none', order: 0 },
  lintels: { fill: 'none', stroke: '#c9822b', order: 1 },
  columns: { fill: '#6b7785', stroke: 'none', order: 2 },
  wallsX: { fill: '#3e5b78', stroke: 'none', order: 3 },
  wallsY: { fill: '#3e5b78', stroke: 'none', order: 3 },
};

/**
 * A small drawing of the project's plan, SVG markup in a 160 × 100 box, for the start screen: its slabs, walls,
 * columns and lintels, fitted and centred. Undefined when the project has no plan yet.
 */
export function projectThumbnail(settings: ProjectSettings): string | undefined {
  let geometry;
  try { geometry = effectiveGeometry(settings); } catch { return undefined; }
  const shapes = roleLayers(settings.building).filter((item) => STYLE[item.role]).flatMap((item) => item.layers.flatMap((layer) =>
    (geometry.layers[layer] ?? []).filter((entity) => 'points' in entity && Array.isArray(entity.points) && entity.points.length >= 2)
      .map((entity) => ({ role: item.role, points: (entity as { points: readonly { x: number; y: number }[] }).points, closed: !!(entity as { closed?: boolean }).closed }))));
  const points = shapes.flatMap((shape) => shape.points);
  if (!points.length) return undefined;
  const xs = points.map((p) => p.x), ys = points.map((p) => p.y);
  const minX = Math.min(...xs), maxY = Math.max(...ys), width = Math.max(Math.max(...xs) - minX, 1e-9), height = Math.max(maxY - Math.min(...ys), 1e-9);
  const scale = Math.min((WIDTH - 2 * MARGIN) / width, (HEIGHT - 2 * MARGIN) / height), dx = (WIDTH - width * scale) / 2, dy = (HEIGHT - height * scale) / 2;
  const at = (p: { x: number; y: number }) => `${((p.x - minX) * scale + dx).toFixed(1)},${((maxY - p.y) * scale + dy).toFixed(1)}`;
  const paths = shapes.sort((a, b) => STYLE[a.role]!.order - STYLE[b.role]!.order).map((shape) => {
    const style = STYLE[shape.role]!, d = `M${shape.points.map(at).join('L')}${shape.closed ? 'Z' : ''}`;
    return `<path d="${d}" fill="${shape.closed ? style.fill : 'none'}" stroke="${style.stroke === 'none' && !shape.closed ? style.fill : style.stroke}" stroke-width="0.6"/>`;
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WIDTH} ${HEIGHT}">${paths.join('')}</svg>`;
}

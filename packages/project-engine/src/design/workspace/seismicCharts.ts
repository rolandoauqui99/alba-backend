import type { ModalDirectionResult } from '@app-alba/structural-core/domain/ModalSpectral';

export interface XYPoint { x: number; y: number }
export interface XYSeries { key: string; name: string; points: readonly XYPoint[]; dashed?: boolean }

/** A storey's shear held over its height, base to top: x the height, y the shear. m, kN. */
export function shearProfile(levels: readonly { id: string; elevation: number }[], shear: (levelId: string) => number | undefined, baseElevation = 0): XYPoint[] {
  const sorted = [...levels].sort((a, b) => a.elevation - b.elevation), points: XYPoint[] = [];
  let bottom = baseElevation;
  for (const level of sorted) {
    const value = shear(level.id);
    if (value === undefined) return [];
    points.push({ x: bottom, y: value }, { x: level.elevation, y: value });
    bottom = level.elevation;
  }
  const top = sorted.at(-1);
  if (top) points.push({ x: top.elevation, y: 0 });
  return points;
}

/**
 * The storey shears of one direction of the modal analysis: the design one, scaled to the minimum; the modal one as
 * the modes give it; and the static one, to compare.
 */
export function storyShearSeries(levels: readonly { id: string; elevation: number; storyShearKN: number }[], direction: ModalDirectionResult): XYSeries[] {
  const story = (levelId: string) => direction.stories.find((item) => item.levelId === levelId)?.storyShearKN;
  const series: XYSeries[] = [{ key: 'design', name: 'Dinámico de diseño', points: shearProfile(levels, story) }];
  if (direction.scaleFactor !== 1) series.push({ key: 'modal', name: 'Dinámico sin escalar', dashed: true, points: shearProfile(levels, (id) => { const value = story(id); return value === undefined ? undefined : value / direction.scaleFactor; }) });
  series.push({ key: 'static', name: 'Estático', dashed: true, points: shearProfile(levels, (id) => levels.find((level) => level.id === id)?.storyShearKN) });
  return series;
}

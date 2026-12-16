import { movedScene, sceneExtent, type CadLayer, type CadScene } from '../../../shared/cadScene.js';

/** A drawing and the title written above it, if it has one. */
export interface TitledScene { title?: string; scene: CadScene }

const titled = ({ title, scene }: TitledScene, layer: CadLayer, height: number): CadScene => {
  const extent = sceneExtent(scene);
  if (!extent || !title) return scene;
  return { layers: [...scene.layers, layer], entities: [...scene.entities,
    { kind: 'text', layer: layer.name, at: { x: extent.minX, y: extent.maxY + height * 1.2 }, height, text: title, align: 'left' }] };
};

/**
 * Drawings side by side from a corner, their tops level with it, each titled and apart by the gap.
 * Returns where the row ends, to start another beside or below it.
 */
export function layoutRow(scenes: readonly TitledScene[], corner: { x: number; y: number }, gap: number, title: { layer: CadLayer; height: number }):
  { scenes: CadScene[]; maxX: number; minY: number } {
  let x = corner.x, minY = corner.y;
  const placed = scenes.flatMap((item) => {
    const extent = sceneExtent(item.scene);
    if (!extent) return [];
    const moved = movedScene(titled(item, title.layer, title.height), x - extent.minX, corner.y - extent.maxY);
    x += extent.maxX - extent.minX + gap;
    minY = Math.min(minY, corner.y - (extent.maxY - extent.minY));
    return [moved];
  });
  return { scenes: placed, maxX: x - gap, minY };
}

/** Drawings in rows of so many, each row below the one before. */
export function layoutGrid(scenes: readonly TitledScene[], columns: number, corner: { x: number; y: number }, gap: number, title: { layer: CadLayer; height: number }): { scenes: CadScene[]; minY: number } {
  const out: CadScene[] = [];
  let y = corner.y;
  for (let n = 0; n < scenes.length; n += columns) {
    const row = layoutRow(scenes.slice(n, n + columns), { x: corner.x, y }, gap, title);
    out.push(...row.scenes);
    y = row.minY - gap - title.height * 2;
  }
  return { scenes: out, minY: y };
}

import { mainAxisAngle, readableAngle } from '@app-alba/analysis-core';
import { mergeScenes, type CadDimensionStyle, type CadEntity, type CadLayer, type CadPoint, type CadScene } from '../../../shared/cadScene.js';
import { TRIBUTARY_CONTOUR, type CadExportSettings, type PlanPart } from './cadExportSettings.js';

type Point = { x: number; y: number };
/** What a plan drawing reads of the project: its objects in metres, slabs among them. */
export interface PlanItem { key: 'wallsX' | 'wallsY' | Exclude<PlanPart, 'walls'>; name: string; points: readonly Point[]; closed: boolean }
/** A plan object with the layer it has in the model. */
export interface ModelPlanItem extends PlanItem { layer: CadLayer }

/** Collects entities and the layers they use; each layer once. */
export class SceneDraft {
  private readonly layers = new Map<string, CadLayer>();
  private readonly entities: CadEntity[] = [];
  on(layer: CadLayer): string { if (!this.layers.has(layer.name)) this.layers.set(layer.name, layer); return layer.name; }
  add(entity: CadEntity): this { this.entities.push(entity); return this; }
  scene(): CadScene { return { layers: [...this.layers.values()], entities: this.entities }; }
}

/**
 * A dimension of AutoCAD between two points, its dimension line set off by offset (to the left of from → to when
 * positive): AutoCAD measures it, in the unit of the drawing, drawn as the style says.
 */
export function linearDimension(draft: SceneDraft, layer: string, from: Point, to: Point, offset: number, style: CadDimensionStyle): void {
  const length = Math.hypot(to.x - from.x, to.y - from.y);
  if (!(length > 0)) return;
  const n = { x: -(to.y - from.y) / length, y: (to.x - from.x) / length };
  const line = { x: (from.x + to.x) / 2 + n.x * offset, y: (from.y + to.y) / 2 + n.y * offset };
  draft.add({ kind: 'dimension', layer, from, to, line, style });
}

export const centroid = (points: readonly Point[]): Point => ({ x: points.reduce((sum, point) => sum + point.x, 0) / points.length, y: points.reduce((sum, point) => sum + point.y, 0) / points.length });
const at = ({ x, y }: Point): CadPoint => ({ x, y });

/** The masonry of a wall, on its layer and colour, the pattern scaled to the unit of the drawing. */
export const wallHatch = (layer: string, boundary: readonly CadPoint[], settings: CadExportSettings): CadEntity =>
  ({ kind: 'hatch', layer, boundaries: [boundary], pattern: settings.wallHatch.pattern, scale: settings.wallHatch.scale, angle: 0, patternUnit: 'mm' });

const partOf = (key: PlanItem['key']): PlanPart => key === 'wallsX' || key === 'wallsY' ? 'walls' : key;

/** The plan as the model has it, each object on its layer, and the names of the kinds asked for written on the same layer. */
export function planScene(items: readonly ModelPlanItem[], settings: CadExportSettings): CadScene {
  const draft = new SceneDraft();
  for (const item of items.filter((item) => item.name && settings.plan.labels[partOf(item.key)]))
    draft.add({ kind: 'text', layer: draft.on(item.layer), at: centroid(item.points), height: settings.textHeight, text: item.name, align: 'middle-center' });
  return mergeScenes([replicaScene(items), draft.scene()]);
}

/** A copy of the plan as the model has it, each object on its layer, to set another drawing on. */
export function replicaScene(items: readonly ModelPlanItem[]): CadScene {
  const draft = new SceneDraft();
  for (const item of items) draft.add({ kind: 'polyline', layer: draft.on(item.layer), points: item.points.map(at), closed: item.closed });
  return draft.scene();
}

/** The tributary cells as the metering took them: one fill per support with the colour of the model, each cell outlined with its area written along its longest side. */
export function tributaryScene(cells: readonly { supportTag: string; color: string; area: number; points: readonly Point[] }[], settings: CadExportSettings, areaText: (area: number) => string): CadScene {
  const draft = new SceneDraft(), { hatch, labels } = settings.tributary, layer = draft.on(TRIBUTARY_CONTOUR);
  if (hatch.enabled) for (const support of new Set(cells.map((cell) => cell.supportTag))) {
    const own = cells.filter((cell) => cell.supportTag === support);
    draft.add({ kind: 'hatch', layer, boundaries: own.map((cell) => cell.points.map(at)), pattern: hatch.pattern, scale: hatch.scale, angle: hatch.angle, color: own[0]!.color });
  }
  for (const cell of cells) {
    draft.add({ kind: 'polyline', layer, points: cell.points.map(at), closed: true });
    if (labels.enabled) draft.add({ kind: 'text', layer, at: centroid(cell.points), height: settings.textHeight, text: areaText(cell.area), align: 'middle-center',
      rotation: readableAngle(mainAxisAngle([...cell.points])) * 180 / Math.PI });
  }
  return draft.scene();
}


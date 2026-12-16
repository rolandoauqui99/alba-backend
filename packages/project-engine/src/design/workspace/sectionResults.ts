import { sectionMesh } from '@app-alba/analysis-core';
import type { JobRecords, ProjectSettings } from '../project/ProjectDocument.js';
import type { LintelSection, Point2, TransformedSection } from '../../shared/contracts.js';
import { DEFAULT_LAYER_COLOR, layerColor } from '../project/drawingLayers.js';
import { planObjects, type PlanObject } from '../project/geometry.js';
import { areaAt, planPanels, slabPanelLayer } from '../project/slabPanels.js';
import { pathOf } from './planGeometry.js';
import { sameTag } from './selectors.js';

/** Sections of the current model; results saved by earlier versions carry no properties. */
export function modelSections(jobs: JobRecords): readonly TransformedSection[] {
  return (jobs.model?.data.sections ?? []).filter((section) => section.properties);
}

export function sectionOfWall(jobs: JobRecords, name: string | undefined): TransformedSection | undefined {
  return name ? modelSections(jobs).find((section) => sameTag(section.tag, name)) : undefined;
}

/** The sections the lintels of the current model are analysed with; results of earlier versions have none. */
export function modelLintelSections(jobs: JobRecords): readonly LintelSection[] {
  return jobs.model?.data.lintelSections ?? [];
}

/** A lintel's section at a storey, or at its first one. */
export function sectionOfLintel(jobs: JobRecords, name: string | undefined, levelId?: string): LintelSection | undefined {
  const own = name ? modelLintelSections(jobs).filter((section) => sameTag(section.tag, name)) : [];
  return own.find((section) => section.levelId === levelId) ?? own[0];
}

/** The lintel of the plan a section is of, by its name. */
export const lintelOfSection = (objects: readonly PlanObject[], section: Pick<LintelSection, 'tag'>) =>
  objects.find((object) => object.category === 'lintel' && sameTag(object.name, section.tag));

const rectangle = (x0: number, x1: number, y0: number, y1: number): Point2[] => [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];

/** A lintel's own rectangle within its section, its top at the slab's: what of a T or an L is the lintel and not its slab. */
export const lintelWeb = ({ width, depth }: Pick<LintelSection, 'width' | 'depth'>): Point2[] => rectangle(-width / 2, width / 2, -depth, 0);

/** The slab flange on each side of a lintel's section, read from its outline; none on a side without slab. */
export function lintelFlanges(section: LintelSection): readonly [Point2[] | undefined, Point2[] | undefined] {
  const { minX, maxX } = sectionExtent(section), half = section.width / 2;
  const flange = (n: 0 | 1, x0: number, x1: number) => {
    const thickness = Math.min(section.flanges[n], section.depth);
    return thickness > 0 && x1 > x0 ? rectangle(x0, x1, -thickness, 0) : undefined;
  };
  return [flange(0, minX, -half), flange(1, half, maxX)];
}

/** The colours of the layers a lintel's section is made of: the lintel's, and on each side the slab panel beside it. */
export function lintelColors(section: LintelSection, settings: ProjectSettings): { lintel: string; flanges: readonly [string, string] } {
  const object = lintelOfSection(planObjects(settings), section), panels = planPanels(settings);
  const slab = (side: -1 | 1): string => {
    if (!object) return layerColor(settings, 'Losas');
    const xs = object.points.map((point) => point.x), ys = object.points.map((point) => point.y);
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const along = object.direction ?? (x1 - x0 >= y1 - y0 ? 'x' : 'y');
    // A little past the long face on that side: the left of the section lies toward lower y, or lower x.
    const point = along === 'x' ? { x: (x0 + x1) / 2, y: (y0 + y1) / 2 + side * 0.75 * (y1 - y0) } : { x: (x0 + x1) / 2 + side * 0.75 * (x1 - x0), y: (y0 + y1) / 2 };
    const ring = areaAt(panels.map((panel) => panel.points), point), panel = panels.find((candidate) => candidate.points === ring);
    return layerColor(settings, panel ? slabPanelLayer(settings, panel) : 'Losas');
  };
  return { lintel: object?.color ?? DEFAULT_LAYER_COLOR, flanges: [slab(-1), slab(1)] };
}

/** The outline any drawn section has, and its centroid. */
export interface SectionOutline { polygon: readonly Point2[]; centroid: Point2 }

export function sectionExtent({ polygon }: Pick<SectionOutline, 'polygon'>) {
  const xs = polygon.map((point) => point.x);
  const ys = polygon.map((point) => point.y);
  return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
}

/** The frame that holds both drawings of a wall, so that they share one scale. */
export function sharedExtent(section: TransformedSection) {
  const points = [...section.polygon, ...(section.real?.wall ?? []).flat(), ...(section.real?.columns ?? []).flatMap((column) => column.ring)];
  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);
  return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
}

/** The triangles the torsion constant starts from, as one drawing. */
export function sectionMeshPath({ polygon }: Pick<SectionOutline, 'polygon'>): string {
  const { points, triangles } = sectionMesh(polygon);
  return triangles.map((triangle) => pathOf(triangle.map((node) => ({ x: points[node]![0], y: points[node]![1] })))).join(' ');
}

export interface SectionColors {
  /** The wall the section belongs to. */
  wall: string;
  /** Any other member of the section, by the plan object it is part of. */
  of(handle: string): string;
}

/** The colors of the layers the section's members are on. */
/** A layer of the model, by name and colour. */
export interface ModelLayer { name: string; color: string }

/** The layers of the plan objects a section is made of: its wall, and any other member by the object it is part of. */
export function sectionLayers(section: TransformedSection, objects: readonly PlanObject[]): { wall: ModelLayer; of(handle: string): ModelLayer } {
  const layerOf = (object: PlanObject | undefined): ModelLayer => object ? { name: object.layer, color: object.color } : { name: '0', color: DEFAULT_LAYER_COLOR };
  const byHandle = new Map(objects.map((object) => [object.handle, object]));
  return {
    wall: layerOf(objects.find((object) => object.category === 'wall' && sameTag(object.name, section.tag))),
    of: (handle) => layerOf(byHandle.get(handle)),
  };
}

/** The colours of those layers, for drawing on screen. */
export function sectionColors(section: TransformedSection, objects: readonly PlanObject[]): SectionColors {
  const layers = sectionLayers(section, objects);
  return { wall: layers.wall.color, of: (handle) => layers.of(handle).color };
}

export interface FlangeDimension {
  /** Where the flange lies along the wall. */
  from: number;
  to: number;
  face: number;
  tip: number;
}

/**
 * How far each flange reaches beyond each face of the wall, read from the drawn shape: an edge across
 * the wall and beyond a face is the end of a flange. Only for sections drawn along the axes.
 */
export function flangeDimensions(rings: readonly (readonly Point2[])[], direction: 'x' | 'y', [low, high]: readonly [number, number]): FlangeDimension[] {
  const tolerance = 1e-6;
  const along = (point: Point2) => direction === 'x' ? point.x : point.y;
  const across = (point: Point2) => direction === 'x' ? point.y : point.x;
  const ends = rings.flatMap((ring) => ring.flatMap((point, index) => {
    const next = ring[(index + 1) % ring.length]!;
    const level = across(point);
    const lengthwise = Math.abs(along(point) - along(next)) > tolerance && Math.abs(level - across(next)) <= tolerance;
    return lengthwise && (level > high + tolerance || level < low - tolerance)
      ? [{ from: Math.min(along(point), along(next)), to: Math.max(along(point), along(next)), level }] : [];
  }));
  return ([high, low] as const).flatMap((face) => {
    const beyond = ends.filter((end) => face === high ? end.level > high : end.level < low).sort((a, b) => a.from - b.from);
    const flanges: FlangeDimension[] = [];
    for (const end of beyond) {
      const current = flanges.at(-1);
      // A step in a flange, where a wider column meets it, ends beside the flange and belongs to it.
      if (current && end.from <= current.to + tolerance) {
        current.to = Math.max(current.to, end.to);
        current.tip = face === high ? Math.max(current.tip, end.level) : Math.min(current.tip, end.level);
      } else flanges.push({ from: end.from, to: end.to, face, tip: end.level });
    }
    return flanges;
  });
}

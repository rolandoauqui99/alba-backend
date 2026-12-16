import type { CadLayer, CadPoint, CadScene } from '../../../shared/cadScene.js';
import type { Point2, TransformedSection } from '../../../shared/contracts.js';
import { PolygonOps } from '@app-alba/analysis-core';
import { flangeDimensions, sectionExtent, sharedExtent } from '../../workspace/sectionResults.js';
import { SECTION_TEXT, dimensionStyle, type CadExportSettings } from './cadExportSettings.js';
import { SceneDraft, linearDimension } from './planScenes.js';

/** One wall's sheet: its section and the rows of its properties, already written in the units of the project. */
export interface SectionSheet {
  section: TransformedSection;
  /** Empty when the properties are not exported. */
  rows: readonly (readonly [string, string])[];
  /** The layers its members have in the model: the wall's, and any other by the object it is part of. */
  layers: { wall: CadLayer; of(handle: string): CadLayer };
}

/** Space between the two drawings of a sheet, over their larger side. */
const DRAWING_GAP = 0.25;
/** Width of a table character, over the height of the text. */
const CHARACTER = 0.7;

/**
 * A wall as the section window shows it: the real section with its flanges measured from the faces of the wall,
 * the transformed one beside it with its centroid measured from its edges, and the table of its properties below.
 * In metres, from its own lower-left corner; each member on its layer of the model, what is written on a layer of its own.
 */
export function sectionSheetScene({ section, rows, layers }: SectionSheet, settings: CadExportSettings, lengthDecimals: number): CadScene {
  const draft = new SceneDraft(), wallLayer = draft.on(layers.wall), layer = draft.on(SECTION_TEXT);
  const height = settings.textHeight, frame = sharedExtent(section), dimensioned = dimensionStyle(settings, height, lengthDecimals);
  const width = frame.maxX - frame.minX, tall = frame.maxY - frame.minY, gap = Math.max(width, tall) * DRAWING_GAP;
  const { transformed } = settings.sections, real = settings.sections.real ? section.real : undefined, beside = real ? width + gap : 0;
  const placed = (shift: number) => (point: Point2): CadPoint => ({ x: point.x - frame.minX + shift, y: point.y - frame.minY });
  const atReal = placed(0), atTransformed = placed(beside);
  const ring = (points: readonly Point2[], at: (point: Point2) => CadPoint, on = wallLayer) => draft.add({ kind: 'polyline', layer: on, points: points.map(at), closed: true });

  if (real) {
    // As in plan: the wall from end to end, between its faces; its flanges beyond them and its columns over it, each on its layer.
    const across = section.direction === 'x' ? 'y' : 'x';
    for (const wall of real.wall) for (const piece of PolygonOps.clipToBand(wall.map(({ x, y }) => ({ x, y })), across, real.faces[0], real.faces[1])) ring(piece, atReal);
    for (const member of [...real.flanges, ...real.columns]) ring(member.ring, atReal, draft.on(layers.of(member.handle)));
    const horizontal = section.direction === 'x', middle = horizontal ? (frame.minX + frame.maxX) / 2 : (frame.minY + frame.maxY) / 2;
    for (const flange of flangeDimensions([...real.wall, ...real.columns.map((column) => column.ring)], section.direction, real.faces)) {
      const outward = (flange.from + flange.to) / 2 < middle ? -1 : 1, line = outward < 0 ? flange.from - height : flange.to + height;
      const low = Math.min(flange.face, flange.tip), high = Math.max(flange.face, flange.tip);
      // The value is written on the left of from → to: ordered so that it falls outside, never over the flange.
      const [from, to] = horizontal
        ? (outward > 0 ? [{ x: line, y: high }, { x: line, y: low }] : [{ x: line, y: low }, { x: line, y: high }])
        : (outward > 0 ? [{ x: low, y: line }, { x: high, y: line }] : [{ x: high, y: line }, { x: low, y: line }]);
      linearDimension(draft, layer, atReal(from), atReal(to), 0, dimensioned);
    }
  }

  if (transformed) {
    ring(section.polygon, atTransformed);
    const own = sectionExtent(section), centre = atTransformed(section.centroid), corner = atTransformed({ x: own.minX, y: own.minY });
    draft.add({ kind: 'circle', layer, center: centre, radius: height * 0.3 });
    linearDimension(draft, layer, corner, { x: centre.x, y: corner.y }, -2 * height, dimensioned);
    linearDimension(draft, layer, corner, { x: corner.x, y: centre.y }, 2 * height, dimensioned);
  }

  draft.add({ kind: 'text', layer, at: { x: 0, y: tall + 2 * height }, height: 1.2 * height, text: section.tag, align: 'left' });
  const valueAt = (Math.max(0, ...rows.map(([label]) => label.length)) + 2) * height * CHARACTER, top = -5 * height;
  rows.forEach(([label, value], index) => {
    const y = top - index * 1.6 * height;
    draft.add({ kind: 'text', layer, at: { x: 0, y }, height, text: label, align: 'left' });
    draft.add({ kind: 'text', layer, at: { x: valueAt, y }, height, text: value, align: 'left' });
  });
  return draft.scene();
}

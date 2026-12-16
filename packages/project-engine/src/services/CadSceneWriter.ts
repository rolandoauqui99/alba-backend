import type { ProgressReport } from '../shared/contracts.js';
import { units } from '@app-alba/engineering-units';
import type { CadTarget } from './GeometrySession.js';
import { plotSheets } from './CadSheetPlotter.js';
import { cadNameProblem, type CadDimensionStyle, type CadEntity, type CadExportRequest, type CadPoint } from '../shared/cadScene.js';

/** Characters the standard AutoCAD fonts lack, written as AutoCAD writes them: its control codes, or its Unicode escape. */
const CAD_TEXT: readonly [RegExp, string][] = [[/Ø/g, '%%c'], [/×/g, 'x'], [/·/g, '-'], [/□\s?/g, 'Est. '], [/²/g, '\\U+00B2'], [/³/g, '\\U+00B3'], [/°/g, '%%d'], [/±/g, '%%p']];
export const cadText = (text: string) => CAD_TEXT.reduce((out, [pattern, replacement]) => out.replace(pattern, replacement), text);

/**
 * A dimension style for a size of text, a number of decimals and a kind of end, by name in the unit of the drawing:
 * ALBA_0p25m_3d_oblicua. The rest of its look is the latest it was given: exporting again updates it.
 */
export const dimensionStyleName = (style: CadDimensionStyle, scale: number, unit: string) =>
  `ALBA_${String(Number((style.textHeight * scale).toPrecision(4))).replace('.', 'p')}${unit}_${style.decimals}d_${style.ends === 'ticks' ? 'oblicua' : 'flecha'}${style.units ? `_${style.units.suffix}` : ''}`;

/** The style in the unit of the drawing: its lengths scaled, what is not a length as it is. */
// A value measured in the drawing's unit shown in the project's: its factor over the drawing's scale from metres.
const scaledStyle = (style: CadDimensionStyle, scale: number): CadDimensionStyle => ({ ...style, ...(style.units ? { units: { ...style.units, lengthFactor: style.units.lengthFactor / scale } } : {}),
  textHeight: style.textHeight * scale, endSize: style.endSize * scale,
  dimensionLineExtension: style.dimensionLineExtension * scale, extensionLineExtension: style.extensionLineExtension * scale, extensionLineOffset: style.extensionLineOffset * scale, textGap: style.textGap * scale });

/** A hatch boundary smaller than this, in square metres, or with fewer than three distinct points, has no inside to fill. */
const LEAST_HATCH_AREA = 1e-8;
const SAME_POINT = 1e-9;

/** Whether a boundary encloses something AutoCAD can fill: three distinct points at least and some area. */
export function fillableBoundary(boundary: readonly CadPoint[]): boolean {
  const distinct = boundary.filter((point, index) => {
    const previous = boundary[(index + boundary.length - 1) % boundary.length]!;
    return Math.hypot(point.x - previous.x, point.y - previous.y) > SAME_POINT;
  });
  if (distinct.length < 3) return false;
  const doubled = distinct.reduce((sum, point, index) => { const next = distinct[(index + 1) % distinct.length]!; return sum + point.x * next.y - next.x * point.y; }, 0);
  return Math.abs(doubled) / 2 > LEAST_HATCH_AREA;
}

const KIND_NAMES: Readonly<Record<CadEntity['kind'], string>> = { polyline: 'Polilínea', line: 'Línea', circle: 'Círculo', text: 'Texto', hatch: 'Rayado', dimension: 'Cota' };
const message = (error: unknown) => error instanceof Error ? error.message : String(error);
/** What AutoCAD refused, said with what it was: so a bare eInvalidInput points at the entity that caused it. */
async function stated<T>(what: string, work: () => Promise<T>): Promise<T> {
  try { return await work(); } catch (error) { throw new Error(`${what}: ${message(error)}`); }
}

/**
 * Puts a scene in a drawing, scaled from metres into its unit, on the layers chosen: as the drawing has them, or, in a
 * drawing that lacks one (a new file), created with the same name and colour. A name AutoCAD would refuse stops it
 * before anything is drawn; a hatch with nothing inside to fill is left out, and said.
 */
export async function writeCadScene({ drawing, layers, recolor, dimensionStyle, textStyle, layerLook, linetypeScale, plot }: CadTarget, request: CadExportRequest, progress: (progress: ProgressReport) => void = () => {}): Promise<{ entities: number; pdfs: string[] }> {
  const { scene, drawingUnit } = request;
  const scale = units.convert(1, 'm', drawingUnit);
  const radians = (degrees: number) => degrees * Math.PI / 180;
  const styleName = (style: CadDimensionStyle) => dimensionStyleName(style, scale, drawingUnit);
  const names = new Set([...scene.layers.map((layer) => layer.name), ...scene.entities.map((entity) => entity.layer)]);
  const refused = [...names].flatMap((name) => { const problem = cadNameProblem(name); return problem ? [`La capa «${name}» ${problem}.`] : []; });
  if (refused.length) throw new Error(`No se exportó nada. ${refused.join(' ')} Cámbiala en Capas.`);
  // Drawn from the drawing's origin, whatever place the plan had where it was imported from.
  const at = (point: CadPoint) => ({ x: point.x * scale, y: point.y * scale, z: (point.z ?? 0) * scale });
  const existing = new Set((await layers()).map((name) => name.toLowerCase()));
  // A layer the drawing has takes the colour the model gives it; one it lacks is created with it.
  for (const layer of scene.layers) {
    await stated(`Capa «${layer.name}»`, () => existing.has(layer.name.toLowerCase())
      ? layer.color === undefined ? Promise.resolve() : recolor(layer.name, layer.color)
      : drawing.createLayer(layer.name, layer.color ?? 7));
  }
  // The weight and linetype a sheet's layer prints with, where it has them and AutoCAD takes them.
  for (const layer of scene.layers.filter((item) => item.lineweight !== undefined || item.linetype)) {
    if (!layerLook) break;
    await stated(`Grosor y tipo de línea de «${layer.name}»`, () => layerLook(layer.name, { ...(layer.lineweight === undefined ? {} : { lineweight: layer.lineweight * 100 }), ...(layer.linetype ? { linetype: layer.linetype } : {}) }));
  }
  // The linetypes' scale of the sheet, on a drawing of its own only: the one the engineer has open keeps its own.
  if (scene.linetypeScale && request.file && linetypeScale) await stated('Escala de tipos de línea', () => linetypeScale(scene.linetypeScale! * scale));
  // A style for each size of text and number of decimals the dimensions take, named by them in the unit of the
  // drawing: a style a drawing has already by that name has that size, whatever else it has.
  const styles = new Map(scene.entities.flatMap((entity) => entity.kind === 'dimension' ? [[styleName(entity.style), entity.style] as const] : []));
  for (const [name, style] of styles) await stated(`Estilo de cota «${name}»`, () => dimensionStyle(name, scaledStyle(style, scale)));
  // Every text of the scene in its style, where it names one.
  const style = scene.textStyle;
  if (style) {
    if (!textStyle) throw new Error('Este AutoCAD no admite estilos de texto.');
    await stated(`Estilo de texto «${style.name}»`, () => textStyle(style.name, style.font));
  }
  let written = 0, skipped = 0;
  progress({ message: 'Dibujando en AutoCAD', stage: 'draw', done: 0, total: scene.entities.length });
  for (const [index, entity] of scene.entities.entries()) {
    const options = { layer: entity.layer };
    const boundaries = entity.kind === 'hatch' ? entity.boundaries.filter(fillableBoundary) : [];
    if (entity.kind === 'hatch' && !boundaries.length) { skipped += 1; continue; }
    await stated(`${KIND_NAMES[entity.kind]} en la capa «${entity.layer}» (entidad ${index + 1} de ${scene.entities.length})`, async () => {
      switch (entity.kind) {
        case 'polyline': await drawing.polyline(entity.points.map(at), entity.closed ?? false, options); break;
        case 'line': await drawing.line(at(entity.from), at(entity.to), options); break;
        case 'circle': await drawing.circle(at(entity.center), entity.radius * scale, options); break;
        case 'text': await drawing.text(at(entity.at), entity.height * scale, cadText(entity.text), { ...options, ...(style ? { style: style.name } : {}), ...(entity.rotation === undefined ? {} : { rotation: radians(entity.rotation) }), ...(entity.align ? { alignment: entity.align } : {}) }); break;
        case 'hatch': await drawing.hatch(boundaries.map((boundary) => boundary.map(at)), entity.pattern, entity.patternUnit === 'mm' ? entity.scale * units.convert(1, 'mm', drawingUnit) : entity.scale,
          { ...options, ...(typeof entity.color === 'number' ? { colorIndex: entity.color } : entity.color ? { color: entity.color } : {}), angle: radians(entity.angle) }); break;
        case 'dimension': await drawing.dimensionLinear(at(entity.from), at(entity.to), at(entity.line), { ...options, style: styleName(entity.style) }); break;
      }
    });
    written += 1;
    if (written % 50 === 0 || written === scene.entities.length) progress({ message: `AutoCAD: ${KIND_NAMES[entity.kind]} en la capa «${entity.layer}»`, stage: 'draw', done: written, total: scene.entities.length });
  }
  if (skipped) progress(`AutoCAD: ${skipped} ${skipped === 1 ? 'rayado omitido' : 'rayados omitidos'}, sin área que rellenar.`);
  if (request.sheets?.length && !plot) throw new Error('Este AutoCAD no admite presentaciones.');
  const pdfs = plot ? await plotSheets(plot, request, progress) : [];
  return { entities: written, pdfs };
}

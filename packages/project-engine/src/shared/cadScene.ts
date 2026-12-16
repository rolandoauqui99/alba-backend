/**
 * A drawing to put in AutoCAD, in metres and in the coordinates of the drawing the plan was read from.
 * Whoever builds it knows nothing of AutoCAD; whoever writes it knows nothing of the project.
 */
export interface CadPoint { x: number; y: number; z?: number }

/**
 * A layer of the project to draw on, with its colour: an AutoCAD index or an RGB hex, as the drawing has it; and,
 * for a layer of a sheet, the weight its lines print with, in millimetres, and their linetype of acadiso.lin.
 */
export interface CadLayer { name: string; color?: number | string; lineweight?: number; linetype?: 'CENTER' | 'HIDDEN' | 'DASHED' }

export type CadEntity =
  | { kind: 'polyline'; layer: string; points: readonly CadPoint[]; closed?: boolean }
  | { kind: 'line'; layer: string; from: CadPoint; to: CadPoint }
  | { kind: 'circle'; layer: string; center: CadPoint; radius: number }
  /** Rotation in degrees, counter-clockwise. */
  | { kind: 'text'; layer: string; at: CadPoint; height: number; text: string; rotation?: number; align?: 'left' | 'middle-center' }
  /**
   * Pattern angle in degrees. The scale is as AutoCAD takes it, unless patternUnit says 'mm': then it is the scale
   * of a pattern drawn for a drawing in millimetres, as those of acadiso.pat are, whatever the unit of this one.
   * Several boundaries make one hatch: selecting it in AutoCAD selects them all.
   */
  | { kind: 'hatch'; layer: string; boundaries: readonly (readonly CadPoint[])[]; pattern: string; scale: number; angle: number; color?: number | string; patternUnit?: 'mm' }
  /** A dimension of AutoCAD, measuring from → to along their line, its dimension line through `line`. */
  | { kind: 'dimension'; layer: string; from: CadPoint; to: CadPoint; line: CadPoint; style: CadDimensionStyle };

/**
 * How a dimension is drawn, its lengths in metres like the scene: its text and the decimals of its value, how its
 * dimension line ends (oblique strokes or arrowheads) and how big, its lines and where its text goes.
 */
export interface CadDimensionStyle {
  textHeight: number;
  decimals: number;
  ends: 'ticks' | 'arrows';
  endSize: number;
  /** Past the extension lines, the dimension line (with oblique strokes); past the dimension line, the extension lines. */
  dimensionLineExtension: number;
  extensionLineExtension: number;
  /** From the object to the start of an extension line. */
  extensionLineOffset: number;
  /** Between the text and the dimension line. */
  textGap: number;
  textAboveLine: boolean;
  textAlignedWithLine: boolean;
  /** Between the extension lines even when it does not fit. */
  textInside: boolean;
  /**
   * The value in the project's unit of length: lengthFactor turns metres into it (100 for centimetres) and suffix
   * names it after the number (m, cm). Absent, in metres with no suffix.
   */
  units?: { lengthFactor: number; suffix: string };
}

/** What AutoCAD refuses in the name of a layer or a style (eInvalidInput, eInvalidKey); and how long one may be. */
const FORBIDDEN_NAME = /[<>/\\":;?*|,=`]/g;
const LONGEST_NAME = 255;

/** Why AutoCAD would refuse this name of a layer or a style; nothing if it takes it. */
export function cadNameProblem(name: string): string | undefined {
  if (!name.trim()) return 'está vacío';
  if (name.length > LONGEST_NAME) return `tiene más de ${LONGEST_NAME} caracteres`;
  const found = [...new Set(name.match(FORBIDDEN_NAME) ?? [])];
  return found.length ? `contiene ${found.map((character) => `«${character}»`).join(' ')}, que AutoCAD no admite` : undefined;
}

/** A text style of the drawing, by name and font file, that every text of a scene is written in. */
export interface CadTextStyle { name: string; font: string }
/**
 * linetypeScale: metres of the model a millimetre of the linetypes' patterns takes, as the sheet prints it (0.05 at
 * 1:50); set on a drawing of its own only, never on one the engineer has open.
 */
export interface CadScene { layers: readonly CadLayer[]; entities: readonly CadEntity[]; textStyle?: CadTextStyle; linetypeScale?: number }

/**
 * A sheet to plot what was drawn on: a layout of its paper, landscape, with one viewport on its frame (drawn in the
 * model at its scale, in metres) at 1:scale; and, given a path, the sheet printed to that PDF.
 */
export interface CadSheet { name: string; paper: { widthMm: number; heightMm: number }; frame: { minX: number; minY: number; maxX: number; maxY: number }; scale: number; pdf?: string }

export interface CadExportRequest {
  scene: CadScene;
  /** The unit of the drawing: the scene is scaled from metres into it. */
  drawingUnit: 'm' | 'cm' | 'mm' | 'ft' | 'in';
  /** A new drawing, left open in AutoCAD unsaved, to draw in; the drawing open before is not touched. */
  newDrawing?: boolean;
  /** A DWG file of its own to draw in; unset, the drawing open in AutoCAD. */
  file?: string;
  /** Sheets to lay out once it is drawn, each plotted to PDF where it says. */
  sheets?: readonly CadSheet[];
}
/** What was drawn, and the PDFs of its sheets. */
export type CadExportResult = { ok: true; data: { entities: number; pdfs?: readonly string[] } } | { ok: false; message: string };

/** Several scenes as one: layers by name, the first definition kept. */
export function mergeScenes(scenes: readonly CadScene[]): CadScene {
  const layers = new Map<string, CadLayer>();
  for (const scene of scenes) for (const layer of scene.layers) if (!layers.has(layer.name)) layers.set(layer.name, layer);
  const textStyle = scenes.find((scene) => scene.textStyle)?.textStyle, linetypeScale = scenes.find((scene) => scene.linetypeScale)?.linetypeScale;
  return { layers: [...layers.values()], entities: scenes.flatMap((scene) => scene.entities), ...(textStyle ? { textStyle } : {}), ...(linetypeScale ? { linetypeScale } : {}) };
}

/** The same scene moved by an offset. */
export function movedScene(scene: CadScene, dx: number, dy: number): CadScene {
  const move = (point: CadPoint): CadPoint => ({ ...point, x: point.x + dx, y: point.y + dy });
  return { ...scene, entities: scene.entities.map((entity): CadEntity => {
    switch (entity.kind) {
      case 'polyline': return { ...entity, points: entity.points.map(move) };
      case 'line': return { ...entity, from: move(entity.from), to: move(entity.to) };
      case 'circle': return { ...entity, center: move(entity.center) };
      case 'text': return { ...entity, at: move(entity.at) };
      case 'hatch': return { ...entity, boundaries: entity.boundaries.map((boundary) => boundary.map(move)) };
      case 'dimension': return { ...entity, from: move(entity.from), to: move(entity.to), line: move(entity.line) };
    }
  }) };
}

/** The plan extent of a scene, or undefined when it is empty. */
export function sceneExtent(scene: CadScene): { minX: number; minY: number; maxX: number; maxY: number } | undefined {
  const points = scene.entities.flatMap((entity): CadPoint[] => {
    switch (entity.kind) {
      case 'polyline': return [...entity.points];
      case 'line': return [entity.from, entity.to];
      case 'circle': return [{ x: entity.center.x - entity.radius, y: entity.center.y - entity.radius }, { x: entity.center.x + entity.radius, y: entity.center.y + entity.radius }];
      case 'text': return [entity.at];
      case 'hatch': return entity.boundaries.flat();
      case 'dimension': return [entity.from, entity.to, entity.line];
    }
  });
  if (!points.length) return undefined;
  const xs = points.map((point) => point.x), ys = points.map((point) => point.y);
  return { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) };
}

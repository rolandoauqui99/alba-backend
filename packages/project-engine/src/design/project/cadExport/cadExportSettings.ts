import { cadNameProblem, type CadDimensionStyle, type CadLayer } from '../../../shared/cadScene.js';
import { PLAN_SCALE, type PaperChoice } from './sheet.js';

/** The drawings that can be exported, each on its own. */
export const CAD_EXPORT_PARTS = ['structural', 'foundation', 'details', 'plan', 'tributary', 'sections', 'confinement'] as const;
/** The drawings made as sheets: each with its code, title, paper, scale and PDF. */
export const SHEET_PARTS = ['structural', 'foundation', 'details', 'tributary', 'sections'] as const;
export type SheetPart = (typeof SHEET_PARTS)[number];
export const isSheetPart = (part: CadExportPart): part is SheetPart => (SHEET_PARTS as readonly string[]).includes(part);
/** Where each drawing made as sheets keeps its sheet's settings. */
const SHEET_KEY = { structural: 'structural', foundation: 'foundation', details: 'details', tributary: 'tributarySheet', sections: 'sectionsSheet' } as const satisfies Readonly<Record<SheetPart, string>>;
/** A drawing's sheet settings, and the settings with them changed. */
export const sheetSettingsOf = (settings: CadExportSettings, part: SheetPart): SheetSettings => settings[SHEET_KEY[part]];
export const withSheetSettings = (settings: CadExportSettings, part: SheetPart, sheet: SheetSettings): CadExportSettings =>
  ({ ...settings, [SHEET_KEY[part]]: part === 'foundation' ? { ...settings.foundation, ...sheet } : sheet });
export type CadExportPart = (typeof CAD_EXPORT_PARTS)[number];
/** The drawings that carry dimensions, and so the look of their ends: the transformed sections and the confinement details. */
export const DIMENSIONED_PARTS: ReadonlySet<CadExportPart> = new Set(['structural', 'foundation', 'details', 'tributary', 'sections', 'confinement']);

/** The kinds of element the plan can name. */
export const PLAN_PARTS = ['walls', 'columns', 'lintels', 'sills', 'slabs'] as const;
export type PlanPart = (typeof PLAN_PARTS)[number];

/** A drawing's sheet: its code, title and paper, its scale (absent, the largest it fits at), and its PDF where one is asked for. */
export interface SheetSettings { code: string; title: string; paper: PaperChoice; scale?: number; pdf?: string; /** A plan's axes and their dimensions; unset, drawn. */ axes?: boolean }

/** What goes to AutoCAD and how: every drawing on its own layers, next to the plan it comes from. */
export interface CadExportSettings {
  /** Height of texts in the drawings, in metres. */
  textHeight: number;
  /** How the dimensions end, and how big their ends are over the height of their text. */
  dimensions: { ends: CadDimensionStyle['ends']; endSize: number;
    /** The project's unit of length for the values of sheets' dimensions; not saved, the project's at each export. */
    units?: NonNullable<CadDimensionStyle['units']> };
  /**
   * Masonry hatch of the walls, in the clean plan and in the elevations. The scale is that of an acadiso.pat
   * pattern in a drawing in millimetres; it is converted to the unit of the drawing.
   */
  wallHatch: { enabled: boolean; pattern: string; scale: number };
  /** A DWG file of its own for a drawing; without one it goes to the drawing open in AutoCAD. */
  outputs: Readonly<Partial<Record<CadExportPart, string>>>;
  /** The plan is drawn whole, on the layers of the model; these are the kinds whose names are written. */
  plan: { labels: Readonly<Record<PlanPart, boolean>> };
  tributary: {
    /** One for each support, with the colour its areas have in the model. */
    hatch: { enabled: boolean; pattern: string; scale: number; angle: number };
    labels: { enabled: boolean };
  };
  /** What each wall's sheet carries, drawn on the layers of the model. */
  sections: { transformed: boolean; real: boolean; properties: boolean };
  /** allLevels: every storey, or only the one shown. Drawn on the layers of the model, what it lacks on CONFINEMENT_LAYERS. */
  confinement: { plan: boolean; schedule: boolean; sections: boolean; elevations: boolean; foundation: boolean; allLevels: boolean };
  /** The structural plan's sheet: its code, title and paper, its scale (absent, the largest it fits at), and its PDF where one is asked for. */
  structural: SheetSettings;
  /** The foundation plan's sheet, and the code its sheets of details start at. */
  foundation: SheetSettings & { detailsCode: string };
  /** The sheets of the confinement's details: the first one's code, then the next. */
  details: SheetSettings;
  /** The sheet of the tributary areas, and those of the transformed sections (the first one's code, then the next). */
  tributarySheet: SheetSettings;
  sectionsSheet: SheetSettings;
}

/** Where the tributary areas are drawn; created in the drawing when it lacks it. */
export const TRIBUTARY_CONTOUR: CadLayer = { name: 'ALBA_AREAS_TRIBUTARIAS', color: 7 };

/**
 * Where step 8 draws what the model has no object for: the soleras, the steel and what is written. Columns and walls go
 * on their layers of the model. Each is created when the drawing lacks it.
 */
export const CONFINEMENT_LAYERS = {
  soleras: { name: 'ALBA_CONF_SOLERAS', color: 3 }, hoops: { name: 'ALBA_CONF_ESTRIBOS', color: 5 }, bars: { name: 'ALBA_CONF_BARRAS', color: 1 },
  foundation: { name: 'ALBA_CONF_CIMENTACION', color: 8 }, texts: { name: 'ALBA_CONF_TEXTOS', color: 7 }, dimensions: { name: 'ALBA_CONF_COTAS', color: 2 }, table: { name: 'ALBA_CONF_CUADRO', color: 7 },
} as const satisfies Readonly<Record<string, CadLayer>>;

/** Where the names, dimensions and tables of the section sheets are written; created when the drawing lacks it. */
export const SECTION_TEXT: CadLayer = { name: 'ALBA_SECCIONES_TEXTO', color: 7 };

export const HATCH_PATTERNS = ['SOLID', 'ANSI31', 'ANSI32', 'DOTS', 'CROSS', 'NET', 'AR-CONC', 'BRICK', 'AR-B816', 'AR-BRSTD'] as const;

export const DEFAULT_CAD_EXPORT: CadExportSettings = {
  textHeight: 0.15,
  dimensions: { ends: 'ticks', endSize: 0.5 },
  wallHatch: { enabled: true, pattern: 'BRICK', scale: 15 },
  outputs: {},
  plan: { labels: { walls: true, columns: false, lintels: false, sills: false, slabs: false } },
  tributary: {
    hatch: { enabled: true, pattern: 'SOLID', scale: 1, angle: 0 },
    labels: { enabled: true },
  },
  sections: { transformed: true, real: false, properties: false },
  confinement: { plan: true, schedule: true, sections: true, elevations: true, foundation: true, allLevels: false },
  structural: { code: 'E-01', title: 'Plano de estructuración', paper: 'auto' },
  foundation: { code: 'C-01', title: 'Plano de cimentación', paper: 'auto', detailsCode: 'C-02' },
  details: { code: 'E-02', title: 'Detalles de confinamiento', paper: 'auto' },
  tributarySheet: { code: 'AT-01', title: 'Áreas tributarias', paper: 'auto' },
  // The sections at the plans' scale, as they are: never enlarged to a scale of details.
  sectionsSheet: { code: 'ST-01', title: 'Secciones transformadas', paper: 'auto', scale: PLAN_SCALE },
};

/** The fill once had a layer and colours of its own; it now goes on the layer of the cells, with the colours of the model. */
const withoutLayer = <T extends object>(hatch: T & { layer?: unknown; colors?: unknown; color?: unknown }): T => { const { layer: _layer, colors: _colors, color: _color, ...rest } = hatch; return rest as T; };

const withoutLayers = <T extends object>(saved: T): T => { const { layers: _layers, ...rest } = saved as T & { layers?: unknown }; return rest as T; };

/** The saved settings over the defaults, so a setting added later still has its value. */
export function cadExportSettings(saved: Partial<CadExportSettings> | undefined): CadExportSettings {
  const d = DEFAULT_CAD_EXPORT, s = saved ?? {};
  return {
    textHeight: s.textHeight ?? d.textHeight, dimensions: { ...d.dimensions, ...s.dimensions }, outputs: { ...d.outputs, ...s.outputs }, wallHatch: { ...d.wallHatch, ...s.wallHatch },
    plan: { labels: { ...d.plan.labels, ...s.plan?.labels } },
    tributary: { hatch: withoutLayer({ ...d.tributary.hatch, ...s.tributary?.hatch }), labels: { ...d.tributary.labels, ...s.tributary?.labels } },
    sections: { transformed: s.sections?.transformed ?? d.sections.transformed, real: s.sections?.real ?? d.sections.real, properties: s.sections?.properties ?? d.sections.properties },
    // Layers once chosen for step 8 are no longer read: it draws on those of the model.
    confinement: { ...d.confinement, ...withoutLayers(s.confinement ?? {}) },
    structural: { ...d.structural, ...s.structural }, foundation: { ...d.foundation, ...s.foundation }, details: { ...d.details, ...s.details },
    tributarySheet: { ...d.tributarySheet, ...s.tributarySheet }, sectionsSheet: { ...d.sectionsSheet, ...s.sectionsSheet },
  };
}

/** Why AutoCAD would refuse a layer name, as the dialog says it. */
export const layerNameIssue = (name: string): string | undefined => { const problem = cadNameProblem(name); return problem && (name.trim() ? `"${name}" ${problem}.` : 'Escribe un nombre de capa.'); };

/** The lines of a dimension and the space around its text, over the height of its text: as dimensions are drawn on a sheet. */
const DIMENSION_PROPORTIONS = { dimensionLineExtension: 0.25, extensionLineExtension: 0.25, extensionLineOffset: 0.25, textGap: 0.2 } as const;

/**
 * How a dimension of a drawing is drawn: its text and decimals, the ends the engineer chose at their size, its lines
 * in proportion to its text, and its value above the line, along it and between its extension lines.
 */
export function dimensionStyle(settings: CadExportSettings, textHeight: number, decimals: number): CadDimensionStyle {
  const { ends, endSize, units } = settings.dimensions, p = DIMENSION_PROPORTIONS;
  // Decimals are those of metres: to the centimetre is 2 in metres, 0 in centimetres.
  const shown = units ? Math.max(0, decimals - Math.round(Math.log10(units.lengthFactor))) : decimals;
  return { textHeight, decimals: shown, ends, endSize: endSize * textHeight, ...(units ? { units } : {}),
    // An arrowhead ends at the extension line; only oblique strokes run the dimension line past it.
    dimensionLineExtension: ends === 'ticks' ? p.dimensionLineExtension * textHeight : 0,
    extensionLineExtension: p.extensionLineExtension * textHeight, extensionLineOffset: p.extensionLineOffset * textHeight, textGap: p.textGap * textHeight,
    textAboveLine: true, textAlignedWithLine: true, textInside: true };
}

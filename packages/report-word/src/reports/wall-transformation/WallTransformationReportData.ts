import { compareWallTags, wallSectionProperties, type WallFusionResult } from '@app-alba/analysis-core';
import type { WallTransformationReportOptions } from './WallTransformationReportOptions.js';

export interface WallTransformationReportInput {
  projectId: string;
  /** How the document writes a number; the decimals option applies without it. */
  formatNumber?: (value: number) => string;
  results: readonly WallFusionResult[];
  tags: Readonly<Record<string, string | null>>;
  materials: { masonryModulus: number; concreteModulus: number };
  transverseCriterion?: string;
  /** Render the standard transverse contribution rule as a structured Word equation. */
  transverseLengthRule?: 'default';
  /** Exact frame properties by CAD handle, in internal m2/m4, supplied by the modeling adapter. */
  frameSections?: Readonly<Record<string, { area: number; as2: number; as3: number; i22: number; i33: number }>>;
  units: { length: string; lengthScale: number; stress: string; stressScale: number };
}

/** Selection and report-only validation; the analysis results remain untouched. */
export class WallTransformationReportData {
  prepare(input: WallTransformationReportInput, options: WallTransformationReportOptions) {
    if (!options.filePath?.trim() || !/\.docx$/i.test(options.filePath)) throw new Error('Configura la ruta del informe Word con extension .docx.');
    if (!/^(?:[a-z]:[\\/]|\\\\|\/)/i.test(options.filePath)) throw new Error('La ruta del informe Word debe ser absoluta.');
    const decimals = options.decimals ?? 3;
    if (options.includeFigures !== undefined && typeof options.includeFigures !== 'boolean') throw new Error('includeFigures debe ser verdadero o falso.');
    if (!Number.isInteger(decimals) || decimals < 0 || decimals > 8) throw new Error('Los decimales del informe Word deben estar entre 0 y 8.');
    if (![input.materials.masonryModulus, input.materials.concreteModulus, input.units.lengthScale, input.units.stressScale].every(v => Number.isFinite(v) && v > 0)) throw new Error('Materiales o unidades invalidos para el informe Word.');
    const all = input.results.map(result => ({ result, tag: input.tags[result.reference.handle] || result.reference.handle }));
    for (const tag of options.wallTags ?? []) if (!all.some(wall => wall.tag === tag)) throw new Error(`El muro seleccionado para Word no existe: ${tag}.`);
    const selected = all.filter(wall => !options.wallTags?.length || options.wallTags.includes(wall.tag))
      .sort((a, b) => compareWallTags(a.tag, b.tag));
    if (!selected.length) throw new Error('No hay muros para generar el informe Word.');
    return { input, options, decimals, walls: selected.map(wall => {
      if (!wall.result.trace) throw new Error(`El muro ${wall.tag} no tiene registro de transformacion. Activa captureTransformationTrace al calcular las secciones.`);
      const properties = wallSectionProperties(wall.result, { x: 0, y: 0 });
      const assigned = input.frameSections?.[wall.result.reference.handle];
      if (input.frameSections && !assigned) throw new Error(`Faltan las propiedades asignadas al muro ${wall.tag}.`);
      // Standalone geometric reports retain both full section axes. The project adapter
      // supplies the actual model policy, including gross/residual shear and inertia.
      const frame = assigned ?? { area: properties.A, as2: properties.A * properties.kx,
        as3: properties.A * properties.ky, i22: properties.Ix, i33: properties.Iy };
      if (Object.values(frame).some(value => !Number.isFinite(value) || value < 0) || !(frame.area > 0 && frame.i22 > 0 && frame.i33 > 0)) {
        throw new Error(`Propiedades asignadas invalidas para el muro ${wall.tag}.`);
      }
      return { ...wall, trace: wall.result.trace, properties, frame };
    }) };
  }
}
export type WallTransformationDocumentData = ReturnType<WallTransformationReportData['prepare']>;

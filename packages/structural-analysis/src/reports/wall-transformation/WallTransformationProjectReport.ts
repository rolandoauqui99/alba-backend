import { NumberFormatter, type NumberFormatSettings } from '@app-alba/engineering-units';
import type { GeometryQuery as CadGeometry } from '@app-alba/analysis-core';

import type { AutoCadSpatialModelLoadResult } from '../../sources/AutoCadSpatialModelSource.js';
import type { ProjectModelOptions } from '../../workflows/ProjectAnalysisOptions.js';
import { StructuralModelUnits } from '@app-alba/structural-core/units/StructuralModelUnits';
import { WideColumnSectionFactory, wallFrameSectionProperties } from '@app-alba/structural-core';
import { resolveProjectModeling } from '@app-alba/structural-core/workflows/ProjectModelingConfiguration';

/** Thin integration adapter; the DOCX module can also be called independently. */
const sectionWriter = (settings: NumberFormatSettings) => {
  const numbers = new NumberFormatter(settings);
  return (value: number) => numbers.format(value, { category: 'section', keepMagnitude: true });
};

export class WallTransformationProjectReport {
  async export(query: CadGeometry, project: ProjectModelOptions, source: AutoCadSpatialModelLoadResult): Promise<string | undefined> {
    const options = project.documents?.wallTransformation;
    if (!options?.enabled) return undefined;
    const {WallTransformationWordExporter}=await import('@app-alba/report-word');
    const results = [...source.sectionResults.x, ...source.sectionResults.y];
    const units = new StructuralModelUnits(project.reportUnits);
    const tags = await query.getTagsByHandles(results.map(result => result.reference.handle));
    const factory = new WideColumnSectionFactory();
    const wallOptions = resolveProjectModeling(project).wallSections;
    const sectionsById = new Map(source.input.walls.map(wall => [wall.id,
      wallFrameSectionProperties(factory.create(wall, wall.direction), wall.direction,
        source.input.outOfPlaneStiffnessRatio ?? 1e-8, wallOptions)]));
    const frameSections = Object.fromEntries(results.map(result => {
      const id = tags[result.reference.handle]?.trim() || result.reference.handle;
      const section = sectionsById.get(id);
      if (!section) throw new Error(`No se encontro la seccion del modelo para el muro ${id}.`);
      return [result.reference.handle, section];
    }));
    const report = await new WallTransformationWordExporter().export({ projectId: project.id, ...(project.numberFormat ? { formatNumber: sectionWriter(project.numberFormat) } : {}), results, tags, frameSections,
      materials: { masonryModulus: project.materials.masonry.elasticModulus, concreteModulus: project.materials.concrete.elasticModulus },
      ...(project.geometry?.transverseLengthFormula ? {} : {transverseLengthRule: 'default' as const}),
      units: { length: units.lengthUnit, lengthScale: units.fromLength(1), stress: units.system.label('stress'), stressScale: units.fromModel(1, 'stress') } }, options);
    return report.filePath;
  }
}

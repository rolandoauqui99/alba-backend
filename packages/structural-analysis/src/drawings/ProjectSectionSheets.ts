import { toRing } from '@app-alba/analysis-core';
import { resolveProjectModeling } from '@app-alba/structural-core/workflows/ProjectModelingConfiguration';
import { WideColumnSectionFactory } from '@app-alba/structural-core/geometry/WideColumnSectionFactory';
import { wallFrameSectionProperties } from '@app-alba/structural-core/geometry/WallSectionPolicy';
import { StructuralModelUnits } from '@app-alba/structural-core/units/StructuralModelUnits';
import type { AutoCadSpatialModelLoadResult } from '../sources/AutoCadSpatialModelSource.js';
import type { ProjectModelOptions } from '../workflows/ProjectAnalysisOptions.js';
import { SectionSheetLayoutPlanner, type SectionSheetEntry } from './SectionSheetLayoutPlanner.js';

/** Each transformed section with its properties: the same section factory and property policy as CSI. */
export function projectSectionEntries(options: ProjectModelOptions, source: Pick<AutoCadSpatialModelLoadResult, 'input'>): SectionSheetEntry[] {
  const factory = new WideColumnSectionFactory();
  return source.input.walls.map((wall) => {
    const section = factory.create(wall, wall.direction);
    return {
      tag: wall.id,
      direction: wall.direction,
      polygon: wall.sectionPolygon,
      centroid: section.centroid,
      properties: wallFrameSectionProperties(section, wall.direction, source.input.outOfPlaneStiffnessRatio ?? 1e-8, resolveProjectModeling(options).wallSections),
    };
  });
}

export interface RealSectionMember {
  handle: string;
  ring: readonly { x: number; y: number }[];
}

export interface RealWallSection {
  /** The wall with its effective flanges, before any column is transformed. */
  wall: readonly (readonly { x: number; y: number }[])[];
  /** Each piece of a transverse wall that acts as a flange, with the plan object it is part of. */
  flanges: readonly RealSectionMember[];
  columns: readonly RealSectionMember[];
  /** Where the two faces of the wall lie, across its direction. */
  faces: readonly [number, number];
}

/** What each wall was before its transformation, from the record the fusion keeps. By wall id. */
export function projectRealSections(source: Pick<AutoCadSpatialModelLoadResult, 'input' | 'sectionResults'>): ReadonlyMap<string, RealWallSection> {
  const key = (ring: readonly { x: number; y: number }[]) => JSON.stringify(ring.map(({ x, y }) => [x, y]));
  const results = new Map([...source.sectionResults.x, ...source.sectionResults.y].map((result) => [key(toRing(result.reference)), result]));
  return new Map(source.input.walls.flatMap((wall) => {
    const trace = wall.physicalPolygon && results.get(key(wall.physicalPolygon))?.trace;
    if (!wall.physicalPolygon || !trace) return [];
    const across = wall.physicalPolygon.map((point) => wall.direction === 'x' ? point.y : point.x);
    return [[wall.id, {
      wall: trace.effectiveSection,
      flanges: trace.effectiveContributions.map(({ sourceHandle, polygon }) => ({ handle: sourceHandle, ring: polygon })),
      columns: trace.columns.map((column) => ({ handle: column.source.handle, ring: toRing(column.source) })),
      faces: [Math.min(...across), Math.max(...across)],
    }] as const];
  }));
}

/** The sections laid out on sheets, for a document that is drawn. */
export function projectSectionSheets(options: ProjectModelOptions, source: Pick<AutoCadSpatialModelLoadResult, 'input'>): ReturnType<SectionSheetLayoutPlanner['plan']> {
  const units = new StructuralModelUnits(options.reportUnits);
  return new SectionSheetLayoutPlanner().plan(projectSectionEntries(options, source), options.drawings.sections.sheet, { length: units.lengthUnit, scale: units.fromLength(1) }, options.numberFormat);
}

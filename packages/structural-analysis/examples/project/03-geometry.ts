import type { ProjectAnalysisOptions } from '../../dist/index.js';

/** All dimensions and selection coordinates are in metres. The same plan repeats on these levels. */
export const geometry: ProjectAnalysisOptions['geometry'] = {
  drawingLengthUnit: 'm',
  layers: { 
    wallsX: {name:'MX'},
    wallsY: {name:'MY'},
    lintels: {name:'DINTEL'},
    columns: {name:'COLUMNA'},
    slabs: {name:'losa_area'},
  },
  // Selection in ORIGINAL AutoCAD coordinates, before placement.origin is applied.
  // Adjust to the drawing, or omit planBounds when the layers contain only one plan.
  planBounds: { minX: 0, minY: 0, maxX: 10000, maxY: 10000 },
  levels: [
    { id: 'Nivel 1', wallHeight: 2.7 },
    { id: 'Nivel 2', wallHeight: 2.5 },
    { id: 'Nivel 3', wallHeight: 2.5 },
  ],
  baseElevation: 0,
  slab: { type: 'bidirectional', thickness: 0.12 },
  plasterThickness: 0.010,
  // The depth of each lintel, by its handle in the drawing: none is typical.
  lintel: { depths: {} },
  solera: { stiffnessFactor: 10000 },
  placement: { origin: { x: 0, y: 0, z: 0 } },
  contactTolerance: 0.02,
  closureTolerance: 0.25,
};

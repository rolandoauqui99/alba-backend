import type { ProjectAnalysisOptions } from '../../dist/index.js';

export const documents: NonNullable<ProjectAnalysisOptions['documents']> = {
  csiConfiguration: {
    enabled: false,
    outputDirectory: '',
    tableKeys: [],
    maxRowsPerTable: 0,
    evidenceManifestPath: '',
    requireScreenshots: false,
  },
  wallTransformation: {
    enabled: true,
    filePath: "C:\\Proyectos\\PROYECTO\\WORD\\seccion_transformada.docx", // Elige el destino .docx antes de activar el informe.
    title: 'Procedimiento de secciones transformadas',
    author: 'Galindo Quispe Fernando',
    wallTags: [], // Vacío incluye todos los muros.
    decimals: 3,
    includeFigures: false, // Solo valores; activa una figura vectorial grande por muro si la necesitas.
    overwrite: true,
  },
};

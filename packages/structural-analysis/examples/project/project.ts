import type { ProjectAnalysisOptions } from '../../dist/index.js';
import { geometry } from './03-geometry.ts';
import { materials } from './04-materials.ts';
import { metering, seismic } from './05-loads.ts';
import { drawings } from './06-drawings.ts';
import { execution } from './02-execution.ts';
import { etabs } from './07-etabs.ts';
import { files } from './01-files.ts';
import { documents } from './09-documents.ts';
import { modeling } from './10-modeling.ts';

/** Single configuration object consumed by the reusable workflow. No side effects on import. */
export const project: ProjectAnalysisOptions = {
  id: execution.id, outputDirectory: files.outputDirectory, reportUnits: execution.reportUnits,
  intermediateDirectory: files.intermediateDirectory,
  etabsReportsDirectory: files.etabsReportsDirectory,
  reports: { format: execution.reportFormat, excelFilePath: files.excelFilePath },
  sap2000: { modelPath: files.sap2000ModelPath, gridFilePath: files.sap2000GridFilePath, reportsDirectory: files.sap2000ReportsDirectory },
  geometry, materials, metering, seismic, modeling, drawings, etabs, documents,
};

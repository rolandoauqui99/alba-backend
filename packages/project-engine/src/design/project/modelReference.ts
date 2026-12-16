import type { StructuralModelReference } from '../../shared/contracts.js';
import { analysisGeometry } from './analysisGeometry.js';
import { toBuildingProjectSettings, type ProjectDocument } from './ProjectDocument.js';

/** The structural model of a document as the desktop holds it: what it was prepared from, and its preparation. */
export function structuralModelReference(document: ProjectDocument): StructuralModelReference {
  const model = document.jobs.model;
  if (!model) throw new Error('Ejecuta Generación del modelo estructural.');
  const loads = document.jobs.metering?.data.preparedLoadsId;
  return { settings: toBuildingProjectSettings(document.settings), geometry: analysisGeometry(document.settings), preparationId: model.data.preparationId, ...(loads ? { loadsPreparationId: loads } : {}) };
}

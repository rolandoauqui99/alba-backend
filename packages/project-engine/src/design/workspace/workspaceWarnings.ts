import {currentJobRecords} from '../project/jobs.js';
import {brokenContacts, unappliedDimensions} from '../project/geometry.js';
import {planIssues} from '../project/planValidation.js';
import {missingCoatingWalls} from '../project/coatingReferences.js';
import {slabAssignmentWarnings, slabPanelRequirements} from '../project/slabPanels.js';
import type {WorkspaceState} from '../project/workspaceStore.js';

/** Everything the project and its current results have to warn about, once each. */
export function workspaceWarnings(document: WorkspaceState['document']): readonly string[] {
  const jobs = currentJobRecords(document);
  const contactWarnings = brokenContacts(document.settings).map(([first, second]) => `${first} dejó de tocar a ${second}`);
  const dimensionWarnings = unappliedDimensions(document.settings).map((name) => `${name} ya no es rectangular: se ignoran su longitud y su espesor`);
  const planMessages = planIssues(document.settings).map((issue) => issue.message);
  const coatingWarnings = missingCoatingWalls(document.settings).map(({coating, wall}) => `Revestimiento ${coating}: se omitió ${wall}, que ya no es un muro.`);
  return [...new Set([...slabAssignmentWarnings(document.settings),...slabPanelRequirements(document.settings),...planMessages, ...coatingWarnings, ...contactWarnings, ...dimensionWarnings, ...Object.values(jobs).flatMap((record) => (record?.data as { warnings?: readonly string[] }).warnings ?? [])])];
}

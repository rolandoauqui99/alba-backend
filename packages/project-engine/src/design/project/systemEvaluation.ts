import type { StructuralSystem } from '@app-alba/peru-rne';
import { referenceCase } from './seismicCases.js';
import type { JobRecords, ProjectSettings } from './ProjectDocument.js';
import { projectE030 } from './norms.js';
import { declaredSystem } from './structuralSystem.js';

/**
 * What an analysis says of a direction's concrete system (E.030 22.1): the share of the base shear its concrete
 * walls take, and the system Table 10 gives that share. It is said only when it can be: never a share made up for
 * elements the model does not have.
 */
export type SystemEvaluation =
  | { status: 'not-needed' }
  | { status: 'unavailable'; reason: string }
  | { status: 'evaluated'; system: StructuralSystem; wallShare: number; caseId: string };

export function evaluateSystem(settings: ProjectSettings, records: JobRecords, direction: 'x' | 'y'): SystemEvaluation {
  const e030 = projectE030(settings);
  if (!e030.systems.CLASSIFIED_BY_ANALYSIS.has(declaredSystem(settings)[direction])) return { status: 'not-needed' };
  const analysis = records.analysis?.data, engine = analysis?.engines[0];
  if (!analysis || !engine) return { status: 'unavailable', reason: 'Ejecuta el análisis sísmico.' };
  const own = referenceCase(engine, direction), loadCase = own && !own.modal ? own : undefined;
  const first = [...analysis.levels].sort((a, b) => a.elevation - b.elevation)[0];
  if (!loadCase || !first) return { status: 'unavailable', reason: `El análisis no tiene el caso estático en ${direction.toUpperCase()}.` };
  const placas = new Set((records.metering?.data.placas ?? []).map((tag) => tag.trim().toUpperCase()));
  const base = loadCase.wallActions.filter((action) => action.levelId === first.id && action.direction === direction);
  const isPlaca = (wallId: string) => placas.has(wallId.trim().toUpperCase());
  const masonry = base.filter((action) => !isPlaca(action.wallId));
  // Table 10 tells concrete walls from concrete frames; masonry walls are neither.
  if (masonry.length) return { status: 'unavailable', reason: `Hay muros de albañilería en ${direction.toUpperCase()} (${masonry.map((action) => action.wallId).join(', ')}): ${e030.references.concreteSystems} reparte el cortante entre muros y pórticos de concreto.` };
  const shear = (actions: typeof base) => actions.reduce((sum, action) => sum + (action.signedShear ?? action.shear), 0);
  // The base shear of the case, by equilibrium what the walls and the frames take together.
  const total = analysis.seismic.directions?.[direction].baseShearKN ?? analysis.seismic.baseShearKN;
  if (!(total > 0)) return { status: 'unavailable', reason: `El cortante en la base en ${direction.toUpperCase()} es nulo.` };
  const wallShare = Math.abs(shear(base.filter((action) => isPlaca(action.wallId)))) / total;
  if (wallShare < 0 || wallShare > 1 + 1e-9) return { status: 'unavailable', reason: `Los muros de concreto en ${direction.toUpperCase()} toman cortantes de sentidos opuestos: su fracción no es una fracción.` };
  return { status: 'evaluated', system: e030.buildings.classifyConcreteSystem(Math.min(1, wallShare)), wallShare, caseId: loadCase.caseId };
}

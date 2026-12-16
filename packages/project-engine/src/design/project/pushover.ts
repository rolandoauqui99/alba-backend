import type { PushoverWall } from '@app-alba/structural-core/domain/Pushover';
import { referenceCase } from './seismicCases.js';
import type { PushoverRequest } from '../../shared/contracts.js';
import { structuralModelReference } from './modelReference.js';
import type { ProjectDocument } from './ProjectDocument.js';

const DIRECTIONS = ['x', 'y'] as const;

/**
 * What the pushover reads of the project: the Vm of E.070 26.3 of each confined masonry wall, from the shear
 * verification under the case of its direction without accidental eccentricity (its α and its gravity load), and the
 * fundamental period of each direction from the seismic analysis.
 */
export function pushoverRequest(document: ProjectDocument): PushoverRequest {
  const analysis = document.jobs.analysis?.data, shear = document.jobs['local-shear']?.data;
  if (!analysis || !shear) throw new Error('El pushover necesita el análisis sísmico y la verificación de corte.');
  const engine = analysis.engines.find((item) => item.engine === 'opensees') ?? analysis.engines[0];
  if (!engine) throw new Error('El análisis sísmico no tiene resultados.');
  const walls: PushoverWall[] = DIRECTIONS.flatMap((direction) => {
    const base = referenceCase(engine, direction);
    if (!base) throw new Error(`El análisis no tiene un caso en ${direction.toUpperCase()} sin excentricidad accidental.`);
    return shear.rows.filter((row) => row.engine === engine.engine && row.caseId === base.caseId && row.direction === direction)
      .map((row) => ({ wallId: row.wallId, levelId: row.levelId, crackingShear: row.capacity }));
  });
  if (!walls.length) throw new Error('No hay muros de albañilería con su resistencia al corte.');
  const strengths = new Set(shear.rows.map((row) => row.shearStrength));
  if (strengths.size !== 1) throw new Error('La verificación de corte no tiene un único v′m de la albañilería.');
  const period = (direction: 'x' | 'y') => analysis.seismic.directions?.[direction].periodSeconds ?? analysis.seismic.periodSeconds;
  return { model: structuralModelReference(document), walls, masonryShearStrength: [...strengths][0]!, periods: { x: period('x'), y: period('y') } };
}

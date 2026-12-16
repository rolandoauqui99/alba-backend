import { e030Edition } from '@app-alba/peru-rne';
import type { ModalSpectralDefinition, ModalStoryRow } from '../domain/ModalSpectral.js';

type Direction = 'x' | 'y';
/** A wall's drift on a level, elastic, along each direction. */
export interface ModalWallDrift { wallId: string; levelId: string; height: number; driftX: number; driftY: number }

const along = (drift: ModalWallDrift, direction: Direction) => direction === 'x' ? drift.driftX : drift.driftY;

/**
 * Each level of a spectral case along its direction: its design force and storey shear, and the largest wall drift,
 * elastic and after 0.75 R or 0.85 R, checked against its limit (E.030 31, 32). The same for every engine.
 */
export function modalStoryRows(levelIds: readonly string[], drifts: readonly ModalWallDrift[], direction: Direction, forces: readonly number[], shears: readonly number[],
  definition: Pick<ModalSpectralDefinition, 'regular' | 'reductionFactor' | 'edition' | 'driftMaterial'>): ModalStoryRow[] {
  const amplification = (definition.regular ? 0.75 : 0.85) * definition.reductionFactor;
  return levelIds.map((levelId, level) => {
    const governing = drifts.filter(drift => drift.levelId === levelId)
      .reduce<ModalWallDrift | undefined>((worst, drift) => !worst || along(drift, direction) > along(worst, direction) ? drift : worst, undefined);
    if (!governing) throw new Error(`Sin muros en el nivel ${levelId}.`);
    const elasticDrift = along(governing, direction), inelasticDrift = elasticDrift * amplification;
    const check = e030Edition(definition.edition).driftAndSeparation.checkDrift(inelasticDrift, definition.driftMaterial ?? 'masonry');
    return { levelId, forceKN: forces[level]!, storyShearKN: shears[level]!, elasticDrift, inelasticDrift,
      driftLimit: check.limit?.value ?? Number.NaN, driftStatus: check.status, governingWallId: governing.wallId };
  });
}

/** What a direction of the modal spectral analysis is checked with: its own R and static shear where it has them. */
export const modalDirection = (definition: ModalSpectralDefinition, direction: Direction): ModalSpectralDefinition =>
  definition.byDirection ? { ...definition, ...definition.byDirection[direction] } : definition;

/**
 * E.030 29.4: the factor a spectral case of a direction is scaled with, so that its base shear is not less than 80% of
 * the static one (90% irregular); never less than 1. kN.
 */
export function modalShearScale(definition: ModalSpectralDefinition, direction: Direction, dynamicKN: number): { staticKN: number; requiredKN: number; scale: number } {
  const own = modalDirection(definition, direction);
  const scale = e030Edition(own.edition).modalSpectral.minimumBaseShearScale({ value: dynamicKN, unit: 'kN' }, { value: own.staticBaseShearKN, unit: 'kN' }, own.regular);
  return { staticKN: own.staticBaseShearKN, requiredKN: (own.regular ? 0.8 : 0.9) * own.staticBaseShearKN, scale };
}

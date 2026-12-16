import { units } from '@app-alba/engineering-units';
import type { SpatialStructuralModel } from '../domain/types.js';

/** Seismic mass of a diaphragm from its weight and polar inertia about the centre of mass. kN, m. */
export function diaphragmMass(weightKN: number, rotationalInertia: number): { translational: number; rotational: number } {
  const gravity = units.convert(1, 'g', 'm/s2');
  return { translational: weightKN / gravity, rotational: rotationalInertia / gravity };
}

/** The model with each diaphragm's seismic mass, from the weight and polar inertia of its level. kN, m. */
export function withDiaphragmMasses(model: SpatialStructuralModel, levels: readonly { id: string; totalWeight: number; rotationalInertia: number }[]): SpatialStructuralModel {
  const weights = new Map(levels.map((level) => [level.id, level]));
  return {
    ...model,
    floorConstraints: model.floorConstraints.map((floor) => {
      const level = weights.get(floor.levelId);
      if (!level) throw new Error(`Falta el peso del nivel ${floor.levelId}.`);
      return { ...floor, mass: diaphragmMass(level.totalWeight, level.rotationalInertia) };
    }),
  };
}

import type { SpatialStructuralModel } from '../domain/types.js';

export interface WallRigidityOptions {
  /** Cantilever: h³/(3EI). Fixed rotations at both ends: h³/(12EI). */
  endCondition: 'cantilever' | 'fixed-fixed';
  method?:'approximate'|'unit-loads';
}

/** Approximation by independent walls per story; no lintel or interstory coupling. */
export class CenterOfRigidityService {
  static calculate(model: SpatialStructuralModel, options: WallRigidityOptions) {
    if (model.shells) throw new Error('El centro de rigidez por muros independientes no se calcula con los muros como shells: usa el método de cargas unitarias (OpenSees).');
    if (model.frames?.length) throw new Error('El centro de rigidez por muros independientes no incluye pórticos ni escaleras: con columnas, vigas, arriostres o escaleras en el modelo usa el método de cargas unitarias (OpenSees).');
    if (!['cantilever', 'fixed-fixed'].includes(options.endCondition)) throw new Error('Configura rigidity.endCondition: cantilever o fixed-fixed.');
    const coefficient = options.endCondition === 'cantilever' ? 3 : 12;
    const nodes = new Map(model.nodes.map(node => [node.id, node]));
    const walls = model.wallPiers.map(pier => {
      const end = nodes.get(pier.endNodeId)!;
      const h = pier.wallHeight;
      if (h === undefined) throw new Error(`Configura wallHeight para la rigidez de ${pier.wallId}/${pier.levelId}; no se infiere de la altura del frame.`);
      const { elasticModulus: e, shearModulus: g } = pier.section.material;
      const inertia = pier.section.bendingInertia;
      const shearArea = pier.section.analysisShearArea ?? pier.section.effectiveShearArea;
      if (![h, e, g, inertia, shearArea].every(v => Number.isFinite(v) && v > 0)) throw new Error(`Rigidez invalida para ${pier.wallId}/${pier.levelId}.`);
      const bendingFlexibility = h ** 3 / (coefficient * e * inertia);
      const shearFlexibility = h / (g * shearArea);
      const stiffness = 1 / (bendingFlexibility + shearFlexibility);
      return { wallId: pier.wallId, levelId: pier.levelId, direction: pier.direction, x: end.x, y: end.y,
        height: h, e, g, inertia, shearArea, coefficient, bendingFlexibility, shearFlexibility, stiffness,
        weightedCoordinate: stiffness * (pier.direction === 'x' ? end.y : end.x) };
    });
    const levels = model.floorConstraints.map(floor => {
      const selected = walls.filter(wall => wall.levelId === floor.levelId);
      const sum = (direction: 'x' | 'y', weighted = false) => selected.filter(wall => wall.direction === direction)
        .reduce((total, wall) => total + (weighted ? wall.weightedCoordinate : wall.stiffness), 0);
      const kx = sum('x'); const ky = sum('y');
      if (!(kx > 0 && ky > 0)) throw new Error(`El centro de rigidez requiere muros resistentes X e Y en ${floor.levelId}.`);
      const sumKxY = sum('x', true); const sumKyX = sum('y', true);
      const cm = nodes.get(floor.masterNodeId)!;
      const center = { x: sumKyX / ky, y: sumKxY / kx };
      return { levelId: floor.levelId, kx, ky, sumKxY, sumKyX, centerOfRigidity: center,
        centerOfMass: { x: cm.x, y: cm.y }, deltaX: cm.x - center.x, deltaY: cm.y - center.y };
    });
    return { method: 'independent-story-walls' as const, endCondition: options.endCondition, walls, levels };
  }
}
type ApproximateResult=ReturnType<typeof CenterOfRigidityService.calculate>;
export type CenterOfRigidityResult=Omit<ApproximateResult,'method'|'endCondition'|'levels'> & {
 method:'independent-story-walls'|'unit-loads';endCondition:'cantilever'|'fixed-fixed'|'full-model';
 levels:readonly (Omit<ApproximateResult['levels'][number],'sumKxY'|'sumKyX'> & {sumKxY?:number;sumKyX?:number;reference?:{x:number;y:number};flexibility?:number[][];stiffnessMatrix?:number[][]})[];
};

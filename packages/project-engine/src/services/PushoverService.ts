import { units } from '@app-alba/engineering-units';
import { E070LocalShearMath } from '@app-alba/peru-rne/masonry-shear-math';
import { e030Edition } from '@app-alba/peru-rne';
import type { PushoverDefinition, PushoverSill, PushoverWall } from '@app-alba/structural-core/domain/Pushover';
import type { SpatialStructuralModel } from '@app-alba/structural-core';
import { ALCOCER_2013 } from '@app-alba/structural-core/seismic/pushover/ConfinedMasonryBackbone';
import { PUSHOVER_RESULT_VERSION, type PushoverAnalysisResult, type PushoverRequest } from '../shared/contracts.js';
import type { OpenSeesAnalysisRunner } from './OpenSeesAnalysisRunner.js';
import type { StructuralModelService } from './StructuralModelService.js';

/** Roof displacement over the height at which a push stops if its strength has not dropped before. */
export const PUSHOVER_TARGET_ROOF_DRIFT = 0.02;
/** The ultimate state of the envelope, 80% of the peak (Tomaževič, 1999, as Alcocer et al. 2013 take it), for the building. */
export const PUSHOVER_STOP_STRENGTH = ALCOCER_2013.ultimateStrength;
const PUSHOVER_STEPS = 400;
const DIRECTIONS = ['x', 'y'] as const;

const normalize = (tag: string) => tag.trim().toUpperCase();

/**
 * Pushover of the model of step 5 in OpenSees, once in each direction: the confined masonry walls crack along
 * the envelope of Alcocer et al. (2013) from their Vm of E.070 26.3, the lateral forces keep the E.030 distribution
 * in height of each direction's period, the weights the model's step prepared.
 */
export class PushoverService {
  public constructor(private readonly models: StructuralModelService, private readonly runner: OpenSeesAnalysisRunner) {}

  public async analyze(request: PushoverRequest, progress: (message: string) => void): Promise<PushoverAnalysisResult> {
    const site = request.model.settings.building.seismicParameters;
    const model = this.models.massiveModel(request.model);
    const patterns = { x: pattern(model, site.edition, request.periods.x), y: pattern(model, site.edition, request.periods.y) };
    const walls = modelWalls(model, request.walls), sills = sillPosts(model, request.model.settings.building.masonryUnit.material, request.masonryShearStrength);
    // One sense is enough: with each wall's gravity load fixed and its envelope the same both ways, the other is its mirror.
    const definitions: PushoverDefinition[] = DIRECTIONS.map((direction) => ({
      direction, sense: 1, pattern: patterns[direction], walls, sills, targetRoofDrift: PUSHOVER_TARGET_ROOF_DRIFT, steps: PUSHOVER_STEPS, stopAtStrengthShare: PUSHOVER_STOP_STRENGTH,
    }));
    progress(`Pushover: ${definitions.length} empujes en OpenSees, ${walls.length} muros y ${sills.length} alféizares no lineales`);
    const runs = await this.runner.pushover(model, definitions);
    return { calculationVersion: PUSHOVER_RESULT_VERSION, runs, patterns, backbone: ALCOCER_2013.source, sills: SILLS, targetRoofDrift: PUSHOVER_TARGET_ROOF_DRIFT, stopAtStrengthShare: PUSHOVER_STOP_STRENGTH };
  }
}

/** The E.030 distribution in height of one direction, as shares of the base shear: its weights at their heights over the base. */
function pattern(model: SpatialStructuralModel, edition: Parameters<typeof e030Edition>[0], period: number): Record<string, number> {
  if (!(period > 0)) throw new Error('Falta el período fundamental del análisis sísmico.');
  const nodes = new Map(model.nodes.map((node) => [node.id, node])), gravity = units.convert(1, 'g', 'm/s2');
  const base = Math.min(...model.fixedNodeIds.map((id) => nodes.get(id)!.z));
  const levels = model.floorConstraints.map((floor) => ({ level: floor.levelId, weight: floor.mass!.translational * gravity, height: nodes.get(floor.masterNodeId)!.z - base }));
  return Object.fromEntries(e030Edition(edition).staticAnalysis.distributeByHeight(1, levels, period).map((force) => [String(force.level), force.alpha]));
}

const SILLS = 'Alféizares del primer piso con la misma envolvente sin la acción de pasador de las columnas de confinamiento, que no tienen (x = 0), desde su Vm de E.070 26.3 con su espesor y longitud, sin carga vertical y α = L/h de un poste empotrado en la base y articulado arriba. La E.070 y el artículo no tratan alféizares: es un supuesto del programa.';

/**
 * The sill posts of the first storey, each with its Vm of E.070 26.3: its own thickness and length, no gravity load
 * (it carries only itself) and α = Ve L / Me of a post fixed at its base and hinged to the jambs at its top, Me = Ve h.
 */
function sillPosts(model: SpatialStructuralModel, material: 'clay' | 'concrete' | 'calciumSilicate', shearStrength: number): PushoverSill[] {
  const nodes = new Map(model.nodes.map((node) => [node.id, node])), math = new E070LocalShearMath();
  return (model.sillFrames ?? []).filter((frame) => frame.role === 'sill').map((frame) => {
    const height = Math.abs(nodes.get(frame.endNodeId)!.z - nodes.get(frame.startNodeId)!.z);
    const { capacity } = math.evaluate({ material, shearStrength, length: frame.depth, thickness: frame.width, gravity: 0, shear: 1, moment: height });
    return { frameId: frame.id, crackingShear: capacity };
  });
}

/** The walls of the shear verification, by the ids the model gives them: none it has not, none twice. */
function modelWalls(model: SpatialStructuralModel, walls: readonly PushoverWall[]): PushoverWall[] {
  const ids = new Map(model.wallPiers.map((pier) => [`${normalize(pier.wallId)}|${pier.levelId}`, pier.wallId]));
  const seen = new Set<string>();
  return walls.map((wall) => {
    const key = `${normalize(wall.wallId)}|${wall.levelId}`, wallId = ids.get(key);
    if (!wallId) throw new Error(`El muro ${wall.wallId} del nivel ${wall.levelId} no está en el modelo estructural: ejecuta el modelo de nuevo.`);
    if (seen.has(key)) throw new Error(`El muro ${wall.wallId} del nivel ${wall.levelId} tiene dos resistencias al corte.`);
    seen.add(key);
    return { ...wall, wallId };
  });
}

import { eItemType, eItemTypeElm, type EtabsClient } from 'csi-ts';
import type { SpatialStaticCaseResult, SpatialStructuralModel } from '@app-alba/structural-core/domain/types';
import type { ModalDirectionResult, ModalPeriodRow, ModalSpectralDefinition, ModalSpectralResult } from '@app-alba/structural-core/domain/ModalSpectral';
import { e030SpectrumFunction, STANDARD_GRAVITY } from '@app-alba/structural-core/seismic/E030DesignSpectrum';
import { modalDirection, modalShearScale } from '@app-alba/structural-core/seismic/ModalStoryChecks';
import type { CsiModalBackend } from './CsiModalBackend.js';
import type { CsiWallCutReader } from './CsiWallCuts.js';

type Direction = 'x' | 'y';
/** The modal case the spectral ones are made of, by the name ETABS gives its own. */
export const MODAL_CASE = 'Modal';
const LOAD = { x: 'U1', y: 'U2' } as const;
const functionName = (definition: ModalSpectralDefinition, direction: Direction) => definition.byDirection ? `E030_${direction.toUpperCase()}` : 'E030';

/** A spectral result row of a case: its maximum, without sign, where the product gives several. */
function maximumRows<T extends { loadCase: string[]; stepType: string[] }>(result: T, caseId: string): number[] {
  const own = result.loadCase.map((name, index) => ({ name, index })).filter((item) => item.name === caseId);
  const maximum = own.filter((item) => /max/i.test(result.stepType[item.index] ?? ''));
  return (maximum.length ? maximum : own).map((item) => item.index);
}

/**
 * The modal and response spectrum cases of the analysis in ETABS or SAP2000, as the program defines them: the mass of
 * each level at its master joint and nothing else, the E.030 spectrum of each direction in g, a modal case, and each
 * spectral case of its direction with its accidental eccentricity; its scale, E.030's minimum base shear.
 */
export class CsiModalSpectralWriter {
  /** Each spectral case's base shear before it is scaled, by its id, once the first run has given it. */
  private readonly dynamic = new Map<string, number>();
  /** The factor each spectral case was scaled with and run again, by its id; one not scaled is not in it. */
  private readonly applied = new Map<string, number>();

  public constructor(private readonly client: EtabsClient, private readonly backend: CsiModalBackend, private readonly definition: ModalSpectralDefinition) {}

  /** The cases to run besides the static ones. */
  public get caseIds(): readonly string[] { return [MODAL_CASE, ...this.definition.cases.map((item) => item.id)]; }

  public async define(model: SpatialStructuralModel, points: ReadonlyMap<string, string>): Promise<void> {
    const definition = this.definition;
    if (definition.combination !== 'CQC') throw new Error('ETABS y SAP2000 combinan los modos con CQC: elígelo en los casos de análisis.');
    for (const floor of model.floorConstraints) {
      if (!floor.mass) throw new Error(`Falta la masa del diafragma ${floor.levelId}.`);
      // kN·s²/m and kN·s²·m: the mass and the rotational inertia of the level, at its centre of mass, global axes.
      await this.client.pointObj.setMass(points.get(floor.masterNodeId)!, [floor.mass.translational, floor.mass.translational, 0, 0, 0, floor.mass.rotational], eItemType.Objects, false, true);
    }
    await this.backend.defineMassSource();
    const directions = [...new Set(definition.cases.map((item) => item.direction))];
    const names = [...new Set(directions.map((direction) => functionName(definition, direction)))];
    await this.backend.defineSpectrumFunctions(names.map((name) => {
      const own = modalDirection(definition, directions.find((direction) => functionName(definition, direction) === name)!);
      return { name, damping: definition.dampingRatio, ...e030SpectrumFunction({ edition: own.edition, zone: own.zone, soilProfile: own.soilProfile,
        ...(own.vs30Mps === undefined ? {} : { vs30Mps: own.vs30Mps }), useFactor: own.useFactor, reductionFactor: own.reductionFactor }) };
    }));
    await this.client.loadCases.modalEigen.setCase(MODAL_CASE);
    const modes = definition.numberOfModes ?? 3 * model.floorConstraints.length;
    await this.client.loadCases.modalEigen.setNumberModes(MODAL_CASE, modes, 1);
    for (const item of definition.cases) {
      await this.client.loadCases.responseSpectrum.setCase(item.id);
      await this.load(item.id, 1);
      await this.client.loadCases.responseSpectrum.setModalCase(item.id, MODAL_CASE);
      await this.client.loadCases.responseSpectrum.setEccentricity(item.id, item.eccentricity);
      await this.backend.combineModes(item.id, definition.dampingRatio);
    }
  }

  /** The spectrum of the case's direction, in g, scaled by g and the factor given. */
  private async load(caseId: string, scale: number): Promise<void> {
    const own = this.definition.cases.find((item) => item.id === caseId)!;
    await this.client.loadCases.responseSpectrum.setLoads(caseId, 1, [LOAD[own.direction]], [functionName(this.definition, own.direction)], [STANDARD_GRAVITY * scale], ['Global'], [0]);
  }

  /**
   * After the first run: each spectral case's base shear, and the factor E.030 asks for. True where a case is to be
   * scaled, its load rewritten with it: the model is then to be run again, so that the file holds what is reported.
   */
  public async scale(): Promise<boolean> {
    await this.client.analysisResultsSetup.deselectAllCasesAndCombosForOutput();
    for (const item of this.definition.cases) await this.client.analysisResultsSetup.setCaseSelectedForOutput(item.id, true);
    const base = await this.client.analysisResults.baseReact();
    // Every base shear read first: unlocking the model to scale a case deletes the results.
    const factors = this.definition.cases.map((item) => {
      const rows = maximumRows(base, item.id);
      if (!rows.length) throw new Error(`Sin reacción en la base del caso espectral ${item.id}.`);
      const dynamic = Math.max(...rows.map((index) => Math.abs((item.direction === 'x' ? base.fX : base.fY)[index]!)));
      this.dynamic.set(item.id, dynamic);
      return { id: item.id, scale: modalShearScale(this.definition, item.direction, dynamic).scale };
    }).filter((item) => item.scale > 1 + 1e-9);
    if (!factors.length) return false;
    await this.client.sapModel.setModelIsLocked(false);
    for (const item of factors) { await this.load(item.id, item.scale); this.applied.set(item.id, item.scale); }
    return true;
  }

  /**
   * The modes, each direction's base shear and scale, and each spectral case's results, magnitudes: its forces scaled,
   * its displacements not, as E.030 29.4 asks, the program's divided by the factor its case was run with.
   */
  public async read(model: SpatialStructuralModel, points: ReadonlyMap<string, string>, frames: ReadonlyMap<string, string>,
    wallForces: (direction: Direction, forces: { p: number; v2: number; v3: number; m2: number; m3: number }) => { axial: number; shear: number; moment: number; signedAxial?: number; signedShear?: number; signedMoment?: number },
    cuts?: CsiWallCutReader): Promise<ModalSpectralResult> {
    const definition = this.definition;
    await this.client.analysisResultsSetup.deselectAllCasesAndCombosForOutput();
    await this.client.analysisResultsSetup.setCaseSelectedForOutput(MODAL_CASE, true);
    const ratios = await this.client.analysisResults.modalParticipatingMassRatios();
    const own = ratios.loadCase.map((name, index) => ({ name, index })).filter((item) => item.name === MODAL_CASE).map((item) => item.index);
    const modes: ModalPeriodRow[] = own.map((index, position) => ({ mode: position + 1, period: ratios.period[index]!, frequency: 1 / ratios.period[index]!,
      massRatioX: ratios.uX[index]!, massRatioY: ratios.uY[index]!, massRatioRz: ratios.rZ[index]!, cumulativeX: ratios.sumUX[index]!, cumulativeY: ratios.sumUY[index]!, cumulativeRz: ratios.sumRZ[index]! }));
    const cases: SpatialStaticCaseResult[] = [];
    for (const item of definition.cases) {
      await this.client.analysisResultsSetup.deselectAllCasesAndCombosForOutput();
      await this.client.analysisResultsSetup.setCaseSelectedForOutput(item.id, true);
      const base = await this.client.analysisResults.baseReact(), baseRow = maximumRows(base, item.id)[0];
      if (baseRow === undefined) throw new Error(`Sin reacción en la base del caso espectral ${item.id}.`);
      const resultant = { fx: Math.abs(base.fX[baseRow]!), fy: Math.abs(base.fY[baseRow]!), mz: Math.abs(base.mZ[baseRow]!) };
      const levels = [], scale = this.applied.get(item.id) ?? 1;
      for (const floor of model.floorConstraints) {
        const response = await this.client.analysisResults.jointDispl(points.get(floor.masterNodeId)!, eItemTypeElm.ObjectElm), row = maximumRows(response, item.id)[0];
        if (row === undefined) throw new Error(`Sin desplazamiento del caso ${item.id} en ${floor.levelId}.`);
        levels.push({ levelId: floor.levelId, ux: Math.abs(response.u1[row]!) / scale, uy: Math.abs(response.u2[row]!) / scale, rz: Math.abs(response.r3[row]!) / scale });
      }
      // A wall of shells at its section cut, which the program sums mode by mode; an equivalent pier at its foot.
      const wallActions = cuts ? await cuts.read(item.id, true) : [];
      for (const pier of model.wallPiers) {
        const response = await this.client.analysisResults.frameForce(frames.get(pier.id)!, eItemTypeElm.ObjectElm);
        const row = maximumRows(response, item.id).sort((a, b) => response.objSta[a]! - response.objSta[b]!)[0];
        if (row === undefined) throw new Error(`Sin fuerzas del caso ${item.id} en el muro ${pier.id}.`);
        const { signedAxial: _a, signedShear: _s, signedMoment: _m, ...magnitudes } = wallForces(pier.direction,
          { p: response.p[row]!, v2: response.v2[row]!, v3: response.v3[row]!, m2: response.m2[row]!, m3: response.m3[row]! });
        wallActions.push({ ...magnitudes, wallId: pier.wallId, levelId: pier.levelId, direction: pier.direction, station: 'bottom' as const });
      }
      cases.push({ caseId: item.id, appliedResultant: resultant, baseReaction: resultant, equilibriumError: 0,
        converged: levels.every((level) => [level.ux, level.uy, level.rz].every(Number.isFinite)) && wallActions.every((action) => [action.axial, action.shear, action.moment].every(Number.isFinite)),
        levels, wallActions, modalDrifts: [] });
    }
    // Each direction solved: its base shear before the scale, the static one and the factor; its drifts are OpenSees's.
    const directions: ModalDirectionResult[] = (['x', 'y'] as const).flatMap((direction) => {
      const first = definition.cases.find((item) => item.direction === direction);
      if (!first) return [];
      const dynamic = this.dynamic.get(first.id)!, shear = modalShearScale(definition, direction, dynamic);
      const effectiveMassRatio = modes.at(-1)?.[direction === 'x' ? 'cumulativeX' : 'cumulativeY'] ?? 0;
      return [{ direction, caseId: first.id, effectiveMassRatio, massCompliant: effectiveMassRatio >= 0.9, dynamicBaseShearKN: dynamic,
        staticBaseShearKN: shear.staticKN, requiredBaseShearKN: shear.requiredKN, scaleFactor: shear.scale, stories: [] }];
    });
    return { combination: definition.combination, modes, shapes: [], directions, cases };
  }
}

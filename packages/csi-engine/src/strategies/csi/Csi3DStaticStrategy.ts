import {
  eDiaphragmOption,
  eItemTypeElm,
  eMatType,
  eTemperature,
  eShellType,
  eUnits,
  eWallPropType,
  requireEtabsCapabilities,
  type cAnalysisResultsJointDisplResult, type cAnalysisResultsFrameForceResult,
  type EtabsClient,
} from 'csi-ts';
import { win32 } from 'node:path';
import type {
  SpatialFrameMember,
  SpatialFrameSection,
  SpatialStaticAnalysisResult,
  SpatialStaticCaseResult,
  SpatialStructuralModel,
  WideColumnSection,
} from '@app-alba/structural-core/domain/types';
import { CsiModalSpectralWriter } from './CsiModalSpectralWriter.js';
import { EtabsModalBackend } from '../etabs/EtabsModalBackend.js';
import { TORSION_FREE_FACTOR } from '@app-alba/structural-core/domain/types';
import type { SpatialStructuralAnalysisStrategy } from '@app-alba/structural-core/strategies/SpatialStructuralAnalysisStrategy';
import { resultantError } from '@app-alba/structural-core/validation/ResultantError';
import { CsiJointForceCutReader, CsiSectionCutReader, type CsiWallCutReader } from './CsiWallCuts.js';
import { EtabsUserSeismicLoadWriter, prepareEtabsSeismicLoads, SEISMIC_COMBO_METHODS } from '../etabs/EtabsUserSeismicLoadWriter.js';
import { preflightEtabsStaticAnalysis, preflightEtabsModeling } from '../etabs/EtabsCompatibilityPlan.js';
import { etabsDisplayUnits } from '../etabs/EtabsDisplayUnits.js';
import type { StructuralUnitSelection } from '@app-alba/structural-core/units/StructuralModelUnits';
import { EtabsReferenceGridWriter, prepareReferenceGrid, type EtabsReferenceGridOptions } from '../etabs/EtabsReferenceGridWriter.js';
import type { CsiPlatformAdapter } from './CsiPlatformAdapter.js';
import { CsiModelNames } from './CsiModelNames.js';
import { Sap2000UserSeismicLoadWriter } from '../sap2000/Sap2000UserSeismicLoadWriter.js';
import { prepareEtabsRigidArms, type EtabsRigidArmMode, type EtabsLintelOffsets } from '../etabs/EtabsRigidArmPlan.js';
import { EtabsConcreteSectionWriter, type EtabsReinforcementOptions } from '../etabs/EtabsConcreteSectionWriter.js';
import { readEtabsDetailedResults } from '../etabs/EtabsDetailedResultsReader.js';
import type { EtabsColor } from '../../appearance/EtabsColor.js';
import { CsiColorAdapter } from '@app-alba/colors';
import { wallFrameSectionProperties, type WallSectionOptions } from '@app-alba/structural-core/geometry/WallSectionPolicy';
import { EtabsGroupWriter, prepareEtabsGroups, type EtabsGroupOptions } from '../etabs/EtabsGroupWriter.js';
import { EtabsFrameMeshWriter } from '../etabs/EtabsFrameMeshWriter.js';
import { validateSeismicApplication, type EtabsSeismicApplication } from '@app-alba/structural-core/seismic/SeismicTorsionService';
import { lintelPieces } from '@app-alba/structural-core/domain/LintelPieces';
import { planEtabsPropertyNames, materialKey, roleMaterialKey, horizontalSectionKey, lintelSectionKey, armSectionKey, modelMaterials, shellPropertyKey, columnSectionKey, csiFrameMembers,
  type EtabsNamingOptions, type EtabsPropertyNames } from '../etabs/EtabsPropertyNaming.js';

export interface Csi3DStaticStrategyOptions {
  /** Collect signed stations, nodal displacements/reactions, drifts and story cuts in analysis mode. */
  detailedResults?: boolean;
  savePath?: string;
  /** Color name, #RRGGBB, rgb(r,g,b), RGB object/tuple or legacy CSI integer. */
  wallColor?: EtabsColor;
  lintelColor?: EtabsColor;
  rigidArmColor?: EtabsColor;
  /** Requested ETABS UI units after analysis; inputs and raw results remain kN-m. */
  displayUnits?: StructuralUnitSelection;
  grid?: EtabsReferenceGridOptions | false;
  /** Mutually exclusive rigid-arm representations. Defaults to stiffness. */
  rigidArmMode?: EtabsRigidArmMode;
  reinforcement?: EtabsReinforcementOptions;
  names?: EtabsNamingOptions;
  wallSections?: WallSectionOptions;
  groups?: EtabsGroupOptions | false;
  seismicApplication?: EtabsSeismicApplication;
}

export class Csi3DStaticStrategy implements SpatialStructuralAnalysisStrategy {
  private readonly colorAdapter = new CsiColorAdapter();
  /** The frames of the model, by their id, that the program keeps the other way round from how they were drawn. */
  private readonly reversedFrames = new Set<string>();
  public get engine(): 'etabs' | 'sap2000' { return this.platform ? 'sap2000' : 'etabs'; }

  public constructor(
    private readonly client: EtabsClient,
    private readonly options: Csi3DStaticStrategyOptions = {},
    private readonly platform?: CsiPlatformAdapter,
  ) {
    if (options.savePath) this.options = { ...options, savePath: win32.resolve(options.savePath) };
  }

  public async analyze(model: SpatialStructuralModel): Promise<SpatialStaticAnalysisResult> {
    // A model of shells has frames only at the walls' edges, its columns of confinement; one of piers, its stairs alone.
    if ((model.frames?.length ?? 0) > csiFrameMembers(model).length) throw new Error('ETABS: los pórticos (columnas, vigas, arriostres) aún no se exportan a ETABS; analiza con OpenSees.');
    if (model.shells && model.modalSpectral && this.platform) throw new Error('SAP2000 aún no da las acciones de los muros de shells en los casos espectrales: analízalos con ETABS o con OpenSees.');
    if (!model.loadCaseIds.length && !model.modalSpectral) throw new Error('Analysis requires at least one load case; use createModel for modeling only.');
    // The response spectrum cases, as the product defines them; their API functions checked before the model is replaced.
    const backend = model.modalSpectral ? this.platform?.modal ?? new EtabsModalBackend(this.client) : undefined;
    const modal = backend && model.modalSpectral ? new CsiModalSpectralWriter(this.client, backend, model.modalSpectral) : undefined;
    if (backend) requireEtabsCapabilities(this.client, [...backend.requirements]);
    const { pointNames, frameNames, offsets, seismicPlan, cuts } = await this.buildModel(model, model.loadCaseIds.length > 0, true);
    if (modal) await etabsStage('define modal spectral cases', () => modal.define(model, pointNames));
    const run = [...model.loadCaseIds, ...(modal?.caseIds ?? [])];
    await etabsStage('run analysis', () => this.runAnalysis(run));
    // E.030 29.4: a spectral case below the minimum base shear is scaled, and the model run again with it.
    if (modal) {
      await this.client.sapModel.setPresentUnits(eUnits.kN_m_C);
      if (await etabsStage('scale spectral cases', () => modal.scale())) await etabsStage('run scaled analysis', () => this.runAnalysis(run));
    }
    await this.client.sapModel.setPresentUnits(eUnits.kN_m_C);
    const cases: SpatialStaticCaseResult[] = [];
    for (const caseId of model.loadCaseIds) cases.push(await this.readCase(model, pointNames, frameNames, caseId, cuts));
    const spectral = modal ? await etabsStage('read spectral cases', () => modal.read(model, pointNames, frameNames, csiWallForces, cuts)) : undefined;
    const display = await this.finishModel(run);
    return {
      engine: this.engine, modelId: model.id, cases, ...(spectral ? { modal: spectral } : {}),
      diagnostics: [
        `3D ${this.engine.toUpperCase()} model with rigid UX/UY/RZ floor diaphragms.`,
        'Wall frames retain a controlled residual out-of-plane stiffness.',
        'Base moments are reported about the ETABS global origin.',
        'Raw API results use kN-m; ETABS display units are set after extraction.',
        'The analyzed model is left locked with all requested cases finished; no explicit-path Save is issued after RunAnalysis.',
        offsets ? 'Rigid arms use manual end offsets (RZ=1), without amplified frames; axial/torsion remain flexible in ETABS offsets.'
          : 'Rigid arms use amplified frames; all end offsets are manual zero.',
        this.platform ? 'Seismic forces use native SAP2000 User Loads at external XY; no joint-force duplicates or automatic eccentricity.' : seismicPlan?.kind === 'table' ? 'Seismic forces use the verified User Loads table schema.'
          : 'Seismic forces use equivalent global nodal loads at the floor application points.',
        ...(display?.warning ? [display.warning] : []),
      ],
    };
  }

  /** Build/save without analysis or result extraction; optionally retain the configured seismic loads. */
  public async createModel(model: SpatialStructuralModel, options: { includeLoads?: boolean } = {}) {
    if (options.includeLoads && !model.loadCaseIds.length) throw new Error('includeLoads requires at least one configured load case.');
    const { offsets } = await this.buildModel(model, options.includeLoads ?? false);
    await this.finishModel();
    return { modelId: model.id, wallCount: model.wallPiers.length, lintelCount: model.lintels.filter(frame => frame.role !== 'sill').length,
      sillCount: model.lintels.filter(frame => frame.role === 'sill').length + (model.sillFrames?.filter(frame => frame.role === 'sill').length ?? 0),
      rigidArmCount: offsets ? 0 : model.rigidArms.length, savePath: this.options.savePath };
  }

  private async buildModel(model: SpatialStructuralModel, includeLoads: boolean, analysis = false) {
    if (this.platform && this.options.grid && !this.platform.gridFilePath?.trim()) throw new Error('Configure sap2000.gridFilePath.');
    if (includeLoads && this.options.seismicApplication) validateSeismicApplication(model, this.options.seismicApplication);
    // Reject bad color input before any ETABS request or model replacement.
    for (const color of [this.options.wallColor, this.options.lintelColor, this.options.rigidArmColor]) {
      if (color !== undefined) this.colorAdapter.resolve(color);
    }
    const offsets = prepareEtabsRigidArms(model, this.options.rigidArmMode ?? 'stiffness');
    const check = analysis ? preflightEtabsStaticAnalysis : preflightEtabsModeling;
    check(this.client, !!this.options.savePath, !!this.options.displayUnits, !!this.options.grid, this.engine);
    if (analysis && this.options.detailedResults) requireEtabsCapabilities(this.client, [{ api: 'cAnalysisResults', method: 'JointReact' }]);
    const concretes = [...model.lintels.filter(lintel => lintel.role !== 'sill').map(lintel => lintel.material), ...(offsets ? [] : model.rigidArms.map(arm => arm.material)),
      ...csiFrameMembers(model).map(frame => frame.material)];
    if (concretes.some(material => !(material.compressiveStrength! > 0) || !Number.isFinite(material.compressiveStrength))) {
      throw new Error('Concrete compressiveStrength (f\'c in kN/m2) must be configured before creating ETABS sections.');
    }
    if (new Set(concretes.map(materialKey)).size > 1) throw new Error('Soleras and dinteles must use the same concrete material.');
    const propertyNames = planEtabsPropertyNames(model, this.options.names, !offsets);
    const groups = prepareEtabsGroups(model, this.options.groups, !offsets);
    const groupWriter = new EtabsGroupWriter(this.client);
    groupWriter.preflight(groups);
    // ETABS joins frames that cross unless told not to; SAP2000 does not mesh them on its own.
    const meshWriter = this.platform ? undefined : new EtabsFrameMeshWriter(this.client);
    const wallProperties = new Map<string, ReturnType<typeof wallFrameSectionProperties>>();
    for (const pier of model.wallPiers) if (!wallProperties.has(pier.wallId)) {
      wallProperties.set(pier.wallId, wallFrameSectionProperties(pier.section, pier.direction, pier.outOfPlaneStiffnessRatio, this.options.wallSections));
    }
    const gridWriter = new EtabsReferenceGridWriter(this.client);
    const grid = this.options.grid ? this.platform ? prepareReferenceGrid(model, this.options.grid) : await gridWriter.prepare(model, this.options.grid) : undefined;
    const seismicPlan = includeLoads ? this.platform ? { kind: 'joint' as const } : await prepareEtabsSeismicLoads(this.client) : undefined;
    if (includeLoads && this.platform) this.platform.preflightSeismicLoads();
    if (includeLoads && this.options.seismicApplication) requireEtabsCapabilities(this.client, SEISMIC_COMBO_METHODS);
    this.reversedFrames.clear();
    await etabsStage('initialize model', async () => {
      if (this.platform) await this.platform.initializeModel();
      else await this.client.sapModel.initializeNewModel(eUnits.kN_m_C);
      await this.client.file.newBlank();
      await this.client.sapModel.setPresentUnits(eUnits.kN_m_C);
    });
    await etabsStage('define stories', () => this.defineStories(model));
    if (grid) await etabsStage('define reference grid', () => this.platform ? this.platform.writeGrid(grid, model) : gridWriter.write(grid));
    const materialNames = await etabsStage('define materials', () => this.defineMaterials(model, propertyNames));
    const sectionNames = await etabsStage('define wall sections', () => this.defineWallSections(model, materialNames, propertyNames, wallProperties));
    const pointNames = await etabsStage('define points', () => this.definePoints(model, !!offsets));
    const frameNames = await etabsStage('define wall piers', () => this.definePiers(model, pointNames, sectionNames));
    const horizontalFrames = await etabsStage('define lintels', () => this.defineLintels(model, pointNames, materialNames, propertyNames, offsets));
    for (const [id, name] of horizontalFrames) frameNames.set(id, name);
    const sillFrames = await etabsStage('define sills', () => this.defineSillFrames(model, pointNames, materialNames, propertyNames));
    for (const [id, name] of sillFrames) frameNames.set(id, name);
    // The walls as shells, the columns at their edges; and where each wall's actions are taken.
    const elements = model.shells ? await etabsStage('define wall shells', () => this.defineShells(model, pointNames, materialNames, propertyNames)) : undefined;
    for (const [id, element] of elements ?? []) if (element.kind === 'frame') frameNames.set(id, element.name);
    // The stairs of a model of piers: their bars, and the links they rest on their walls by.
    if (!model.shells && csiFrameMembers(model).length) for (const [id, name] of await etabsStage('define stairs', () => this.defineFrameMembers(csiFrameMembers(model), pointNames, materialNames, propertyNames))) frameNames.set(id, name);
    if (groups.length) await etabsStage('assign element groups', () => groupWriter.write(groups, frameNames));
    if (meshWriter) await etabsStage('keep frames from meshing', () => meshWriter.write());
    const diaphragms = await etabsStage('assign diaphragms', () => this.assignDiaphragms(model, pointNames));
    const cuts: CsiWallCutReader | undefined = elements ? this.platform ? new CsiJointForceCutReader(this.client, model, elements, pointNames)
      : await etabsStage('define wall section cuts', () => CsiSectionCutReader.define(this.client, model, elements, pointNames)) : undefined;
    if (seismicPlan) await etabsStage('define seismic loads', () => this.platform
      ? this.platform.defineSeismicLoads(model, diaphragms, this.options.seismicApplication)
      : new EtabsUserSeismicLoadWriter(this.client, seismicPlan, this.options.seismicApplication).define(model, diaphragms, pointNames));
    await this.client.view.refreshView(0, true);
    return { pointNames, frameNames, offsets, seismicPlan, diaphragms, cuts };
  }

  private async finishModel(analyzedCaseIds?: readonly string[]) {
    const display = this.options.displayUnits ? etabsDisplayUnits(this.options.displayUnits) : undefined;
    if (display) {
      if (this.platform) await this.platform.setDisplayUnits(this.options.displayUnits!);
      else await this.client.sapModel.setPresentUnits_2(display.force, display.length, eTemperature.C);
    }
    // The model is saved before RunAnalysis, which saves its analysis files.
    // A second explicit-path Save can act as Save As in ETABS and discard results.
    // Modeling-only runs still need their ordinary explicit-path save.
    if (!analyzedCaseIds && this.options.savePath) await this.client.file.save(this.options.savePath);
    await this.client.view.refreshView(0, true);
    if (analyzedCaseIds) {
      const locked = await this.client.sapModel.getModelIsLocked();
      const status = await this.client.analyze.getCaseStatus();
      const unfinished = analyzedCaseIds.filter(id => {
        const index = status.caseName.indexOf(id);
        return index < 0 || status.status[index] !== 4;
      });
      if (!locked || unfinished.length) throw new Error(`ETABS did not retain its analyzed state: locked=${locked}, unfinished cases=${unfinished.join(', ') || 'none'}. Results must remain available in the open model.`);
    }
    return display;
  }

  private async runAnalysis(caseIds: readonly string[]): Promise<void> {
    await this.prepareAnalysis(caseIds);
    try {
      await this.client.analyze.runAnalysis();
    } catch (firstError) {
      // ETABS can retain a locked analysis model after an interrupted bridge session.
      await this.client.sapModel.setModelIsLocked(false);
      await this.client.analyze.deleteResults('', true);
      await this.prepareAnalysis(caseIds);
      try {
        await this.client.analyze.runAnalysis();
      } catch (retryError) {
        const flags = await this.client.analyze.getRunCaseFlag();
        const enabled = flags.caseName.filter((_, index) => flags.run[index]).join(', ') || 'none';
        const first = firstError instanceof Error ? firstError.message : String(firstError);
        const retry = retryError instanceof Error ? retryError.message : String(retryError);
        throw new Error(`RunAnalysis failed twice. Enabled cases: ${enabled}. First: ${first}. Retry: ${retry}`, { cause: retryError });
      }
    }
  }

  private async prepareAnalysis(caseIds: readonly string[]): Promise<void> {
    if (await this.client.sapModel.getModelIsLocked()) {
      await this.client.sapModel.setModelIsLocked(false);
    }
    await this.client.analyze.setRunCaseFlag('', false, true);
    for (const caseId of caseIds) await this.client.analyze.setRunCaseFlag(caseId, true);
    const flags = await this.client.analyze.getRunCaseFlag();
    const enabled = new Set(flags.caseName.filter((_, index) => flags.run[index]));
    const missing = caseIds.filter((caseId) => !enabled.has(caseId));
    if (missing.length > 0) throw new Error(`ETABS did not enable analysis cases: ${missing.join(', ')}.`);
    if (this.options.savePath) await this.client.file.save(this.options.savePath);
  }

  private async readCase(
    model: SpatialStructuralModel,
    points: ReadonlyMap<string, string>,
    frames: ReadonlyMap<string, string>,
    caseId: string,
    cuts?: CsiWallCutReader,
  ): Promise<SpatialStaticCaseResult> {
    await this.client.analysisResultsSetup.deselectAllCasesAndCombosForOutput();
    await this.client.analysisResultsSetup.setCaseSelectedForOutput(caseId, true);
    const base = await this.client.analysisResults.baseReact();
    const index = base.loadCase.findIndex((name) => name === caseId);
    if (index < 0) throw new Error(`ETABS returned no base reaction for ${caseId}.`);
    const baseReaction = { fx: -base.fX[index]!, fy: -base.fY[index]!, mz: -base.mZ[index]! };
    const levels = [];
    const jointCache = new Map<string, cAnalysisResultsJointDisplResult>();
    const frameCache = new Map<string, cAnalysisResultsFrameForceResult>();
    for (const floor of model.floorConstraints) {
      const response = await this.client.analysisResults.jointDispl(points.get(floor.masterNodeId)!, eItemTypeElm.ObjectElm);
      jointCache.set(floor.masterNodeId, response);
      const resultIndex = response.loadCase.findIndex((name) => name === caseId);
      if (resultIndex < 0) throw new Error(`ETABS returned no ${caseId} displacement for ${floor.levelId}.`);
      levels.push({ levelId: floor.levelId, ux: response.u1[resultIndex]!, uy: response.u2[resultIndex]!, rz: response.r3[resultIndex]! });
    }
    // A wall of shells at its cut; an equivalent pier at its foot.
    const wallActions = cuts ? await cuts.read(caseId, false) : [];
    for (const pier of model.wallPiers) {
      const response = await this.client.analysisResults.frameForce(frames.get(pier.id)!, eItemTypeElm.ObjectElm);
      frameCache.set(pier.id, response);
      const candidates = response.loadCase
        .map((name, resultIndex) => ({ name, resultIndex }))
        .filter((item) => item.name === caseId)
        .sort((a, b) => response.objSta[a.resultIndex]! - response.objSta[b.resultIndex]!);
      const resultIndex = candidates[0]?.resultIndex;
      if (resultIndex === undefined) throw new Error(`ETABS returned no ${caseId} force for wall pier ${pier.id}.`);
      wallActions.push({ wallId: pier.wallId, levelId: pier.levelId, direction: pier.direction, station: 'bottom' as const,
        ...csiWallForces(pier.direction, { p: response.p[resultIndex]!, v2: response.v2[resultIndex]!, v3: response.v3[resultIndex]!, m2: response.m2[resultIndex]!, m3: response.m3[resultIndex]! }) });
    }
    const appliedResultant = appliedResultantFor(model, caseId);
    const equilibriumError = resultantError(model.nodes, appliedResultant, baseReaction);
    const details = this.options.detailedResults
      ? await readEtabsDetailedResults(this.client, model, caseId, points, frames, jointCache, frameCache, base, index, this.reversedFrames) : undefined;
    return {
      ...(details ? { details } : {}),
      caseId,
      appliedResultant,
      baseReaction,
      equilibriumError,
      converged: equilibriumError <= 1e-5
        && levels.every((level) => [level.ux, level.uy, level.rz].every(Number.isFinite))
        && wallActions.every((action) => [action.axial, action.shear, action.moment].every(Number.isFinite)),
      levels,
      wallActions,
    };
  }

  private async defineMaterials(model: SpatialStructuralModel, propertyNames: EtabsPropertyNames): Promise<Map<string, string>> {
    const all = modelMaterials(model, this.options.rigidArmMode !== 'end-offsets');
    const names = new Map<string, string>();
    for (const item of all) {
      const key = roleMaterialKey(item.role, item.material);
      if (names.has(key)) continue;
      const name = propertyNames.materials.get(key)!;
      const poisson = item.material.poissonRatio ?? item.material.elasticModulus / (2 * item.material.shearModulus) - 1;
      const color = item.role === 'wall' ? this.wallColor : item.role === 'solera' ? this.rigidArmColor : this.lintelColor;
      await this.client.propMaterial.setMaterial(name, item.role === 'wall' ? eMatType.NoDesign : eMatType.Concrete, color);
      await this.client.propMaterial.setMPIsotropic(name, item.material.elasticModulus, poisson, item.material.thermalCoefficient ?? 0);
      if (item.role !== 'wall') await this.client.propMaterial.setOConcrete(name, item.material.compressiveStrength!, false, 1, 1, 0, 0.002, 0.0035);
      if (item.material.weightPerVolume !== undefined) {
        await this.client.propMaterial.setWeightAndMass(name, 1, item.material.weightPerVolume);
      }
      names.set(key, name);
    }
    return names;
  }

  private async defineStories(model: SpatialStructuralModel): Promise<void> {
    if (this.platform) return; // SAP2000 elevations are defined by the same node Z coordinates.
    const levels = [...model.floorConstraints].map((floor) => {
      const master = model.nodes.find((node) => node.id === floor.masterNodeId)!;
      return { id: floor.levelId, elevation: master.z };
    }).sort((a, b) => a.elevation - b.elevation);
    let previous = model.baseElevation;
    const heights = levels.map((level) => {
      const height = level.elevation - previous;
      previous = level.elevation;
      return height;
    });
    await this.client.story.setStories_2(
      model.baseElevation,
      levels.length,
      levels.map((level) => level.id),
      heights,
      levels.map(() => false),
      levels.map(() => ''),
      levels.map(() => false),
      levels.map(() => 0),
      levels.map(() => this.colorAdapter.resolve([180, 180, 180])),
    );
  }

  private async defineWallSections(model: SpatialStructuralModel, materials: ReadonlyMap<string, string>, propertyNames: EtabsPropertyNames,
    wallProperties: ReadonlyMap<string, ReturnType<typeof wallFrameSectionProperties>>): Promise<Map<string, string>> {
    const names = new Map<string, string>();
    for (const pier of model.wallPiers) {
      if (names.has(pier.wallId)) continue;
      const name = propertyNames.walls.get(pier.wallId)!;
      await defineWallSection(this.client, name, materials.get(roleMaterialKey('wall', pier.section.material))!, pier.section, pier.direction, wallProperties.get(pier.wallId)!, this.wallColor, pier.wallId);
      names.set(pier.wallId, name);
    }
    return names;
  }

  private async definePoints(model: SpatialStructuralModel, omitArmFaces = false): Promise<Map<string, string>> {
    const names = new Map<string, string>(); const fixed = new Set(model.fixedNodeIds);
    for (const node of model.nodes) {
      if (omitArmFaces && node.role === 'rigid-arm-face') continue;
      const result = await this.client.pointObj.addCartesian(node.x, node.y, node.z, safeName(node.id), 'Global', true);
      names.set(node.id, result.name);
      const restraint = fixed.has(node.id)
        ? [true, true, true, true, true, true]
        : node.role === 'diaphragm-master' ? [false, false, true, true, true, false] : [false, false, false, false, false, false];
      await this.client.pointObj.setRestraint(result.name, restraint);
    }
    return names;
  }

  private async definePiers(model: SpatialStructuralModel, points: ReadonlyMap<string, string>, sections: ReadonlyMap<string, string>): Promise<Map<string, string>> {
    const names = new Map<string, string>();
    const nodes = new Map(model.nodes.map((node) => [node.id, node]));
    for (const wallId of new Set(model.wallPiers.map((pier) => pier.wallId))) {
      if (this.platform) await this.client.group.setGroup(wallId, this.wallColor, true, false, false, false, false, false, false, false, false, false, false);
      else await this.client.pierLabel.setPier(wallId);
    }
    for (const pier of model.wallPiers) {
      const startPoint = points.get(pier.startNodeId)!;
      const endPoint = points.get(pier.endNodeId)!;
      const section = sections.get(pier.wallId)!;
      let frame;
      try {
        frame = await this.client.frameObj.addByPoint(startPoint, endPoint, section, safeName(pier.id));
      } catch (error) {
        const start = nodes.get(pier.startNodeId)!;
        const end = nodes.get(pier.endNodeId)!;
        const message = error instanceof Error ? error.message : String(error);
        throw new Error(
          `Wall pier ${pier.id} (${pier.wallId}, ${pier.levelId}) could not be created: `
          + `${startPoint} [${start.x}, ${start.y}, ${start.z}] -> ${endPoint} [${end.x}, ${end.y}, ${end.z}], `
          + `section=${section}. ${message}`,
          { cause: error },
        );
      }
      if (this.platform) await this.client.frameObj.setGroupAssign(frame.name, pier.wallId);
      else await this.client.frameObj.setPier(frame.name, pier.wallId);
      await this.client.frameObj.setLocalAxes(frame.name, 0);
      await this.client.frameObj.setEndLengthOffset(frame.name, false, 0, 0, 0);
      if (pier.stiffnessFactor !== undefined) {
        const k = pier.stiffnessFactor;
        await this.client.frameObj.setModifiers(frame.name, [k, k, k, k, k, k, 1, 1]);
      }
      names.set(pier.id, frame.name);
    }
    return names;
  }

  private async defineLintels(model: SpatialStructuralModel, points: ReadonlyMap<string, string>, materials: ReadonlyMap<string, string>, propertyNames: EtabsPropertyNames, offsets?: ReadonlyMap<string, EtabsLintelOffsets>): Promise<Map<string, string>> {
    if (this.platform && (model.lintels.length || (!offsets && model.rigidArms.length))) await this.platform.ensureRebar();
    const names = new Map<string, string>();
    const concreteSections = new EtabsConcreteSectionWriter(this.client, this.options.reinforcement);
    const arms = new Map(model.rigidArms.map((arm) => [arm.id, arm]));
    const lintelSections = new Map<string, string>();
    const armSections = new Map<string, string>();

    for (const lintel of model.lintels) {
      const key = lintelSectionKey(lintel);
      if (!lintelSections.has(key)) {
        const sectionName = propertyNames.lintels.get(key)!;
        // A sill is masonry with its beam transformed into it; a lintel with its collaborating slab is the lintel's concrete.
        if (lintel.equivalentSection && lintel.role === 'sill') await defineGeneralFrame(this.client, sectionName, materials.get(roleMaterialKey('wall', lintel.material))!,
          lintel.depth, lintel.width, lintel.equivalentSection, this.wallColor);
        else if (lintel.equivalentSection) await defineGeneralFrame(this.client, sectionName, materials.get(roleMaterialKey('lintel', lintel.material))!,
          lintel.depth, lintel.width, lintel.equivalentSection, this.lintelColor, 'Dintel con losa colaborante');
        else await concreteSections.define(sectionName, materials.get(roleMaterialKey('lintel', lintel.material))!, lintel.width, lintel.depth, this.lintelColor, 'Dintel', 'column');
        lintelSections.set(key, sectionName);
      }
    }
    for (const arm of offsets ? [] : model.rigidArms) {
      const key = armSectionKey(arm);
      if (!armSections.has(key)) {
        const sectionName = propertyNames.soleras.get(key)!;
        await concreteSections.define(sectionName, materials.get(roleMaterialKey('solera', arm.material))!, arm.width, arm.depth, this.rigidArmColor, 'Brazo rigido de solera', 'beam');
        await this.client.propFrame.setModifiers(sectionName, [
          arm.stiffnessFactor, arm.stiffnessFactor, arm.stiffnessFactor,
          arm.torsionFree ? TORSION_FREE_FACTOR : arm.stiffnessFactor, arm.stiffnessFactor, arm.stiffnessFactor, 1, 1,
        ]);
        armSections.set(key, sectionName);
      }
    }
    for (const arm of offsets ? [] : model.rigidArms) {
      const key = armSectionKey(arm);
      const center = points.get(arm.centerNodeId)!;
      const frame = await this.client.frameObj.addByPoint(center, points.get(arm.faceNodeId)!, armSections.get(key), safeName(arm.id));
      names.set(arm.id, frame.name);
      await this.orient(arm.id, frame.name, center);
      // The rigid segment is already explicit. Automatic joint offsets would
      // shorten its visible/analytical clear length a second time.
      await this.client.frameObj.setEndLengthOffset(frame.name, false, 0, 0, 0);
      await this.client.frameObj.setLocalAxes(frame.name, 0);
      // Drawn hanging under the slab by its top centre, as the lintels; its analytical axis stays on the floor's nodes.
      await this.client.frameObj.setInsertionPoint(frame.name, 8, false, false, [0, 0, 0], [0, 0, 0], 'Global');
    }
    // A lintel something rests on (a stair), in pieces between its nodes; its end offsets at its own ends.
    for (const lintel of model.lintels.flatMap(lintelPieces)) {
      const sectionName = lintelSections.get(lintelSectionKey(lintel))!;
      const offset = offsets?.get(lintel.parentId);
      const start = points.get((lintel.first ? offset?.startNodeId : undefined) ?? lintel.startNodeId)!;
      const frame = await this.client.frameObj.addByPoint(start, points.get((lintel.last ? offset?.endNodeId : undefined) ?? lintel.endNodeId)!, sectionName, safeName(`LINTEL:${lintel.id}`));
      names.set(lintel.id, frame.name);
      await this.orient(lintel.id, frame.name, start);
      const [length1, length2] = this.atEnds(lintel.id, lintel.first ? offset?.length1 ?? 0 : 0, lintel.last ? offset?.length2 ?? 0 : 0);
      await this.client.frameObj.setEndLengthOffset(frame.name, false, length1, length2, offset ? 1 : 0);
      await this.client.frameObj.setLocalAxes(frame.name, 0);
      // CSI: StiffTransform=false preserves the analytical floor axis and only places the displayed body:
      // a sill's beam by its bottom, a lintel hanging under the slab by its top centre.
      const shift = [0, 0, lintel.displayBottomOffset ?? 0];
      await this.client.frameObj.setInsertionPoint(frame.name, lintel.displayBottomOffset !== undefined ? 2 : 8, false, false, shift, shift, 'Global');
      if ((lintel.startArmId && !arms.has(lintel.startArmId)) || (lintel.endArmId && !arms.has(lintel.endArmId))) throw new Error(`Lintel ${lintel.id} references a missing rigid arm.`);
      const zero = [0, 0, 0, 0, 0, 0];
      const [releaseI, releaseJ] = this.atEnds(lintel.id, lintel.releases.inPlaneMomentStart, lintel.releases.inPlaneMomentEnd);
      await this.client.frameObj.setReleases(frame.name, [false, false, false, false, false, releaseI], [false, false, false, false, false, releaseJ], zero, zero);
    }
    return names;
  }

  private async defineSillFrames(model: SpatialStructuralModel, points: ReadonlyMap<string, string>, materials: ReadonlyMap<string, string>, propertyNames: EtabsPropertyNames) {
    const names = new Map<string, string>();
    const defined = new Set(propertyNames.walls.values());
    for (const frame of model.sillFrames ?? []) {
      const sectionName = propertyNames.sills.get(frame.id)!;
      const properties = frame.wallSection
        ? wallFrameSectionProperties(frame.wallSection, frame.direction, model.wallPiers.find(pier => pier.wallId === frame.wallId)!.outOfPlaneStiffnessRatio, this.options.wallSections)
        : frame.section;
      const vertical = frame.role !== 'sill-link';
      const t3 = vertical && frame.direction === 'y' ? frame.width : frame.depth;
      const t2 = vertical && frame.direction === 'y' ? frame.depth : frame.width;
      if (!defined.has(sectionName)) {
        await defineGeneralFrame(this.client, sectionName, materials.get(roleMaterialKey('wall', frame.material))!, t3, t2, properties, this.wallColor);
        if (frame.stiffnessFactor !== undefined) {
          const k = frame.stiffnessFactor;
          await this.client.propFrame.setModifiers(sectionName, [k, k, k, k, k, k, 1, 1]);
        }
        defined.add(sectionName);
      }
      const start = points.get(frame.startNodeId)!;
      const created = await this.client.frameObj.addByPoint(start, points.get(frame.endNodeId)!, sectionName, safeName(frame.id));
      names.set(frame.id, created.name);
      await this.orient(frame.id, created.name, start);
      await this.client.frameObj.setLocalAxes(created.name, 0);
      await this.client.frameObj.setEndLengthOffset(created.name, false, 0, 0, 0);
      const zero = [0, 0, 0, 0, 0, 0];
      // A sill's hinge is at the wall's face: at whichever end ETABS keeps there.
      const [releaseI, releaseJ] = this.atEnds(frame.id, !!frame.releaseStart, !!frame.releaseEnd);
      await this.client.frameObj.setReleases(created.name, [false, false, false, false, false, releaseI], [false, false, false, false, false, releaseJ], zero, zero);
      if (frame.wallId) {
        if (this.platform) await this.client.frameObj.setGroupAssign(created.name, frame.wallId);
        else await this.client.frameObj.setPier(created.name, frame.wallId);
      }
    }
    return names;
  }

  /**
   * The walls as shells: a thin shell of each thickness and material, with its drilling rotation, and each panel an area
   * on the model's nodes, meshed no further; the columns at their edges as frames up their lines of nodes.
   */
  private async defineShells(model: SpatialStructuralModel, points: ReadonlyMap<string, string>, materials: ReadonlyMap<string, string>, propertyNames: EtabsPropertyNames): Promise<Map<string, { name: string; kind: 'area' | 'frame' }>> {
    const elements = new Map<string, { name: string; kind: 'area' | 'frame' }>(), defined = new Set<string>();
    for (const panel of model.shells!.panels) {
      const property = propertyNames.shells.get(shellPropertyKey(panel))!, material = materials.get(roleMaterialKey('wall', panel.material))!;
      if (!defined.has(property)) {
        if (this.platform) await this.platform.defineShell(property, material, panel.thickness);
        else await this.client.propArea.setWall(property, eWallPropType.Specified, eShellType.ShellThin, material, panel.thickness, this.wallColor);
        defined.add(property);
      }
      const area = await this.client.areaObj.addByPoint(4, panel.nodeIds.map((id) => points.get(id)!), property, safeName(panel.id));
      if (this.platform) await this.platform.keepMesh(area.name);
      elements.set(panel.id, { name: area.name, kind: 'area' });
    }
    for (const [id, name] of await this.defineFrameMembers(model.frames ?? [], points, materials, propertyNames)) elements.set(id, { name, kind: 'frame' });
    return elements;
  }

  /** Frame members as general sections of their own: the columns at the edges of shells, the bars of stairs and their links. */
  private async defineFrameMembers(frames: readonly SpatialFrameMember[], points: ReadonlyMap<string, string>, materials: ReadonlyMap<string, string>, propertyNames: EtabsPropertyNames): Promise<Map<string, string>> {
    const names = new Map<string, string>(), defined = new Set<string>();
    const notes = { stair: 'Tramo de escalera', 'rigid-link': 'Apoyo de escalera' } as const;
    for (const frame of frames) {
      const section = propertyNames.columns.get(columnSectionKey(frame))!;
      if (!defined.has(section)) {
        await defineGeneralFrame(this.client, section, materials.get(roleMaterialKey('lintel', frame.material))!, Math.sqrt(12 * frame.section.i33 / frame.section.area), Math.sqrt(12 * frame.section.i22 / frame.section.area), frame.section, this.lintelColor,
          notes[frame.role as keyof typeof notes] ?? 'Columna de confinamiento');
        defined.add(section);
      }
      const created = await this.client.frameObj.addByPoint(points.get(frame.startNodeId)!, points.get(frame.endNodeId)!, section, safeName(frame.id));
      await this.client.frameObj.setLocalAxes(created.name, (frame.angle ?? 0) * 180 / Math.PI);
      await this.client.frameObj.setEndLengthOffset(created.name, false, 0, 0, 0);
      names.set(frame.id, created.name);
    }
    return names;
  }

  /**
   * Whether the program keeps a frame the other way round from how it was drawn from `drawnStart`: ETABS stores every
   * frame along +X, +Y or upward, whatever way it was drawn, so one drawn toward -X or -Y has its ends swapped. What is
   * assigned to its ends, and the stations its results are read at, follow from it. A program that keeps frames as drawn
   * changes nothing.
   */
  private async orient(id: string, frame: string, drawnStart: string): Promise<void> {
    const native = (await this.client.frameObj.getPoints(frame) as { point1?: string } | undefined)?.point1;
    if (native !== undefined && native !== drawnStart) this.reversedFrames.add(id);
  }
  /** What is assigned to the start and to the end of a frame of the model, at the ends the program keeps. */
  private atEnds<T>(id: string, start: T, end: T): [T, T] { return this.reversedFrames.has(id) ? [end, start] : [start, end]; }

  private async assignDiaphragms(model: SpatialStructuralModel, points: ReadonlyMap<string, string>): Promise<Map<string, string>> {
    if (this.platform) return this.platform.assignDiaphragms(model, points);
    const names = new Map<string, string>();
    for (const floor of model.floorConstraints) {
      const name = CsiModelNames.diaphragm(floor.levelId);
      await this.client.diaphragm.setDiaphragm(name, false);
      for (const nodeId of [floor.masterNodeId, ...floor.constrainedNodeIds]) {
        await this.client.pointObj.setDiaphragm(points.get(nodeId)!, eDiaphragmOption.DefinedDiaphragm, name);
      }
      names.set(floor.levelId, name);
    }
    return names;
  }

  private get wallColor(): number { return this.colorAdapter.resolve(this.options.wallColor ?? 'orange'); }
  private get lintelColor(): number { return this.colorAdapter.resolve(this.options.lintelColor ?? [0, 200, 220]); }
  private get rigidArmColor(): number { return this.colorAdapter.resolve(this.options.rigidArmColor ?? [150, 220, 50]); }
}

async function defineWallSection(client: EtabsClient, name: string, materialName: string, section: WideColumnSection, direction: 'x' | 'y', properties: ReturnType<typeof wallFrameSectionProperties>, color: number, wallTag: string): Promise<void> {
  // ETABS T3 is displayed along local 2; T2 is displayed along local 3.
  const t3 = direction === 'x' ? section.displayLength : section.displayThickness;
  const t2 = direction === 'x' ? section.displayThickness : section.displayLength;
  const p = properties;
  await client.propFrame.setGeneral(name, materialName, t3, t2, p.area, p.as2, p.as3,
    p.torsion, p.i22, p.i33, p.s22, p.s33, p.z22, p.z33, p.r22, p.r33, color, `Muro de albanileria ${wallTag}`);
}

async function defineGeneralFrame(client: EtabsClient, name: string, material: string, depth: number, width: number, p: SpatialFrameSection, color: number, notes = 'Alfeizar: propiedades equivalentes') {
  await client.propFrame.setGeneral(name, material, depth, width, p.area, p.as2, p.as3, p.torsion, p.i22, p.i33,
    0, 0, 0, 0, Math.sqrt(p.i22 / p.area), Math.sqrt(p.i33 / p.area), color, notes);
}

function appliedResultantFor(model: SpatialStructuralModel, caseId: string): { fx: number; fy: number; mz: number } {
  const nodes = new Map(model.nodes.map((node) => [node.id, node]));
  return model.loads.filter((load) => load.caseId === caseId).reduce((sum, load) => {
    const node = nodes.get(load.nodeId)!; sum.fx += load.fx; sum.fy += load.fy; sum.mz += load.mz + node.x * load.fy - node.y * load.fx; return sum;
  }, { fx: 0, fy: 0, mz: 0 });
}
function safeName(value: string): string { return value.replace(/[^A-Za-z0-9_-]+/g, '_').slice(0, 64); }

async function etabsStage<T>(name: string, operation: () => Promise<T>): Promise<T> {
  try { return await operation(); }
  catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`ETABS stage '${name}' failed: ${message}`, { cause: error });
  }
}


/**
 * The in-plane forces of a wall at its base from CSI's internal forces, signed as WallStoryAction asks. CSI gives the
 * forces on the positive face of the section, local 1 up, 2 along +X, 3 along +Y: a load along +X gives +V2 and +M3,
 * along +Y +V3 and +M2. CSI signs M2 so that it grows with V3 as M3 does with V2, not by the right-hand rule, which
 * would turn it about -X. Compression is -P.
 */
export function csiWallForces(direction: 'x' | 'y', f: { p: number; v2: number; v3: number; m2: number; m3: number }) {
  const shear = direction === 'x' ? f.v2 : f.v3, moment = direction === 'x' ? f.m3 : f.m2;
  return { axial: Math.abs(f.p), signedAxial: -f.p, shear: Math.abs(shear), signedShear: shear, moment: Math.abs(moment), signedMoment: moment };
}

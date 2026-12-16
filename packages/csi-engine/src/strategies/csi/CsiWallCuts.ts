import { eItemTypeElm, type EtabsClient } from 'csi-ts';
import type { SpatialStructuralModel, SpatialWallCut, WallStoryAction } from '@app-alba/structural-core/domain/types';
import { wallActionAt, wallCutActions, type ElementNodalForces, type NodalForce } from '@app-alba/structural-core/results/WallCutActions';

/** What a wall of shells acts with at each cut in a case: signed in a static one; magnitudes in a spectral one. */
export interface CsiWallCutReader { read(caseId: string, spectral: boolean): Promise<WallStoryAction[]> }

type Rows = { loadCase: string[]; stepType: string[] };
/** The rows of a case, the maximum ones of a spectral case where the program gives them apart. */
const rowsOf = (result: Rows, caseId: string, also: (index: number) => boolean = () => true) => {
  const own = result.loadCase.flatMap((name, index) => name === caseId && also(index) ? [index] : []);
  const maximum = own.filter((index) => /max/i.test(result.stepType[index] ?? ''));
  return maximum.length ? maximum : own;
};
/** A spectral case's actions are magnitudes: what the program combined, without sign. */
const magnitudes = ({ signedAxial: _a, signedShear: _s, signedMoment: _m, ...action }: WallStoryAction): WallStoryAction => action;
const safe = (value: string) => value.replace(/[^A-Za-z0-9_-]+/g, '_').slice(0, 64);

const TABLE = 'Section Cut Definitions';
const FIELDS = ['Name', 'DefinedBy', 'Group', 'ResultType', 'ResultLoc', 'LocX', 'LocY', 'LocZ', 'RotAboutZ', 'RotAboutY', 'RotAboutX'] as const;

/**
 * ETABS: each cut a section cut of the program, defined by a group of its elements and of the nodes on it, its forces
 * reduced to the cut's centroid in global axes. The program sums them mode by mode before it combines them, so a
 * spectral case's are right as well.
 */
export class CsiSectionCutReader implements CsiWallCutReader {
  private constructor(private readonly client: EtabsClient, private readonly cuts: readonly { name: string; cut: SpatialWallCut }[]) { }

  /** The groups and the section cuts of the model's walls, before it is run. */
  public static async define(client: EtabsClient, model: SpatialStructuralModel, elements: ReadonlyMap<string, { name: string; kind: 'area' | 'frame' }>, points: ReadonlyMap<string, string>): Promise<CsiSectionCutReader> {
    const cuts = (model.shells?.cuts ?? []).map((cut) => ({ name: safe(`CORTE_${cut.wallId}_${cut.levelId}`), cut }));
    if (new Set(cuts.map((item) => item.name)).size !== cuts.length) throw new Error('ETABS: dos cortes de muro tienen el mismo nombre.');
    for (const { name, cut } of cuts) {
      await client.group.setGroup(name, 0, true, true);
      for (const id of cut.elementIds) {
        const element = elements.get(id);
        if (!element) throw new Error(`ETABS: el corte ${name} toma el elemento ${id}, que no está en el modelo.`);
        if (element.kind === 'area') await client.areaObj.setGroupAssign(element.name, name);
        else await client.frameObj.setGroupAssign(element.name, name);
      }
      for (const id of cut.nodeIds) await client.pointObj.setGroupAssign(points.get(id)!, name);
    }
    const { tableVersion } = await client.databaseTables.getAllFieldsInTable(TABLE);
    const number = (value: number) => String(value);
    await client.databaseTables.setTableForEditingArray(TABLE, tableVersion, [...FIELDS], cuts.length, cuts.flatMap(({ name, cut }) =>
      [name, 'Group', name, 'Analysis', 'User Specified', number(cut.centroid.x), number(cut.centroid.y), number(cut.centroid.z), '0', '0', '0']));
    const applied = await client.databaseTables.applyEditedTables(true);
    if (applied.numFatalErrors > 0 || applied.numErrorMsgs > 0) throw new Error(`ETABS rechazó los cortes de los muros: ${applied.importLog || `${applied.numFatalErrors} fatales, ${applied.numErrorMsgs} errores`}`);
    return new CsiSectionCutReader(client, cuts);
  }

  public async read(caseId: string, spectral: boolean): Promise<WallStoryAction[]> {
    const result = await this.client.analysisResults.sectionCutAnalysis();
    return this.cuts.map(({ name, cut }) => {
      const row = rowsOf(result, caseId, (index) => result.sCut[index] === name)[0];
      if (row === undefined) throw new Error(`ETABS no dio el corte ${name} del caso ${caseId}.`);
      const action = wallActionAt(cut, [result.f1[row]!, result.f2[row]!, result.f3[row]!], [result.m1[row]!, result.m2[row]!, result.m3[row]!]);
      return spectral ? magnitudes(action) : action;
    });
  }
}

/**
 * SAP2000: each cut summed here from the forces at their joints of its areas and frames, as the program gives them on
 * each element (K·u, global axes, the points' axes being global). Only of a static case: a spectral one's are already
 * combined, without sign, and are no forces to sum.
 */
export class CsiJointForceCutReader implements CsiWallCutReader {
  public constructor(private readonly client: EtabsClient, private readonly model: SpatialStructuralModel,
    private readonly elements: ReadonlyMap<string, { name: string; kind: 'area' | 'frame' }>, private readonly points: ReadonlyMap<string, string>) { }

  public async read(caseId: string, spectral: boolean): Promise<WallStoryAction[]> {
    if (spectral) throw new Error('SAP2000 no da las acciones de los muros de shells en los casos espectrales.');
    const nodeOf = new Map([...this.points].map(([id, name]) => [name, id]));
    const forces: ElementNodalForces[] = [];
    for (const id of new Set((this.model.shells?.cuts ?? []).flatMap((cut) => cut.elementIds))) {
      const element = this.elements.get(id);
      if (!element) throw new Error(`SAP2000: un corte toma el elemento ${id}, que no está en el modelo.`);
      const result = element.kind === 'area'
        ? await this.client.analysisResults.areaJointForceShell(element.name, eItemTypeElm.ObjectElm)
        : await this.client.analysisResults.frameJointForce(element.name, eItemTypeElm.ObjectElm);
      forces.push({ elementId: id, nodes: rowsOf(result, caseId).map((row) => {
        const nodeId = nodeOf.get(result.pointElm[row]!);
        if (!nodeId) throw new Error(`SAP2000 dividió ${element.name} con un nudo propio, ${result.pointElm[row]}: los cortes no pueden sumarlo.`);
        return { nodeId, force: [result.f1[row]!, result.f2[row]!, result.f3[row]!, result.m1[row]!, result.m2[row]!, result.m3[row]!] as NodalForce };
      }) });
    }
    return wallCutActions(this.model, forces);
  }
}

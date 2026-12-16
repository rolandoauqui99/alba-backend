import {
  eCNameType, eLoadPatternType, getEtabsCapabilities, requireEtabsCapabilities, supportsEtabsMethod, type EtabsClient,
} from 'csi-ts';
import type { SpatialStructuralModel } from '@app-alba/structural-core/domain/types';
import type { EtabsSeismicApplication } from '@app-alba/structural-core/seismic/SeismicTorsionService';

const TABLE_KEY = 'Load Pattern Definitions - Auto Seismic - User Loads';
const TABLE_VERSION = 1;
const FIELDS = [
  'Name', 'NumberSets', 'SetNumber', 'LoadAtCM', 'EccRatio', 'Story',
  'Diaphragm', 'Fx', 'Fy', 'Mz', 'X', 'Y',
] as const;

export type EtabsSeismicLoadPlan = { kind: 'table'; tableVersion: number } | { kind: 'joint' };

/** Read-only schema discovery; all fallbacks are selected before creating a model. */
export async function prepareEtabsSeismicLoads(client: EtabsClient): Promise<EtabsSeismicLoadPlan> {
  requireEtabsCapabilities(client, [{ api: 'cLoadPatterns', method: 'Add' }]);
  const tableFunctions = ['SetTableForEditingArray', 'ApplyEditedTables', 'GetAllFieldsInTable'];
  if (!getEtabsCapabilities(client)) return { kind: 'table', tableVersion: TABLE_VERSION };
  if (tableFunctions.every((method) => supportsEtabsMethod(client, 'cDatabaseTables', method))
    && supportsEtabsMethod(client, 'cLoadPatterns', 'GetAutoSeismicCode')) {
    try {
      const schema = await client.databaseTables.getAllFieldsInTable(TABLE_KEY);
      if (schema.fieldKey.filter((_, index) => schema.isImportable[index]).every((field) => (FIELDS as readonly string[]).includes(field))
        && FIELDS.every((field) => {
        const index = schema.fieldKey.indexOf(field);
        return index >= 0 && schema.isImportable[index];
      })) return { kind: 'table', tableVersion: schema.tableVersion };
    } catch (error) {
      // Only a missing/unsupported table permits the equivalent nodal-load path.
      if (!(error instanceof Error) || !('detail' in error)
        || !['EtabsApiError', 'NotImplementedException', 'MissingMethodException']
          .includes((error as { detail: { type?: string } }).detail.type ?? '')) throw error;
    }
  }
  requireEtabsCapabilities(client, [
    { api: 'cPointObj', method: 'SetLoadForce' },
    { api: 'cCaseStaticLinear', method: 'SetCase' }, { api: 'cCaseStaticLinear', method: 'SetLoads' },
  ]);
  return { kind: 'joint' };
}

/** Writes ETABS Auto Lateral Load = User Loads through its editable database table. */
export class EtabsUserSeismicLoadWriter {
  public constructor(private readonly client: EtabsClient, private readonly plan: EtabsSeismicLoadPlan = { kind: 'table', tableVersion: TABLE_VERSION },
    private readonly application?: EtabsSeismicApplication) {}

  public async define(model: SpatialStructuralModel, diaphragmNames: ReadonlyMap<string, string>, pointNames?: ReadonlyMap<string, string>): Promise<void> {
    const definitions = this.application?.cases;
    const elementaryIds = definitions ? definitions.map(item => item.id) : model.loadCaseIds;
    if (this.plan.kind === 'joint') {
      if (!pointNames || model.loads.some((load) => !pointNames.has(load.nodeId)))
        throw new Error('ETABS nodal seismic loads require all application-point names.');
      for (const caseId of elementaryIds) {
        await this.client.loadPatterns.add(caseId, eLoadPatternType.Quake, 0, false);
        await this.client.loadCases.staticLinear.setCase(caseId);
        await this.client.loadCases.staticLinear.setLoads(caseId, 1, ['Load'], [caseId], [1]);
        for (const load of model.loads.filter((item) => item.caseId === caseId))
          await this.client.pointObj.setLoadForce(pointNames.get(load.nodeId)!, caseId, [load.fx, load.fy, 0, 0, 0, load.mz], false, 'Global');
      }
      await defineSeismicCombinations(this.client, this.application);
      return;
    }
    const nodes = new Map(model.nodes.map((node) => [node.id, node]));
    for (const caseId of elementaryIds) {
      await this.client.loadPatterns.add(caseId, eLoadPatternType.Quake, 0, true);
    }
    const rows = elementaryIds.flatMap((caseId) => {
      const loads = model.loads.filter((load) => load.caseId === caseId);
      return loads.map((load, index) => {
        const diaphragm = diaphragmNames.get(load.levelId);
        if (!diaphragm) throw new Error(`No ETABS diaphragm exists for level ${load.levelId}.`);
        const applicationPoint = nodes.get(load.nodeId);
        if (!applicationPoint) throw new Error(`No ETABS load application point exists for node ${load.nodeId}.`);
        return [
          caseId,
          index === 0 ? '1' : '',
          '1',
          'No',
          '0',
          load.levelId,
          diaphragm,
          numberText(load.fx),
          numberText(load.fy),
          numberText(load.mz),
          numberText(applicationPoint.x),
          numberText(applicationPoint.y),
        ];
      });
    });
    await this.client.databaseTables.setTableForEditingArray(
      TABLE_KEY,
      this.plan.tableVersion,
      [...FIELDS],
      rows.length,
      rows.flat(),
    );
    const applied = await this.client.databaseTables.applyEditedTables(true);
    if (applied.numFatalErrors > 0 || applied.numErrorMsgs > 0) {
      throw new Error(`ETABS rejected User Loads: ${applied.importLog || `${applied.numFatalErrors} fatal, ${applied.numErrorMsgs} errors`}`);
    }
    for (const caseId of elementaryIds) {
      const code = await this.client.loadPatterns.getAutoSeismicCode(caseId);
      if (normalize(code.codeName) !== 'userloads') {
        throw new Error(`ETABS load pattern ${caseId} was created as '${code.codeName}', expected 'User Loads'.`);
      }
    }
    await defineSeismicCombinations(this.client, this.application);
  }
}

/** The combo type of CSI for each: Linear Additive, Envelope, Absolute Additive, SRSS. */
const COMBO_TYPES = { linear: 0, envelope: 1, absolute: 2, srss: 3 } as const;
/** The combos the seismic combinations are written with: what each CSI product needs to have. */
export const SEISMIC_COMBO_METHODS = [{ api: 'cCombo', method: 'Add' }, { api: 'cCombo', method: 'SetCaseList' }];

/**
 * The combinations the engineer defined, as combos of ETABS or SAP2000 to look at there. The program reads the cases and
 * makes them itself: nothing it reports comes from these.
 */
export async function defineSeismicCombinations(client: EtabsClient, application?: EtabsSeismicApplication): Promise<void> {
  const combos = new Set<string>();
  for (const combination of application?.combinations ?? []) {
    await client.combo.add(combination.id, COMBO_TYPES[combination.type]);
    // A term is a load case, or a combo written before.
    for (const term of combination.terms) await client.combo.setCaseList(combination.id, combos.has(term.caseId) ? eCNameType.LoadCombo : eCNameType.LoadCase, term.caseId, term.factor);
    combos.add(combination.id);
  }
}

function numberText(value: number): string {
  if (!Number.isFinite(value)) throw new RangeError('ETABS User Loads require finite values.');
  return String(value);
}

function normalize(value: string): string { return value.toLowerCase().replace(/[^a-z]/g, ''); }

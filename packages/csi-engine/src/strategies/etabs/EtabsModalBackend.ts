import type { EtabsClient } from 'csi-ts';
import { CQC, SHARED_MODAL_METHODS, type CsiModalBackend, type CsiSpectrumFunction } from '../csi/CsiModalBackend.js';

const FUNCTIONS_TABLE = 'Functions - Response Spectrum - User Defined';
const FUNCTION_FIELDS = ['Name', 'Period', 'Value', 'DampRatio'] as const;

/**
 * ETABS: its API sets the mass source but neither defines a user spectrum function nor the modal combination or damping
 * of a spectral case; the function goes through its editable table, and the case keeps ETABS's CQC and 5%, checked.
 */
export class EtabsModalBackend implements CsiModalBackend {
  public readonly requirements = [...SHARED_MODAL_METHODS, { api: 'cPropMaterial', method: 'SetMassSource_1' },
    { api: 'cDatabaseTables', method: 'GetAllFieldsInTable' }, { api: 'cDatabaseTables', method: 'SetTableForEditingArray' }, { api: 'cDatabaseTables', method: 'ApplyEditedTables' }];

  public constructor(private readonly client: EtabsClient) {}

  public async defineMassSource(): Promise<void> {
    await this.client.propMaterial.setMassSource_1(false, true, false, 0, [], []);
  }

  public async defineSpectrumFunctions(functions: readonly CsiSpectrumFunction[]): Promise<void> {
    const schema = await this.client.databaseTables.getAllFieldsInTable(FUNCTIONS_TABLE);
    const missing = FUNCTION_FIELDS.filter((field) => { const index = schema.fieldKey.indexOf(field); return index < 0 || !schema.isImportable[index]; });
    if (missing.length) throw new Error(`ETABS: la tabla ${FUNCTIONS_TABLE} no admite ${missing.join(', ')}.`);
    const rows = functions.flatMap((item) => item.periods.map((period, index) => [item.name, String(period), String(item.values[index]), index === 0 ? String(item.damping) : '']));
    await this.client.databaseTables.setTableForEditingArray(FUNCTIONS_TABLE, schema.tableVersion, [...FUNCTION_FIELDS], rows.length, rows.flat());
    const applied = await this.client.databaseTables.applyEditedTables(true);
    if (applied.numFatalErrors > 0 || applied.numErrorMsgs > 0) throw new Error(`ETABS rechazó el espectro: ${applied.importLog || `${applied.numFatalErrors} errores`}`);
  }

  public async combineModes(caseId: string, damping: number): Promise<void> {
    const combination = await this.client.loadCases.responseSpectrum.getModalComb(caseId);
    const own = await this.client.loadCases.responseSpectrum.getDampConstant(caseId);
    if (combination.myType !== CQC) throw new Error(`ETABS: el caso ${caseId} no combina sus modos con CQC.`);
    if (Math.abs(own.damp - damping) > 1e-9) throw new Error(`ETABS fija el amortiguamiento de los casos espectrales en ${own.damp}; usa ese valor en los casos de análisis.`);
  }
}

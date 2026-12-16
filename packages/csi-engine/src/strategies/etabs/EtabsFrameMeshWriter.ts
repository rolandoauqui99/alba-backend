import { supportsEtabsMethod, type EtabsClient } from 'csi-ts';

/** ETABS's table of how each frame object is meshed for analysis. */
export const FRAME_AUTO_MESH_TABLE = 'Frame Assignments - Frame Auto Mesh Options';
/** What makes ETABS split a frame where another crosses it, and where a joint lies on its span. */
const UNMESHED_FIELDS = ['AtIntersect', 'AtIntJoints'] as const;
const TABLE_FUNCTIONS = ['GetTableForEditingArray', 'SetTableForEditingArray', 'ApplyEditedTables'] as const;

/**
 * Keeps ETABS from joining frames the model does not join. By default ETABS meshes every frame object where another
 * frame crosses it and where a joint lies on its span, connecting them at a node of its own: two frames that only cross
 * in plan, such as the rigid arms of walls across each other, would be joined in ETABS and not in the other engines.
 * The model already gives every frame the nodes it shares, so neither is needed: both are turned off for every frame,
 * and ETABS analyses the nodes the model has, as OpenSees does. An ETABS whose API cannot edit its tables is left as it
 * meshes: the model is still built, and none of its frames cross where the model would not join them unless walls do.
 */
export class EtabsFrameMeshWriter {
  constructor(private readonly client: EtabsClient) {}

  /** Whether this ETABS lets its frames' mesh options be edited through its tables. */
  get supported(): boolean { return TABLE_FUNCTIONS.every((method) => supportsEtabsMethod(this.client, 'cDatabaseTables', method)); }

  async write(): Promise<number> {
    if (!this.supported) return 0;
    const table = await this.client.databaseTables.getTableForEditingArray(FRAME_AUTO_MESH_TABLE, '');
    // A model with no frame has no row to change; ETABS reports any failure to read it as an error of its own.
    const fields = table?.fieldsKeysIncluded ?? [], rows = table?.numberRecords ?? 0, data = [...(table?.tableData ?? [])];
    if (!rows) return 0;
    const columns = UNMESHED_FIELDS.map((field) => fields.indexOf(field));
    if (columns.some((column) => column < 0)) throw new Error(`ETABS: la tabla «${FRAME_AUTO_MESH_TABLE}» no tiene ${UNMESHED_FIELDS.join(' ni ')}.`);
    for (let row = 0; row < rows; row++) for (const column of columns) data[row * fields.length + column] = 'No';
    await this.client.databaseTables.setTableForEditingArray(FRAME_AUTO_MESH_TABLE, table.tableVersion, fields, rows, data);
    const log = await this.client.databaseTables.applyEditedTables(true);
    if (log.numFatalErrors > 0 || log.numErrorMsgs > 0) throw new Error(`ETABS no aceptó desactivar la división de barras: ${log.importLog.slice(0, 500)}`);
    return rows;
  }
}

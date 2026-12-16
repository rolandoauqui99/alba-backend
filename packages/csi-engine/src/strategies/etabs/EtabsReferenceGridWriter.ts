import type { EtabsClient } from 'csi-ts';
import type { SpatialStructuralModel } from '@app-alba/structural-core/domain/types';

const tableKey = 'Grid Definitions - Grid Lines';
const requiredFields = ['Name', 'LineType', 'ID', 'Ordinate', 'BubbleLoc', 'Visible'];

export interface EtabsReferenceGridOptions {
  /** Default: intersections at every wall frame. wall-axes retains longitudinal lines only. */
  automatic?: 'wall-nodes' | 'wall-axes';
  name?: string;
  /** Global coordinates in metres. Omit to derive lines along the wall axes. */
  x?: readonly number[];
  y?: readonly number[];
  xLabels?: readonly string[];
  yLabels?: readonly string[];
  tolerance?: number;
}

export interface PreparedEtabsGrid {
  name: string;
  x: number[];
  y: number[];
  xLabels: string[];
  yLabels: string[];
  tolerance: number;
}

function alphabeticLabel(index: number): string {
  let label = '';
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) label = String.fromCharCode(65 + (n - 1) % 26) + label;
  return label;
}

function axis(values: readonly number[], labels: readonly string[] | undefined, tolerance: number, lettered: boolean) {
  if (!values.length || values.some(value => !Number.isFinite(value))) throw new Error('Grid axes require finite coordinates.');
  if (labels && (labels.length !== values.length || labels.some(label => !label.trim()) || new Set(labels).size !== labels.length)) {
    throw new Error('Grid labels must be unique and match the coordinates.');
  }
  // Lines closer than the tolerance are one: the first of them, with its label, as given or sorted.
  const sorted = values.map((value, i) => ({ value, label: labels?.[i], order: i })).sort((a, b) => a.value - b.value || a.order - b.order);
  const unique: typeof sorted = [];
  for (const point of sorted) {
    const last = unique[unique.length - 1];
    if (!last || point.value - last.value > tolerance) unique.push(point);
    else if (point.order < last.order) unique[unique.length - 1] = point;
  }
  return { values: unique.map(point => point.value), labels: unique.map((point, i) => point.label ?? (lettered ? alphabeticLabel(i) : String(i + 1))) };
}

/** Shared coordinates for ETABS and SAP2000, obtained from the same placed model. */
export function prepareReferenceGrid(model: SpatialStructuralModel, options: EtabsReferenceGridOptions): PreparedEtabsGrid {
  const tolerance = options.tolerance ?? 1e-6;
  if (!(tolerance > 0) || !Number.isFinite(tolerance)) throw new Error('Grid tolerance must be finite and positive.');
  const name = options.name ?? 'G1';
  if (!name.trim()) throw new Error('Grid name cannot be empty.');
  const nodes = new Map(model.nodes.map(node => [node.id, node]));
  const allNodes = (options.automatic ?? 'wall-nodes') === 'wall-nodes';
  const x = axis(options.x ?? model.wallPiers.filter(pier => allNodes || pier.direction === 'y').map(pier => nodes.get(pier.endNodeId)!.x), options.xLabels, tolerance, true);
  const y = axis(options.y ?? model.wallPiers.filter(pier => allNodes || pier.direction === 'x').map(pier => nodes.get(pier.endNodeId)!.y), options.yLabels, tolerance, false);
  return { name, x: x.values, y: y.values, xLabels: x.labels, yLabels: y.labels, tolerance };
}

/** Adds reference grids without representing them as frame or point objects. */
export class EtabsReferenceGridWriter {
  constructor(private readonly client: EtabsClient) { }

  /** Read-only compatibility/schema checks, before NewBlank discards the current model. */
  async prepare(model: SpatialStructuralModel, options: EtabsReferenceGridOptions): Promise<PreparedEtabsGrid> {
    const grid = prepareReferenceGrid(model, options);
    const schema = await this.client.databaseTables.getAllFieldsInTable(tableKey);
    for (const field of requiredFields) {
      const index = schema.fieldKey.indexOf(field);
      if (index < 0 || !schema.isImportable[index]) throw new Error(`ETABS cannot import grid field ${field} in ${tableKey}.`);
    }
    return grid;
  }

  async write(grid: PreparedEtabsGrid): Promise<void> {
    await this.client.gridSys.setGridSys(grid.name, 0, 0, 0);
    const table = await this.client.databaseTables.getTableForEditingArray(tableKey, '');
    const fields = table.fieldsKeysIncluded;
    if (requiredFields.some(field => !fields.includes(field))) throw new Error('ETABS returned an incompatible grid editing table.');
    const records: string[][] = [];
    const nameIndex = fields.indexOf('Name');
    for (let i = 0; i < table.numberRecords; i++) {
      const row = table.tableData.slice(i * fields.length, (i + 1) * fields.length);
      if (row[nameIndex] !== grid.name) records.push(row);
    }
    const append = (direction: 'X' | 'Y', coordinates: number[], labels: string[]) => coordinates.forEach((value, i) => {
      const values: Record<string, string> = {
        Name: grid.name, LineType: `${direction} (Cartesian)`, ID: labels[i]!,
        Ordinate: String(value), BubbleLoc: 'Both', Visible: 'Yes',
      };
      records.push(fields.map(field => values[field] ?? ''));
    });
    append('X', grid.x, grid.xLabels);
    append('Y', grid.y, grid.yLabels);
    await this.client.databaseTables.setTableForEditingArray(tableKey, table.tableVersion, fields, records.length, records.flat());
    const applied = await this.client.databaseTables.applyEditedTables(true);
    if (applied.numFatalErrors || applied.numErrorMsgs) throw new Error(`ETABS grid import failed: ${applied.importLog}`);
    const actual = await this.client.gridSys.getGridSysCartesian(grid.name);
    const matches = (received: number[], expected: number[]) => received.length === expected.length
      && received.every((value, i) => Math.abs(value - expected[i]!) <= grid.tolerance);
    if (!matches(actual.ordinateX, grid.x) || !matches(actual.ordinateY, grid.y)
      || actual.gridLineIDX.join('\0') !== grid.xLabels.join('\0') || actual.gridLineIDY.join('\0') !== grid.yLabels.join('\0')) {
      throw new Error('ETABS grid verification failed after importing the coordinates.');
    }
  }
}

import type {JobRecords} from '../../project/ProjectDocument.js';
import type {Selection} from '../../project/workspaceStore.js';
import type {Formatter} from '../format.js';
import type {PreparedTable} from '../data-table/ui/prepareTable.js';
import type {DataTableProps} from '../data-table/ui/dataTableProps.js';
export interface TableContext {
  jobs: JobRecords; format: Formatter;
  /** The project: what the tables of the model read, live. */
  settings?: import('../../project/ProjectDocument.js').ProjectSettings;
  /**
   * What the rows of a table stand for in the model, acted on from the menu of a right click or a double click. The
   * table keeps its own rows marked, apart from what is selected in the model.
   */
  pick<T>(selectionOf: (row: T) => Selection): Pick<DataTableProps<T>, 'rowMenu' | 'onActivate'>;
  openFile?(path: string): void;
  /** Shows the confined wall of a level as designed. */
  showConfinement?(wall: { wallId: string; levelId: string }): void;
  /** Shows one element of step 8 on its own. */
  showConfinementElement?(element: import('../../project/confinementLayout.js').ConfinementElementRef): void;
  /** Changes the project as a result asks, in the section the change belongs to. */
  applySettings?(section: import('../../project/ProjectDocument.js').InputSection, change: (settings: import('../../project/ProjectDocument.js').ProjectSettings) => import('../../project/ProjectDocument.js').ProjectSettings): void;
  engine?: string; caseId?: string; levelId?: string;
}
export interface ResultTable {
  id: string; label: string;
  available(jobs: JobRecords): boolean;
  prepare(context: TableContext): PreparedTable;
}
export const wallKey = (id: string, level?: string) => `${id}|${level ?? ''}`;

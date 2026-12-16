import type { SpatialStructuralModel } from '@app-alba/structural-core/domain/types';
import type { StructuralUnitSelection } from '@app-alba/structural-core/units/StructuralModelUnits';
import type { PreparedEtabsGrid } from '../etabs/EtabsReferenceGridWriter.js';
import type { EtabsSeismicApplication } from '@app-alba/structural-core/seismic/SeismicTorsionService';
import type { CsiModalBackend } from './CsiModalBackend.js';

/** Operations whose semantics differ between CSI products; no concrete backend class. */
export interface CsiPlatformAdapter {
  readonly gridFilePath?: string | undefined;
  /** The modal and response spectrum cases, as the product defines them. */
  readonly modal: CsiModalBackend;
  initializeModel(): Promise<void>;
  setDisplayUnits(selection: StructuralUnitSelection): Promise<void>;
  ensureRebar(): Promise<void>;
  writeGrid(grid: PreparedEtabsGrid, model: SpatialStructuralModel): Promise<void>;
  assignDiaphragms(model: SpatialStructuralModel, points: ReadonlyMap<string,string>): Promise<Map<string,string>>;
  preflightSeismicLoads(): void;
  defineSeismicLoads(model: SpatialStructuralModel, diaphragms: ReadonlyMap<string,string>, application?: EtabsSeismicApplication): Promise<void>;
  /** A thin shell of a material and thickness, with its drilling rotation for the lintels' moments. */
  defineShell(name: string, material: string, thickness: number): Promise<void>;
  /** An area as it was given: meshed no further, so that its corners are the model's nodes. */
  keepMesh(name: string): Promise<void>;
}

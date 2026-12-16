import type {FloorMassGeometryLoadResult} from '@app-alba/analysis-core/analysis/mass/FloorMassGeometrySource';
import type {TributaryAnalysisResult} from '@app-alba/analysis-core/analysis/tributary/types';
import type {BuildingWeightResult} from '@app-alba/analysis-core/analysis/mass/buildingTypes';
import type {AxialLoadService} from './AxialLoadService.js';
/** Immutable products of metering, shared with analysis without repeating geometry partition or weights. */
export interface BuildingLoadPreparation {
  loaded:FloorMassGeometryLoadResult;
  verificationLengths?:ReadonlyMap<string,number>;
  tributary:TributaryAnalysisResult;
  /** Historical field name: seismic weights and contribution geometry, without CM or mass inertia. */
  mass:BuildingWeightResult;
  axial:Awaited<ReturnType<typeof AxialLoadService.calculate>>;
}

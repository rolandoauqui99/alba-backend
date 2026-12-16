import { CURRENT_E030_EDITION } from '@app-alba/peru-rne';
import type { BuildingLevelInput, ProjectBuilding } from '../../../shared/contracts.js';

export function createLevel(index: number): BuildingLevelInput {
  return {
    id: `N${index + 1}`,
    wallHeight: 2.6,
  };
}

/** Building data without materials; those are defined once in the material catalog. */
export const defaultBuilding: ProjectBuilding = {
  levels: [createLevel(0)],
  typicalFloor: {
    // No layer until one is chosen on import or an object is drawn in its role (planDefinitions.withLayerFor).
    sources: {
      wallsX: { type: 'layer', values: [] },
      wallsY: { type: 'layer', values: [] },
    },
    liveLoadPerArea: 2,
    // Coatings are configured as wallCoatings; the legacy plaster pair stays off.
    plasterThickness: 0,
    slab: { type: 'bidirectional' },
    closureTolerance: 0.25,
  },
  slabThickness: 0.2,
  seismicLiveLoadFactor: 0.25,
  seismicParameters: {
    edition: CURRENT_E030_EDITION,
    zone: 4,
    soilProfile: 'S1',
    category: 'C',
  },
  includePlaster: false,
  wallCoatings: [{ name: 'Tarrajeo', materialId: 'MORT', thickness: 0.015, faces: 2, includeSills: true }],
  areaWeights: [],
};

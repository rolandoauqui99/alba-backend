import type { ProjectBuilding } from '../../shared/contracts.js';
import { createLevel } from '../features/building-checks/defaults.js';
import type { ProjectSettings, UnitPreferences } from './ProjectDocument.js';
import { declaredSystem, type StructuralSystemSelection } from './structuralSystem.js';

/** What a project is created with; everything else comes from the defaults and is set later in its own dialog. */
export interface ProjectSetup {
  units: UnitPreferences;
  /** The edition of E.030 and the site: zone, soil and category. */
  seismic: ProjectBuilding['seismicParameters'];
  system: StructuralSystemSelection;
  storeys: number;
  /** Wall heights in model units: of the first storey, and of each one above it. */
  firstHeight: number;
  typicalHeight: number;
}

/** The setup the settings already hold, to start the choice from. */
export function setupOf(settings: ProjectSettings): ProjectSetup {
  const [first = createLevel(0), typical = first] = settings.building.levels;
  return {
    units: settings.units,
    seismic: settings.building.seismicParameters,
    system: declaredSystem(settings),
    storeys: Math.max(1, settings.building.levels.length),
    firstHeight: first.wallHeight,
    typicalHeight: typical.wallHeight,
  };
}

/** The settings with the setup: one level per storey, numbered from the first, each with its wall height. */
export function withSetup(settings: ProjectSettings, setup: ProjectSetup): ProjectSettings {
  const levels = Array.from({ length: Math.max(1, Math.round(setup.storeys)) }, (_, index) => {
    // Elevations follow from the heights; a stored one would hold the default building's.
    const { elevation: _elevation, ...level } = settings.building.levels[index] ?? createLevel(index);
    return { ...level, wallHeight: index === 0 ? setup.firstHeight : setup.typicalHeight };
  });
  return {
    ...settings,
    units: setup.units,
    structuralSystem: setup.system,
    building: { ...settings.building, levels, seismicParameters: setup.seismic },
  };
}

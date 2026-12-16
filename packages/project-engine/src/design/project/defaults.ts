import { DEFAULT_WALL_SECTIONS } from './ProjectDocument.js';
import { DEFAULT_NUMBER_FORMAT } from '@app-alba/engineering-units';
import { NO_PLAN_EDITS } from '@app-alba/analysis-core/geometry/ProjectGeometry';
import { defaultDesignConfiguration } from '@app-alba/masonry-design-integration';
import { createLevel, defaultBuilding } from '../features/building-checks/defaults.js';
import { MASONRY_UI_UNITS } from '../../shared/masonry-contracts.js';
import {withE070MasonryElasticity,type MaterialCatalog} from '@app-alba/structural-core/materials/MaterialCatalog';
import { DEFAULT_MASONRY_UNIT, migrateLegacyMaterials } from './materials.js';
import { DEFAULT_UNITS, type ProjectSettings } from './ProjectDocument.js';

/** Base catalog for new projects; masonry adopts E.070 elasticity below. Legacy project migration stays separate. */
const structuralCatalog = migrateLegacyMaterials({
  building: {
    masonryUnit: DEFAULT_MASONRY_UNIT,
    specificWeights: { masonry: 18, concrete: 24, plaster: 20 },
  },
  wallMaterial: { elasticModulus: 2_500_000, shearModulus: 1_000_000 },
  lintelMaterial: { elasticModulus: 20_000_000, shearModulus: 8_000_000 },
}, defaultDesignConfiguration(MASONRY_UI_UNITS).materials);

/** Plus the plaster mortar that weighs the default coating (γ = 20 kN/m³, as before). */
export const defaultMaterialCatalog: MaterialCatalog = {
  ...structuralCatalog,
  materials: [...structuralCatalog.materials.map(material=>material.kind==='masonry'?withE070MasonryElasticity(material):material), { id: 'MORT', name: 'Mortero', kind: 'generic', elasticModulus: 0, poissonRatio: 0, specificWeight: 20 }],
};

export const defaultProjectSettings: ProjectSettings = {
  slabConfigurationVersion:2,
  // A slab is drawn or picked in its room; none appears by itself.
  autoDetectSlabs: false,
  id: 'ALBA',
  units: DEFAULT_UNITS,
  planEdits: NO_PLAN_EDITS,
  sectionPlacement: 'adjacent',
  numberFormat: DEFAULT_NUMBER_FORMAT,
  wallSections: DEFAULT_WALL_SECTIONS,
  building: {
    ...defaultBuilding,
    levels: Array.from({ length: 4 }, (_, index) => createLevel(index)),
  },
  materials: defaultMaterialCatalog,
  seismic: { level: 'moderate', irregularityHeightFactor: 1, irregularityPlanFactor: 1, accidentalTorsion: true },
  documents: { workbook: true, wallTransformationWord: false, drawSections: false, drawTributary: false },
  engines: ['opensees'],
  documentation: { sections: true, tributary: true, metering: true },
};

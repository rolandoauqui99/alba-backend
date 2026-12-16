import type { Etabs3DStaticStrategyOptions } from '@app-alba/csi-engine/strategies/Etabs3DStaticStrategy';
import type { EtabsNamingOptions } from '@app-alba/csi-engine/strategies/etabs/EtabsPropertyNaming';
import type { EtabsColor } from '@app-alba/csi-engine/appearance/EtabsColor';
import type { ProjectModelingConfiguration } from '@app-alba/structural-core/workflows/ProjectModelingConfiguration';

/** User input grouped by responsibility; adapted to the lower-level strategy in one place. */
export interface EtabsProjectConfiguration {
  /** The file the model is saved to, its folder and name; absent, `<id>.edb` in the output directory. */
  modelPath?: string;
  results?: { detailed?: boolean };
  /** @deprecated Use ProjectAnalysisOptions.modeling; retained for existing TypeScript callers. */
  modeling?: ProjectModelingConfiguration;
  grid?: Etabs3DStaticStrategyOptions['grid'];
  appearance?: {
    displayUnits?: Etabs3DStaticStrategyOptions['displayUnits'];
    colors?: { walls?: EtabsColor; lintels?: EtabsColor; soleras?: EtabsColor };
  };
  reinforcement?: Etabs3DStaticStrategyOptions['reinforcement'];
  names?: EtabsNamingOptions;
  groups?: Etabs3DStaticStrategyOptions['groups'];
}

export function etabsStrategyOptions(config: EtabsProjectConfiguration, modeling: ProjectModelingConfiguration = config.modeling??{}): Etabs3DStaticStrategyOptions {
  const color = config.appearance?.colors;
  return {
    ...(config.results?.detailed !== undefined ? { detailedResults: config.results.detailed } : {}),
    ...(modeling.rigidArmMode !== undefined ? { rigidArmMode: modeling.rigidArmMode } : {}),
    ...(modeling.wallSections !== undefined ? { wallSections: modeling.wallSections } : {}),
    ...(config.grid !== undefined ? { grid: config.grid } : {}),
    ...(config.appearance?.displayUnits !== undefined ? { displayUnits: config.appearance.displayUnits } : {}),
    ...(color?.walls !== undefined ? { wallColor: color.walls } : {}),
    ...(color?.lintels !== undefined ? { lintelColor: color.lintels } : {}),
    ...(color?.soleras !== undefined ? { rigidArmColor: color.soleras } : {}),
    ...(config.reinforcement !== undefined ? { reinforcement: config.reinforcement } : {}),
    ...(config.names !== undefined ? { names: config.names } : {}),
    ...(config.groups !== undefined ? { groups: config.groups } : {}),
  };
}

import type { StructuralUnitSelection } from '../../dist/index.js';

export interface ExecutionOptions {
  id: string;
  reportUnits: StructuralUnitSelection;
  engines: { etabs: boolean; sap2000: boolean; openSees: boolean };
  mode: 'preparation' | 'model' | 'analysis';
  preparation?: { sections: boolean; tributary: boolean; metering: boolean };
  reportFormat: 'xlsx' | 'csv' | 'both';
}

export const execution: ExecutionOptions = {
  id: 'PROYECTO-ALBAÑILERIA',
  reportFormat: 'both', // 'csv': archivos separados; 'both': Excel y CSV.
  // All report CSVs derive forces, moments, areas, volumes and stiffnesses from these units.
  // Geometric/CM/CR coordinates use the common lower-left bound of the original selected plan.
  reportUnits: { force: 'tf', length: 'm' } as const,
  engines: { etabs: true, sap2000: false, openSees: false },
  preparation: { sections: true, tributary: true, metering: true },
  mode: "analysis", // 'preparation': informes sin motores; 'model': modelo sin cargas; 'analysis': flujo completo.
};


import type {Statistic} from '../core/summary.js';

export const STATISTIC_LABELS: Readonly<Record<Statistic, string>> = {
  count: 'Conteo', sum: 'Suma', mean: 'Media', min: 'Mínimo', max: 'Máximo', range: 'Rango', std: 'Desv. estándar', first: 'Primero', last: 'Último',
};

import type { ConsistentDimension } from '@app-alba/engineering-units';
import type { TimeHistoryResult } from '../../shared/contracts.js';
import { RULE_LABELS } from './RuleStatus.js';

/** What converts and names a stored value in the units shown. */
export interface SheetUnits { toDisplay(value: number, dimension: ConsistentDimension): number; unit(dimension: ConsistentDimension): string }
type Sheet = { name: string; headers: string[]; rows: (string | number | null)[][] };

const status = (value: string) => RULE_LABELS[value] ?? value;

/**
 * The results of a linear time-history analysis as a workbook, a sheet per subject, in the units of the project:
 * what the norm checked, how the records were scaled, their spectra, the mean of the maxima (E.030 49.1) and each run.
 */
export function timeHistorySheets(result: TimeHistoryResult, units: SheetUnits, pairs: readonly { id: string; name: string; event?: string; station?: string }[]): Sheet[] {
  const force = (value: number) => units.toDisplay(value, 'force'), moment = (value: number) => units.toDisplay(value, 'moment');
  const acceleration = (value: number) => units.toDisplay(value, 'length'), a = `${units.unit('length')}/s²`, f = units.unit('force'), m = units.unit('moment');
  const checks = [...result.checks, ...result.driftChecks], combined = result.envelope.values === 'maximum' ? 'máximo' : 'promedio';
  const factors = new Map(result.scaling.pairs.map((pair) => [pair.id, pair.factor])), records = new Map(pairs.map((pair) => [pair.id, pair]));
  return [
    { name: 'Verificaciones', headers: ['Verificación', 'Artículo', 'Nivel', 'Dirección', 'Valor', 'Límite', 'Estado'],
      rows: checks.map((check) => [check.title, check.clause, String(check.details.level ?? ''), String(check.details.direction ?? '').toUpperCase(), check.demand?.value ?? null, check.limit?.value ?? null, status(check.status)]) },
    { name: 'Escalamiento', headers: ['Par', 'Nombre', 'Evento', 'Estación', 'Factor'],
      rows: [...result.scaling.pairs.map((pair) => { const record = records.get(pair.id); return [pair.id, record?.name ?? '', record?.event ?? '', record?.station ?? '', pair.factor]; }),
        [], ['T fundamental (s)', '', '', '', result.fundamentalPeriod], ['0,2T (s)', '', '', '', result.scaling.range[0]], ['1,5T (s)', '', '', '', result.scaling.range[1]]] },
    { name: 'Espectros', headers: ['T (s)', `E.030 R = 1 (${a})`, `Promedio SRSS escalado (${a})`, ...result.scaling.pairs.map((pair) => `${pair.id} SRSS escalado (${a})`)],
      rows: result.scaling.periods.map((period, i) => [period, acceleration(result.scaling.target[i]!.acceleration), acceleration(result.scaling.mean[i]!.acceleration),
        ...result.scaling.pairs.map((pair) => acceleration(factors.get(pair.id)! * pair.srss[i]!.acceleration))]) },
    { name: 'Derivas', headers: ['Nivel', `Δx/h ${combined}`, `Δy/h ${combined}`, 'Límite', 'Estado X', 'Estado Y'],
      rows: result.envelope.stories.map((story, i) => {
        const x = result.driftChecks[i]!, y = result.driftChecks[result.envelope.stories.length + i]!;
        return [story.levelId, story.maximum.driftX, story.maximum.driftY, x.limit?.value ?? null, status(x.status), status(y.status)];
      }) },
    { name: 'Fuerzas', headers: ['Muro', 'Nivel', 'Dirección', `V (${f})`, `M (${m})`, `P (${f})`, `V/2 (${f})`, `M/2 (${m})`],
      rows: result.envelope.wallActions.map((action) => [action.wallId, action.levelId, action.direction.toUpperCase(), force(action.shear), moment(action.moment), force(action.axial), force(action.shear / 2), moment(action.moment / 2)]) },
    { name: 'Corridas', headers: ['Par', 'Orientación', `Vx máx (${f})`, `Vy máx (${f})`, 'Δx/h máx', 'Δy/h máx'],
      rows: result.runs.map((run) => [run.pairId, run.orientation === 'recorded' ? 'Como se registró' : 'Girado 90°', force(run.peakBaseShear.x), force(run.peakBaseShear.y),
        Math.max(...run.stories.map((story) => story.maximum.driftX)), Math.max(...run.stories.map((story) => story.maximum.driftY))]) },
  ];
}

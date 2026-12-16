import type { ConsistentDimension } from '@app-alba/engineering-units';
import { evaluateIrregularities } from '@app-alba/building-analysis/irregularity';
import { e030Edition, type IrregularityCheck } from '@app-alba/peru-rne';
import type { WorkbookBook, WorkbookCell } from '../../shared/contracts.js';
import { createDisplayUnits } from '../features/units/displayUnits.js';
import { irregularityInput } from '../project/irregularityInput.js';
import { governingComparison, irregularityCriteria, irregularityVerdict, type IrregularityCriterion } from '../project/irregularityCriteria.js';
import { currentJobRecords } from '../project/jobs.js';
import type { ProjectDocument } from '../project/ProjectDocument.js';

type Sheet = WorkbookBook['sheets'][number];
type Section = NonNullable<Sheet['sections']>[number];
type Finding = NonNullable<IrregularityCheck['governing']>;
const worked = (value: number, formula: string): WorkbookCell => ({ value, formula });
const STATUS: Readonly<Record<IrregularityCheck['status'], string>> = { regular: 'Regular', irregular: 'Irregular', notApplicable: 'No aplica', pending: 'Pendiente' };

/**
 * The verification of the irregularities of E.030 as step 6 evaluates them, to Excel: a summary of every criterion
 * with Ia and Ip, and the procedure of each, the values of every storey and the ratio compared, with its formula.
 */
export function irregularityWorkbook(document: ProjectDocument, engine?: string): WorkbookBook {
  const { settings } = document, input = irregularityInput(settings, currentJobRecords(document), engine), evaluation = evaluateIrregularities(input);
  const references = e030Edition(settings.building.seismicParameters.edition).references;
  const units = createDisplayUnits(settings.units), to = (value: number, dimension: ConsistentDimension) => units.toDisplay(value, dimension), unit = (dimension: ConsistentDimension) => units.unit(dimension);
  const criteria = irregularityCriteria(evaluation), kind = (criterion: IrregularityCriterion) => criterion.ordinary.group === 'height' ? `En altura (${references.heightIrregularities})` : `En planta (${references.planIrregularities})`;

  const levels = input.levels.map((level) => level.id), F = unit('force'), L = unit('length');
  const stageOf = (criterion: IrregularityCriterion) => criterion.stage === 'pre' ? 'Pre-análisis' : 'Post-análisis';
  const fixed = (value: number) => +value.toFixed(3);
  const verdictOf = (criterion: IrregularityCriterion) => irregularityVerdict(criterion).text;
  const heading = (criterion: IrregularityCriterion, part = '') => `${criterion.title}${part} (${criterion.ordinary.clause}): ${verdictOf(criterion)}`;

  // Summary: each criterion by stage, and Ia and Ip the most critical factor of each group.
  const applied = (criterion: IrregularityCriterion) => criterion.extreme?.status === 'irregular' ? criterion.extreme.factor : criterion.ordinary.status === 'irregular' ? criterion.ordinary.factor : 1;
  const ordered = [...criteria].sort((a, b) => Number(a.stage === 'post') - Number(b.stage === 'post')), n = ordered.length;
  const summary: WorkbookCell[][] = ordered.map((criterion) => {
    const { ordinary, extreme } = criterion, governing = governingComparison(criterion);
    const limits = ordinary.governing ? `${ordinary.governing.relation} ${fixed(ordinary.governing.limit)}${extreme?.governing ? `; extrema ${extreme.governing.relation} ${fixed(extreme.governing.limit)}` : ''}` : '-';
    return [stageOf(criterion), criterion.title, kind(criterion), governing && Number.isFinite(governing.value) ? governing.value : '-', limits, verdictOf(criterion), applied(criterion)];
  });
  const least = (group: string) => `_xlfn.MINIFS({rc:0,6}:{rc:${n - 1},6},{rc:0,2}:{rc:${n - 1},2},"${group}*")`;
  summary.push(['', `Ia (E.030 ${references.irregularityFactors})`, '', '', '', '', worked(evaluation.factors.ia, least('En altura'))]);
  summary.push(['', `Ip (E.030 ${references.irregularityFactors})`, '', '', '', '', worked(evaluation.factors.ip, least('En planta'))]);
  const regularity = evaluation.factors.regularity === 'regular' ? `Regular (${references.regular})` : evaluation.factors.regularity === 'irregular' ? `Irregular (${references.irregular})` : 'Por determinar';
  const allowed = evaluation.restriction.status === 'pass' ? 'Permitida' : evaluation.restriction.status === 'pending' ? 'Pendiente' : 'No permitida';
  const sheets: Sheet[] = [{ name: 'Resumen', headers: [], rows: [], sections: [
    { title: `Irregularidades estructurales, E.030 ${references.heightIrregularities} y ${references.planIrregularities}`, headers: ['Etapa', 'Irregularidad', 'Tipo', 'Valor', 'Irregular si', 'Resultado', 'Factor'],
      rows: summary, decimals: [null, null, null, 3, null, null, 2] },
    { title: 'Estructura', headers: ['Clasificación', `Restricciones (${references.irregularityRestrictions})`], rows: [[regularity, allowed]] },
  ] }];

  // A storey compared with the one above, as the norm does for stiffness and strength: one block per direction,
  // storeys bottom to top, the ratio a formula of the row above.
  const findingOf = (check: IrregularityCheck | undefined, label: string, direction?: string) => check?.findings?.find((item) => item.label === label && (direction === undefined || item.direction === direction));
  const limitsText = (criterion: IrregularityCriterion, ratio: string) => {
    const a = criterion.ordinary.governing ?? criterion.ordinary.findings?.[0], b = criterion.extreme?.governing ?? criterion.extreme?.findings?.[0];
    return a ? `. Irregular si ${ratio} ${a.relation} ${fixed(a.limit)}${b ? `; extrema si ${b.relation} ${fixed(b.limit)}` : ''}` : '';
  };
  const result = (criterion: IrregularityCriterion, labels: readonly string[], direction?: string) => {
    const own = labels.map((label) => findingOf(criterion.ordinary, label, direction)).filter(Boolean);
    if (!own.length) return '-';
    if (labels.some((label) => findingOf(criterion.extreme, label, direction)?.irregular)) return 'Irregular extrema';
    return own.some((item) => item!.irregular) ? 'Irregular' : 'Regular';
  };
  const upward = (criterion: IrregularityCriterion, symbol: string, columns: readonly string[], values: (direction: 'x' | 'y', levelId: string) => readonly WorkbookCell[] | undefined, at: number, decimals: readonly (number | null)[]): Section[] =>
    (['x', 'y'] as const).flatMap((direction): Section[] => {
      const present = levels.filter((levelId) => values(direction, levelId));
      if (present.length < 2) return [];
      const rows = present.map((levelId, index): WorkbookCell[] => {
        const own = values(direction, levelId)!, above = present[index + 1], label = above ? `${symbol} ${levelId} / ${symbol} ${above}` : '';
        const compared = above && findingOf(criterion.ordinary, label, direction);
        const ratio: WorkbookCell = compared ? worked(value(own[at - 1]!) / value(values(direction, above)![at - 1]!), `{c:${at}}/{rc:${index + 1},${at}}`) : '-';
        return [levelId, ...own, ratio, compared ? result(criterion, [label], direction) : 'Sin piso superior'];
      });
      return [{ title: `${heading(criterion, `, sismo en ${direction.toUpperCase()}`)}${limitsText(criterion, `${symbol}/${symbol} sup`)}`,
        headers: ['Nivel', ...columns, `${symbol}/${symbol} sup`, 'Resultado'], rows, decimals: [null, ...decimals, 3, null] }];
    });
  const value = (cell: WorkbookCell) => typeof cell === 'object' && cell ? cell.value : typeof cell === 'number' ? cell : NaN;

  // Any other criterion: its comparisons as they are, without the columns none of them has; or its conclusion.
  const listed = (criterion: IrregularityCriterion): Section[] => {
    const { ordinary, extreme } = criterion, title = heading(criterion);
    if (!ordinary.findings?.length) return [{ title, headers: ['Conclusión'], rows: [[ordinary.status === 'pending' ? `Pendiente: falta ${ordinary.requires.join('; ')}` : ordinary.justification ?? STATUS[ordinary.status]]] }];
    const findings = ordinary.findings, same = findings.every((item) => item.relation === findings[0]!.relation && item.limit === findings[0]!.limit);
    const columns = [
      ...(findings.some((item) => item.levelId) ? [{ header: 'Nivel', of: (item: Finding): WorkbookCell => item.levelId ?? '-', decimals: null }] : []),
      ...(findings.some((item) => item.direction) ? [{ header: 'Dir.', of: (item: Finding): WorkbookCell => item.direction?.toUpperCase() ?? '-', decimals: null }] : []),
      { header: 'Verificación', of: (item: Finding): WorkbookCell => item.label, decimals: null },
      { header: 'Valor', of: (item: Finding): WorkbookCell => Number.isFinite(item.value) ? item.value : '-', decimals: 3 },
      ...(same ? [] : [{ header: 'Irregular si', of: (item: Finding): WorkbookCell => `${item.relation} ${fixed(item.limit)}`, decimals: null }]),
      { header: 'Resultado', of: (item: Finding): WorkbookCell => extreme?.findings?.find((other) => other.label === item.label && other.direction === item.direction)?.irregular ? 'Irregular extrema' : item.irregular ? 'Irregular' : 'Regular', decimals: null },
    ];
    const compared = criterion.ordinary.id === 'verticalGeometry' ? 'L/L adyacente ' : '';
    return [{ title: same ? `${title}. Irregular si ${compared}${findings[0]!.relation} ${fixed(findings[0]!.limit)}` : title, headers: columns.map((column) => column.header),
      rows: findings.map((item) => columns.map((column) => column.of(item))), decimals: columns.map((column) => column.decimals) }];
  };

  const blocks = (criterion: IrregularityCriterion): Section[] => {
    const pending = criterion.ordinary.status === 'pending' || !criterion.ordinary.findings?.length;
    if (pending) return listed(criterion);
    if (criterion.ordinary.id === 'softStory') {
      const story = (direction: 'x' | 'y', levelId: string) => { const own = input.analysis?.directions[direction]?.stiffness.find((item) => item.levelId === levelId); if (!own) return undefined;
        const v = to(own.storyShear, 'force'), drift = to(own.centreOfMassDrift, 'length'); return [v, drift, worked(v / drift, '{c:1}/{c:2}')]; };
      return upward(criterion, 'K', [`V (${F})`, `Δcm (${L})`, `K = V/Δcm (${unit('translationalStiffness')})`], story, 3, [2, 6, 2]);
    }
    if (criterion.ordinary.id === 'weakStory') {
      const story = (direction: 'x' | 'y', levelId: string) => { const own = input.strength?.[direction]?.find((item) => item.levelId === levelId); return own ? [to(own.strength, 'force')] : undefined; };
      return upward(criterion, 'V res', [`V res (${F})`], story, 1, [2]);
    }
    if (criterion.ordinary.id === 'reentrantCorner') {
      const corner = /^Esquina (\S+): menor de (\d+(?:[.,]\d+)?)% en x y (\d+(?:[.,]\d+)?)% en y$/;
      const findings = criterion.ordinary.findings!, parsed = findings.map((item) => corner.exec(item.label));
      if (parsed.every(Boolean)) {
        const first = findings[0]!;
        return [{ title: `${heading(criterion)}. Irregular si el menor ${first.relation} ${fixed(first.limit * 100)}%`, headers: ['Esquina', 'Entrante en x (%)', 'Entrante en y (%)', 'Menor (%)', 'Resultado'],
          rows: findings.map((item, index) => { const [, id, x, y] = parsed[index]!; return [id!, Number(x!.replace(',', '.')), Number(y!.replace(',', '.')), item.value * 100, item.irregular ? 'Irregular' : 'Regular']; }),
          decimals: [null, 0, 0, 1, null] }];
      }
    }
    if (criterion.ordinary.id === 'mass' && input.weights) {
      // Each floor against the one below and the one above; the roof is not compared.
      const present = levels.filter((levelId) => input.weights![levelId] !== undefined);
      const rows = present.map((levelId, index): WorkbookCell[] => {
        const p = to(input.weights![levelId]!, 'force'), ratio = (other: string | undefined, row: number) => {
          const label = other ? `P ${levelId} / P ${other}` : '';
          return other && findingOf(criterion.ordinary, label) ? worked(p / to(input.weights![other]!, 'force'), `{c:1}/{rc:${row},1}`) : '-';
        };
        const below = ratio(present[index - 1], index - 1), above = ratio(present[index + 1], index + 1);
        const labels = [present[index - 1], present[index + 1]].filter(Boolean).map((other) => `P ${levelId} / P ${other}`);
        return [levelId, p, below, above, below === '-' && above === '-' ? 'No se compara' : result(criterion, labels)];
      });
      return [{ title: `${heading(criterion)}${limitsText(criterion, 'P/P adyacente')}`, headers: ['Nivel', `P (${F})`, 'P/P inf', 'P/P sup', 'Resultado'], rows, decimals: [null, 2, 3, 3, null] }];
    }
    return listed(criterion);
  };
  for (const stage of ['pre', 'post'] as const)
    sheets.push({ name: stage === 'pre' ? 'Pre-análisis' : 'Post-análisis', headers: [], rows: [], sections: criteria.filter((criterion) => criterion.stage === stage).flatMap(blocks) });
  return { name: `Irregularidades E.030 ${settings.id || 'proyecto'}`, formulas: true, sheets };
}


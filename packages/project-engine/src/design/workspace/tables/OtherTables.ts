import {fromDesign} from '../../project/designUnits.js';
import {slabAction} from '../../project/slabs/slabActions.js';
import {slabEditSection} from '../../project/slabPanels.js';
import type {ConfinementElementRecord} from '../../project/ProjectDocument.js';
import type {ResultTable} from './types.js';
import {prepareTable} from '../data-table/ui/prepareTable.js';
import {numericColumn,textColumn} from './columns.js';
import type {Formatter} from '../format.js';
import type {ProjectSettings} from '../../project/ProjectDocument.js';
import {bimModel} from '../../project/bim/bimModel.js';
import {rebarSchedule,type RebarSchedule,type ScheduleLine,type StockLine} from '../../project/bim/rebarSchedule.js';
import {partidaQuantities,type PartidaLine} from '../../project/metering/partidaQuantities.js';
import {barsText,sectionSize} from '../../project/confinementDetail.js';
import {designIn} from '../../project/designUnits.js';
import type {SlabBars,SlabDetail} from '../../project/slabs/slabDesign.js';
/** A length of a detail, written to the millimetre. */
const mm = (value: number) => Math.round(designIn(value, 'mm'));
import {confinementTypes,finalDesigns,shapeName,type ConfinementElementRef,type FinalColumn,type FinalFoundation,type FinalLintel,type FinalSolera} from '../../project/confinementLayout.js';

/** One row per element as it is built: each column of the plan once, each solera once. */
interface ElementRow { key: string; element: string; built: FinalColumn | FinalSolera | FinalLintel | FinalFoundation; ref: ConfinementElementRef }
const STATUS: Readonly<Record<ConfinementElementRecord['status'], string>> = { VERIFIED: 'Cumple', REJECTED: 'Sin solución', INCOMPLETE: 'Falta' };
const foundationText = ({ footing, plinth }: NonNullable<ConfinementElementRecord['foundation']>) => `Cimiento ${mm(footing.width)} × ${mm(footing.thickness)}, sobrecimiento ${mm(plinth.width)} × ${mm(plinth.height)}`;
const foundationSteel = ({ footing, plinth }: NonNullable<ConfinementElementRecord['foundation']>) => [footing.bar ? `Cimiento Ø ${mm(footing.bar.diameter)} mm @ ${mm(footing.bar.spacing)} mm` : footing.kind === 'reinforced' ? 'Cimiento de concreto armado' : 'Cimiento de concreto simple',
  plinth.bars ? `sobrecimiento ${plinth.bars.count} Ø ${mm(plinth.bars.diameter)} mm` : 'sobrecimiento de concreto simple'].join(', ');
const sectionText = ({ built }: ElementRow) => built.record.foundation ? foundationText(built.record.foundation) : built.record.detail ? `${built.record.shape ? `${shapeName(built.record.shape)} ` : ''}${sectionSize(built.record.detail.section).replace('×', ' × ')}` : '';
const reinforcementText = ({ built }: ElementRow) => built.record.foundation ? foundationSteel(built.record.foundation) : built.record.detail ? `${barsText(built.record.detail.bars)}, □ ${built.record.detail.stirrup.catalogId}` : '';

/** The final designs of a level, columns first, in the order of their names. */
function elementRows(records: readonly ConfinementElementRecord[], levelId: string | undefined): ElementRow[] {
  const final = finalDesigns(records, confinementTypes(records));
  const inLevel = <T extends { levelId: string }>(items: readonly T[]) => items.filter((item) => !levelId || item.levelId === levelId);
  const byName = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true });
  return [
    ...inLevel(final.columns).sort((a, b) => byName(a.name, b.name)).map((column) => ({ key: `${column.levelId}/${column.name}`, element: column.name, built: column, ref: { levelId: column.levelId, column: column.name } })),
    ...inLevel(final.soleras).sort((a, b) => byName(a.wallId, b.wallId)).map((solera) => ({ key: `${solera.levelId}/solera/${solera.wallId}`, element: `Solera ${solera.wallId}`, built: solera, ref: { levelId: solera.levelId, solera: solera.wallId } })),
    ...inLevel(final.lintels).sort((a, b) => byName(a.name, b.name)).map((lintel) => ({ key: `${lintel.levelId}/dintel/${lintel.name}`, element: `Dintel ${lintel.name}`, built: lintel, ref: { levelId: lintel.levelId, lintel: lintel.name } })),
    ...inLevel(final.foundations).sort((a, b) => byName(a.wallId, b.wallId)).map((foundation) => ({ key: `${foundation.levelId}/cimiento/${foundation.wallId}`, element: `Cimentación ${foundation.wallId}`, built: foundation, ref: { levelId: foundation.levelId, foundation: foundation.wallId } })),
  ];
}

/** The commercial name of a bar by its diameter in millimetres; others by their millimetres. */
const BAR_NAMES: readonly [number, string][] = [[6, '6 mm'], [6.35, '1/4"'], [8, '8 mm'], [9.5, '3/8"'], [12, '12 mm'], [12.7, '1/2"'], [15.9, '5/8"'], [19.1, '3/4"'], [25.4, '1"']];
const barText = (bars: SlabBars | undefined) => {
  if (!bars) return '';
  const size = designIn(bars.diameter, 'mm'), name = BAR_NAMES.find(([mm]) => Math.abs(mm - size) < 0.2)?.[1] ?? `${Math.round(size * 10) / 10} mm`;
  return bars.count ? `${bars.count} Ø ${name}` : `Ø ${name} @ ${mm(bars.spacing!)}`;
};
const sides = (pair: readonly [SlabBars | undefined, SlabBars | undefined]) => pair.map(barText).filter(Boolean).join(' y ');
/** A slab's bars as built: below, above at its supports, widened ribs and the bars across; per direction for a two-way slab. */
function slabSteel(detail: SlabDetail): string {
  if (detail.kind === 'two-way') return (['a', 'b'] as const).map((key) => `${key === 'a' ? 'Corta' : 'Larga'}: inferior ${barText(detail[key].positive)}${sides(detail[key].negative) ? `, superior ${sides(detail[key].negative)}` : ''}`).join('; ')
    + (detail.corners?.bars ? `; esquinas ${barText(detail.corners.bars)}` : '');
  const widened = detail.widening.flatMap((item) => item ? [`ensanche ${item.kind === 'alternate' ? 'alternado' : 'corrido'} ${mm(item.length)}`] : []);
  return [`Inferior ${barText(detail.positive)}`, ...(sides(detail.negative) ? [`superior ${sides(detail.negative)}`] : []), ...widened, `temperatura ${barText(detail.temperature)}`].join(', ');
}
interface SlabRow { key: string; record: ConfinementElementRecord }
const slabNote = ({ record }: SlabRow) => record.status === 'VERIFIED' ? record.note ?? '' : [record.message, record.note].filter(Boolean).join(' ');

export const confinementTables: readonly ResultTable[] = [
  {id:'elements',label:'Elementos de confinamiento',available:jobs=>!!jobs.confinement,
    prepare:({jobs,levelId,showConfinementElement})=>prepareTable<ElementRow>({rows:elementRows(jobs.confinement!.data.elements,levelId),rowKey:row=>row.key,empty:'Sin resultados en este nivel: pulsa Diseñar en el paso 8',columns:[
      textColumn<ElementRow>('element','Elemento',row=>row.element),
      textColumn<ElementRow>('code','Código',row=>row.built.code??''),
      textColumn<ElementRow>('section','Sección (mm)',sectionText),
      textColumn<ElementRow>('reinforcement','Armado',reinforcementText),
      textColumn<ElementRow>('walls','Muros',row=>'walls' in row.built ? row.built.walls.join(', ') : row.built.wallId),
      textColumn<ElementRow>('status','Estado',row=>STATUS[row.built.record.status]),
      // What failed first, then what is noted besides; a design that holds shows only its note.
      textColumn<ElementRow>('note','Nota',({built:{record}})=>record.status==='VERIFIED' ? record.note ?? '' : [record.message,record.note].filter(Boolean).join(' ')),
    ]})},
  {id:'slabs',label:'Losas',available:jobs=>!!jobs.confinement?.data.elements.some(record=>record.kind==='slab'),
    prepare:({jobs,levelId,settings,applySettings,format})=>prepareTable<SlabRow>({rows:jobs.confinement!.data.elements.filter(record=>record.kind==='slab'&&(!levelId||record.levelId===levelId))
      .sort((a,b)=>a.wallId.localeCompare(b.wallId,undefined,{numeric:true})).map(record=>({key:record.id,record})),rowKey:row=>row.key,empty:'Sin losas en este nivel: pulsa Diseñar en el paso 8',columns:[
      textColumn<SlabRow>('panel','Paño',row=>row.record.wallId),
      // Its kind, and its thickness as designed in the project's unit.
      textColumn<SlabRow>('slab','Losa',row=>{const kind=(row.record.label??'').replace(/ \d+ cm$/,''),height=row.record.slab?.height;return height===undefined?kind:`${kind} ${format.quantity(fromDesign(height,'length'),'length')} ${format.unit('length')}`;},true),
      textColumn<SlabRow>('steel','Armado (mm)',row=>row.record.slab?slabSteel(row.record.slab):''),
      textColumn<SlabRow>('status','Estado',row=>STATUS[row.record.status]),
      // What it says, and the change it asks for where the program can make it.
      textColumn<SlabRow>('note','Nota',slabNote),
    ]})},
];
/** The bar schedule of the confinements as they go to Revit, once for every table that shows it. */
const schedules = new WeakMap<object, RebarSchedule>();
function scheduleOf(settings: ProjectSettings | undefined, records: readonly ConfinementElementRecord[]): RebarSchedule {
  if (!settings) return { lines: [], stock: [] };
  const known = schedules.get(records);
  if (known) return known;
  const own = rebarSchedule(bimModel(settings, records));
  schedules.set(records, own);
  return own;
}
const KIND: Readonly<Record<ScheduleLine['kind'], string>> = { bar: 'Longitudinal', tie: 'Estribo' };
/** A count, as a whole number, whatever decimals the project writes its numbers with. */
const countColumn = <T,>(key: string, label: string, read: (row: T) => number, format: Formatter) => ({ ...numericColumn<T>(key, label, read, format), value: (row: T) => String(read(row)), plotFormat: (value: number | null | undefined) => value === null || value === undefined ? '' : String(value) });

/** Each element's bars and hoops by size and the length they are cut to, its hooks and laps counted; and their weight. */
export const scheduleTables: readonly ResultTable[] = [
  {id:'schedule',label:'Despiece del acero',available:jobs=>!!jobs.confinement,
    prepare:({jobs,levelId,settings,format})=>prepareTable<ScheduleLine>({rows:scheduleOf(settings,jobs.confinement!.data.elements).lines.filter(line=>!levelId||line.level===levelId),
      rowKey:line=>`${line.level}|${line.element}|${line.bar}|${line.kind}|${line.cutLength}`,empty:'Sin acero en este nivel: pulsa Diseñar en el paso 8',columns:[
      textColumn<ScheduleLine>('element','Elemento',line=>line.element),
      textColumn<ScheduleLine>('bar','Barra',line=>line.bar,true),
      textColumn<ScheduleLine>('kind','Tipo',line=>KIND[line.kind],true),
      countColumn<ScheduleLine>('count','Cantidad',line=>line.count,format),
      numericColumn<ScheduleLine>('cut',`Corte (${format.unit('length')})`,line=>line.cutLength,format,'length'),
      numericColumn<ScheduleLine>('total',`Total (${format.unit('length')})`,line=>line.totalLength,format,'length'),
      numericColumn<ScheduleLine>('weight','Peso (kg)',line=>line.weight,format),
    ]})},
  {id:'stock',label:'Varillas de 9 m',available:jobs=>!!jobs.confinement,
    prepare:({jobs,settings,format})=>prepareTable<StockLine>({rows:[...scheduleOf(settings,jobs.confinement!.data.elements).stock],rowKey:line=>line.bar,empty:'Sin acero: pulsa Diseñar en el paso 8',columns:[
      textColumn<StockLine>('bar','Barra',line=>line.bar),
      countColumn<StockLine>('pieces','Piezas',line=>line.pieces,format),
      countColumn<StockLine>('stock','Varillas de 9 m',line=>line.stockBars,format),
      numericColumn<StockLine>('used',`Longitud usada (${format.unit('length')})`,line=>line.used,format,'length'),
      numericColumn<StockLine>('waste','Desperdicio',line=>line.waste,format,undefined,{percent:true}),
      numericColumn<StockLine>('weight','Peso (kg)',line=>line.weight,format),
    ]})},
  {id:'partidas',label:'Metrados por partida',available:jobs=>!!jobs.confinement,
    prepare:({jobs,levelId,settings,format})=>prepareTable<PartidaLine>({rows:partidasIn(quantitiesOf(settings,jobs.confinement!.data.elements),levelId),
      rowKey:line=>`${line.code}|${line.concrete??''}`,empty:'Sin metrados en este nivel: pulsa Diseñar en el paso 8',columns:[
      textColumn<PartidaLine>('code','Partida',line=>line.code),
      textColumn<PartidaLine>('group','Elemento',line=>line.group,true),
      textColumn<PartidaLine>('name','Descripción',line=>line.finish?`${line.name} · ${line.finish.name}`:line.name),
      textColumn<PartidaLine>('concrete',"f'c",line=>line.concrete===undefined?'':format.quantity(line.concrete,'stress')),
      textColumn<PartidaLine>('unit','Und.',line=>UNIT_NAMES[line.unit],true),
      numericColumn<PartidaLine>('quantity','Metrado',line=>line.quantity,format),
    ]})},
];
/** The bill of quantities of the model, once for every table that shows it. */
const quantities = new WeakMap<object, { settings: ProjectSettings; lines: readonly PartidaLine[] }>();
function quantitiesOf(settings: ProjectSettings | undefined, records: readonly ConfinementElementRecord[]): readonly PartidaLine[] {
  if (!settings) return [];
  const known = quantities.get(records);
  if (known?.settings === settings) return known.lines;
  const lines = partidaQuantities(bimModel(settings, records));
  quantities.set(records, { settings, lines });
  return lines;
}
/** The lines of a level, or of every level added together: the same item and concrete as one. */
function partidasIn(lines: readonly PartidaLine[], levelId: string | undefined): PartidaLine[] {
  if (levelId) return lines.filter((line) => line.level === levelId);
  const all = new Map<string, PartidaLine>();
  for (const line of lines) { const key = `${line.code}|${line.concrete ?? ''}|${line.finish?.id ?? ''}`, known = all.get(key); all.set(key, known ? { ...known, quantity: known.quantity + line.quantity } : { ...line, level: '' }); }
  return [...all.values()];
}
const UNIT_NAMES: Readonly<Record<PartidaLine['unit'], string>> = { m3: 'm³', m2: 'm²', m: 'm', kg: 'kg', und: 'und' };
export const documentationTables: readonly ResultTable[] = [{id:'files',label:'Archivos',available:jobs=>!!jobs.documentation,
  prepare:({jobs,openFile})=>prepareTable<readonly [string,string]>({rows:Object.entries(jobs.documentation!.data.files),rowKey:([key])=>key,columns:[
    textColumn('name','Contenido',([key])=>key),
    textColumn<readonly [string,string]>('path','Archivo',([,path])=>path),
  ]})}];

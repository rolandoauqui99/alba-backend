import { connectToRevit, RevitError, type DocumentRef, type ElementInfo, type ElementRef, type ParameterKey, type Query, type RevitClient } from 'revit-ts';
import type { ProgressReport } from '../shared/contracts.js';
import type { BimModel, RevitCatalog, RevitChoice, RevitExportResult, RevitTypeOption, RevitWarning } from '../shared/bim.js';
import type { TransactionWarning } from 'revit-ts';
import { rename } from 'node:fs/promises';
import { basename, dirname, extname, join } from 'node:path';

/** Revit's warnings, each once, with how many elements of the export it gave it for. */
export function warningsOf(warnings: readonly TransactionWarning[]): RevitWarning[] {
  const counts = new Map<string, number>(), elements = new Map<string, string[]>();
  for (const warning of warnings) {
    counts.set(warning.message, (counts.get(warning.message) ?? 0) + Math.max(1, warning.keys.length));
    // DEPURACIÓN, provisional: which elements, the first of them.
    const own = elements.get(warning.message) ?? [];
    for (const key of warning.keys) if (own.length < 15 && !own.includes(key)) own.push(key);
    elements.set(warning.message, own);
  }
  return [...counts].map(([message, count]) => ({ message, count, ...(elements.get(message)?.length ? { elements: elements.get(message)! } : {}) })).sort((a, b) => b.count - a.count);
}
import { access, mkdir } from 'node:fs/promises';
import { makeBeamFamily } from './revitBeamFamily.js';
import { parameterDefinitions, revitItems } from './revitPlan.js';
import { GROUP_LIMIT, readTag, revitSync, TAG_OWNER, type FoundElement, type RevitInventory, type RevitTag } from './revitSync.js';

/** The beam family the export makes when a project has none of concrete, and the template it is made from. */
export const BEAM_FAMILY = 'ALBA Viga rectangular';
const exists = (path: string) => access(path).then(() => true, () => false);
/** Page size for listing elements of the project. */
const PAGE = 500;
/** Elements one parameter read takes; the add-in reads at most this many at once. */
const PARAMETER_READ = 500;
/** Revit's internal length is the foot; a level's elevation is read as Revit shows it, from the project base point. */
const FOOT = 0.3048;
/** The whole export is one group, however many requests revit-ts sends it in; a large model takes Revit a while. */
const EXPORT_TIMEOUT = 15 * 60 * 1000;
/** What the export needs of the add-in loaded in Revit: ends kept from joining, and groups larger than one request. */
const REQUIRED = ['structure.wall.joinEnds', 'structure.frame.joinEnds', 'transactions.stage', 'transactions.executeStaged', 'rebar.coverType.set', 'rebar.hostCover.set'];
const TYPE_CATEGORIES = ['OST_Walls', 'OST_Floors', 'OST_StructuralColumns', 'OST_StructuralFraming'] as const;
const message = (cause: unknown) => cause instanceof Error ? cause.message : String(cause);

/** Every element a query finds, page after page. */
async function everything(revit: RevitClient, query: Query): Promise<ElementInfo[]> {
  const items: ElementInfo[] = [];
  for (let offset: number | null = 0; offset !== null;) {
    const page = await revit.elements.query({ ...query, offset, limit: PAGE });
    items.push(...page.items); offset = page.nextOffset;
  }
  return items;
}

/** A parameter of each element, in the order given, as Revit keeps it. */
async function parameterOf(revit: RevitClient, document: DocumentRef, items: readonly { ref: ElementRef }[], parameter: ParameterKey, owner: 'instance' | 'type') {
  const values: (string | number | null)[] = [];
  for (let start = 0; start < items.length; start += PARAMETER_READ) {
    const rows = await revit.parameters.getMany({ document, elements: items.slice(start, start + PARAMETER_READ).map((item) => item.ref), parameters: [parameter], owner });
    values.push(...rows.map((row) => row.parameters[0]?.value ?? null));
  }
  return values;
}

/**
 * What the project has before an export: what earlier exports tagged, by key, and the materials, levels, grids and
 * types it has besides, by name, each level with its elevation.
 */
async function inventory(revit: RevitClient, document: DocumentRef): Promise<RevitInventory> {
  const tagged = new Map<string, { ref: ElementRef; tag: RevitTag }>();
  for (const { element, value } of await revit.elements.tagged(document, TAG_OWNER)) {
    const tag = readTag(value);
    if (tag) tagged.set(tag.key, { ref: element.ref, tag });
  }
  const mine = new Set([...tagged.values()].map(({ ref }) => ref.uniqueId));
  const others = async (query: Omit<Query, 'document'>) => (await everything(revit, { document, ...query })).filter((item) => !mine.has(item.ref.uniqueId));
  const byName = (items: readonly ElementInfo[], found: (item: ElementInfo, n: number) => FoundElement = (item) => ({ ref: item.ref })) =>
    new Map(items.map((item, n) => [item.name, found(item, n)]));
  const levels = await others({ className: 'Level' });
  const elevations = await parameterOf(revit, document, levels, { builtIn: 'LEVEL_ELEV' }, 'instance');
  const types = (await Promise.all(TYPE_CATEGORIES.map((category) => others({ category, types: true })))).flat();
  return { tagged, named: {
    material: byName(await others({ className: 'Material' })),
    level: byName(levels, (item, n) => { const value = elevations[n]; return { ref: item.ref, ...(typeof value === 'number' ? { elevation: value * FOOT } : {}) }; }),
    grid: byName(await others({ className: 'Grid' })),
    type: byName(types),
  } };
}

/**
 * Where the column and beam families chosen keep their structural material: on the type when it is a type parameter
 * that can be written, and otherwise on each element, as a structural family has it.
 */
async function materialOn(revit: RevitClient, document: DocumentRef, choice: RevitChoice): Promise<NonNullable<RevitChoice['materialOn']>> {
  const rows = await revit.parameters.getMany({ document, elements: [choice.columnType, choice.beamType], parameters: [{ builtIn: 'STRUCTURAL_MATERIAL_PARAM' }], owner: 'type' });
  const where = (n: number) => { const parameter = rows[n]?.parameters[0]; return parameter && !parameter.missing && !parameter.readOnly ? 'type' as const : 'instance' as const; };
  return { column: where(0), beam: where(1) };
}

/**
 * Whether the column and beam types chosen can be sized: each copy of them gets its section through the width and depth
 * parameters named, so both must be parameters of the type that can be written. Asked only of the kinds the model has.
 */
async function sizableProblems(revit: RevitClient, document: DocumentRef, model: BimModel, choice: RevitChoice): Promise<string[]> {
  const kinds = [...(model.columns.length ? [{ ref: choice.columnType, what: 'columna' }] : []), ...(model.beams.length ? [{ ref: choice.beamType, what: 'viga' }] : [])];
  if (!kinds.length) return [];
  const [types, rows] = await Promise.all([
    revit.elements.get(document, kinds.map((kind) => kind.ref)),
    revit.parameters.getMany({ document, elements: kinds.map((kind) => kind.ref), parameters: [{ name: choice.width }, { name: choice.depth }], owner: 'type' }),
  ]);
  return kinds.flatMap((kind, n) => {
    const unusable = (rows[n]?.parameters ?? []).flatMap((parameter, p) =>
      parameter.missing || parameter.readOnly ? [`«${p ? choice.depth : choice.width}»${parameter.missing ? '' : ' (de solo lectura)'}`] : []);
    return unusable.length ? [`El tipo de ${kind.what} «${types[n]?.name ?? ''}» no tiene ${unusable.join(' ni ')} para darle su sección: elige o carga en Revit una familia de concreto rectangular que los tenga.`] : [];
  });
}

/**
 * The BIM model into the project open in Revit, through the revit-ts add-in: what the project offers to build it
 * with, and the export itself, as a synchronization that commits whole or leaves the project as it was.
 */
/** The wall, floor, column and beam types of the open project, each with its family. */
async function catalogOf(revit: RevitClient, document: DocumentRef & { title: string }): Promise<RevitCatalog> {
  // What an earlier export made is what the export rebuilds, never what it copies from: a type of its own offered as the
  // base would be taken away and then copied.
  const own = new Set((await revit.elements.tagged(document, TAG_OWNER)).map(({ element }) => element.ref.uniqueId));
  const types = async (category: string): Promise<RevitTypeOption[]> => {
    const items = (await everything(revit, { document, category, types: true })).filter((item) => !own.has(item.ref.uniqueId));
    const families = await parameterOf(revit, document, items, { builtIn: 'SYMBOL_FAMILY_NAME_PARAM' }, 'type');
    return items.map((item, n) => ({ ref: item.ref, name: item.name, family: String(families[n] ?? '') }))
      .sort((a, b) => a.family.localeCompare(b.family) || a.name.localeCompare(b.name));
  };
  // Of the structural foundations, the slab types only: those a footing can be copied from, as a floor of the foundation.
  const foundations = await types('OST_StructuralFoundation'), thickness = await parameterOf(revit, document, foundations, { builtIn: 'FLOOR_ATTR_DEFAULT_THICKNESS_PARAM' }, 'type');
  return { document: document.title, wallTypes: await types('OST_Walls'), floorTypes: await types('OST_Floors'), columnTypes: await types('OST_StructuralColumns'), beamTypes: await types('OST_StructuralFraming'),
    foundationTypes: foundations.filter((_, n) => thickness[n] !== null) };
}

export class RevitExportService {
  /** Where the families the export makes are kept. */
  public constructor(private readonly families: string) { }

  private async session<T>(work: (revit: RevitClient, document: DocumentRef & { title: string }) => Promise<T>): Promise<T> {
    let revit: RevitClient;
    try { revit = await connectToRevit(); }
    catch (cause) { throw new Error(`No hay conexión con Revit: abre Revit 2024 con el complemento revit-ts cargado. ${message(cause)}`); }
    try {
      const document = await revit.documents.active();
      if (!document) throw new Error('Abre en Revit el proyecto donde se exportará el modelo.');
      if (document.isFamily || document.isReadOnly) throw new Error('El documento activo de Revit debe ser un proyecto editable.');
      return await work(revit, document);
    } finally { await revit.disconnect(); }
  }

  /**
   * The open project to IFC with Revit's settings, for Navisworks and the other programs that read it: written beside
   * the path under a name of its own, then put in its place, so that a file already there is replaced only by a whole one.
   */
  ifc(path: string): Promise<{ document: string; path: string }> {
    return this.session(async (revit, document) => {
      const directory = dirname(path), name = `${basename(path, extname(path))}.alba-${Date.now()}`;
      await revit.exports.ifc({ document, directory, name }, { timeoutMs: EXPORT_TIMEOUT });
      await rename(join(directory, `${name}.ifc`), path);
      return { document: document.title, path };
    });
  }

  /** The wall, floor, column and beam types of the open project, each with its family. */
  catalog(): Promise<RevitCatalog> {
    return this.session(catalogOf);
  }

  /**
   * A beam family of rectangular concrete section for a project that has none: made by Revit from its metric framing
   * template, its section driven by the width and depth parameters named, kept in the user's data and loaded into the
   * project unless it has it already. The catalog of the project, with it.
   */
  beamFamily(widthParameter: string, depthParameter: string): Promise<RevitCatalog> {
    return this.session(async (revit, document) => {
      const families = await everything(revit, { document, className: 'Family' });
      if (!families.some((family) => family.name === BEAM_FAMILY)) {
        const path = join(this.families, `${BEAM_FAMILY}.rfa`);
        if (!await exists(path)) { await mkdir(this.families, { recursive: true }); await makeBeamFamily(revit, path, widthParameter, depthParameter); }
        await revit.families.load(document, path);
      }
      return catalogOf(revit, document);
    });
  }

  /**
   * The model brought into the project: what earlier exports made is found by its tag, kept when unchanged and
   * updated otherwise; what the project has that would clash with it stops the export before anything is written.
   * Everything goes in one transaction group: one undo step in Revit, and nothing at all when any part fails.
   */
  export(model: BimModel, choice: RevitChoice, progress: (progress: ProgressReport) => void = () => {}): Promise<RevitExportResult> {
    return this.session(async (revit, document) => {
      progress({ message: 'Leyendo el proyecto de Revit', stage: 'read' });
      // An older add-in would reject the whole export.
      if (!REQUIRED.every((operation) => revit.capabilities.operations.includes(operation))) throw new Error('El complemento revit-ts cargado en Revit es anterior a 0.10.0: cierra Revit, instala el complemento nuevo y vuelve a abrirlo.');
      const found = await inventory(revit, document);
      progress({ message: 'Comparando con lo exportado antes', stage: 'compare' });
      const sync = revitSync(revitItems(model, { ...choice, materialOn: await materialOn(revit, document, choice) }), found);
      // A type an earlier export made cannot be the one copied from: it is rebuilt, and so taken away first.
      const mine = new Set([...found.tagged.values()].map(({ ref }) => ref.uniqueId));
      const ownBases = [choice.wallType, choice.floorType, choice.columnType, choice.beamType, ...(choice.foundationType ? [choice.foundationType] : [])].filter((ref) => mine.has(ref.uniqueId));
      const conflicts = [...(ownBases.length ? ['Uno de los tipos elegidos lo creó la exportación: elige en su lugar un tipo propio del proyecto de Revit y vuelve a exportar.'] : []), ...await sizableProblems(revit, document, model, choice), ...sync.conflicts];
      if (conflicts.length) throw new Error(`No se exportó nada. ${conflicts.join(' ')}`);
      let warnings: RevitWarning[] = [];
      if (sync.transactions.length) {
        // Each transaction of the group is said as it commits: a large model takes Revit a while.
        const stop = revit.events.onTransactionProgress((event) => progress({ message: `Revit: ${event.transaction}`, stage: 'write', done: event.done, total: event.total }));
        // Revit's warnings do not stop it, as they do not in Revit: they are told, each once with how often it came.
        // First the parameters each element is set with, defined in the project (again, harmlessly, when it has them).
        const transactions = [{ name: 'Parámetros ALBA', operations: parameterDefinitions(join(this.families, 'ALBA parámetros compartidos.txt')) }, ...sync.transactions];
        if (transactions.length > GROUP_LIMIT) throw new Error(`No se exportó nada. El modelo pide ${transactions.length} transacciones y Revit ejecuta como un solo paso hasta ${GROUP_LIMIT}.`);
        // A group larger than one request goes in pieces, run as one.
        progress({ message: 'Escribiendo en Revit', stage: 'write', done: 0, total: transactions.length });
        try { warnings = warningsOf((await revit.transactions.executeGroup({ document, name: 'APP-ALBA: Exportar modelo', transactions, warnings: 'report' }, { timeoutMs: EXPORT_TIMEOUT })).warnings ?? []); }
        catch (cause) {
          const left = cause instanceof RevitError && ['not-sent', 'rolled-back'].includes(cause.detail.state) ? 'El proyecto quedó como estaba.' : 'Revisa el proyecto: no se sabe si Revit terminó.';
          throw new Error(`Revit rechazó la exportación: ${message(cause)}. ${left}`);
        } finally { stop(); }
      }
      return { document: document.title, ...sync.counts, warnings };
    });
  }
}

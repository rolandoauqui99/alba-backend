import { createHash } from 'node:crypto';
import type { ElementInput, ElementRef, Mutation, TransactionBatch } from 'revit-ts';
import type { RevitItem, RevitItemKind } from './revitPlan.js';

/** The owner the export's tags are kept under in each element. */
export const TAG_OWNER = 'app-alba';
/**
 * What the export keeps on each element it made: its key, its kind and the digest of the signature it was built with
 * (the signature itself in what exports before it wrote: a bar's whole path, too much for every element of a model).
 */
export interface RevitTag { key: string; kind: RevitItemKind; signature: string }
export const signatureDigest = (signature: string) => createHash('sha256').update(signature).digest('base64url');
/** Whether an element was built as the item is now. */
const builtAs = (tag: RevitTag, item: RevitItem) => tag.signature === signatureDigest(item.signature) || tag.signature === item.signature;
export const tagValue = (tag: RevitTag) => JSON.stringify(tag);
const KINDS: ReadonlySet<string> = new Set<RevitItemKind>(['material', 'level', 'grid', 'type', 'element']);
/** A tag the export wrote; undefined for a text that is not one. */
export function readTag(value: string): RevitTag | undefined {
  try {
    const tag = JSON.parse(value) as Partial<RevitTag>;
    return typeof tag.key === 'string' && typeof tag.signature === 'string' && typeof tag.kind === 'string' && KINDS.has(tag.kind) ? tag as RevitTag : undefined;
  } catch { return undefined; }
}

/** An element of the project, with a level's elevation in metres. */
export interface FoundElement { ref: ElementRef; elevation?: number }
/** What the project has before the export: what earlier exports made, by key, and everything else by kind and name. */
export interface RevitInventory {
  tagged: ReadonlyMap<string, { ref: ElementRef; tag: RevitTag }>;
  named: Readonly<Partial<Record<RevitItemKind, ReadonlyMap<string, FoundElement>>>>;
}
export interface RevitSyncCounts { created: number; updated: number; kept: number; removed: number }
/** The export as one change: what stops it before anything is written, or the transactions that make it. */
export interface RevitSync { conflicts: string[]; transactions: TransactionBatch[]; counts: RevitSyncCounts }

/** The native add-in takes at most this many operations in one transaction. */
export const BATCH_LIMIT = 100;
/** The most transactions revit-ts runs as one group, one undo step: an export that needs more cannot go as one. */
export const GROUP_LIMIT = 1000;
/** Elements one delete takes; the add-in reads at most a thousand from a list. */
const DELETE_LIMIT = 500;
/** A level at less than this from the model's, in metres, is the same level. */
const SAME_ELEVATION = 0.001;
/** What is changed where it stands when it changes; anything else is built again. */
const REVISED: ReadonlySet<RevitItemKind> = new Set(['material', 'level']);
/**
 * What earlier exports made and the model no longer has that the export takes away: its elements and grids. Levels,
 * types and materials stay, since what else the project has may stand on them.
 */
const RETIRED: ReadonlySet<RevitItemKind> = new Set(['element', 'grid']);
const STEPS = [['datums', 'Materiales, niveles y ejes'], ['types', 'Tipos'], ['elements', 'Elementos']] as const;
const stepOf = (kind: RevitItemKind) => kind === 'element' ? 'elements' : kind === 'type' ? 'types' : 'datums';
const metres = (value: number) => Number(value.toFixed(3));

/**
 * One the project has by the item's name, left without a tag by an earlier export or made by hand: taken as the
 * export's when it can be the same thing, or the reason it cannot. A grid is never taken, since nothing says where
 * it runs; a level only at the same elevation.
 */
function adoption(item: RevitItem, found: FoundElement): string | undefined {
  if (item.kind === 'grid') return `En Revit ya hay un eje «${item.name}» que no exportó ALBA: renómbralo o bórralo.`;
  if (item.kind === 'level' && item.elevation !== undefined && (found.elevation === undefined || Math.abs(found.elevation - item.elevation) > SAME_ELEVATION))
    return `En Revit ya hay un nivel «${item.name}»${found.elevation === undefined ? '' : ` a ${metres(found.elevation)} m`}, y el modelo lo tiene a ${metres(item.elevation)} m: renómbralo o muévelo.`;
  return undefined;
}

/** Groups in transactions of at most the limit, in order, named after their step; a group is never split. */
export function pack(groups: readonly (readonly Mutation[])[], limit = BATCH_LIMIT): Mutation[][] {
  const batches: Mutation[][] = [];
  for (const group of groups) {
    if (group.length > limit) throw new Error(`Un grupo de ${group.length} operaciones excede el máximo de ${limit} por transacción.`);
    const last = batches.at(-1);
    if (last && last.length + group.length <= limit) last.push(...group); else batches.push([...group]);
  }
  return batches;
}

/**
 * The export as a synchronization: each item kept when the project has it as it was built, changed or built again
 * when it changed, taken from one by its name when an earlier export left it without a tag, and created otherwise;
 * what earlier exports made and the model dropped, taken away. Every item it writes is tagged with its key and
 * signature, so the next export finds it whatever it is called. Pure: the project is read and written elsewhere.
 */
export function revitSync(items: readonly RevitItem[], inventory: RevitInventory): RevitSync {
  const existing = new Map<string, ElementRef>(), conflicts: string[] = [], counts: RevitSyncCounts = { created: 0, updated: 0, kept: 0, removed: 0 };
  const resolve = (key: string): ElementInput => existing.get(key) ?? { $ref: key };
  const groups: Record<(typeof STEPS)[number][0], Mutation[][]> = { datums: [], types: [], elements: [] };
  // Elements go before what they stand on: a type taken away takes its instances with it.
  const removed: { elements: ElementRef[]; others: ElementRef[] } = { elements: [], others: [] };
  const remove = (kind: RevitItemKind, ref: ElementRef) => (kind === 'element' ? removed.elements : removed.others).push(ref);
  const tag = (element: ElementInput, item: RevitItem): Mutation => ({ type: 'elements.tag', data: { element, owner: TAG_OWNER, value: tagValue({ key: item.key, kind: item.kind, signature: signatureDigest(item.signature) }) } });
  const reuse = (item: RevitItem, ref: ElementRef, operations: readonly Mutation[]) => { existing.set(item.key, ref); groups[stepOf(item.kind)].push([...operations, tag(ref, item)]); };
  const build = (item: RevitItem) => groups[stepOf(item.kind)].push([...item.build(resolve), tag({ $ref: item.key }, item)]);

  for (const item of items) {
    const tagged = inventory.tagged.get(item.key);
    if (tagged && builtAs(tagged.tag, item)) { existing.set(item.key, tagged.ref); counts.kept += 1; continue; }
    if (tagged) {
      counts.updated += 1;
      if (REVISED.has(item.kind) && item.revise) reuse(item, tagged.ref, item.revise(tagged.ref, resolve));
      else { remove(item.kind, tagged.ref); build(item); }
      continue;
    }
    const found = item.name === undefined ? undefined : inventory.named[item.kind]?.get(item.name);
    if (found) {
      const problem = adoption(item, found);
      if (problem) conflicts.push(problem);
      else { counts.updated += 1; reuse(item, found.ref, item.revise?.(found.ref, resolve) ?? []); }
      continue;
    }
    counts.created += 1; build(item);
  }
  const wanted = new Set(items.map((item) => item.key));
  for (const [key, { ref, tag: { kind } }] of inventory.tagged) if (!wanted.has(key) && RETIRED.has(kind)) { remove(kind, ref); counts.removed += 1; }
  if (conflicts.length) return { conflicts, transactions: [], counts };

  const leaving = [...removed.elements, ...removed.others];
  const deletions = Array.from({ length: Math.ceil(leaving.length / DELETE_LIMIT) }, (_, n): Mutation => ({ type: 'elements.delete', data: { elements: leaving.slice(n * DELETE_LIMIT, (n + 1) * DELETE_LIMIT) } }));
  const named = (title: string, batches: Mutation[][]) => batches.map((operations, n): TransactionBatch => ({ name: batches.length > 1 ? `${title} ${n + 1}/${batches.length}` : title, operations }));
  return { conflicts, counts, transactions: [
    ...named('Retirar', pack(deletions.map((operation) => [operation]))),
    ...STEPS.flatMap(([step, title]) => named(title, pack(groups[step]))),
  ] };
}

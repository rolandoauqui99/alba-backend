import type { BudgetBook, BudgetPartida, BudgetQuantity, BudgetRule } from '../../../shared/budget.js';

/** One item of one group, as a rule of the program takes it: all its quantities go to one partida. */
/** Its concept as the program writes one, plain capitals; its label as the engineer reads it. */
export interface RuleGroup { category: string; kind: BudgetQuantity['kind']; rule: string; unit: BudgetQuantity['unit']; item: string; concept: string; label: string; hosts: readonly string[] }

/**
 * Where a group goes: to the partida of a rule the budget already has, or else the one ALBA proposes, if any; and the
 * partidas of its unit, for the engineer to choose another.
 */
export interface RuleProposal { group: RuleGroup; existing?: string; proposed?: string; candidates: readonly BudgetPartida[] }

/** What is measured, by the words that name it in a budget. The first that the item's name has is its concept. */
const CONCEPTS: readonly { concept: string; label: string; words: readonly string[] }[] = [
  { concept: 'ENCOFRADO', label: 'encofrado', words: ['ENCOFRADO', 'DESENCOFRADO'] },
  { concept: 'ACERO', label: 'acero', words: ['ACERO', 'ARMADURA', 'REFUERZO'] },
  { concept: 'CONCRETO', label: 'concreto', words: ['CONCRETO'] },
  { concept: 'ALBANILERIA', label: 'albañilería', words: ['ALBANILERIA', 'LADRILLO'] },
  // The earthworks and the blinding: «excavaciones», singular as the words read it, «excavacione».
  { concept: 'EXCAVACION', label: 'excavación', words: ['EXCAVACION', 'EXCAVACIONE'] },
  { concept: 'RELLENO', label: 'relleno', words: ['RELLENO'] },
  { concept: 'ELIMINACION', label: 'eliminación', words: ['ELIMINACION'] },
  { concept: 'SOLADO', label: 'solado', words: ['SOLADO'] },
  // The finishes, each its own: a ceiling's plaster is its ceiling's, not a wall's.
  { concept: 'CIELORRASO', label: 'cielorraso', words: ['CIELORRASO', 'CIELORASO'] },
  { concept: 'TARRAJEO', label: 'tarrajeo', words: ['TARRAJEO'] },
  { concept: 'DERRAME', label: 'derrames', words: ['DERRAME'] },
  { concept: 'CONTRAPISO', label: 'contrapiso', words: ['CONTRAPISO'] },
  { concept: 'FALSOPISO', label: 'falsopiso', words: ['FALSOPISO'] },
  { concept: 'PINTURA', label: 'pintura', words: ['PINTURA'] },
];
/** The element a work is done on, by the key of what it is measured on. */
const HOSTS: Readonly<Record<string, string>> = { wall: 'MURO', column: 'COLUMNA', beam: 'VIGA', footing: 'CIMIENTO', floor: 'LOSA' };
/** The program takes a concept of capitals, figures, spaces, dots and hyphens, 60 at most. */
const CONCEPT_LENGTH = 60;
/** The kinds of element a partida names; one that names another element than the group's is not for it. */
const ELEMENTS: readonly string[] = ['CIMIENTO', 'SOBRECIMIENTO', 'ZAPATA', 'PLATEA', 'CIMENTACION', 'VIGA', 'COLUMNA', 'PLACA', 'LOSA', 'ALIGERADO', 'MURO', 'ESCALERA'];
/** How a program may write each unit. */
const UNITS: Readonly<Record<string, BudgetQuantity['unit']>> = { m3: 'm3', 'm³': 'm3', m2: 'm2', 'm²': 'm2', m: 'm', ml: 'm', kg: 'kg', und: 'und', u: 'und', 'und.': 'und', unid: 'und', pza: 'und' };

const plain = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
/** The words of a text without accents, each in singular. */
function words(text: string): string[] {
  return plain(text).match(/[A-Z]+/g)?.map((word) => word.length > 3 && word.endsWith('S') ? word.slice(0, -1) : word) ?? [];
}
const conceptsIn = (found: readonly string[]) => CONCEPTS.filter(({ words: names }) => names.some((name) => found.includes(name))).map(({ concept }) => concept);
const elementsIn = (found: readonly string[]) => ELEMENTS.filter((element) => found.includes(element));

/** The groups of the quantities, each once, in the order of the norm. */
export function ruleGroups(quantities: readonly BudgetQuantity[]): RuleGroup[] {
  const groups = new Map<string, RuleGroup>();
  for (const { category, kind, rule, unit, item, element } of quantities) {
    const key = `${category}|${kind}|${rule}`, host = HOSTS[element.slice(0, element.indexOf(':'))];
    const seen = groups.get(key);
    if (seen && host && !seen.hosts.includes(host)) groups.set(key, { ...seen, hosts: [...seen.hosts, host] });
    const known = CONCEPTS.find(({ concept }) => concept === conceptsIn(words(`${item} ${category}`))[0]);
    const concept = known?.concept ?? (plain(category).replace(/[^A-Z0-9 .-]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, CONCEPT_LENGTH) || 'GENERAL');
    if (!groups.has(key)) groups.set(key, { category, kind, rule, unit, item, concept, label: known?.label ?? category.toLocaleLowerCase('es'), hosts: host ? [host] : [] });
  }
  return [...groups.values()].sort((a, b) => a.rule.localeCompare(b.rule, 'es', { numeric: true }));
}

/** Whether a rule of the budget takes that group: the same category and kind, and an item code that the group's has. */
const takes = (rule: BudgetRule, group: RuleGroup) => rule.kind === group.kind && rule.category.toLocaleUpperCase('es') === group.category.toLocaleUpperCase('es') && (!rule.rule || group.rule.toUpperCase().includes(rule.rule.toUpperCase()));

/**
 * How well a partida of the group's unit fits it, or undefined if it does not: its own code the item's; else what it
 * measures, by its own words or, when they say none, by its titles', and no other element than the group's, the more of
 * the group's it names the better. A partida that names no element, as «Acero de refuerzo», takes any.
 */
function fit(group: RuleGroup, partida: BudgetPartida): number | undefined {
  if (partida.code.trim().toUpperCase() === group.rule.toUpperCase()) return 100;
  const own = words(partida.description), concepts = conceptsIn(own);
  const measured = concepts.length ? concepts : [...partida.titles].reverse().map((title) => conceptsIn(words(title))).find((found) => found.length) ?? [];
  if (!measured.includes(group.concept)) return undefined;
  const named = elementsIn(own), mine = [...elementsIn(words(group.category)), ...group.hosts];
  if (named.some((element) => !mine.includes(element))) return undefined;
  return 2 * named.length + (concepts.length ? 1 : 0);
}

/** For each group, the partida a rule of the budget gives it, or the one that fits it best when only one does. */
export function proposeRules(groups: readonly RuleGroup[], book: BudgetBook): RuleProposal[] {
  return groups.map((group) => {
    const candidates = book.partidas.filter((partida) => UNITS[partida.unit.trim().toLowerCase()] === group.unit);
    const existing = book.rules.find((rule) => takes(rule, group))?.partida;
    if (existing) return { group, existing, candidates };
    const scored = candidates.map((partida) => ({ partida, score: fit(group, partida) })).filter((item): item is { partida: BudgetPartida; score: number } => item.score !== undefined);
    const best = Math.max(...scored.map((item) => item.score)), top = scored.filter((item) => item.score === best);
    return top.length === 1 ? { group, proposed: top[0]!.partida.id, candidates } : { group, candidates };
  });
}

/** The rules to add: the groups without one in the budget, each to the partida chosen for it. */
export function newRules(proposals: readonly RuleProposal[], chosen: Readonly<Record<string, string | undefined>>): BudgetRule[] {
  return proposals.flatMap(({ group, existing, proposed }) => {
    const key = ruleKey(group), partida = key in chosen ? chosen[key] : proposed;
    return existing || !partida ? [] : [{ category: group.category, kind: group.kind, rule: group.rule, concept: group.concept, partida }];
  });
}

export const ruleKey = (group: RuleGroup) => `${group.category}|${group.kind}|${group.rule}`;

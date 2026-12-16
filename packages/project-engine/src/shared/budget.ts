/**
 * What ALBA hands a budget program, apart from which program it is: the quantities of each element as the Norma Técnica
 * de Metrados measures them, for the program to take into its budget where the engineer says.
 */

/** Where the budget program runs on this computer: its local service, and the file of the work it serves. */
export interface BudgetConnection { url: string; database: string }

/** A work of the budget program, which the quantities go to. */
export interface BudgetProject { id: string; code: string; name: string }

export type BudgetQuantityKind = 'volume' | 'area' | 'length' | 'count' | 'mass';

/**
 * So much of one item from one element: the element by a key that stays from one model to the next, so that the
 * program tells what changed; its group of items as category, the item's code as the rule it was measured by.
 */
export interface BudgetQuantity {
  element: string;
  category: string;
  description: string;
  kind: BudgetQuantityKind;
  /** In `unit`; finite and not negative. */
  quantity: number;
  unit: 'm3' | 'm2' | 'm' | 'kg' | 'und';
  rule: string;
  /** The name of the item in the norm. */
  item: string;
}

/** An item of a budget of the work, with the titles it is under, the outermost first. */
export interface BudgetPartida { id: string; code: string; description: string; unit: string; titles: readonly string[] }

/** Which partida a program takes the quantities of one item of one group to: those of that category, kind and item code. */
export interface BudgetRule { category: string; kind: BudgetQuantityKind; rule: string; concept: string; partida: string }

/** A budget of the work: its partidas, and the rules it already has for ALBA's model. Rules are only added to a draft. */
export interface BudgetBook { id: string; code: string; name: string; editable: boolean; partidas: readonly BudgetPartida[]; rules: readonly BudgetRule[] }

/** The quantities of the model into a work of the program, as a new revision of ALBA's model of it. */
export interface BudgetCapture {
  connection: BudgetConnection;
  projectId: string;
  model: { code: string; name: string; reference: string };
  quantities: readonly BudgetQuantity[];
  /** Rules the engineer accepted, added to that budget before the quantities go. */
  rules?: { budgetId: string; rules: readonly BudgetRule[] };
}

/**
 * What the program made of it: the revision of the model and how many quantities it holds; unchanged when the last
 * revision already had those quantities, so that none was made; how many rules were added.
 */
export interface BudgetCaptureResult { model: string; revision: number; quantities: number; created: boolean; unchanged: boolean; rules: number }

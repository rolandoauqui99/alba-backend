import type { BudgetBook, BudgetCapture, BudgetCaptureResult, BudgetConnection, BudgetProject } from '../../shared/budget.js';

/** A budget program as ALBA uses it, whichever it is: its works and their budgets, and a revision of the model's quantities into one. */
export interface BudgetPort {
  projects(): Promise<BudgetProject[]>;
  /** The budgets of a work, with their partidas and the rules each has for ALBA's model of that code. */
  books(projectId: string, modelCode: string): Promise<BudgetBook[]>;
  capture(capture: Omit<BudgetCapture, 'connection'>): Promise<BudgetCaptureResult>;
}

/** How a program is reached from where it runs. */
export type BudgetPortFactory = (connection: BudgetConnection) => Promise<BudgetPort>;

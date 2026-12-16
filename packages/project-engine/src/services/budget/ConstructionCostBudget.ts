import { ApiError, ConstructionCostClient } from '@construction-cost/sdk';
import type { BudgetBook, BudgetCapture, BudgetCaptureResult, BudgetConnection, BudgetPartida, BudgetProject, BudgetQuantity, BudgetRule } from '../../shared/budget.js';
import type { BudgetPort } from './BudgetPort.js';
import type { ConstructionCostHost } from './ConstructionCostHost.js';

/** ALBA's models in Construction Cost are told from those of other programs by this. */
export const SOURCE_APP = 'ALBA';
const PAGE = 1000;

/**
 * The part of the Construction Cost SDK the adapter uses, with its own names and shapes: what `ConstructionCostClient`
 * gives, kept to these calls so that the adapter can be tried without the program.
 */
export interface ConstructionCostApi {
  health(): Promise<{ status: string; version?: string }>;
  projects: { list(q?: { limit?: number; offset?: number; archived?: boolean }): Promise<{ items: readonly { id: string; code: string; name: string }[]; total: number }> };
  budgets: {
    list(q?: { project_id?: string; limit?: number; offset?: number; archived?: boolean }): Promise<{ items: readonly { id: string; code: string; name: string; status: string }[]; total: number }>;
    view(id: string): Promise<{ rows: readonly { depth: number; node: { id: string; kind: string; code: string; description: string; unit_code: string | null } }[] }>;
  };
  bim: {
    listModels(projectId: string): Promise<readonly { id: string; code: string; source_app: string }[]>;
    createModel(projectId: string, body: { code: string; name: string; source_app: string; model_ref?: string; notes?: string }): Promise<{ id: string; code: string }>;
    capture(modelId: string, body: {
      quantities: { external_id: string; category: string; description?: string; quantity_kind: BudgetQuantity['kind']; quantity: string; unit: string; source_app?: string; rule?: string }[];
      source_revision?: string | null; connector?: string;
    }): Promise<{ number: number; element_count: number }>;
    listRevisions(modelId: string): Promise<readonly { number: number; element_count: number }[]>;
    listRules(budgetId: string): Promise<readonly { model_id: string; category: string; quantity_kind: string; source_rule_filter: string; concept: string; node_id: string }[]>;
    addRule(budgetId: string, body: { model_id: string; name: string; category: string; quantity_kind: BudgetQuantity['kind']; node_id: string; concept?: string; source_rule_filter?: string; justification?: string }): Promise<unknown>;
  };
}

/**
 * A quantity as Construction Cost takes it: a decimal in text, never a binary fraction. Six decimals, as the program
 * rounds what its own connectors measure, the zeros after the last figure left out.
 */
export function decimalText(value: number): string {
  if (!Number.isFinite(value) || value < 0) throw new Error(`Cantidad inválida: ${value}.`);
  const text = value.toFixed(6).replace(/\.?0+$/, '');
  return text === '' || text === '-0' ? '0' : text;
}

/** Only this computer: the service of the program listens there, and the quantities of the project go nowhere else. */
export function localUrl(url: string): string {
  let parsed: URL;
  try { parsed = new URL(url); } catch { throw new Error(`Dirección inválida: «${url}».`); }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') throw new Error(`Dirección inválida: «${url}».`);
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(parsed.hostname)) throw new Error('Construction Cost se usa solo en este equipo: la dirección debe ser 127.0.0.1 o localhost.');
  return `${parsed.protocol}//${parsed.host}`;
}

/** ALBA's quantities into a work of Construction Cost, as a revision of ALBA's model of it; the program takes it from there. */
export class ConstructionCostBudget implements BudgetPort {
  public constructor(private readonly api: ConstructionCostApi) {}

  public async projects(): Promise<BudgetProject[]> {
    const projects: BudgetProject[] = [];
    for (let offset = 0; ; offset += PAGE) {
      const page = await this.api.projects.list({ limit: PAGE, offset, archived: false });
      projects.push(...page.items.map(({ id, code, name }) => ({ id, code, name })));
      if (!page.items.length || projects.length >= page.total) return projects;
    }
  }

  /** The budgets of the work, all of them, with their partidas and the rules each has for ALBA's model of that code. */
  public async books(projectId: string, modelCode: string): Promise<BudgetBook[]> {
    const model = await this.model(projectId, modelCode), books: BudgetBook[] = [];
    for (let offset = 0; ; offset += PAGE) {
      const page = await this.api.budgets.list({ project_id: projectId, limit: PAGE, offset, archived: false });
      for (const { id, code, name, status } of page.items) {
        const rules = model ? (await this.api.bim.listRules(id)).filter((rule) => rule.model_id === model.id) : [];
        books.push({
          id, code, name, editable: status === 'DRAFT', partidas: partidas((await this.api.budgets.view(id)).rows),
          rules: rules.map((rule) => ({ category: rule.category, kind: rule.quantity_kind as BudgetRule['kind'], rule: rule.source_rule_filter, concept: rule.concept, partida: rule.node_id })),
        });
      }
      if (!page.items.length || books.length >= page.total) return books;
    }
  }

  public async capture({ projectId, model, quantities, rules }: Omit<BudgetCapture, 'connection'>): Promise<BudgetCaptureResult> {
    if (!quantities.length) throw new Error('No hay metrados que enviar: diseña en el paso 8.');
    const known = await this.model(projectId, model.code);
    const target = known ?? await this.api.bim.createModel(projectId, { code: model.code, name: model.name, source_app: SOURCE_APP, model_ref: model.reference });
    for (const rule of rules?.rules ?? []) {
      await this.api.bim.addRule(rules!.budgetId, {
        model_id: target.id, name: `${rule.category}: ${rule.concept}`, category: rule.category, quantity_kind: rule.kind, node_id: rule.partida,
        concept: rule.concept, source_rule_filter: rule.rule, justification: `Propuesta por ALBA, partida ${rule.rule} de la Norma Técnica de Metrados.`,
      });
    }
    const added = rules?.rules.length ?? 0;
    try {
      const revision = await this.api.bim.capture(target.id, {
        connector: SOURCE_APP,
        quantities: quantities.map((item) => ({
          external_id: item.element, category: item.category, description: item.description, quantity_kind: item.kind,
          quantity: decimalText(item.quantity), unit: item.unit, source_app: SOURCE_APP, rule: item.rule,
        })),
      });
      // What the program counts as elements are the quantities: one for each element and kind.
      return { model: target.code, revision: revision.number, quantities: revision.element_count, created: !known, unchanged: false, rules: added };
    } catch (cause) {
      // The program takes no revision equal to its last one: that one stands, now with the rules just added.
      if (!(known && cause instanceof ApiError && cause.status === 409)) throw cause;
      const last = (await this.api.bim.listRevisions(target.id)).reduce<{ number: number; element_count: number } | undefined>((latest, item) => !latest || item.number > latest.number ? item : latest, undefined);
      if (!last) throw cause;
      return { model: target.code, revision: last.number, quantities: last.element_count, created: false, unchanged: true, rules: added };
    }
  }

  private async model(projectId: string, code: string) {
    return (await this.api.bim.listModels(projectId)).find((item) => item.source_app === SOURCE_APP && item.code === code);
  }
}

/** The items of a budget in its order, each with the titles above it, the outermost first. */
function partidas(rows: Awaited<ReturnType<ConstructionCostApi['budgets']['view']>>['rows']): BudgetPartida[] {
  const titles: string[] = [], items: BudgetPartida[] = [];
  for (const { depth, node } of rows) {
    titles.length = depth;
    if (node.kind === 'ITEM') items.push({ id: node.id, code: node.code, description: node.description, unit: node.unit_code ?? '', titles: [...titles] });
    else titles[depth] = node.description;
  }
  return items;
}

/**
 * Reaches the service of the work's file, started by the host if it is not running; its token is the one the service
 * wrote beside the file when it started.
 */
export async function connectConstructionCost(connection: BudgetConnection, host: ConstructionCostHost): Promise<BudgetPort> {
  const url = localUrl(connection.url.trim()), database = connection.database.trim();
  if (!database) throw new Error('Indica el archivo de la obra (.ccdb).');
  const token = await host.ensure({ url, database });
  return new ConstructionCostBudget(new ConstructionCostClient({ baseUrl: url, token, timeoutMs: 60_000 }));
}

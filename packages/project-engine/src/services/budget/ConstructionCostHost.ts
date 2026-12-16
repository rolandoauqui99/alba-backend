import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import type { BudgetConnection } from '../../shared/budget.js';

/** Where the installer puts Construction Cost for this user. */
export function installedExecutable(): string | undefined {
  const local = process.env.LOCALAPPDATA;
  const path = local ? join(local, 'Programs', 'ConstructionCost', 'construction-cost.exe') : undefined;
  return path && existsSync(path) ? path : undefined;
}

/** What the host needs of the computer, apart so that it can be tried without starting anything. */
export interface HostSystem {
  executable(): string | undefined;
  exists(path: string): boolean;
  /** The executable with its arguments, each one apart: no shell reads them; what it wrote to its error output, its last lines. */
  start(executable: string, args: readonly string[]): ServiceProcess;
  token(database: string): Promise<string>;
  /** Whether the service answers at that address. */
  answers(url: string): Promise<boolean>;
}

export type ServiceProcess = Pick<ChildProcess, 'exitCode' | 'kill' | 'once'> & { errors(): string };
/** As much of the error output as a cause needs. */
const ERRORS_KEPT = 4096;

function startService(executable: string, args: readonly string[]): ServiceProcess {
  const child = spawn(executable, [...args], { shell: false, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
  let errors = '';
  child.stderr?.setEncoding('utf8');
  child.stderr?.on('data', (chunk: string) => { errors = (errors + chunk).slice(-ERRORS_KEPT); });
  return Object.assign(child, { errors: () => errors });
}

/** Why the service stopped, in the engineer's words where it is known; else the last line it wrote. */
export function startFailure(errors: string, port: string): string {
  if (/No such revision or branch/i.test(errors)) return 'El archivo de la obra es de una versión de Construction Cost más nueva que la instalada: actualiza Construction Cost.';
  if (/address already in use|10048|Errno 98/i.test(errors)) return `El puerto ${port} lo usa otro programa: cambia el puerto en «Servicio».`;
  const last = errors.trim().split(/\r?\n/).filter((line) => line.trim()).at(-1)?.trim();
  return last ? `El servicio de Construction Cost terminó al iniciar: ${last}` : 'El servicio de Construction Cost terminó al iniciar.';
}

const SYSTEM: HostSystem = {
  executable: installedExecutable,
  exists: existsSync,
  start: startService,
  token: async (database) => { try { return (await readFile(`${database}.token`, 'utf8')).trim(); } catch { return ''; } },
  answers: async (url) => { try { return (await fetch(`${url}/api/v1/health`, { signal: AbortSignal.timeout(2_000) })).ok; } catch { return false; } },
};

/** How long a service ALBA starts has to answer, and how often it is asked. */
const STARTUP_MS = 30_000, POLL_MS = 300;

/**
 * The service of Construction Cost for a work's file, started by ALBA when nobody started it: with the program
 * installed, on this computer only, at the port of the address given. One ALBA started it stops when ALBA closes; one
 * the engineer started is never touched.
 */
export class ConstructionCostHost {
  private readonly started = new Map<string, ServiceProcess>();

  public constructor(private readonly system: HostSystem = SYSTEM, private readonly startupMs = STARTUP_MS) {}

  /** The token of the service of that file, the service started first if it is not running. */
  public async ensure(connection: BudgetConnection & { url: string }): Promise<string> {
    const { url, database } = connection;
    const running = await this.system.token(database);
    if (running && await this.system.answers(url)) return running;
    if (!this.system.exists(database)) throw new Error(`No existe el archivo de la obra «${database}».`);
    const executable = this.system.executable();
    if (!executable) throw new Error(`Construction Cost no está instalado en este equipo: inicia su servicio con construction-cost serve --db "${database}".`);
    const port = new URL(url).port || '80', key = database.toLowerCase();
    this.started.get(key)?.kill();
    const child = this.system.start(executable, ['serve', '--db', database, '--host', '127.0.0.1', '--port', port]);
    this.started.set(key, child);
    child.once('exit', () => { if (this.started.get(key) === child) this.started.delete(key); });
    for (const deadline = Date.now() + this.startupMs; Date.now() < deadline; await wait(POLL_MS)) {
      if (child.exitCode !== null) { this.started.delete(key); throw new Error(startFailure(child.errors(), port)); }
      const token = await this.system.token(database);
      if (token && await this.system.answers(url)) return token;
    }
    child.kill(); this.started.delete(key);
    throw new Error(`El servicio de Construction Cost no respondió en ${Math.round(this.startupMs / 1000)} s.`);
  }

  /** Stops the services ALBA started, and only those. */
  public stop(): void {
    for (const child of this.started.values()) child.kill();
    this.started.clear();
  }
}

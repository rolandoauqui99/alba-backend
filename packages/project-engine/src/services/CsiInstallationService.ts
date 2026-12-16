import { execFile } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import type { CsiInstallation, CsiInstallations } from '../shared/contracts.js';
import { CSI_PROGRAMS, type CsiProgram } from '../shared/engines.js';

/** Each program: the folders CSI installs it in, its executable, and the COM class its installer registers. */
const PROGRAMS: Readonly<Record<CsiProgram, { folder: RegExp; executable: string; progId: string }>> = {
  etabs: { folder: /^ETABS\s+\d+/i, executable: 'ETABS.exe', progId: 'CSI.ETABS.API.ETABSObject' },
  sap2000: { folder: /^SAP2000\s+\d+/i, executable: 'SAP2000.exe', progId: 'CSI.SAP2000.API.SapObject' },
  safe: { folder: /^SAFE\s+\d+/i, executable: 'SAFE.exe', progId: 'CSI.SAFE.API.ETABSObject' },
};

/** Where an executable stands, as the registry or a stored choice may write it, compared without case. */
const same = (a: string, b: string) => a.toLowerCase().replace(/\//g, '\\') === b.toLowerCase().replace(/\//g, '\\');
/** The version a folder is named with, after the program's name ("SAP2000 24"), for the newest first. */
const version = (name: string) => Number(/\s(\d+(?:\.\d+)?)/.exec(name)?.[1] ?? 0);

/** The executable of the installation Windows has registered for a COM class: the one a program opens without a path. */
export async function registeredExecutable(progId: string): Promise<string | undefined> {
  const query = async (key: string, value: string[]) => (await promisify(execFile)('reg', ['query', key, ...value], { windowsHide: true })).stdout;
  try {
    const clsid = /REG_SZ\s+(\{[0-9A-F-]+\})/i.exec(await query(`HKCR\\${progId}\\CLSID`, ['/ve']))?.[1];
    if (!clsid) return undefined;
    const codeBase = /CodeBase\s+REG_SZ\s+(\S.*)$/im.exec(await query(`HKCR\\CLSID\\${clsid}\\InprocServer32`, ['/v', 'CodeBase']))?.[1]?.trim();
    return codeBase ? fileURLToPath(codeBase) : undefined;
  } catch {
    return undefined;
  }
}

/** The folders Windows installs programs in, each once. */
export function programFolders(): string[] {
  return [...new Set([process.env.ProgramW6432, process.env.ProgramFiles, join('C:\\', 'Program Files')].filter((folder): folder is string => !!folder))];
}

/** What the file keeps of a program: the installations detected last, and the one every project opens. */
interface Stored { installations: CsiInstallation[]; selected?: string }
type Store = Partial<Record<CsiProgram, Stored>>;

const isInstallation = (value: unknown): value is CsiInstallation =>
  !!value && typeof (value as CsiInstallation).name === 'string' && typeof (value as CsiInstallation).executable === 'string';

/**
 * The installations of ETABS, SAP2000 and SAFE on this computer, as detected last, and the one chosen for each: a
 * setting of the computer, kept in a file of the user's data, that every project, new or opened, takes. Detected the
 * first time they are asked for; afterwards when the engineer asks again. A choice kept while it is installed; else the
 * one Windows has registered.
 */
export class CsiInstallationService {
  public constructor(
    private readonly file: string,
    private readonly roots: readonly string[],
    private readonly registered: (progId: string) => Promise<string | undefined> = registeredExecutable,
  ) {}

  public async list(): Promise<Record<CsiProgram, CsiInstallations>> {
    const store = await this.read();
    return CSI_PROGRAMS.every((program) => store[program]) ? this.shown(store) : this.detect();
  }

  /** Looks for the installations anew, keeping each program's choice while it is still among them. */
  public async detect(): Promise<Record<CsiProgram, CsiInstallations>> {
    const before = await this.read(), store: Store = {};
    for (const program of CSI_PROGRAMS) {
      const installations = await this.scan(program), chosen = before[program]?.selected;
      const registered = await this.registered(PROGRAMS[program].progId);
      const selected = installations.find((item) => chosen && same(item.executable, chosen))
        ?? installations.find((item) => registered && same(item.executable, registered)) ?? installations[0];
      store[program] = { installations, ...(selected ? { selected: selected.executable } : {}) };
    }
    await this.write(store);
    return this.shown(store);
  }

  public async select(program: CsiProgram, executable: string): Promise<void> {
    const store = await this.read(), stored = store[program];
    if (!stored?.installations.some((item) => same(item.executable, executable)))
      throw new Error(`${executable} no es una instalación detectada de ${program === 'sap2000' ? 'SAP2000' : program.toUpperCase()}.`);
    await this.write({ ...store, [program]: { ...stored, selected: executable } });
  }

  /** The executable to open for the program, while it is still installed; otherwise the registered one opens. */
  public async executable(program: CsiProgram): Promise<string | undefined> {
    const chosen = (await this.read())[program]?.selected;
    return chosen && existsSync(chosen) ? chosen : undefined;
  }

  private async scan(program: CsiProgram): Promise<CsiInstallation[]> {
    const { folder: named, executable: exe, progId } = PROGRAMS[program], found: CsiInstallation[] = [];
    for (const root of this.roots) {
      const folder = join(root, 'Computers and Structures');
      if (!existsSync(folder)) continue;
      for (const name of readdirSync(folder)) {
        const executable = join(folder, name, exe);
        if (named.test(name) && existsSync(executable) && !found.some((item) => same(item.executable, executable))) found.push({ name, executable });
      }
    }
    const registered = await this.registered(progId);
    if (registered && existsSync(registered) && !found.some((item) => same(item.executable, registered)))
      found.push({ name: dirname(registered).split(/[\\/]/).pop() ?? registered, executable: registered });
    return found.sort((a, b) => version(b.name) - version(a.name));
  }

  private shown(store: Store): Record<CsiProgram, CsiInstallations> {
    const one = (stored: Stored | undefined): CsiInstallations => ({ installations: stored?.installations ?? [], ...(stored?.selected ? { selected: stored.selected } : {}) });
    return { etabs: one(store.etabs), sap2000: one(store.sap2000), safe: one(store.safe) };
  }

  private async read(): Promise<Store> {
    try {
      const value = JSON.parse(await readFile(this.file, 'utf8')) as Record<string, unknown>;
      const store: Store = {};
      for (const program of CSI_PROGRAMS) {
        const stored = value[program] as Partial<Stored> | undefined;
        if (!stored || !Array.isArray(stored.installations)) continue;
        store[program] = { installations: stored.installations.filter(isInstallation), ...(typeof stored.selected === 'string' ? { selected: stored.selected } : {}) };
      }
      return store;
    } catch {
      return {};
    }
  }

  private async write(store: Store): Promise<void> {
    await mkdir(dirname(this.file), { recursive: true });
    await writeFile(this.file, `${JSON.stringify(store, null, 2)}\n`, 'utf8');
  }
}

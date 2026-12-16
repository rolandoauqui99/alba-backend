import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { RecentProject, RecentProjectEntry } from '../shared/contracts.js';

/** How many projects the start screen remembers. */
const KEEP = 12;

/**
 * The projects opened or saved last, newest first, kept in a file of the user's data: where each is, its name, when,
 * and the small drawing of its plan. Whether each file still exists is checked when they are listed, never stored.
 */
export class RecentProjectsService {
  public constructor(private readonly file: string) { }

  public async list(): Promise<RecentProject[]> {
    const entries = await this.read();
    return Promise.all(entries.map(async (entry) => ({ ...entry, exists: await access(entry.path).then(() => true, () => false) })));
  }

  /** The folder of the project opened or saved last that is still there: where the file dialogs start. */
  public async lastFolder(): Promise<string | undefined> {
    for (const entry of await this.read()) {
      const folder = dirname(entry.path);
      if (await access(folder).then(() => true, () => false)) return folder;
    }
    return undefined;
  }

  public async remember(entry: Omit<RecentProjectEntry, 'openedAt'>): Promise<void> {
    if (!entry.path.trim()) return;
    const entries = (await this.read()).filter((item) => !samePath(item.path, entry.path));
    await this.write([{ ...entry, openedAt: new Date().toISOString() }, ...entries].slice(0, KEEP));
  }

  public async forget(path: string): Promise<void> {
    await this.write((await this.read()).filter((item) => !samePath(item.path, path)));
  }

  private async read(): Promise<RecentProjectEntry[]> {
    try {
      const value = JSON.parse(await readFile(this.file, 'utf8')) as unknown;
      return Array.isArray(value) ? value.filter(isEntry) : [];
    } catch { return []; }
  }

  private async write(entries: readonly RecentProjectEntry[]): Promise<void> {
    await mkdir(dirname(this.file), { recursive: true });
    await writeFile(this.file, `${JSON.stringify(entries, null, 2)}\n`, 'utf8');
  }
}

/** Windows paths: one file whatever the case or the slashes. */
const samePath = (a: string, b: string) => a.replace(/\//g, '\\').toLowerCase() === b.replace(/\//g, '\\').toLowerCase();
const isEntry = (value: unknown): value is RecentProjectEntry => {
  const item = value as Partial<RecentProjectEntry> | null;
  return !!item && typeof item.path === 'string' && typeof item.name === 'string' && typeof item.openedAt === 'string' && (item.thumbnail === undefined || typeof item.thumbnail === 'string');
};

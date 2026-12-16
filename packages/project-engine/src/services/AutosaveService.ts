import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

/**
 * The project of the last session, kept in a file of the user's data so that it survives a restart: written off the
 * window's thread, whole or not at all (a temporary file renamed over the last one), and only the newest of the
 * writes that arrive while one is under way. The files the engineer saves remain the durable record.
 */
export class AutosaveService {
  private writing: Promise<void> | undefined;
  private next: unknown;
  private waiting = false;

  public constructor(private readonly file: string) { }

  /** What was kept, or undefined when nothing was or it cannot be read. */
  public async read(): Promise<unknown> {
    try { return JSON.parse(await readFile(this.file, 'utf8')) as unknown; }
    catch { return undefined; }
  }

  /** Keeps the document; resolves once it, or a newer one, is on disk. */
  public write(document: unknown): Promise<void> {
    this.next = document;
    if (this.writing) { this.waiting = true; return this.writing; }
    this.writing = this.drain().finally(() => { this.writing = undefined; });
    return this.writing;
  }

  private async drain(): Promise<void> {
    do {
      this.waiting = false;
      const text = JSON.stringify(this.next), temporary = `${this.file}.tmp`;
      await mkdir(dirname(this.file), { recursive: true });
      await writeFile(temporary, text, 'utf8');
      await rename(temporary, this.file);
    } while (this.waiting);
  }
}

import { readFile, writeFile } from 'node:fs/promises';

/** Project documents are plain JSON; the renderer owns their schema and validation. */
export class ProjectFileService {
  public async read(path: string): Promise<unknown> {
    return JSON.parse((await readFile(path, 'utf8')).replace(/^﻿/, '')) as unknown;
  }

  public async write(path: string, document: unknown): Promise<void> {
    await writeFile(path, `${JSON.stringify(document, null, 2)}\n`, 'utf8');
  }
}

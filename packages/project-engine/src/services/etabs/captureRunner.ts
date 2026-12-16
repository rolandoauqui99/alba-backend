import { spawn } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

/**
 * Runs a capture of ETABS with the PowerShell of Windows: its script, the lines of what it is to take, and what to do with
 * each line it writes. Asked to stop, it is told so and ends by itself, leaving ETABS as it was.
 */
export async function runCapture(folder: string, script: string, list: { name: string; lines: readonly string[] }, onLine: (line: string) => void, signal: AbortSignal): Promise<void> {
  const file = join(folder, 'capture.ps1'), asked = join(folder, 'list.txt'), stop = join(folder, 'stop');
  // The PowerShell of Windows takes a script for UTF-8 only by its mark; the list is read as UTF-8 without it.
  await Promise.all([writeFile(file, `﻿${script}`, 'utf8'), writeFile(asked, list.lines.join('\r\n'), 'utf8')]);
  const ask = () => void writeFile(stop, '').catch(() => undefined);
  signal.addEventListener('abort', ask);
  if (signal.aborted) ask();
  try {
    await new Promise<void>((resolve, reject) => {
      const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', file, `-${list.name}`, asked, '-Folder', folder, '-Stop', stop], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
      const lines = createInterface({ input: child.stdout });
      lines.on('line', onLine);
      child.on('error', reject);
      let closed = 0;
      const done = () => { if (++closed === 2) resolve(); };
      child.on('exit', done);
      lines.on('close', done);
    });
  } finally { signal.removeEventListener('abort', ask); }
}

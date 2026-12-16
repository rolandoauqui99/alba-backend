import { open, readdir } from 'node:fs/promises';
import { join } from 'node:path';

/** Where Windows keeps the fonts installed: for every user, and for this one. */
function fontFolders(): string[] {
  return [process.env.WINDIR && join(process.env.WINDIR, 'Fonts'), process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, 'Microsoft', 'Windows', 'Fonts')]
    .filter((folder): folder is string => !!folder);
}

/** A part of a file, read where it is. */
async function bytesAt(file: Awaited<ReturnType<typeof open>>, position: number, length: number): Promise<Buffer> {
  const buffer = Buffer.alloc(length);
  const { bytesRead } = await file.read(buffer, 0, length, position);
  return buffer.subarray(0, bytesRead);
}

/** UTF-16 big endian, as the Windows names of a font are written. */
const utf16be = (bytes: Buffer) => { const swapped = Buffer.from(bytes); swapped.swap16(); return swapped.toString('utf16le'); };

/**
 * The family a font file names itself with, read from its table of names: the typographic family where it gives one,
 * else its family; in English, as Windows writes it. Undefined for a file that is not a font this reads.
 */
async function fontFamily(path: string): Promise<string | undefined> {
  const file = await open(path, 'r');
  try {
    let start = 0;
    const head = await bytesAt(file, 0, 12);
    // A collection: its first font.
    if (head.toString('latin1', 0, 4) === 'ttcf') start = (await bytesAt(file, 12, 4)).readUInt32BE(0);
    const offsets = await bytesAt(file, start, 12);
    if (offsets.length < 12) return undefined;
    const tables = offsets.readUInt16BE(4), directory = await bytesAt(file, start + 12, tables * 16);
    let nameAt = -1, nameLength = 0;
    for (let at = 0; at + 16 <= directory.length; at += 16) {
      if (directory.toString('latin1', at, at + 4) === 'name') { nameAt = directory.readUInt32BE(at + 8); nameLength = directory.readUInt32BE(at + 12); break; }
    }
    if (nameAt < 0 || nameLength > 1 << 20) return undefined;
    const names = await bytesAt(file, nameAt, nameLength);
    const count = names.readUInt16BE(2), strings = names.readUInt16BE(4);
    const found = new Map<number, string>();
    for (let record = 0; record < count; record += 1) {
      const at = 6 + record * 12;
      if (at + 12 > names.length) break;
      const platform = names.readUInt16BE(at), language = names.readUInt16BE(at + 4), id = names.readUInt16BE(at + 6);
      const length = names.readUInt16BE(at + 8), offset = names.readUInt16BE(at + 10);
      if (platform !== 3 || language !== 0x0409 || (id !== 1 && id !== 16) || found.has(id)) continue;
      found.set(id, utf16be(names.subarray(strings + offset, strings + offset + length)));
    }
    return (found.get(16) ?? found.get(1))?.trim() || undefined;
  } catch { return undefined; } finally { await file.close(); }
}

let listed: Promise<string[]> | undefined;
/** The font families installed on this computer, by name, each once; read once. */
export function installedFontFamilies(): Promise<string[]> {
  listed ??= (async () => {
    const families = new Set<string>();
    for (const folder of fontFolders()) {
      const files = await readdir(folder).catch(() => [] as string[]);
      for (const name of files.filter((file) => /\.(ttf|otf|ttc)$/i.test(file))) {
        const family = await fontFamily(join(folder, name));
        if (family) families.add(family);
      }
    }
    return [...families].sort((a, b) => a.localeCompare(b, 'es'));
  })();
  return listed;
}

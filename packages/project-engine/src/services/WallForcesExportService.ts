import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { CardsReport, WallForcesExport } from '../shared/contracts.js';

type Figures = Extract<WallForcesExport, { format: 'png' }>['figures'];

/** A report of cards in a Word file. What writes it is loaded only when one is asked for. */
export async function writeCardsWord(path: string, { name, cards, summaries }: CardsReport): Promise<void> {
  const { cardsWord } = await import('@app-alba/report-word/reports/cards/cardsWord');
  await writeFile(path, await cardsWord(name, cards, summaries));
}

/** Where each diagram goes in a folder: named after its wall, no two with the same name. */
export function wallForcesImagePaths(folder: string, figures: Figures): string[] {
  const taken = new Set<string>();
  return figures.map(({ title }) => {
    const base = title.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'Muro';
    let name = base;
    for (let copy = 2; taken.has(name.toLowerCase()); copy++) name = `${base} (${copy})`;
    taken.add(name.toLowerCase());
    return join(folder, `${name}.png`);
  });
}

export async function writeWallForcesImages(paths: readonly string[], figures: Figures): Promise<void> {
  for (const [index, { png }] of figures.entries()) await writeFile(paths[index]!, png);
}

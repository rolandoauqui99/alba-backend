import type { Selection } from '../project/workspaceStore.js';

/** A word that may name an element: letters and digits together, as M3X, C34, L11 or 52B. */
const WORD = /[A-Za-zÁÉÍÓÚÑáéíóúñ0-9][A-Za-zÁÉÍÓÚÑáéíóúñ0-9-]*/g;
const named = (word: string) => /\d/.test(word) && /[A-Za-z]/.test(word);

/** A message cut where it names an element of the plan: plain text, and the names with where they lead. */
export type MessagePart = string | { name: string; levelId: string | undefined; selection: NonNullable<Selection> };

/**
 * A message with the names it holds of the elements of the plan: on the level it names, as N2 in "N2/M3X/edge", or else
 * on the level in view. The names of levels are left as text.
 */
export function messageParts(message: string, levels: readonly string[], activeLevel: string | undefined, namesOn: (levelId: string | undefined) => ReadonlyMap<string, NonNullable<Selection>>): MessagePart[] {
  const words = [...message.matchAll(WORD)], levelSet = new Set(levels.map((level) => level.toLowerCase()));
  const levelId = levels.find((level) => words.some((word) => word[0].toLowerCase() === level.toLowerCase())) ?? activeLevel, names = namesOn(levelId);
  const parts: MessagePart[] = [];
  let at = 0;
  for (const word of words) {
    const text = word[0], selection = named(text) && !levelSet.has(text.toLowerCase()) ? names.get(text.toLowerCase()) : undefined;
    if (!selection) continue;
    if (word.index > at) parts.push(message.slice(at, word.index));
    parts.push({ name: text, levelId, selection });
    at = word.index + text.length;
  }
  if (at < message.length) parts.push(message.slice(at));
  return parts;
}


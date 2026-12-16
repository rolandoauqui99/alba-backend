import { Packer } from 'docx';
import { CardsWordComposer, type Card, type CardTable } from './CardsWordComposer.js';

/** The Word file with a card for each element and, before them, the tables of all of them, ready to be written. */
export const cardsWord = (title: string, cards: readonly Card[], summaries: readonly CardTable[] = []): Promise<Uint8Array> =>
  Packer.toBuffer(new CardsWordComposer().compose(title, cards, summaries));

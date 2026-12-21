/**
 * Mazzi filtrati (come in Anki): un mazzo temporaneo riempito con le carte di una ricerca.
 *
 * Le carte vengono "prestate": `deckId` diventa il mazzo filtrato e `originalDeckId` ricorda
 * il mazzo di casa. Svuotando il mazzo (o eliminandolo) tornano a casa.
 * Nel mazzo filtrato tutte le carte si possono studiare subito (anche i ripassi non ancora scaduti)
 * e i limiti giornalieri non valgono. Con `reschedule` le risposte aggiornano la programmazione e
 * una carta torna a casa appena esce dall'apprendimento; senza, si studia in "ripasso veloce".
 */
import { db, hlcNow } from '../db/db';
import { CardState, type Card, type Deck, type DeckFilter, type FilterOrder, type Note } from '../db/types';
import { createDeck } from '../lib/decks';
import { dayStartHour } from '../lib/settings';
import { studyDay } from '../lib/counts';
import { seeded } from '../study/scheduler';
import { revlogDaysNeeded, parseQuery, searchCards } from './search';

const DAY = 86_400_000;

export const FILTER_ORDERS: { id: FilterOrder; label: string }[] = [
  { id: 'due', label: 'Prima le più scadute' },
  { id: 'random', label: 'Casuale' },
  { id: 'added', label: 'Ordine di inserimento' },
  { id: 'lapses', label: 'Prima quelle con più errori' },
];

export const isFiltered = (d: Deck | undefined | null): boolean => !!d?.filter;

/** Riporta a casa le carte di un mazzo filtrato. Restituisce quante. */
export async function emptyFiltered(deckId: string): Promise<number> {
  return db.transaction('rw', db.cards, async () => {
    const cards = await db.cards.where('deckId').equals(deckId).toArray();
    let n = 0;
    for (const c of cards) {
      if (!c.originalDeckId) continue;
      await db.cards.update(c.id, { deckId: c.originalDeckId, originalDeckId: null, updatedAt: hlcNow() });
      n++;
    }
    return n;
  });
}

function orderCards(cards: Card[], order: FilterOrder, notes: Map<string, Note>, now: number): Card[] {
  const list = [...cards];
  switch (order) {
    case 'random':
      list.sort((a, b) => seeded(a.id + now) - seeded(b.id + now));
      break;
    case 'added':
      list.sort((a, b) => (notes.get(a.noteId)?.createdAt ?? 0) - (notes.get(b.noteId)?.createdAt ?? 0) || a.ord - b.ord);
      break;
    case 'lapses':
      list.sort((a, b) => b.lapses - a.lapses || a.due - b.due);
      break;
    default:
      // ripassi più scaduti prima, poi le nuove nell'ordine di inserimento
      list.sort((a, b) => {
        const an = a.state === CardState.New;
        const bn = b.state === CardState.New;
        if (an !== bn) return an ? 1 : -1;
        return an ? a.newPosition - b.newPosition : a.due - b.due;
      });
  }
  return list;
}

/**
 * Ricostruisce il mazzo filtrato: svuota e lo riempie di nuovo con le carte della ricerca
 * (escluse sospese, sepolte e quelle già in un altro mazzo filtrato). Restituisce quante carte contiene.
 */
export async function rebuildFiltered(deckId: string, now = Date.now()): Promise<number> {
  const deck = await db.decks.get(deckId);
  if (!deck?.filter) throw new Error('Non è un mazzo filtrato');
  await emptyFiltered(deckId);
  const f = deck.filter;
  const ast = parseQuery(f.query);
  const days = revlogDaysNeeded(ast);
  const [decks, cards, notes, logs] = await Promise.all([
    db.decks.toArray(),
    db.cards.toArray(),
    db.notes.toArray(),
    days ? db.revlog.where('ts').aboveOrEqual(now - (days + 1) * DAY).toArray() : Promise.resolve([]),
  ]);
  const noteMap = new Map(notes.map((n) => [n.id, n]));
  const filteredIds = new Set(decks.filter((d) => d.filter && !d.deletedAt).map((d) => d.id));
  const dsh = dayStartHour();
  const today = studyDay(now, dsh);
  const found = searchCards(f.query, { cards, notes: noteMap, decks, logs, now, dayStartHour: dsh }).filter(
    (c) => !c.suspended && !(c.buriedUntil != null && c.buriedUntil > today) && !c.originalDeckId && !filteredIds.has(c.deckId),
  );
  const chosen = orderCards(found, f.order ?? 'due', noteMap, now).slice(0, Math.max(1, f.limit));
  await db.transaction('rw', db.cards, async () => {
    for (const c of chosen) await db.cards.update(c.id, { deckId, originalDeckId: c.deckId, updatedAt: hlcNow() });
  });
  return chosen.length;
}

/** Crea un mazzo filtrato (in radice) e lo riempie. */
export async function createFiltered(name: string, filter: DeckFilter): Promise<{ deck: Deck; count: number }> {
  const deck = await createDeck(name, null, { icon: 'filter' });
  await db.decks.update(deck.id, { filter, updatedAt: hlcNow() });
  const count = await rebuildFiltered(deck.id);
  return { deck: { ...deck, filter }, count };
}

/** Cambia la ricerca o le opzioni e ricostruisce. */
export async function updateFilter(deckId: string, filter: DeckFilter): Promise<number> {
  await db.decks.update(deckId, { filter, updatedAt: hlcNow() });
  return rebuildFiltered(deckId);
}

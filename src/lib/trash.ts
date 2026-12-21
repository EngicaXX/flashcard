/**
 * Cestino: mazzi e carte eliminati restano recuperabili per 30 giorni.
 *
 * Gli elementi eliminati con un'unica azione condividono un "lotto" (`trashBatch`), che si
 * ripristina tutto insieme. Eliminando definitivamente (o dopo 30 giorni) il record resta come
 * "lapide" senza contenuto, con lotto PURGED: così la sincronizzazione lo cancella anche sugli
 * altri dispositivi invece di farlo ricomparire.
 */
import { db, hlcNow } from '../db/db';
import type { Deck, Note } from '../db/types';
import { createDeck, restoreBatch } from './decks';
import { deckPaths } from './deckTree';

export const TRASH_DAYS = 30;
export const PURGED = 'eliminato';
const DAY = 86_400_000;

export interface TrashEntry {
  batch: string;
  /** momento dell'eliminazione */
  at: number;
  decks: Deck[];
  notes: Note[];
  /** carte coinvolte */
  cards: number;
  /** eliminazione fatta da un ripristino di backup */
  fromRestore: boolean;
  /** percorso completo dei mazzi (per l'etichetta) */
  deckNames: string[];
}

/** Elenco del cestino, dal più recente. */
export async function listTrash(): Promise<TrashEntry[]> {
  const [decks, notes, cards] = await Promise.all([
    db.decks.filter((d) => !!d.deletedAt && !!d.trashBatch && d.trashBatch !== PURGED).toArray(),
    db.notes.filter((n) => !!n.deletedAt && !!n.trashBatch && n.trashBatch !== PURGED).toArray(),
    db.cards.filter((c) => !!c.deletedAt && !!c.trashBatch && c.trashBatch !== PURGED).toArray(),
  ]);
  const all = await db.decks.toArray();
  // i percorsi includono i mazzi eliminati, che non sono più nell'albero vivo
  const paths = deckPaths(all.map((d) => ({ ...d, deletedAt: null })));
  const map = new Map<string, TrashEntry>();
  const entry = (batch: string, at: number) => {
    let e = map.get(batch);
    if (!e) map.set(batch, (e = { batch, at, decks: [], notes: [], cards: 0, fromRestore: batch.startsWith('ripristino-'), deckNames: [] }));
    e.at = Math.max(e.at, at);
    return e;
  };
  for (const d of decks) entry(d.trashBatch!, d.deletedAt!).decks.push(d);
  for (const n of notes) entry(n.trashBatch!, n.deletedAt!).notes.push(n);
  for (const c of cards) entry(c.trashBatch!, c.deletedAt!).cards++;
  for (const e of map.values()) {
    // solo i mazzi "in cima" all'eliminazione (non i loro sottomazzi)
    const ids = new Set(e.decks.map((d) => d.id));
    e.deckNames = e.decks.filter((d) => !d.parentId || !ids.has(d.parentId)).map((d) => paths.get(d.id) ?? d.name);
  }
  return [...map.values()].filter((e) => e.decks.length || e.notes.length).sort((a, b) => b.at - a.at);
}

/**
 * Ripristina un lotto. Le carte il cui mazzo non esiste più finiscono nel mazzo "Ripristinate".
 */
export async function restoreEntry(batch: string): Promise<number> {
  const cardIds = (await db.cards.where('trashBatch').equals(batch).toArray()).map((c) => c.id);
  await restoreBatch(batch);
  const decks = await db.decks.toArray();
  const alive = new Set(decks.filter((d) => !d.deletedAt).map((d) => d.id));
  const orphans = (await db.cards.bulkGet(cardIds)).filter((c) => c && !c.deletedAt && !alive.has(c.deckId));
  if (orphans.length) {
    const existing = decks.find((d) => !d.deletedAt && !d.parentId && d.name === 'Ripristinate' && !d.filter);
    const target = existing ?? (await createDeck('Ripristinate', null, { description: 'Carte ripristinate dal cestino il cui mazzo era stato eliminato.' }));
    await db.transaction('rw', db.cards, async () => {
      for (const c of orphans) await db.cards.update(c!.id, { deckId: target.id, originalDeckId: null, updatedAt: hlcNow() });
    });
  }
  return cardIds.length;
}

/** Elimina definitivamente un lotto (lascia solo le lapidi per la sincronizzazione). */
export async function purgeBatch(batch: string): Promise<void> {
  await db.transaction('rw', db.decks, db.notes, db.cards, async () => {
    for (const d of await db.decks.where('trashBatch').equals(batch).toArray()) {
      await db.decks.update(d.id, { trashBatch: PURGED, description: '', filter: null, updatedAt: hlcNow() });
    }
    for (const n of await db.notes.where('trashBatch').equals(batch).toArray()) {
      await db.notes.update(n.id, { trashBatch: PURGED, fields: {}, options: [], personal: '', source: '', tags: [], srcHash: null, updatedAt: hlcNow() });
    }
    for (const c of await db.cards.where('trashBatch').equals(batch).toArray()) {
      await db.cards.update(c.id, { trashBatch: PURGED, updatedAt: hlcNow() });
    }
  });
}

/** Elimina definitivamente ciò che è nel cestino da più di 30 giorni. Restituisce quanti lotti. */
export async function purgeExpired(now = Date.now()): Promise<number> {
  const old = (await listTrash()).filter((e) => now - e.at > TRASH_DAYS * DAY);
  for (const e of old) await purgeBatch(e.batch);
  return old.length;
}

/** Svuota tutto il cestino. */
export async function emptyTrash(): Promise<number> {
  const all = await listTrash();
  for (const e of all) await purgeBatch(e.batch);
  return all.length;
}

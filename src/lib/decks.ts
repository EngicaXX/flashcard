/**
 * Operazioni sui mazzi che scrivono nel database.
 * Ogni modifica aggiorna `updatedAt` (HLC) così la sync sa cosa inviare.
 */
import { db, hlcNow } from '../db/db';
import { newId } from '../db/hlc';
import { CardState, type Card, type Deck } from '../db/types';
import {
  canMove,
  cleanName,
  descendantIds,
  findChild,
  liveDecks,
  splitPath,
  uniqueSiblingName,
} from './deckTree';

export type DeckPatch = Partial<Pick<Deck, 'description' | 'color' | 'icon' | 'presetId' | 'collapsed'>>;

function blankDeck(name: string, parentId: string | null): Deck {
  return {
    id: newId(),
    updatedAt: hlcNow(),
    deletedAt: null,
    trashBatch: null,
    name,
    parentId,
    description: '',
    color: '',
    icon: '',
    presetId: null,
    collapsed: false,
    createdAt: Date.now(),
    filter: null,
  };
}

/** Crea un mazzo con un singolo nome sotto `parentId`. Se il nome contiene "::" crea l'intero percorso. */
export async function createDeck(name: string, parentId: string | null = null, extra: DeckPatch = {}): Promise<Deck> {
  if (name.includes('::')) {
    let parent = parentId;
    const parts = splitPath(name);
    if (parts.length === 0) throw new Error('Il nome del mazzo non può essere vuoto');
    let last: Deck | undefined;
    for (let i = 0; i < parts.length; i++) {
      const isLast = i === parts.length - 1;
      if (isLast) {
        last = await createDeck(parts[i], parent, extra);
      } else {
        last = await ensureChild(parent, parts[i]);
        parent = last.id;
      }
    }
    return last!;
  }
  const clean = cleanName(name);
  if (!clean) throw new Error('Il nome del mazzo non può essere vuoto');
  return db.transaction('rw', db.decks, async () => {
    const all = await db.decks.toArray();
    if (parentId && all.find((d) => d.id === parentId)?.filter) throw new Error('Un mazzo filtrato non può avere sottomazzi');
    const deck = { ...blankDeck(uniqueSiblingName(all, parentId, clean), parentId), ...extra };
    await db.decks.add(deck);
    return deck;
  });
}

async function ensureChild(parentId: string | null, name: string): Promise<Deck> {
  return db.transaction('rw', db.decks, async () => {
    const all = await db.decks.toArray();
    const found = findChild(all, parentId, cleanName(name));
    if (found) return found;
    const deck = blankDeck(cleanName(name), parentId);
    await db.decks.add(deck);
    return deck;
  });
}

/**
 * Trova o crea il mazzo indicato da un percorso completo "A::B::C"
 * (usato dall'import: i sottomazzi mancanti si creano da soli).
 */
export async function ensureDeckPath(path: string): Promise<Deck> {
  const parts = splitPath(path);
  if (parts.length === 0) throw new Error('Percorso di mazzo vuoto');
  let parent: string | null = null;
  let deck: Deck | undefined;
  for (const p of parts) {
    deck = await ensureChild(parent, p);
    parent = deck.id;
  }
  return deck!;
}

export async function renameDeck(id: string, name: string): Promise<void> {
  const clean = cleanName(name);
  if (!clean) throw new Error('Il nome del mazzo non può essere vuoto');
  await db.transaction('rw', db.decks, async () => {
    const all = await db.decks.toArray();
    const deck = all.find((d) => d.id === id);
    if (!deck) throw new Error('Mazzo non trovato');
    const unique = uniqueSiblingName(all, deck.parentId, clean, id);
    await db.decks.update(id, { name: unique, updatedAt: hlcNow() });
  });
}

export async function updateDeck(id: string, patch: DeckPatch): Promise<void> {
  await db.decks.update(id, { ...patch, updatedAt: hlcNow() });
}

export async function setCollapsed(id: string, collapsed: boolean): Promise<void> {
  await updateDeck(id, { collapsed });
}

/** Sposta un mazzo (con tutti i suoi sottomazzi) sotto un nuovo padre, o in radice con `null`. */
export async function moveDeck(id: string, newParentId: string | null): Promise<void> {
  await db.transaction('rw', db.decks, async () => {
    const all = await db.decks.toArray();
    const deck = all.find((d) => d.id === id);
    if (!deck) throw new Error('Mazzo non trovato');
    if ((deck.parentId ?? null) === newParentId) return;
    if (!canMove(all, id, newParentId)) throw new Error('Non puoi spostare un mazzo dentro se stesso, un suo sottomazzo o un mazzo filtrato');
    const name = uniqueSiblingName(all, newParentId, deck.name, id);
    await db.decks.update(id, { parentId: newParentId, name, updatedAt: hlcNow() });
    // Se il nuovo padre era chiuso lo apriamo, così si vede dove è finito il mazzo.
    if (newParentId) {
      const parent = all.find((d) => d.id === newParentId);
      if (parent?.collapsed) await db.decks.update(newParentId, { collapsed: false, updatedAt: hlcNow() });
    }
  });
}

/**
 * Duplica un mazzo con tutti i sottomazzi e le carte.
 * Le copie delle carte ripartono come "nuove" (i progressi restano solo sull'originale).
 */
export async function duplicateDeck(id: string): Promise<Deck> {
  return db.transaction('rw', db.decks, db.cards, db.notes, async () => {
    const all = await db.decks.toArray();
    const root = all.find((d) => d.id === id);
    if (!root) throw new Error('Mazzo non trovato');
    const ids = descendantIds(all, id);
    const idMap = new Map<string, string>(ids.map((old) => [old, newId()]));
    const now = Date.now();
    const newDecks: Deck[] = ids.map((old) => {
      const src = all.find((d) => d.id === old)!;
      const isRoot = old === id;
      return {
        ...src,
        id: idMap.get(old)!,
        updatedAt: hlcNow(),
        createdAt: now,
        parentId: isRoot ? src.parentId : idMap.get(src.parentId!)!,
        name: isRoot ? uniqueSiblingName(all, src.parentId, `${src.name} (copia)`) : src.name,
        deletedAt: null,
        trashBatch: null,
      };
    });
    await db.decks.bulkAdd(newDecks);

    const cards = (await db.cards.where('deckId').anyOf(ids).toArray()).filter((c) => !c.deletedAt);
    const noteIdMap = new Map<string, string>();
    for (const c of cards) if (!noteIdMap.has(c.noteId)) noteIdMap.set(c.noteId, newId());
    const notes = await db.notes.bulkGet([...noteIdMap.keys()]);
    const newNotes = notes
      .filter((n): n is NonNullable<typeof n> => !!n)
      .map((n) => ({
        ...n,
        id: noteIdMap.get(n.id)!,
        extId: null, // la copia non deve essere aggiornata da un reimport dell'originale
        updatedAt: hlcNow(),
        createdAt: now,
        modifiedAt: now,
      }));
    await db.notes.bulkAdd(newNotes);
    const newCards: Card[] = cards.map((c, i) => ({
      ...resetScheduling(c),
      id: newId(),
      noteId: noteIdMap.get(c.noteId)!,
      deckId: idMap.get(c.deckId)!,
      originalDeckId: null,
      newPosition: now + i,
      updatedAt: hlcNow(),
    }));
    await db.cards.bulkAdd(newCards);
    return newDecks[0];
  });
}

/** Riporta una carta allo stato "nuova". */
export function resetScheduling(c: Card): Card {
  return {
    ...c,
    state: CardState.New,
    due: 0,
    stability: 0,
    difficulty: 0,
    interval: 0,
    ease: 2.5,
    reps: 0,
    lapses: 0,
    step: 0,
    lastReview: null,
    suspended: false,
    buriedUntil: null,
    leech: false,
  };
}

/**
 * Sposta nel cestino un mazzo, i suoi sottomazzi e le loro carte.
 * Le note restano se hanno ancora carte vive altrove; altrimenti vanno anch'esse nel cestino.
 * Restituisce l'id del "lotto" per poter annullare.
 */
export async function trashDeck(id: string): Promise<string> {
  const batch = newId();
  const now = Date.now();
  await db.transaction('rw', db.decks, db.cards, db.notes, async () => {
    const all = await db.decks.toArray();
    const ids = descendantIds(all, id);
    for (const deckId of ids) {
      await db.decks.update(deckId, { deletedAt: now, trashBatch: batch, updatedAt: hlcNow() });
    }
    const filtered = new Set(all.filter((d) => ids.includes(d.id) && d.filter).map((d) => d.id));
    const inDecks = (await db.cards.where('deckId').anyOf(ids).toArray()).filter((c) => !c.deletedAt);
    // carte prestate a un mazzo filtrato: se il mazzo di casa viene eliminato, vanno nel cestino anche loro
    const lent = (await db.cards.toCollection().filter((c) => !c.deletedAt && !!c.originalDeckId && ids.includes(c.originalDeckId)).toArray());
    const cards: Card[] = [];
    for (const c of [...inDecks, ...lent]) {
      if (cards.some((x) => x.id === c.id)) continue;
      // un mazzo filtrato eliminato restituisce le sue carte invece di cestinarle
      if (filtered.has(c.deckId) && c.originalDeckId && !ids.includes(c.originalDeckId)) {
        await db.cards.update(c.id, { deckId: c.originalDeckId, originalDeckId: null, updatedAt: hlcNow() });
        continue;
      }
      cards.push(c);
    }
    for (const c of cards) {
      await db.cards.update(c.id, { deletedAt: now, trashBatch: batch, updatedAt: hlcNow() });
    }
    const noteIds = [...new Set(cards.map((c) => c.noteId))];
    for (const noteId of noteIds) {
      const remaining = (await db.cards.where('noteId').equals(noteId).toArray()).filter((c) => !c.deletedAt);
      if (remaining.length === 0) {
        await db.notes.update(noteId, { deletedAt: now, trashBatch: batch, updatedAt: hlcNow() });
      }
    }
  });
  return batch;
}

/** Ripristina tutto ciò che è stato eliminato con un certo lotto (usato da "Annulla" e dal cestino). */
export async function restoreBatch(batch: string): Promise<void> {
  await db.transaction('rw', db.decks, db.cards, db.notes, async () => {
    const decks = await db.decks.where('trashBatch').equals(batch).toArray();
    const all = await db.decks.toArray();
    for (const d of decks) {
      // Se il padre non esiste più (es. eliminato a parte) il mazzo torna in radice.
      const parent = d.parentId ? all.find((p) => p.id === d.parentId) : null;
      const parentAlive = !d.parentId || (parent && (!parent.deletedAt || parent.trashBatch === batch));
      await db.decks.update(d.id, {
        deletedAt: null,
        trashBatch: null,
        parentId: parentAlive ? d.parentId : null,
        updatedAt: hlcNow(),
      });
    }
    for (const table of [db.cards, db.notes] as const) {
      const rows = await table.where('trashBatch').equals(batch).toArray();
      for (const r of rows) await table.update(r.id, { deletedAt: null, trashBatch: null, updatedAt: hlcNow() });
    }
  });
}

/** Mazzi vivi (comodo per i test). */
export async function getLiveDecks(): Promise<Deck[]> {
  return liveDecks(await db.decks.toArray());
}

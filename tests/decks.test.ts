import { beforeEach, describe, expect, it } from 'vitest';
import { _resetDbForTests, db } from '../src/db/db';
import { newId, hlcNow, parseHlc } from '../src/db/hlc';
import { CardState, type Card, type Deck, type Note } from '../src/db/types';
import {
  buildTree,
  canMove,
  descendantIds,
  flattenTree,
  fullNameOf,
  splitPath,
  uniqueSiblingName,
} from '../src/lib/deckTree';
import {
  createDeck,
  duplicateDeck,
  ensureDeckPath,
  getLiveDecks,
  moveDeck,
  renameDeck,
  restoreBatch,
  trashDeck,
} from '../src/lib/decks';
import { countOwn, rollUp, studyDay } from '../src/lib/counts';

let n = 0;
beforeEach(() => {
  _resetDbForTests(`test-${n++}`);
});

function deck(id: string, name: string, parentId: string | null = null): Deck {
  return {
    id,
    name,
    parentId,
    updatedAt: hlcNow(),
    description: '',
    color: '',
    icon: '',
    presetId: null,
    collapsed: false,
    createdAt: 0,
  };
}

function card(deckId: string, over: Partial<Card> = {}): Card {
  return {
    id: newId(),
    updatedAt: hlcNow(),
    noteId: over.noteId ?? newId(),
    ord: 0,
    deckId,
    state: CardState.New,
    due: 0,
    newPosition: 0,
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
    flag: 0,
    leech: false,
    ...over,
  };
}

function note(id: string): Note {
  return { id, updatedAt: hlcNow(), type: 'basic', fields: { front: 'F', back: 'B' }, tags: [], personal: '', source: '', createdAt: 0, modifiedAt: 0 };
}

describe('logica pura dell\'albero', () => {
  const decks = [deck('a', 'Medicina'), deck('b', 'Anatomia', 'a'), deck('c', 'Cuore', 'b'), deck('d', 'Storia'), deck('e', 'archivio')];

  it('costruisce l\'albero ordinato con nomi completi', () => {
    const tree = buildTree(decks);
    expect(tree.map((n) => n.deck.name)).toEqual(['archivio', 'Medicina', 'Storia']);
    const flat = flattenTree(tree);
    expect(flat.find((n) => n.deck.id === 'c')?.fullName).toBe('Medicina::Anatomia::Cuore');
    expect(flat.find((n) => n.deck.id === 'c')?.depth).toBe(2);
  });

  it('nasconde i figli dei rami compressi solo se richiesto', () => {
    const collapsed = decks.map((d) => (d.id === 'a' ? { ...d, collapsed: true } : d));
    expect(flattenTree(buildTree(collapsed), true).map((n) => n.deck.id)).toEqual(['e', 'a', 'd']);
    expect(flattenTree(buildTree(collapsed)).length).toBe(5);
  });

  it('ordina in modo naturale i numeri', () => {
    const t = buildTree([deck('1', 'Capitolo 10'), deck('2', 'Capitolo 2'), deck('3', 'Capitolo 1')]);
    expect(t.map((n) => n.deck.name)).toEqual(['Capitolo 1', 'Capitolo 2', 'Capitolo 10']);
  });

  it('esclude i mazzi nel cestino', () => {
    const t = buildTree([...decks.slice(0, 2), { ...decks[2], deletedAt: 1 }]);
    expect(flattenTree(t).map((n) => n.deck.id)).toEqual(['a', 'b']);
  });

  it('non permette di spostare un mazzo dentro un suo discendente', () => {
    expect(canMove(decks, 'a', 'c')).toBe(false);
    expect(canMove(decks, 'a', 'a')).toBe(false);
    expect(canMove(decks, 'c', 'd')).toBe(true);
    expect(canMove(decks, 'c', null)).toBe(true);
  });

  it('calcola discendenti e nomi completi', () => {
    expect(descendantIds(decks, 'a').sort()).toEqual(['a', 'b', 'c']);
    expect(fullNameOf(decks, 'c')).toBe('Medicina::Anatomia::Cuore');
  });

  it('divide i percorsi ignorando spazi e livelli vuoti', () => {
    expect(splitPath(' A :: B::::C ')).toEqual(['A', 'B', 'C']);
  });

  it('genera nomi unici tra fratelli', () => {
    expect(uniqueSiblingName(decks, 'a', 'anatomia')).toBe('anatomia (2)');
    expect(uniqueSiblingName(decks, 'a', 'Fisiologia')).toBe('Fisiologia');
  });

  it('non va in loop con dati corrotti (ciclo di padri)', () => {
    const cyc = [deck('x', 'X', 'y'), deck('y', 'Y', 'x')];
    expect(() => buildTree(cyc)).not.toThrow();
    expect(descendantIds(cyc, 'x').sort()).toEqual(['x', 'y']);
  });
});

describe('operazioni sul database', () => {
  it('crea percorsi gerarchici riusando i mazzi esistenti', async () => {
    const leaf = await createDeck('Medicina::Anatomia::Cuore');
    const again = await ensureDeckPath('medicina::Anatomia::Polmoni');
    const all = await getLiveDecks();
    expect(all.length).toBe(4);
    expect(fullNameOf(all, leaf.id)).toBe('Medicina::Anatomia::Cuore');
    expect(fullNameOf(all, again.id)).toBe('Medicina::Anatomia::Polmoni');
  });

  it('ensureDeckPath è idempotente', async () => {
    const a = await ensureDeckPath('Storia::Roma');
    const b = await ensureDeckPath('Storia::Roma');
    expect(a.id).toBe(b.id);
    expect((await getLiveDecks()).length).toBe(2);
  });

  it('rinomina evitando duplicati tra fratelli', async () => {
    await createDeck('Uno');
    const due = await createDeck('Due');
    await renameDeck(due.id, 'uno');
    expect((await db.decks.get(due.id))?.name).toBe('uno (2)');
  });

  it('sposta un mazzo con tutti i sottomazzi e rifiuta i cicli', async () => {
    const cuore = await createDeck('Medicina::Anatomia::Cuore');
    const storia = await createDeck('Storia');
    const all = await getLiveDecks();
    const anatomia = all.find((d) => d.name === 'Anatomia')!;
    await moveDeck(anatomia.id, storia.id);
    expect(fullNameOf(await getLiveDecks(), cuore.id)).toBe('Storia::Anatomia::Cuore');
    await expect(moveDeck(storia.id, cuore.id)).rejects.toThrow();
    await moveDeck(anatomia.id, null);
    expect(fullNameOf(await getLiveDecks(), cuore.id)).toBe('Anatomia::Cuore');
  });

  it('aggiorna updatedAt a ogni modifica', async () => {
    const d = await createDeck('X');
    await new Promise((r) => setTimeout(r, 2));
    await renameDeck(d.id, 'Y');
    const after = await db.decks.get(d.id);
    expect(after!.updatedAt > d.updatedAt).toBe(true);
    expect(parseHlc(after!.updatedAt).dev).toBeTruthy();
  });

  it('elimina nel cestino e annulla ripristinando tutto', async () => {
    const leaf = await createDeck('A::B');
    const root = (await getLiveDecks()).find((d) => d.name === 'A')!;
    await db.notes.add(note('n1'));
    await db.cards.add(card(leaf.id, { noteId: 'n1' }));
    const batch = await trashDeck(root.id);
    expect(await getLiveDecks()).toEqual([]);
    expect((await db.cards.toArray())[0].deletedAt).toBeTruthy();
    expect((await db.notes.get('n1'))?.deletedAt).toBeTruthy();
    await restoreBatch(batch);
    expect((await getLiveDecks()).length).toBe(2);
    expect((await db.cards.toArray())[0].deletedAt).toBeNull();
    expect((await db.notes.get('n1'))?.deletedAt).toBeNull();
  });

  it('non mette nel cestino una nota che ha ancora carte in altri mazzi', async () => {
    const a = await createDeck('A');
    const b = await createDeck('B');
    await db.notes.add(note('n1'));
    await db.cards.bulkAdd([card(a.id, { noteId: 'n1' }), card(b.id, { noteId: 'n1', ord: 1 })]);
    await trashDeck(a.id);
    expect((await db.notes.get('n1'))?.deletedAt ?? null).toBeNull();
  });

  it('duplica albero, note e carte con progressi azzerati', async () => {
    const leaf = await createDeck('A::B');
    const root = (await getLiveDecks()).find((d) => d.name === 'A')!;
    await db.notes.add({ ...note('n1'), extId: 'ext-1' });
    await db.cards.add(card(leaf.id, { noteId: 'n1', state: CardState.Review, reps: 5, interval: 10 }));
    const copy = await duplicateDeck(root.id);
    const all = await getLiveDecks();
    expect(all.length).toBe(4);
    expect(copy.name).toBe('A (copia)');
    const copyLeaf = all.find((d) => d.parentId === copy.id)!;
    const copied = await db.cards.where('deckId').equals(copyLeaf.id).toArray();
    expect(copied.length).toBe(1);
    expect(copied[0].state).toBe(CardState.New);
    expect(copied[0].noteId).not.toBe('n1');
    expect((await db.notes.get(copied[0].noteId))?.extId).toBeNull();
    // l'originale non è toccato
    expect((await db.cards.where('noteId').equals('n1').first())?.reps).toBe(5);
  });
});

describe('contatori', () => {
  it('somma i contatori dei sottomazzi e ignora sospese e future', () => {
    const now = new Date(2026, 11, 21, 12).getTime();
    const decks = [deck('a', 'A'), deck('b', 'B', 'a')];
    const cards = [
      card('a'),
      card('b'),
      card('b', { state: CardState.Review, due: now - 1000 }),
      card('b', { state: CardState.Review, due: now + 30 * 86400000 }),
      card('b', { state: CardState.Learning, due: now + 60000 }),
      card('b', { suspended: true }),
      card('b', { deletedAt: 5 }),
    ];
    const counts = rollUp(decks, countOwn(cards, now));
    expect(counts.get('b')).toEqual({ new: 1, learn: 1, review: 1, total: 5 });
    expect(counts.get('a')).toEqual({ new: 2, learn: 1, review: 1, total: 6 });
  });

  it('il giorno di studio cambia all\'ora di inizio (default 4:00)', () => {
    const before = new Date(2026, 11, 21, 3, 59).getTime();
    const after = new Date(2026, 11, 21, 4, 1).getTime();
    expect(studyDay(after) - studyDay(before)).toBe(1);
  });
});

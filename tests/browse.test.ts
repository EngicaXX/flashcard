import { beforeEach, describe, expect, it } from 'vitest';
import { _resetDbForTests, db, ensureSeed } from '../src/db/db';
import { createDeck, restoreBatch, trashDeck } from '../src/lib/decks';
import { createNote, emptyDraft, trashNote } from '../src/cards/model';
import { addTags, applyReplace, findDuplicates, previewReplace, removeTags, replaceInNote, restoreNotes, trashNotes } from '../src/browse/bulk';
import { createFiltered, emptyFiltered, rebuildFiltered } from '../src/browse/filtered';
import { buildQueue, limitedCounts } from '../src/study/queue';
import { StudySession } from '../src/study/session';
import { moveCards } from '../src/study/cardActions';
import { emptyTrash, listTrash, purgeBatch, purgeExpired, PURGED, restoreEntry } from '../src/lib/trash';
import { CardState } from '../src/db/types';
import { syncOnce } from '../src/sync/engine';
import { MemoryRemote } from '../src/sync/remote';

let k = 0;
beforeEach(async () => {
  _resetDbForTests(`browse-${k++}`);
  await ensureSeed();
});

const basic = (front: string, back = 'r') => ({ ...emptyDraft('basic'), fields: { front, back } });
const DAY = 86_400_000;

describe('operazioni in blocco', () => {
  it('aggiunge e toglie tag (con sotto-tag) e annulla', async () => {
    const d = await createDeck('A');
    const n1 = await createNote({ ...basic('uno'), tags: ['storia::roma'] }, d.id);
    const n2 = await createNote(basic('due'), d.id);
    const before = await addTags([n1.id, n2.id], ['esame', 'storia::roma']);
    expect(before.length).toBe(2);
    expect((await db.notes.get(n2.id))!.tags.sort()).toEqual(['esame', 'storia::roma'].sort());
    await removeTags([n1.id, n2.id], ['storia']);
    expect((await db.notes.get(n1.id))!.tags).toEqual(['esame']);
    await restoreNotes(before);
    expect((await db.notes.get(n1.id))!.tags).toEqual(['storia::roma']);
    expect((await db.notes.get(n2.id))!.tags).toEqual([]);
  });

  it('trova e sostituisci: testo letterale, regex, campi, cloze, annulla', async () => {
    const d = await createDeck('A');
    const a = await createNote(basic('Il prezzo è 5$ (circa)', 'Roma'), d.id);
    const c = await createNote({ ...emptyDraft('cloze'), fields: { text: 'Roma fu fondata nel {{c1::753}}', extra: '' } }, d.id);
    // testo con caratteri speciali, sostituzione letterale con $
    const r1 = replaceInNote((await db.notes.get(a.id))!, { find: '5$ (circa)', replace: '$5', field: 'all', regex: false, matchCase: false });
    expect(r1?.note.fields.front).toBe('Il prezzo è $5');
    // solo nella risposta
    expect(await previewReplace([a.id, c.id], { find: 'roma', replace: 'Milano', field: 'answer', regex: false, matchCase: false })).toEqual({ notes: 1, replacements: 1 });
    // regex che aggiunge una lacuna: la nota cloze riceve una carta in più
    const res = await applyReplace([c.id], { find: '(Roma)', replace: '{{c2::$1}}', field: 'question', regex: true, matchCase: true });
    expect(res.notes).toBe(1);
    expect((await db.cards.where('noteId').equals(c.id).filter((x) => !x.deletedAt).count())).toBe(2);
    // annulla: torna una sola lacuna
    await restoreNotes(res.before);
    expect((await db.notes.get(c.id))!.fields.text).toBe('Roma fu fondata nel {{c1::753}}');
    expect((await db.cards.where('noteId').equals(c.id).filter((x) => !x.deletedAt).count())).toBe(1);
    // un risultato non valido non viene salvato
    const bad = await applyReplace([a.id], { find: '.*', replace: '', field: 'question', regex: true, matchCase: false });
    expect(bad.failed).toBe(1);
    await expect(previewReplace([a.id], { find: '(', replace: '', field: 'all', regex: true, matchCase: false })).rejects.toThrow('non valida');
  });

  it('elimina più note con un solo lotto e trova i duplicati', async () => {
    const d = await createDeck('A');
    const n1 = await createNote(basic('Capitale della **Francia**?'), d.id);
    const n2 = await createNote(basic('capitale della francia'), d.id);
    const n3 = await createNote(basic('Altro'), d.id);
    const groups = findDuplicates(await db.notes.toArray());
    expect(groups.length).toBe(1);
    expect(groups[0].map((n) => n.id)).toEqual([n1.id, n2.id]);
    const batch = await trashNotes([n1.id, n3.id]);
    expect((await db.cards.filter((c) => !c.deletedAt).count())).toBe(1);
    await restoreBatch(batch);
    expect((await db.cards.filter((c) => !c.deletedAt).count())).toBe(3);
  });
});

describe('mazzi filtrati', () => {
  it('presta le carte, le rende studiabili subito, le restituisce', async () => {
    const d = await createDeck('Storia');
    const notes = [];
    for (let i = 0; i < 5; i++) notes.push(await createNote({ ...basic(`q${i}`), tags: i < 3 ? ['esame'] : [] }, d.id));
    const byNote = async (i: number) => (await db.cards.where('noteId').equals(notes[i].id).first())!;
    const cards = [await byNote(0), await byNote(1)];
    // una carta in ripasso tra 10 giorni (non scaduta)
    await db.cards.update(cards[0].id, { state: CardState.Review, due: Date.now() + 10 * DAY, interval: 10, stability: 10, lastReview: Date.now() - DAY });
    // una sospesa: resta esclusa
    await db.cards.update(cards[1].id, { suspended: true });

    const { deck: f, count } = await createFiltered('Esame', { query: 'tag:esame', limit: 50, reschedule: true });
    expect(count).toBe(2);
    const lent = await db.cards.where('deckId').equals(f.id).toArray();
    expect(lent.every((c) => c.originalDeckId === d.id)).toBe(true);

    // la carta non scaduta si studia lo stesso; nessun limite giornaliero
    const q = await buildQueue(f.id);
    expect(q.review.map((c) => c.id)).toContain(cards[0].id);
    expect(q.news.length).toBe(1);
    const counts = limitedCounts(await db.decks.toArray(), await db.cards.toArray(), new Map((await db.presets.toArray()).map((p) => [p.id, p])), [], Date.now());
    expect(counts.get(f.id)!.review).toBe(1);

    // rispondendo "Buono" al ripasso la carta torna a casa
    const s = await StudySession.start(f.id);
    const rev = await db.cards.get(cards[0].id);
    await s.answer(rev!, 3, 1000);
    const back = (await db.cards.get(cards[0].id))!;
    expect(back.deckId).toBe(d.id);
    expect(back.originalDeckId).toBeNull();
    const log = (await db.revlog.toArray())[0];
    expect(log.deckId).toBe(d.id);

    // un mazzo filtrato non può avere sottomazzi
    await expect(createDeck('Sotto', f.id)).rejects.toThrow('filtrato');

    // svuota: tutto torna a casa
    expect(await emptyFiltered(f.id)).toBe(1);
    expect((await db.cards.where('deckId').equals(d.id).count())).toBe(5);
    // ricostruisci
    expect(await rebuildFiltered(f.id)).toBe(2);
    // eliminare il mazzo filtrato restituisce le carte, non le cestina
    await trashDeck(f.id);
    expect((await db.cards.filter((c) => !c.deletedAt && c.deckId === d.id).count())).toBe(5);
  });

  it('spostare una carta prestata la toglie dal filtro', async () => {
    const a = await createDeck('A');
    const b = await createDeck('B');
    await createNote(basic('x'), a.id);
    const { deck: f } = await createFiltered('F', { query: '', limit: 10, reschedule: true });
    const c = (await db.cards.toArray())[0];
    expect(c.deckId).toBe(f.id);
    await moveCards([c.id], b.id);
    const moved = (await db.cards.get(c.id))!;
    expect(moved.deckId).toBe(b.id);
    expect(moved.originalDeckId).toBeNull();
  });
});

describe('cestino', () => {
  it('elenca, ripristina, elimina per sempre e scade dopo 30 giorni', async () => {
    const root = await createDeck('Medicina');
    const sub = await createDeck('Cuore', root.id);
    await createNote(basic('a'), sub.id);
    const solo = await createDeck('Solo');
    const n = await createNote(basic('singola'), solo.id);

    await trashDeck(root.id);
    await trashNote(n.id);
    let list = await listTrash();
    expect(list.length).toBe(2);
    const deckEntry = list.find((e) => e.decks.length)!;
    expect(deckEntry.deckNames).toEqual(['Medicina']);
    expect(deckEntry.decks.length).toBe(2);
    expect(deckEntry.cards).toBe(1);

    // ripristino di una carta il cui mazzo è stato eliminato a parte → mazzo "Ripristinate"
    await trashDeck(solo.id);
    const noteEntry = (await listTrash()).find((e) => e.notes.some((x) => x.id === n.id) && !e.decks.length)!;
    await restoreEntry(noteEntry.batch);
    const card = (await db.cards.where('noteId').equals(n.id).first())!;
    const home = (await db.decks.get(card.deckId))!;
    expect(home.name).toBe('Ripristinate');
    expect(card.deletedAt).toBeNull();

    // eliminazione definitiva: resta solo la lapide
    await purgeBatch(deckEntry.batch);
    const tomb = (await db.notes.toArray()).find((x) => x.trashBatch === PURGED)!;
    expect(tomb.fields).toEqual({});
    list = await listTrash();
    expect(list.some((e) => e.batch === deckEntry.batch)).toBe(false);

    // scadenza: dopo 30 giorni
    expect(await purgeExpired(Date.now() + 10 * DAY)).toBe(0);
    expect(await purgeExpired(Date.now() + 31 * DAY)).toBe(list.length);
    expect(await listTrash()).toEqual([]);
    expect(await emptyTrash()).toBe(0);
  });

  it('una carta eliminata per sempre non ricompare con la sincronizzazione', async () => {
    const remote = new MemoryRemote();
    const d = await createDeck('A');
    const n = await createNote(basic('da eliminare'), d.id);
    await syncOnce({ db, deviceId: 'pc', remote });
    const batch = await trashNote(n.id);
    await purgeBatch(batch);
    await syncOnce({ db, deviceId: 'pc', remote });
    expect((await db.notes.get(n.id))!.trashBatch).toBe(PURGED);
    expect(await listTrash()).toEqual([]);
  });
});

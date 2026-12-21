import { beforeEach, describe, expect, it } from 'vitest';
import { _resetDbForTests, db, ensureSeed, DEFAULT_PRESET_ID } from '../src/db/db';
import { createDeck, updateDeck } from '../src/lib/decks';
import { createNote, emptyDraft } from '../src/cards/model';
import { StudySession } from '../src/study/session';
import { buildQueue, limitedCounts } from '../src/study/queue';
import { CardState } from '../src/db/types';
import { newId } from '../src/db/hlc';

let n = 0;
const NOW = new Date(2026, 11, 21, 15, 0, 0).getTime();
beforeEach(async () => {
  _resetDbForTests(`session-${n++}`);
  await ensureSeed();
});

const basic = (i: number) => ({ ...emptyDraft('basic'), fields: { front: `q${i}`, back: `a${i}` } });

async function deckWith(name: string, count: number, parentId: string | null = null) {
  const d = await createDeck(name, parentId);
  for (let i = 0; i < count; i++) await createNote(basic(i), d.id);
  return d;
}

describe('coda di studio', () => {
  it('applica il limite di nuove al giorno, anche dei sottomazzi', async () => {
    const root = await deckWith('Medicina', 15);
    const child = await deckWith('Anatomia', 15, root.id);
    // il sottomazzo ha un limite proprio più basso
    const pid = newId();
    await db.presets.put({ ...(await db.presets.get(DEFAULT_PRESET_ID))!, id: pid, name: 'Poche', newPerDay: 5 });
    await updateDeck(child.id, { presetId: pid });
    const q = await buildQueue(root.id, NOW);
    expect(q.news.length).toBe(20);
    expect(q.news.filter((c) => c.deckId === child.id).length).toBeLessThanOrEqual(5);
    const qc = await buildQueue(child.id, NOW);
    expect(qc.news.length).toBe(5);
    const counts = limitedCounts(await db.decks.toArray(), await db.cards.toArray(), new Map((await db.presets.toArray()).map((p) => [p.id, p])), [], NOW);
    expect(counts.get(root.id)!.new).toBe(20);
    expect(counts.get(child.id)!.new).toBe(5);
  });

  it('una sessione completa: apprendimento, laurea, annulla', async () => {
    const d = await deckWith('Storia', 2);
    const s = await StudySession.start(d.id, NOW);
    expect(s.counts()).toEqual({ new: 2, learn: 0, review: 0 });
    let t = NOW;
    const c1 = s.current(t)!;
    await s.answer(c1, 3, 4000, t); // buono → passo 2 (10 min)
    expect(s.counts()).toEqual({ new: 1, learn: 1, review: 0 });
    const c2 = s.current(t)!;
    expect(c2.id).not.toBe(c1.id);
    await s.answer(c2, 4, 3000, t); // facile → ripasso
    // resta solo c1 in apprendimento, mostrata in anticipo
    expect(s.current(t)!.id).toBe(c1.id);
    t += 11 * 60_000;
    await s.answer(s.current(t)!, 3, 2000, t);
    expect(s.isFinished(t)).toBe(true);
    expect(s.stats.studied).toBe(3);
    expect((await db.revlog.count())).toBe(3);
    // annulla l'ultima: la carta torna in apprendimento e si rivede
    const back = await s.undo();
    expect(back!.id).toBe(c1.id);
    expect(s.current(t)!.id).toBe(c1.id);
    expect((await db.cards.get(c1.id))!.state).toBe(CardState.Learning);
    expect((await db.revlog.get((await db.revlog.toArray()).sort((a, b) => b.ts - a.ts)[0].id))!.deletedAt).toBeTruthy();
    expect(s.stats.studied).toBe(2);
  });

  it('seppellisce le carte sorelle (inversa) fino a domani', async () => {
    const d = await createDeck('Lingue');
    await createNote({ ...emptyDraft('basic-reverse'), fields: { front: 'cane', back: 'dog' } }, d.id);
    const s = await StudySession.start(d.id, NOW);
    expect(s.counts().new).toBe(2);
    await s.answer(s.current(NOW)!, 4, 1000, NOW);
    expect(s.counts().new).toBe(0);
    const q = await buildQueue(d.id, NOW);
    expect(q.news.length).toBe(0);
    const q2 = await buildQueue(d.id, NOW + 86_400_000);
    expect(q2.news.length).toBe(1);
  });

  it('le risposte di oggi riducono i limiti', async () => {
    const d = await deckWith('Fisica', 25);
    const s = await StudySession.start(d.id, NOW);
    for (let i = 0; i < 3; i++) await s.answer(s.current(NOW)!, 4, 1000, NOW);
    const q = await buildQueue(d.id, NOW);
    expect(q.news.length).toBe(17);
  });
});

import { parseSteps, formatSteps } from '../src/study/DeckOptions';
import { ALL_DECKS } from '../src/study/queue';

describe('opzioni e coda globale', () => {
  it('legge i passi scritti a mano', () => {
    expect(parseSteps('1m 10m')).toEqual([1, 10]);
    expect(parseSteps('10 1h 1g')).toEqual([10, 60, 1440]);
    expect(parseSteps('abc')).toBeNull();
    expect(formatSteps([1, 10, 60, 1440])).toBe('1m 10m 1h 1g');
  });
  it('"Studia" dalla home prende tutti i mazzi con i limiti di ciascuno', async () => {
    await deckWith('A', 30);
    await deckWith('B', 5);
    const q = await buildQueue(ALL_DECKS, NOW);
    expect(q.news.length).toBe(25);
  });
  it('le carte sospese e di note eliminate non entrano in coda', async () => {
    const d = await deckWith('C', 3);
    const cards = await db.cards.toArray();
    await db.cards.update(cards[0].id, { suspended: true });
    await db.notes.update(cards[1].noteId, { deletedAt: Date.now(), trashBatch: 'test' });
    const q = await buildQueue(d.id, NOW);
    expect(q.news.length).toBe(1);
  });
});

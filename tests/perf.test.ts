/**
 * Prestazioni con una collezione grande (50.000 carte): le operazioni che girano a ogni
 * apertura o a ogni tasto premuto devono restare veloci.
 * Le soglie sono larghe (la macchina dei test può essere lenta): servono a scoprire
 * regressioni gravi, non a misurare con precisione.
 */
import { describe, expect, it } from 'vitest';
import { CardState, type Card, type Deck, type Note, type ReviewLog } from '../src/db/types';
import { searchCards, sortCards } from '../src/browse/search';
import { limitedCounts } from '../src/study/queue';
import { deckPaths } from '../src/lib/deckTree';
import { defaultPreset } from '../src/db/db';
import { activityByDay, distribution, forecast, hardestCards, retentionByWeek, reviewsByDay, streaks } from '../src/stats/stats';
import { findDuplicates } from '../src/browse/bulk';

const N = 50_000;
const NOW = new Date(2026, 11, 21, 15, 0, 0).getTime();
const DAY = 86_400_000;

function collection() {
  const decks: Deck[] = [];
  for (let i = 0; i < 40; i++)
    decks.push({ id: 'd' + i, name: 'Mazzo ' + i, parentId: i >= 10 ? 'd' + (i % 10) : null, updatedAt: 'x', description: '', color: '', icon: '', presetId: null, collapsed: false, createdAt: 0 });
  const notes: Note[] = [];
  const cards: Card[] = [];
  const logs: ReviewLog[] = [];
  for (let i = 0; i < N; i++) {
    notes.push({
      id: 'n' + i,
      updatedAt: 'u' + i,
      type: 'basic',
      fields: { front: `Domanda numero ${i} sulla **materia** ${i % 97} con $x^${i % 9}$`, back: `Risposta ${i} con un testo un po' più lungo per simulare una carta vera` },
      tags: ['tag' + (i % 50), 'esame::' + (i % 5)],
      personal: '',
      source: '',
      createdAt: NOW - (i % 400) * DAY,
      modifiedAt: NOW - (i % 300) * DAY,
    });
    const isNew = i % 4 === 0;
    cards.push({
      id: 'c' + i,
      noteId: 'n' + i,
      ord: 0,
      deckId: 'd' + (i % 40),
      updatedAt: 'x',
      state: isNew ? CardState.New : CardState.Review,
      due: isNew ? 0 : NOW + ((i % 120) - 20) * DAY,
      newPosition: i,
      stability: 10,
      difficulty: 5,
      interval: i % 200,
      ease: 2.5,
      reps: 5,
      lapses: i % 7,
      step: 0,
      lastReview: NOW - DAY,
      suspended: i % 97 === 0,
      buriedUntil: null,
      flag: i % 13 === 0 ? 1 : 0,
      leech: false,
    });
  }
  // ~200.000 risposte nell'ultimo anno
  for (let i = 0; i < 200_000; i++) {
    logs.push({ id: 'l' + i, updatedAt: 'x', cardId: 'c' + ((i * 7) % N), ts: NOW - (i % 365) * DAY - (i % 1000), rating: (i % 6 === 0 ? 1 : 3) as 1 | 3, stateBefore: CardState.Review, interval: 5, duration: 8000 });
  }
  return { decks, notes: new Map(notes.map((n) => [n.id, n])), noteList: notes, cards, logs };
}

const time = (fn: () => unknown) => {
  const t = performance.now();
  fn();
  return performance.now() - t;
};

describe('prestazioni con 50.000 carte', () => {
  const c = collection();
  const data = { cards: c.cards, notes: c.notes, decks: c.decks, logs: c.logs, now: NOW, dayStartHour: 4 };

  it('ricerca e ordinamento', () => {
    // la prima ricerca costruisce l'indice del testo, le successive lo riusano
    const first = time(() => searchCards('materia', data));
    const t = time(() => {
      expect(searchCards('"materia 42"', data).length).toBeGreaterThan(0);
      searchCards('mazzo:"Mazzo 3" tag:esame::2 -stato:nuova', data);
      searchCards('sbagliate:7 errori:>3', data);
    });
    const res = searchCards('', data);
    const s = time(() => sortCards(res, 'question', false, c.notes, deckPaths(c.decks)));
    console.log(`ricerca: prima ${first.toFixed(0)} ms, poi 3 ricerche ${t.toFixed(0)} ms; ordinamento ${s.toFixed(0)} ms`);
    expect(first).toBeLessThan(3000);
    expect(t).toBeLessThan(1500);
    expect(s).toBeLessThan(2000);
  });

  it('contatori dei mazzi', () => {
    const presets = new Map([['default', defaultPreset()]]);
    const t = time(() => limitedCounts(c.decks, c.cards, presets, [], NOW, 4));
    console.log(`contatori: ${t.toFixed(0)} ms`);
    expect(t).toBeLessThan(500);
  });

  it('statistiche', () => {
    const input = { cards: c.cards, logs: c.logs, now: NOW, dayStartHour: 4 };
    const t = time(() => {
      reviewsByDay(input, 365);
      forecast(input, 90);
      distribution(c.cards);
      retentionByWeek(input, 26);
      streaks(input);
      activityByDay(input);
      hardestCards(c.cards, c.logs, c.notes, 10);
    });
    console.log(`statistiche: ${t.toFixed(0)} ms`);
    expect(t).toBeLessThan(3000);
  });

  it('duplicati', () => {
    const t = time(() => findDuplicates(c.noteList));
    console.log(`duplicati: ${t.toFixed(0)} ms`);
    expect(t).toBeLessThan(3000);
  });
});

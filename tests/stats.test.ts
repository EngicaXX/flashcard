import { describe, expect, it } from 'vitest';
import { activityByDay, distribution, forecast, hardestCards, retention, retentionByWeek, reviewsByDay, streaks, todaySummary, formatDuration, dayDate } from '../src/stats/stats';
import { CardState, type Card, type Note, type ReviewLog } from '../src/db/types';
import { studyDay } from '../src/lib/counts';

const NOW = new Date(2026, 11, 21, 15, 0, 0).getTime();
const DAY = 86_400_000;
const card = (id: string, extra: Partial<Card> = {}): Card => ({
  id,
  noteId: 'n' + id,
  ord: 0,
  deckId: 'd',
  updatedAt: 'x',
  state: CardState.Review,
  due: NOW,
  newPosition: 0,
  stability: 1,
  difficulty: 5,
  interval: 5,
  ease: 2.5,
  reps: 3,
  lapses: 0,
  step: 0,
  lastReview: NOW - DAY,
  suspended: false,
  buriedUntil: null,
  flag: 0,
  leech: false,
  ...extra,
});
let li = 0;
const log = (cardId: string, daysAgo: number, rating: 1 | 2 | 3 | 4, stateBefore: CardState = CardState.Review, duration = 10_000): ReviewLog => ({
  id: 'l' + li++,
  updatedAt: 'x',
  cardId,
  ts: NOW - daysAgo * DAY,
  rating,
  stateBefore,
  interval: 1,
  duration,
});

const cards = [
  card('a', { due: NOW - 3 * DAY }), // in ritardo → oggi
  card('b', { due: NOW + 2 * DAY, interval: 30 }), // matura tra 2 giorni
  card('c', { state: CardState.New }),
  card('d', { state: CardState.Learning, due: NOW + 60_000 }),
  card('e', { suspended: true }),
  card('f', { due: NOW + 40 * DAY, interval: 40, lapses: 3 }),
];
const logs = [
  log('a', 0, 3),
  log('a', 0, 1),
  log('c', 0, 3, CardState.New),
  log('b', 1, 3),
  log('b', 2, 4),
  log('f', 2, 1),
  log('f', 10, 1),
  log('a', 5, 3),
];
const input = { cards, logs, now: NOW, dayStartHour: 4 };

describe('statistiche', () => {
  it('riepilogo di oggi', () => {
    expect(todaySummary(input)).toEqual({ reviews: 3, timeMs: 30_000, correct: 67, newCards: 1 });
  });
  it('risposte per giorno, con il tipo', () => {
    const r = reviewsByDay(input, 7);
    expect(r.length).toBe(7);
    expect(r[6]).toMatchObject({ new: 1, review: 2, timeMs: 30_000 });
    expect(r[5].review).toBe(1);
    expect(r[1].review).toBe(1); // 5 giorni fa
    expect(r[6].day).toBe(studyDay(NOW, 4));
  });
  it('previsione dei prossimi giorni', () => {
    const f = forecast(input, 30);
    expect(f[0]).toEqual({ young: 2, mature: 0 }); // a (in ritardo) + d (apprendimento)
    expect(f[2]).toEqual({ young: 0, mature: 1 });
    expect(f.reduce((s, x) => s + x.young + x.mature, 0)).toBe(3); // f è oltre 30 giorni, e sospesa esclusa
  });
  it('distribuzione', () => {
    expect(distribution(cards)).toEqual({ new: 1, learning: 1, young: 1, mature: 2, suspended: 1 });
  });
  it('percentuale di risposte giuste', () => {
    expect(retention(input, 7)).toEqual({ total: 6, correct: 4, pct: 66.7 });
    expect(retention(input, 1)).toEqual({ total: 2, correct: 1, pct: 50 });
    const w = retentionByWeek(input, 2);
    expect(w[1].total).toBe(6);
    expect(w[0].total).toBe(1);
  });
  it('serie di giorni consecutivi', () => {
    expect(streaks(input)).toMatchObject({ current: 3, longest: 3, studiedToday: true, daysStudied: 5 });
    // se oggi non hai ancora studiato la serie di ieri resta valida
    expect(streaks({ ...input, logs: logs.filter((l) => l.ts < NOW - DAY / 2) }).current).toBe(2);
    expect(streaks({ ...input, logs: [] })).toMatchObject({ current: 0, longest: 0 });
  });
  it('attività per il calendario', () => {
    expect(activityByDay(input).get(studyDay(NOW, 4))).toBe(3);
  });
  it('carte più difficili', () => {
    const notes = new Map<string, Note>(cards.map((c) => [c.noteId, { id: c.noteId, updatedAt: 'x', type: 'basic', fields: { front: c.id }, tags: [], personal: '', source: '', createdAt: 0, modifiedAt: 0 } as Note]));
    const h = hardestCards(cards, logs, notes);
    expect(h.map((x) => x.card.id)).toEqual(['f', 'a']);
    expect(h[0]).toMatchObject({ again: 3, againPct: 100 });
  });
  it('formati', () => {
    expect(formatDuration(0)).toBe('0 min');
    expect(formatDuration(30_000)).toBe('< 1 min');
    expect(formatDuration(95 * 60_000)).toBe('1 h 35 min');
    expect(dayDate(studyDay(NOW, 4)).getDate()).toBe(21);
  });
});

import { describe, expect, it } from 'vitest';
import { CardState } from '../src/db/types';
import { answer, formatDays, formatDelay, fsrsInterval, previewAll, retrievability, type Sched, type SchedOptions } from '../src/study/scheduler';

const NOW = new Date(2026, 11, 21, 15, 0, 0).getTime();
const DAY = 86_400_000;
const fresh = (): Sched => ({ state: CardState.New, due: 0, stability: 0, difficulty: 0, interval: 0, ease: 2.5, reps: 0, lapses: 0, step: 0, lastReview: null, leech: false });
const FSRS: SchedOptions = { algorithm: 'fsrs', learningSteps: [1, 10], relearningSteps: [10], retention: 0.9, maximumInterval: 36500, leechThreshold: 8 };
const SM2: SchedOptions = { ...FSRS, algorithm: 'sm2' };

describe('FSRS: formule', () => {
  it('a S giorni la probabilità di ricordo è 90%', () => {
    expect(retrievability(10, 10)).toBeCloseTo(0.9, 5);
    expect(fsrsInterval(10, 0.9)).toBeCloseTo(10, 5);
    expect(fsrsInterval(10, 0.95)).toBeLessThan(10);
  });
});

describe('passi di apprendimento', () => {
  for (const [name, o] of [['FSRS', FSRS], ['SM-2', SM2]] as const) {
    it(`${name}: nuova → 1 min → 10 min → ripasso`, () => {
      const p = previewAll(fresh(), NOW, o, 'x');
      expect(p[1].delayMs).toBe(60_000);
      expect(p[2].delayMs).toBe(5.5 * 60_000);
      expect(p[3].delayMs).toBe(10 * 60_000);
      expect(p[4].card.state).toBe(CardState.Review);
      let c = answer(fresh(), 3, NOW, o, 'x').card;
      expect(c.state).toBe(CardState.Learning);
      expect(c.step).toBe(1);
      const r = answer(c, 3, NOW + 10 * 60_000, o, 'x');
      expect(r.card.state).toBe(CardState.Review);
      expect(r.intervalDays).toBeGreaterThanOrEqual(1);
      c = r.card;
      // la carta scade all'inizio di un giorno di studio (ore 4)
      expect(new Date(c.due).getHours()).toBe(4);
    });
  }
  it('senza passi la carta passa subito a ripasso', () => {
    const r = answer(fresh(), 3, NOW, { ...FSRS, learningSteps: [] }, 'x');
    expect(r.card.state).toBe(CardState.Review);
  });
});

describe('ripassi', () => {
  const review = (o: SchedOptions): Sched => {
    let c = answer(fresh(), 4, NOW, o, 'k').card; // facile: subito in ripasso
    const r = answer(c, 3, c.due + 3600_000, o, 'k');
    c = r.card;
    return c;
  };
  for (const [name, o] of [['FSRS', FSRS], ['SM-2', SM2]] as const) {
    it(`${name}: intervalli crescenti Difficile < Buono < Facile e crescono nel tempo`, () => {
      const c = review(o);
      const at = c.due + 3600_000;
      const p = previewAll(c, at, o, 'k');
      expect(p[2].intervalDays).toBeLessThan(p[3].intervalDays);
      expect(p[3].intervalDays).toBeLessThan(p[4].intervalDays);
      expect(p[3].intervalDays).toBeGreaterThan(c.interval);
      // "Di nuovo" → riapprendimento, errore contato
      expect(p[1].card.state).toBe(CardState.Relearning);
      expect(p[1].card.lapses).toBe(1);
      expect(p[1].delayMs).toBe(10 * 60_000);
    });
  }
  it('FSRS: dopo un errore la stabilità cala', () => {
    const c = review(FSRS);
    const r = answer(c, 1, c.due, FSRS, 'k');
    expect(r.card.stability).toBeLessThan(c.stability);
  });
  it('SM-2: la facilità scende con "Di nuovo" e sale con "Facile"', () => {
    const c = review(SM2);
    expect(answer(c, 1, c.due, SM2, 'k').card.ease).toBeCloseTo(c.ease - 0.2);
    expect(answer(c, 4, c.due, SM2, 'k').card.ease).toBeCloseTo(c.ease + 0.15);
  });
  it('rispetta l\'intervallo massimo', () => {
    let c = review(FSRS);
    const o = { ...FSRS, maximumInterval: 30 };
    for (let i = 0; i < 10; i++) c = answer(c, 4, c.due, o, 'k').card;
    expect(c.interval).toBeLessThanOrEqual(30);
  });
  it('anteprima = risultato effettivo (variazione deterministica)', () => {
    const c = review(FSRS);
    const p = previewAll(c, c.due, FSRS, 'k');
    expect(answer(c, 3, c.due, FSRS, 'k').intervalDays).toBe(p[3].intervalDays);
  });
  it('carta sanguisuga alla soglia di errori', () => {
    let c: Sched = { ...review(FSRS), lapses: 7 };
    const r = answer(c, 1, c.due, FSRS, 'k');
    expect(r.becameLeech).toBe(true);
    c = { ...r.card, state: CardState.Review, lapses: 8 };
    expect(answer(c, 1, c.due + DAY, FSRS, 'k').becameLeech).toBe(false);
  });
});

describe('etichette', () => {
  it('formatta i ritardi', () => {
    expect(formatDelay({ intervalDays: 0, delayMs: 30_000 })).toBe('<1 min');
    expect(formatDelay({ intervalDays: 0, delayMs: 600_000 })).toBe('10 min');
    expect(formatDays(3)).toBe('3 g');
    expect(formatDays(61)).toBe('2 mesi');
    expect(formatDays(548)).toBe('1,5 anni');
  });
});

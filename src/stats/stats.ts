/**
 * Calcoli delle statistiche (funzioni pure, testate in tests/stats.test.ts).
 * I giorni sono "giorni di studio": iniziano all'ora scelta nelle impostazioni (default 4:00).
 */
import { CardState, type Card, type Note, type ReviewLog } from '../db/types';
import { studyDay } from '../lib/counts';

export const MATURE_DAYS = 21;

export interface StatsInput {
  cards: Card[];
  logs: ReviewLog[];
  now: number;
  dayStartHour: number;
}

/* ---------------- oggi ---------------- */

export interface TodaySummary {
  reviews: number;
  timeMs: number;
  /** % di risposte diverse da "Di nuovo" (null se nessuna risposta) */
  correct: number | null;
  newCards: number;
}

export function todaySummary({ logs, now, dayStartHour: dsh }: Omit<StatsInput, 'cards'>): TodaySummary {
  const today = studyDay(now, dsh);
  let reviews = 0;
  let timeMs = 0;
  let ok = 0;
  const news = new Set<string>();
  for (const l of logs) {
    if (studyDay(l.ts, dsh) !== today) continue;
    reviews++;
    timeMs += l.duration;
    if (l.rating > 1) ok++;
    if (l.stateBefore === CardState.New) news.add(l.cardId);
  }
  return { reviews, timeMs, correct: reviews ? Math.round((ok / reviews) * 100) : null, newCards: news.size };
}

/* ---------------- risposte per giorno ---------------- */

export interface DayReviews {
  /** giorno di studio */
  day: number;
  new: number;
  learn: number;
  review: number;
  relearn: number;
  timeMs: number;
}

/** Risposte di ognuno degli ultimi `days` giorni (l'ultimo elemento è oggi). */
export function reviewsByDay({ logs, now, dayStartHour: dsh }: Omit<StatsInput, 'cards'>, days: number): DayReviews[] {
  const today = studyDay(now, dsh);
  const first = today - days + 1;
  const out: DayReviews[] = Array.from({ length: days }, (_, i) => ({ day: first + i, new: 0, learn: 0, review: 0, relearn: 0, timeMs: 0 }));
  for (const l of logs) {
    const d = studyDay(l.ts, dsh);
    if (d < first || d > today) continue;
    const b = out[d - first];
    b.timeMs += l.duration;
    if (l.stateBefore === CardState.New) b.new++;
    else if (l.stateBefore === CardState.Learning) b.learn++;
    else if (l.stateBefore === CardState.Relearning) b.relearn++;
    else b.review++;
  }
  return out;
}

/* ---------------- previsione ---------------- */

/** Carte da ripassare in ognuno dei prossimi `days` giorni (il giorno 0, oggi, include quelle in ritardo). */
export function forecast({ cards, now, dayStartHour: dsh }: Omit<StatsInput, 'logs'>, days: number): { young: number; mature: number }[] {
  const today = studyDay(now, dsh);
  const out = Array.from({ length: days }, () => ({ young: 0, mature: 0 }));
  for (const c of cards) {
    if (c.deletedAt || c.suspended || c.state === CardState.New) continue;
    const i = Math.max(0, studyDay(c.due, dsh) - today);
    if (i >= days) continue;
    if (c.state === CardState.Review && c.interval >= MATURE_DAYS) out[i].mature++;
    else out[i].young++;
  }
  return out;
}

/* ---------------- distribuzione ---------------- */

export interface Distribution {
  new: number;
  learning: number;
  young: number;
  mature: number;
  suspended: number;
}

export function distribution(cards: Card[]): Distribution {
  const d: Distribution = { new: 0, learning: 0, young: 0, mature: 0, suspended: 0 };
  for (const c of cards) {
    if (c.deletedAt) continue;
    if (c.suspended) d.suspended++;
    else if (c.state === CardState.New) d.new++;
    else if (c.state === CardState.Learning || c.state === CardState.Relearning) d.learning++;
    else if (c.interval >= MATURE_DAYS) d.mature++;
    else d.young++;
  }
  return d;
}

/* ---------------- percentuale di risposte giuste ---------------- */

export interface Retention {
  total: number;
  correct: number;
  /** percentuale 0–100, null se nessun ripasso */
  pct: number | null;
}

const pct = (ok: number, n: number) => (n ? Math.round((ok / n) * 1000) / 10 : null);

/** % giuste nei ripassi (carte già imparate) degli ultimi `days` giorni. */
export function retention({ logs, now, dayStartHour: dsh }: Omit<StatsInput, 'cards'>, days: number): Retention {
  const from = studyDay(now, dsh) - days + 1;
  let total = 0;
  let correct = 0;
  for (const l of logs) {
    if (l.stateBefore !== CardState.Review || studyDay(l.ts, dsh) < from) continue;
    total++;
    if (l.rating > 1) correct++;
  }
  return { total, correct, pct: pct(correct, total) };
}

/** % giuste per settimana (ultime `weeks` settimane, l'ultima termina oggi). */
export function retentionByWeek(input: Omit<StatsInput, 'cards'>, weeks: number): (Retention & { startDay: number })[] {
  const today = studyDay(input.now, input.dayStartHour);
  const first = today - weeks * 7 + 1;
  const out = Array.from({ length: weeks }, (_, i) => ({ startDay: first + i * 7, total: 0, correct: 0, pct: null as number | null }));
  for (const l of input.logs) {
    if (l.stateBefore !== CardState.Review) continue;
    const d = studyDay(l.ts, input.dayStartHour);
    if (d < first || d > today) continue;
    const w = out[Math.floor((d - first) / 7)];
    w.total++;
    if (l.rating > 1) w.correct++;
  }
  for (const w of out) w.pct = pct(w.correct, w.total);
  return out;
}

/* ---------------- serie di giorni ---------------- */

/**
 * Giorni consecutivi di studio. La serie in corso resta valida se oggi non hai ancora studiato
 * ma ieri sì (la puoi ancora continuare).
 */
export function streaks({ logs, now, dayStartHour: dsh }: Omit<StatsInput, 'cards'>): { current: number; longest: number; studiedToday: boolean; daysStudied: number } {
  const days = new Set<number>();
  for (const l of logs) days.add(studyDay(l.ts, dsh));
  const today = studyDay(now, dsh);
  const studiedToday = days.has(today);
  let current = 0;
  for (let d = studiedToday ? today : today - 1; days.has(d); d--) current++;
  let longest = 0;
  const sorted = [...days].sort((a, b) => a - b);
  let run = 0;
  for (let i = 0; i < sorted.length; i++) {
    run = i > 0 && sorted[i] === sorted[i - 1] + 1 ? run + 1 : 1;
    longest = Math.max(longest, run);
  }
  return { current, longest, studiedToday, daysStudied: days.size };
}

/** Numero di risposte per giorno di studio (per il calendario annuale). */
export function activityByDay({ logs, dayStartHour: dsh }: Omit<StatsInput, 'cards' | 'now'>): Map<number, number> {
  const m = new Map<number, number>();
  for (const l of logs) {
    const d = studyDay(l.ts, dsh);
    m.set(d, (m.get(d) ?? 0) + 1);
  }
  return m;
}

/* ---------------- carte più difficili ---------------- */

export interface HardCard {
  card: Card;
  note: Note;
  /** risposte "Di nuovo" in totale */
  again: number;
  answers: number;
  /** % di "Di nuovo" sulle risposte */
  againPct: number;
}

/** Carte con più errori: prima per numero di "Di nuovo", poi per percentuale. */
export function hardestCards(cards: Card[], logs: ReviewLog[], notes: Map<string, Note>, limit = 10): HardCard[] {
  const by = new Map<string, { again: number; answers: number }>();
  for (const l of logs) {
    if (l.stateBefore === CardState.New) continue;
    let k = by.get(l.cardId);
    if (!k) by.set(l.cardId, (k = { again: 0, answers: 0 }));
    k.answers++;
    if (l.rating === 1) k.again++;
  }
  const out: HardCard[] = [];
  for (const c of cards) {
    if (c.deletedAt) continue;
    const note = notes.get(c.noteId);
    if (!note || note.deletedAt) continue;
    const k = by.get(c.id) ?? { again: 0, answers: 0 };
    const again = Math.max(k.again, c.lapses);
    if (!again) continue;
    const answers = Math.max(k.answers, again);
    out.push({ card: c, note, again, answers, againPct: Math.round((again / answers) * 100) });
  }
  out.sort((a, b) => b.again - a.again || b.againPct - a.againPct);
  return out.slice(0, limit);
}

/* ---------------- formattazione ---------------- */

export function formatDuration(ms: number): string {
  if (ms <= 0) return '0 min';
  if (ms < 60_000) return '< 1 min';
  const min = Math.round(ms / 60_000);
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}

/** Data (mezzanotte locale) di un giorno di studio. */
export function dayDate(day: number): Date {
  const d = new Date(day * 86_400_000);
  return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

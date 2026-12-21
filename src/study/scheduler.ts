/**
 * Programmazione dei ripassi (ripetizione spaziata).
 *
 * Due algoritmi, scelti nelle opzioni del mazzo:
 *  - FSRS-5 (predefinito, quello attuale di Anki): stima stabilità (S) e difficoltà (D) della memoria
 *    e sceglie l'intervallo che porta la probabilità di ricordo alla "ritenzione desiderata".
 *  - SM-2 (classico di Anki): fattore di facilità (ease) moltiplicato per l'intervallo.
 *
 * In entrambi i casi le carte nuove e dimenticate passano per i "passi di apprendimento"
 * (es. 1 min, 10 min) prima di diventare carte da ripasso, come in Anki.
 *
 * Tutto è puro e deterministico (anche la piccola variazione casuale degli intervalli),
 * così l'intervallo scritto sopra un pulsante è esattamente quello che si ottiene premendolo.
 */
import { CardState, type Card, type Preset } from '../db/types';
import { endOfStudyDay, studyDay } from '../lib/counts';

export type Rating = 1 | 2 | 3 | 4;
export const AGAIN = 1 as const;
export const HARD = 2 as const;
export const GOOD = 3 as const;
export const EASY = 4 as const;
export const RATINGS: Rating[] = [1, 2, 3, 4];

export const DAY_MS = 86_400_000;
const MIN_MS = 60_000;

/** Parte della carta che riguarda la programmazione. */
export type Sched = Pick<
  Card,
  'state' | 'due' | 'stability' | 'difficulty' | 'interval' | 'ease' | 'reps' | 'lapses' | 'step' | 'lastReview' | 'leech'
>;

export type SchedOptions = Pick<
  Preset,
  'algorithm' | 'learningSteps' | 'relearningSteps' | 'retention' | 'maximumInterval' | 'leechThreshold'
> & { dayStartHour?: number };

/* ======================= FSRS-5 ======================= */

/** Parametri predefiniti di FSRS-5. */
export const FSRS_W = [
  0.40255, 1.18385, 3.173, 15.69105, 7.1949, 0.5345, 1.4604, 0.0046, 1.54575, 0.1192, 1.01925, 1.9395, 0.11, 0.29605, 2.2698, 0.2315, 2.9898,
  0.51655, 0.6621,
];
const DECAY = -0.5;
const FACTOR = 19 / 81; // così che R(S, S) = 90%

const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));

/** Probabilità di ricordare dopo `t` giorni con stabilità `s`. */
export function retrievability(t: number, s: number): number {
  return Math.pow(1 + (FACTOR * t) / s, DECAY);
}

/** Intervallo (giorni, non arrotondato) per raggiungere la ritenzione desiderata. */
export function fsrsInterval(s: number, retention: number): number {
  return (s / FACTOR) * (Math.pow(retention, 1 / DECAY) - 1);
}

const initStability = (g: Rating, w = FSRS_W) => Math.max(w[g - 1], 0.1);
const initDifficulty = (g: Rating, w = FSRS_W) => clamp(w[4] - Math.exp(w[5] * (g - 1)) + 1, 1, 10);

function nextDifficulty(d: number, g: Rating, w = FSRS_W): number {
  const delta = -w[6] * (g - 3);
  const damped = d + (delta * (10 - d)) / 9; // smorzamento lineare (FSRS-5)
  const reverted = w[7] * initDifficulty(EASY, w) + (1 - w[7]) * damped; // ritorno verso la media
  return clamp(reverted, 1, 10);
}

function recallStability(d: number, s: number, r: number, g: Rating, w = FSRS_W): number {
  const hard = g === HARD ? w[15] : 1;
  const easy = g === EASY ? w[16] : 1;
  return s * (1 + Math.exp(w[8]) * (11 - d) * Math.pow(s, -w[9]) * (Math.exp(w[10] * (1 - r)) - 1) * hard * easy);
}

function forgetStability(d: number, s: number, r: number, w = FSRS_W): number {
  const f = w[11] * Math.pow(d, -w[12]) * (Math.pow(s + 1, w[13]) - 1) * Math.exp(w[14] * (1 - r));
  return Math.min(f, s);
}

/** Ripasso nello stesso giorno (passi di apprendimento). */
function shortTermStability(s: number, g: Rating, w = FSRS_W): number {
  return s * Math.exp(w[17] * (g - 3 + w[18]));
}

/** Nuovo stato della memoria FSRS dopo una risposta. */
export function fsrsMemory(c: Sched, g: Rating, now: number, dayStartHour = 4): { s: number; d: number } {
  if (c.state === CardState.New || c.stability <= 0 || c.lastReview == null) {
    return { s: initStability(g), d: initDifficulty(g) };
  }
  const elapsed = studyDay(now, dayStartHour) - studyDay(c.lastReview, dayStartHour);
  const d = nextDifficulty(c.difficulty || initDifficulty(GOOD), g);
  if (elapsed <= 0) return { s: Math.max(0.1, shortTermStability(c.stability, g)), d };
  const r = retrievability(elapsed, c.stability);
  const s = g === AGAIN ? forgetStability(c.difficulty, c.stability, r) : recallStability(c.difficulty, c.stability, r, g);
  return { s: Math.max(0.1, s), d };
}

/* ======================= Variazione ("fuzz") ======================= */

/** Numero pseudo-casuale in [0,1) deterministico per carta e ripetizione. */
export function seeded(key: string): number {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  h ^= h >>> 13;
  h = Math.imul(h, 0x5bd1e995);
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

/** Sparpaglia un po' gli intervalli lunghi per non far scadere insieme carte create insieme (come Anki). */
function fuzz(days: number, key: string, min: number, max: number): number {
  if (days < 2.5) return clamp(Math.round(days), min, max);
  const ranges: [number, number, number][] = [
    [2.5, 7, 0.15],
    [7, 20, 0.1],
    [20, Infinity, 0.05],
  ];
  let delta = 1;
  for (const [a, b, f] of ranges) delta += f * Math.max(0, Math.min(days, b) - a);
  const lo = Math.max(min, Math.round(days - delta));
  const hi = Math.min(max, Math.round(days + delta));
  if (hi <= lo) return clamp(Math.round(days), min, max);
  return lo + Math.floor(seeded(key) * (hi - lo + 1));
}

/* ======================= Risposta ======================= */

export interface AnswerResult {
  card: Sched;
  /** intervallo in giorni (0 = entro oggi, nei passi di apprendimento) */
  intervalDays: number;
  /** ritardo in millisecondi prima della prossima comparsa */
  delayMs: number;
  /** la carta è appena diventata una "sanguisuga" */
  becameLeech: boolean;
}

/** Momento in cui scade una carta tra `days` giorni (all'inizio di quel giorno di studio). */
export function dueInDays(now: number, days: number, dayStartHour = 4): number {
  return endOfStudyDay(now, dayStartHour) + (days - 1) * DAY_MS;
}

/**
 * Calcola lo stato della carta dopo la valutazione `g` al momento `now`.
 * `key` (di solito l'id della carta) rende deterministica la variazione degli intervalli.
 */
export function answer(c: Sched, g: Rating, now: number, o: SchedOptions, key = ''): AnswerResult {
  const dsh = o.dayStartHour ?? 4;
  const maxIvl = Math.max(1, o.maximumInterval);
  const fsrs = o.algorithm === 'fsrs';
  const mem = fsrs ? fsrsMemory(c, g, now, dsh) : { s: c.stability, d: c.difficulty };
  const fuzzKey = `${key}:${c.reps}`;
  const next: Sched = { ...c, reps: c.reps + 1, lastReview: now, stability: mem.s, difficulty: mem.d };
  let becameLeech = false;

  // intervallo "da ripasso" (in giorni) per una valutazione, secondo l'algoritmo
  const elapsedDays = c.lastReview != null ? Math.max(0, studyDay(now, dsh) - studyDay(c.lastReview, dsh)) : 0;
  const reviewDays = (rating: Rating, base: Sched): number => {
    if (fsrs) {
      const m = rating === g ? mem : fsrsMemory(c, rating, now, dsh);
      return fsrsInterval(m.s, o.retention);
    }
    // SM-2 (come Anki)
    const ivl = Math.max(base.interval, 1);
    const ease = base.ease || 2.5;
    if (rating === HARD) return ivl * 1.2;
    if (rating === GOOD) return (ivl + elapsedDays / 2) * ease;
    return (ivl + elapsedDays) * ease * 1.3;
  };

  const toReview = (days: number, minDays = 1): AnswerResult => {
    const d = fuzz(Math.max(days, minDays), fuzzKey, minDays, maxIvl);
    next.state = CardState.Review;
    next.step = 0;
    next.interval = d;
    next.due = dueInDays(now, d, dsh);
    return { card: next, intervalDays: d, delayMs: next.due - now, becameLeech };
  };
  const toStep = (state: CardState, step: number, minutes: number): AnswerResult => {
    next.state = state;
    next.step = step;
    next.due = now + minutes * MIN_MS;
    // passi lunghi (≥ 1 giorno) si allineano all'inizio del giorno di studio, come i ripassi
    if (minutes >= 1440) next.due = dueInDays(now, Math.round(minutes / 1440), dsh);
    return { card: next, intervalDays: minutes >= 1440 ? Math.round(minutes / 1440) : 0, delayMs: next.due - now, becameLeech };
  };

  /* ---- carte nuove o in apprendimento / riapprendimento ---- */
  if (c.state === CardState.New || c.state === CardState.Learning || c.state === CardState.Relearning) {
    const relearn = c.state === CardState.Relearning;
    const steps = (relearn ? o.relearningSteps : o.learningSteps).filter((m) => m > 0);
    const state = relearn ? CardState.Relearning : CardState.Learning;
    const step = c.state === CardState.New ? 0 : c.step;
    // intervallo alla "laurea" (passaggio a ripasso)
    const graduate = (rating: Rating) => {
      if (relearn) {
        // dopo un errore: FSRS usa la nuova stabilità, SM-2 riparte da 1 giorno
        return toReview(fsrs ? reviewDays(rating, c) : 1);
      }
      if (fsrs) return toReview(reviewDays(rating, c));
      next.ease = c.ease || 2.5;
      return toReview(rating === EASY ? 4 : 1);
    };
    if (g === EASY) return graduate(EASY);
    if (!steps.length) return graduate(g === AGAIN ? GOOD : g);
    if (g === AGAIN) return toStep(state, 0, steps[0]);
    if (g === HARD) {
      // resta sul passo; al primo passo: media tra primo e secondo (o 1,5× se c'è un solo passo)
      const m = step === 0 ? (steps.length > 1 ? (steps[0] + steps[1]) / 2 : Math.min(steps[0] * 1.5, steps[0] + 1440)) : steps[Math.min(step, steps.length - 1)];
      return toStep(state, step, m);
    }
    // GOOD: passo successivo o laurea
    const nextStep = step + 1;
    if (nextStep < steps.length) return toStep(state, nextStep, steps[nextStep]);
    return graduate(GOOD);
  }

  /* ---- carte da ripasso ---- */
  if (g === AGAIN) {
    next.lapses = c.lapses + 1;
    const thr = Math.max(1, o.leechThreshold);
    if (next.lapses >= thr && (next.lapses - thr) % Math.max(1, Math.ceil(thr / 2)) === 0) {
      next.leech = true;
      becameLeech = true;
    }
    if (!fsrs) {
      next.ease = Math.max(1.3, (c.ease || 2.5) - 0.2);
      next.interval = 1;
    }
    const steps = o.relearningSteps.filter((m) => m > 0);
    if (steps.length) return { ...toStep(CardState.Relearning, 0, steps[0]), becameLeech };
    return { ...toReview(fsrs ? fsrsInterval(mem.s, o.retention) : 1), becameLeech };
  }

  // Difficile < Buono < Facile, sempre in ordine crescente
  const hardD = Math.max(reviewDays(HARD, c), 1);
  const goodD = Math.max(reviewDays(GOOD, c), hardD + 1);
  const easyD = Math.max(reviewDays(EASY, c), goodD + 1);
  if (!fsrs) {
    const e = c.ease || 2.5;
    next.ease = g === HARD ? Math.max(1.3, e - 0.15) : g === EASY ? e + 0.15 : e;
  }
  const days = g === HARD ? hardD : g === GOOD ? goodD : easyD;
  return toReview(days);
}

/** Anteprima delle 4 valutazioni (per le etichette sopra i pulsanti). */
export function previewAll(c: Sched, now: number, o: SchedOptions, key = ''): Record<Rating, AnswerResult> {
  const out = {} as Record<Rating, AnswerResult>;
  for (const g of RATINGS) out[g] = answer(c, g, now, o, key);
  // in ripasso i pulsanti devono restare in ordine anche dopo la variazione casuale
  if (c.state === CardState.Review) {
    for (const g of [GOOD, EASY] as Rating[]) {
      const prev = out[(g - 1) as Rating];
      if (prev.card.state === CardState.Review && out[g].intervalDays <= prev.intervalDays) {
        out[g] = answer(c, g, now, o, key + '+');
        if (out[g].intervalDays <= prev.intervalDays) {
          const d = Math.min(prev.intervalDays + 1, Math.max(1, o.maximumInterval));
          out[g] = { ...out[g], intervalDays: d, card: { ...out[g].card, interval: d, due: dueInDays(now, d, o.dayStartHour ?? 4) } };
          out[g].delayMs = out[g].card.due - now;
        }
      }
    }
  }
  return out;
}

/** Etichetta breve di un intervallo: "<1 min", "10 min", "1 h", "3 g", "2 mesi", "1,5 anni". */
export function formatDelay(r: Pick<AnswerResult, 'intervalDays' | 'delayMs'>): string {
  if (r.intervalDays === 0 || r.delayMs < DAY_MS / 2) {
    if (r.delayMs < MIN_MS) return '<1 min';
    const m = Math.round(r.delayMs / MIN_MS);
    if (m < 60) return `${m} min`;
    const h = r.delayMs / 3_600_000;
    return `${h < 10 ? Math.round(h * 10) / 10 : Math.round(h)} h`.replace('.', ',');
  }
  return formatDays(r.intervalDays);
}

export function formatDays(d: number): string {
  if (d < 31) return `${d} g`;
  if (d < 365) {
    const m = d / 30.44;
    return `${m < 10 ? (Math.round(m * 10) / 10).toString().replace('.', ',') : Math.round(m)} mesi`.replace(/^1 mesi/, '1 mese');
  }
  const y = d / 365.25;
  return `${(Math.round(y * 10) / 10).toString().replace('.', ',')} ann${Math.round(y * 10) / 10 === 1 ? 'o' : 'i'}`;
}

/** Riporta la carta allo stato "nuova" (Reimposta). */
export function resetSched(c: Sched): Sched {
  return { ...c, state: CardState.New, due: 0, stability: 0, difficulty: 0, interval: 0, ease: 2.5, reps: 0, lapses: 0, step: 0, lastReview: null, leech: false };
}

/** Riprogramma la carta tra `days` giorni (0 = oggi) come carta da ripasso. */
export function rescheduleSched(c: Sched, days: number, now: number, dsh = 4): Sched {
  const d = Math.max(0, Math.round(days));
  const due = d === 0 ? now : dueInDays(now, d, dsh);
  const s = c.stability > 0 ? c.stability : Math.max(1, d);
  return { ...c, state: CardState.Review, due, interval: Math.max(1, d), stability: s, difficulty: c.difficulty || 5, step: 0, lastReview: c.lastReview ?? now };
}

/**
 * Sessione di studio: sceglie la prossima carta, registra le risposte, annulla.
 * La coda vive in memoria (passare alla carta successiva è istantaneo); ogni risposta
 * viene salvata subito nel database, quindi chiudere l'app a metà non perde nulla.
 */
import { db, hlcNow } from '../db/db';
import { newId } from '../db/hlc';
import { CardState, type Card, type ReviewLog } from '../db/types';
import { endOfStudyDay, studyDay } from '../lib/counts';
import { dayStartHour } from '../lib/settings';
import { buildQueue, isLearning, LEARN_AHEAD_MS, type StudyQueue } from './queue';
import { answer, previewAll, type AnswerResult, type Rating } from './scheduler';

export interface SessionStats {
  studied: number;
  correct: number;
  byRating: [number, number, number, number];
  timeMs: number;
  startedAt: number;
}

interface UndoEntry {
  before: Card;
  logId: string;
  buried: { id: string; buriedUntil: number | null }[];
  stats: SessionStats;
}

export type CardKind = 'new' | 'learn' | 'review';

export class StudySession {
  q!: StudyQueue;
  stats: SessionStats = { studied: 0, correct: 0, byRating: [0, 0, 0, 0], timeMs: 0, startedAt: Date.now() };
  private history: UndoEntry[] = [];
  private sinceNew = 0;
  /** carta da mostrare per prima (dopo "Annulla") */
  private forced: Card | null = null;

  rootId: string;
  private constructor(rootId: string) {
    this.rootId = rootId;
  }

  static async start(rootId: string, now = Date.now()): Promise<StudySession> {
    const s = new StudySession(rootId);
    await s.reload(now);
    return s;
  }

  /** Ricostruisce la coda dal database (dopo annulla, modifiche, sospensioni…). */
  async reload(now = Date.now()): Promise<void> {
    this.q = await buildQueue(this.rootId, now);
    if (this.forced) {
      const id = this.forced.id;
      for (const list of [this.q.learn, this.q.review, this.q.news, this.q.learnLater]) {
        const i = list.findIndex((c) => c.id === id);
        if (i >= 0) list.splice(i, 1);
      }
    }
  }

  get canUndo(): boolean {
    return this.history.length > 0;
  }

  counts(): { new: number; learn: number; review: number } {
    const f = this.forced;
    return {
      new: this.q.news.length + (f && f.state === CardState.New ? 1 : 0),
      learn: this.q.learn.length + this.q.learnLater.length + (f && isLearning(f) ? 1 : 0),
      review: this.q.review.length + (f && f.state === CardState.Review ? 1 : 0),
    };
  }

  static kindOf(c: Card): CardKind {
    return c.state === CardState.New ? 'new' : isLearning(c) ? 'learn' : 'review';
  }

  /** Prossima carta da mostrare, o null se per ora non c'è niente. */
  current(now = Date.now()): Card | null {
    if (this.forced) return this.forced;
    // le carte in apprendimento che si avvicinano alla scadenza entrano nella coda
    while (this.q.learnLater.length && this.q.learnLater[0].due <= now + LEARN_AHEAD_MS) this.q.learn.push(this.q.learnLater.shift()!);
    this.q.learn.sort((a, b) => a.due - b.due);
    const dueLearn = this.q.learn[0];
    if (dueLearn && dueLearn.due <= now) return dueLearn;
    const r = this.q.review.length;
    const n = this.q.news.length;
    if (r && n) {
      // nuove distribuite tra i ripassi
      const every = Math.max(1, Math.floor((r + n) / n));
      return this.sinceNew + 1 >= every ? this.q.news[0] : this.q.review[0];
    }
    if (r) return this.q.review[0];
    if (n) return this.q.news[0];
    // nient'altro: le carte in apprendimento quasi scadute si mostrano in anticipo
    return dueLearn ?? null;
  }

  /** Quando tornerà disponibile una carta in apprendimento (se la coda è vuota per ora). */
  nextLearnDue(): number | null {
    return this.q.learnLater[0]?.due ?? this.q.learn[0]?.due ?? null;
  }

  isFinished(now = Date.now()): boolean {
    return !this.current(now) && this.nextLearnDue() == null;
  }

  preview(card: Card, now = Date.now()): Record<Rating, AnswerResult> {
    return previewAll(card, now, { ...this.q.presetOfCard(card), dayStartHour: dayStartHour() }, card.id);
  }

  private remove(id: string) {
    for (const list of [this.q.learn, this.q.review, this.q.news, this.q.learnLater]) {
      const i = list.findIndex((c) => c.id === id);
      if (i >= 0) list.splice(i, 1);
    }
  }

  /** Registra la risposta. Restituisce la carta aggiornata e se è diventata una sanguisuga. */
  async answer(card: Card, rating: Rating, durationMs: number, now = Date.now()): Promise<{ card: Card; leech: boolean }> {
    const dsh = dayStartHour();
    const preset = this.q.presetOfCard(card);
    const res = answer(card, rating, now, { ...preset, dayStartHour: dsh }, card.id);
    const updated: Card = { ...card, ...res.card, updatedAt: hlcNow() };
    // mazzo filtrato: la carta torna nel suo mazzo appena esce dall'apprendimento
    if (updated.originalDeckId && !isLearning(updated)) {
      updated.deckId = updated.originalDeckId;
      updated.originalDeckId = null;
    }
    const log: ReviewLog = {
      id: newId(),
      updatedAt: hlcNow(),
      cardId: card.id,
      ts: now,
      rating,
      stateBefore: card.state,
      interval: res.intervalDays,
      duration: Math.min(Math.max(0, Math.round(durationMs)), 120_000),
      deckId: card.originalDeckId ?? card.deckId,
      deletedAt: null,
    };
    // fratelli (stessa nota: inversa, altre lacune) rimandati a domani
    const buried: UndoEntry['buried'] = [];
    if (preset.buryRelated && card.state !== CardState.Relearning) {
      const tomorrow = studyDay(now, dsh) + 1;
      for (const s of [...this.q.review, ...this.q.news]) {
        if (s.noteId === card.noteId && s.id !== card.id) {
          buried.push({ id: s.id, buriedUntil: s.buriedUntil });
          this.remove(s.id);
        }
      }
      await db.transaction('rw', db.cards, async () => {
        for (const b of buried) await db.cards.update(b.id, { buriedUntil: tomorrow, updatedAt: hlcNow() });
      });
    }
    await db.transaction('rw', db.cards, db.revlog, async () => {
      await db.cards.put(updated);
      await db.revlog.add(log);
    });

    this.history.push({ before: card, logId: log.id, buried, stats: { ...this.stats, byRating: [...this.stats.byRating] as SessionStats['byRating'] } });
    if (this.history.length > 50) this.history.shift();
    this.stats.studied++;
    if (rating > 1) this.stats.correct++;
    this.stats.byRating[rating - 1]++;
    this.stats.timeMs += log.duration;

    if (this.forced?.id === card.id) this.forced = null;
    const kind = StudySession.kindOf(card);
    this.remove(card.id);
    if (kind === 'new') this.sinceNew = 0;
    else if (kind === 'review') this.sinceNew++;
    // ancora oggi in apprendimento → torna in coda
    if (isLearning(updated) && updated.due < endOfStudyDay(now, dsh)) {
      if (updated.due <= now + LEARN_AHEAD_MS) this.q.learn.push(updated);
      else {
        this.q.learnLater.push(updated);
        this.q.learnLater.sort((a, b) => a.due - b.due);
      }
    }
    return { card: updated, leech: res.becameLeech };
  }

  /** Annulla l'ultima risposta: ripristina carta, fratelli e statistiche. Restituisce la carta da rivedere. */
  async undo(): Promise<Card | null> {
    const h = this.history.pop();
    if (!h) return null;
    await db.transaction('rw', db.cards, db.revlog, async () => {
      await db.cards.put({ ...h.before, updatedAt: hlcNow() });
      await db.revlog.update(h.logId, { deletedAt: Date.now(), updatedAt: hlcNow() });
      for (const b of h.buried) await db.cards.update(b.id, { buriedUntil: b.buriedUntil, updatedAt: hlcNow() });
    });
    this.stats = h.stats;
    this.forced = h.before;
    await this.reload();
    return h.before;
  }

  /** Dopo un'azione esterna sulla carta corrente (sospesa, seppellita, modificata…). */
  async afterCardChange(): Promise<void> {
    this.forced = null;
    await this.reload();
  }
}

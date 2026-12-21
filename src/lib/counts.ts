/**
 * Contatori del giorno per ogni mazzo: nuove, in apprendimento, da ripassare.
 * I contatori di un mazzo includono i suoi sottomazzi.
 * I limiti giornalieri delle opzioni (nuove/giorno, ripassi/giorno) vengono
 * applicati nella fase 4 insieme alla coda di studio.
 */
import { CardState, type Card, type Deck } from '../db/types';

export interface DeckCounts {
  new: number;
  learn: number;
  review: number;
  total: number;
}

export const ZERO: DeckCounts = { new: 0, learn: 0, review: 0, total: 0 };

/** Fuso orario (minuti) per ora: evita di creare una Date per ogni risposta nelle statistiche. */
const tzCache = new Map<number, number>();

/** Numero del giorno di studio: il giorno "inizia" all'ora `dayStartHour` (come Anki, default 4:00). */
export function studyDay(ts: number, dayStartHour = 4): number {
  const t = ts - dayStartHour * 3_600_000;
  const hour = Math.floor(t / 3_600_000);
  let off = tzCache.get(hour);
  if (off === undefined) {
    off = new Date(t).getTimezoneOffset();
    if (tzCache.size > 100_000) tzCache.clear();
    tzCache.set(hour, off);
  }
  // giorni dall'epoca in ora locale
  return Math.floor((t - off * 60_000) / 86_400_000);
}

/** Momento (ms) in cui termina il giorno di studio corrente. */
export function endOfStudyDay(now: number, dayStartHour = 4): number {
  const d = new Date(now);
  const end = new Date(d.getFullYear(), d.getMonth(), d.getDate(), dayStartHour, 0, 0, 0);
  if (end.getTime() <= now) end.setDate(end.getDate() + 1);
  return end.getTime();
}

/** Contatori "propri" di ogni mazzo (senza sottomazzi). */
export function countOwn(cards: Card[], now: number, dayStartHour = 4): Map<string, DeckCounts> {
  const today = studyDay(now, dayStartHour);
  const dayEnd = endOfStudyDay(now, dayStartHour);
  const out = new Map<string, DeckCounts>();
  for (const c of cards) {
    if (c.deletedAt) continue;
    let k = out.get(c.deckId);
    if (!k) out.set(c.deckId, (k = { new: 0, learn: 0, review: 0, total: 0 }));
    k.total++;
    if (c.suspended || (c.buriedUntil != null && c.buriedUntil > today)) continue;
    if (c.state === CardState.New) k.new++;
    else if (c.state === CardState.Learning || c.state === CardState.Relearning) {
      if (c.due < dayEnd) k.learn++;
    } else if (c.due < dayEnd) k.review++;
  }
  return out;
}

/** Somma i contatori lungo l'albero: ogni mazzo include i propri discendenti. */
export function rollUp(decks: Deck[], own: Map<string, DeckCounts>): Map<string, DeckCounts> {
  const live = decks.filter((d) => !d.deletedAt);
  const ids = new Set(live.map((d) => d.id));
  const parentOf = new Map(live.map((d) => [d.id, d.parentId]));
  const out = new Map<string, DeckCounts>();
  for (const d of live) out.set(d.id, { ...(own.get(d.id) ?? ZERO) });
  for (const d of live) {
    const k = own.get(d.id);
    if (!k) continue;
    // risale gli antenati
    const seen = new Set([d.id]);
    let parent = d.parentId;
    while (parent && ids.has(parent) && !seen.has(parent)) {
      seen.add(parent);
      const pk = out.get(parent)!;
      pk.new += k.new;
      pk.learn += k.learn;
      pk.review += k.review;
      pk.total += k.total;
      parent = parentOf.get(parent) ?? null;
    }
  }
  return out;
}

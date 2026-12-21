/**
 * Azioni sulle carte (studio e, nella fase 7, browser delle carte): sospendi, seppellisci,
 * bandierina, reimposta, riprogramma. Tutte lavorano su più carte insieme.
 */
import { db, hlcNow } from '../db/db';
import type { Card } from '../db/types';
import { studyDay } from '../lib/counts';
import { dayStartHour } from '../lib/settings';
import { rescheduleSched, resetSched } from './scheduler';

export async function patchCards(ids: string[], fn: (c: Card) => Partial<Card>): Promise<Card[]> {
  return db.transaction('rw', db.cards, async () => {
    const cards = (await db.cards.bulkGet(ids)).filter((c): c is Card => !!c);
    const before = cards.map((c) => ({ ...c }));
    for (const c of cards) await db.cards.update(c.id, { ...fn(c), updatedAt: hlcNow() });
    return before;
  });
}

/** Ripristina copie precedenti (per "Annulla"). */
export async function restoreCards(before: Card[]): Promise<void> {
  await db.transaction('rw', db.cards, async () => {
    for (const c of before) await db.cards.put({ ...c, updatedAt: hlcNow() });
  });
}

/**
 * Sposta carte in un altro mazzo. Una carta che era in un mazzo filtrato
 * esce dal filtro e il nuovo mazzo diventa il suo mazzo "di casa".
 */
export const moveCards = (ids: string[], deckId: string) => patchCards(ids, () => ({ deckId, originalDeckId: null }));

export const setSuspended = (ids: string[], suspended: boolean) => patchCards(ids, () => ({ suspended }));

/** Seppellisce fino all'inizio del prossimo giorno di studio. */
export const buryCards = (ids: string[], now = Date.now()) => patchCards(ids, () => ({ buriedUntil: studyDay(now, dayStartHour()) + 1 }));

export const unburyCards = (ids: string[]) => patchCards(ids, () => ({ buriedUntil: null }));

export const setFlag = (ids: string[], flag: number) => patchCards(ids, () => ({ flag }));

/** Reimposta come nuove (perde i progressi; la cronologia delle risposte resta). */
export const resetCards = (ids: string[]) => patchCards(ids, (c) => ({ ...resetSched(c), newPosition: Date.now() }));

/** Riprogramma tra `days` giorni. */
export const rescheduleCards = (ids: string[], days: number, now = Date.now()) =>
  patchCards(ids, (c) => rescheduleSched(c, days, now, dayStartHour()));

/** Colori delle bandierine (1–7, come in Anki). */
export const FLAGS: { n: number; name: string; color: string }[] = [
  { n: 1, name: 'Rossa', color: '#ef4444' },
  { n: 2, name: 'Arancione', color: '#f97316' },
  { n: 3, name: 'Verde', color: '#22c55e' },
  { n: 4, name: 'Blu', color: '#3b82f6' },
  { n: 5, name: 'Rosa', color: '#ec4899' },
  { n: 6, name: 'Turchese', color: '#14b8a6' },
  { n: 7, name: 'Viola', color: '#a855f7' },
];

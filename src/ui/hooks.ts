/** Hook React che leggono dal database e si aggiornano da soli quando i dati cambiano. */
import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useMemo, useState } from 'react';
import { db } from '../db/db';
import type { Deck } from '../db/types';
import { buildTree, type DeckNode } from '../lib/deckTree';
import { endOfStudyDay, type DeckCounts } from '../lib/counts';
import { limitedCounts } from '../study/queue';
import { dayStartHour } from '../lib/settings';

export function useDecks(): Deck[] | undefined {
  return useLiveQuery(() => db.decks.toArray(), []);
}

export function useDeckTree(): { decks: Deck[]; tree: DeckNode[] } | undefined {
  const decks = useDecks();
  return useMemo(() => (decks ? { decks, tree: buildTree(decks) } : undefined), [decks]);
}

/** Ora corrente che si aggiorna ogni minuto (per i contatori "da ripassare oggi"). */
export function useNow(intervalMs = 60_000): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}

/** Contatori di ogni mazzo (sottomazzi inclusi), con i limiti giornalieri delle opzioni. */
export function useDeckCounts(): Map<string, DeckCounts> | undefined {
  const now = useNow();
  return useLiveQuery(async () => {
    const dsh = dayStartHour();
    const dayStart = endOfStudyDay(now, dsh) - 86_400_000;
    const [decks, cards, presets, logs] = await Promise.all([
      db.decks.toArray(),
      db.cards.toArray(),
      db.presets.toArray(),
      db.revlog.where('ts').aboveOrEqual(dayStart).toArray(),
    ]);
    return limitedCounts(decks, cards, new Map(presets.map((p) => [p.id, p])), logs, now, dsh);
  }, [now]);
}

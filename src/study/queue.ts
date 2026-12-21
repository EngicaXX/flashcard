/**
 * Coda di studio del giorno e contatori con i limiti delle opzioni.
 *
 * Limiti come in Anki: ogni mazzo ha "nuove al giorno" e "ripassi al giorno" (dalle sue opzioni,
 * eventualmente ereditate dal mazzo padre). Studiando un mazzo, ogni carta deve rientrare nel limite
 * del proprio mazzo e di tutti i mazzi sopra di esso fino a quello scelto.
 * Le carte già studiate oggi vengono sottratte dai limiti.
 * Le carte in apprendimento non hanno limiti.
 */
import { db, defaultPreset, DEFAULT_PRESET_ID } from '../db/db';
import { CardState, type Card, type Deck, type Preset, type ReviewLog } from '../db/types';
import { endOfStudyDay, studyDay, type DeckCounts } from '../lib/counts';
import { dayStartHour } from '../lib/settings';
import { seeded, DAY_MS } from './scheduler';

/** Id speciale: studia tutti i mazzi insieme (pulsante "Studia" della schermata principale). */
export const ALL_DECKS = 'tutti';

/** Mazzi coinvolti studiando `id` (il mazzo e i sottomazzi, o tutti). */
export function studyDeckIds(decks: Deck[], id: string): string[] {
  const live = decks.filter((d) => !d.deletedAt);
  if (id === ALL_DECKS) return live.map((d) => d.id);
  const out: string[] = [];
  const walk = (x: string) => {
    out.push(x);
    for (const d of live) if (d.parentId === x) walk(d.id);
  };
  if (live.some((d) => d.id === id)) walk(id);
  return out;
}

/* ---------------- opzioni (preset) con ereditarietà ---------------- */

/** Preset effettivo di un mazzo: il suo, altrimenti quello del primo antenato che ne ha uno, altrimenti il predefinito. */
export function presetFor(deckById: Map<string, Deck>, presets: Map<string, Preset>, deckId: string): Preset {
  const seen = new Set<string>();
  let d = deckById.get(deckId);
  while (d && !seen.has(d.id)) {
    seen.add(d.id);
    if (d.presetId && presets.has(d.presetId)) return presets.get(d.presetId)!;
    d = d.parentId ? deckById.get(d.parentId) : undefined;
  }
  return presets.get(DEFAULT_PRESET_ID) ?? defaultPreset();
}

/* ---------------- carte studiabili oggi ---------------- */

export function isAvailable(c: Card, today: number): boolean {
  return !c.deletedAt && !c.suspended && !(c.buriedUntil != null && c.buriedUntil > today);
}

export const isLearning = (c: Card) => c.state === CardState.Learning || c.state === CardState.Relearning;

/** Quante nuove e quanti ripassi sono già stati fatti oggi in ogni mazzo (solo il mazzo stesso). */
export function doneTodayByDeck(logs: ReviewLog[], cardDeck: Map<string, string>): Map<string, { news: number; reviews: number }> {
  const out = new Map<string, { news: number; reviews: number }>();
  const seenNew = new Set<string>();
  for (const l of logs) {
    if (l.deletedAt) continue;
    const deck = l.deckId ?? cardDeck.get(l.cardId);
    if (!deck) continue;
    let k = out.get(deck);
    if (!k) out.set(deck, (k = { news: 0, reviews: 0 }));
    if (l.stateBefore === CardState.New) {
      if (!seenNew.has(l.cardId)) k.news++;
      seenNew.add(l.cardId);
    } else if (l.stateBefore === CardState.Review) k.reviews++;
  }
  return out;
}

/** Aggiunge a una lista dentro una mappa (senza ricopiare la lista: con decine di migliaia di carte conta). */
function pushTo<K, V>(m: Map<K, V[]>, k: K, v: V) {
  const list = m.get(k);
  if (list) list.push(v);
  else m.set(k, [v]);
}

interface Tree {
  children: Map<string | null, Deck[]>;
  byId: Map<string, Deck>;
}
function makeTree(decks: Deck[]): Tree {
  const live = decks.filter((d) => !d.deletedAt);
  const byId = new Map(live.map((d) => [d.id, d]));
  const children = new Map<string | null, Deck[]>();
  for (const d of live) {
    const p = d.parentId && byId.has(d.parentId) ? d.parentId : null;
    pushTo(children, p, d);
  }
  return { children, byId };
}

/** Somma di un valore per mazzo lungo il sottoalbero. */
function subtreeSum(tree: Tree, id: string, own: (id: string) => number, memo = new Map<string, number>()): number {
  if (memo.has(id)) return memo.get(id)!;
  let s = own(id);
  for (const c of tree.children.get(id) ?? []) s += subtreeSum(tree, c.id, own, memo);
  memo.set(id, s);
  return s;
}

/* ---------------- contatori della lista dei mazzi ---------------- */

/**
 * Contatori di ogni mazzo (sottomazzi inclusi) con i limiti giornalieri applicati.
 * nuove(d) = min(limite rimasto di d, nuove proprie + Σ nuove(figli)), idem per i ripassi.
 */
export function limitedCounts(
  decks: Deck[],
  cards: Card[],
  presets: Map<string, Preset>,
  logsToday: ReviewLog[],
  now: number,
  dsh = dayStartHour(),
): Map<string, DeckCounts> {
  const tree = makeTree(decks);
  const today = studyDay(now, dsh);
  const dayEnd = endOfStudyDay(now, dsh);
  const own = new Map<string, DeckCounts>();
  const cardDeck = new Map<string, string>();
  const filtered = new Set([...tree.byId.values()].filter((d) => d.filter).map((d) => d.id));
  for (const c of cards) {
    cardDeck.set(c.id, c.deckId);
    if (c.deletedAt) continue;
    let k = own.get(c.deckId);
    if (!k) own.set(c.deckId, (k = { new: 0, learn: 0, review: 0, total: 0 }));
    k.total++;
    if (!isAvailable(c, today)) continue;
    if (c.state === CardState.New) k.new++;
    else if (isLearning(c)) {
      if (c.due < dayEnd) k.learn++;
    } else if (c.due < dayEnd || filtered.has(c.deckId)) k.review++;
  }
  const done = doneTodayByDeck(logsToday, cardDeck);
  const newDone = new Map<string, number>();
  const revDone = new Map<string, number>();
  const out = new Map<string, DeckCounts>();
  const visit = (d: Deck): DeckCounts => {
    const k = own.get(d.id) ?? { new: 0, learn: 0, review: 0, total: 0 };
    const acc = { ...k };
    for (const c of tree.children.get(d.id) ?? []) {
      const ck = visit(c);
      acc.new += ck.new;
      acc.learn += ck.learn;
      acc.review += ck.review;
      acc.total += ck.total;
    }
    if (filtered.has(d.id)) {
      out.set(d.id, acc);
      return acc;
    }
    const p = presetFor(tree.byId, presets, d.id);
    const nd = subtreeSum(tree, d.id, (id) => done.get(id)?.news ?? 0, newDone);
    const rd = subtreeSum(tree, d.id, (id) => done.get(id)?.reviews ?? 0, revDone);
    acc.new = Math.max(0, Math.min(acc.new, p.newPerDay - nd));
    acc.review = Math.max(0, Math.min(acc.review, p.reviewsPerDay - rd));
    out.set(d.id, acc);
    return acc;
  };
  for (const root of tree.children.get(null) ?? []) visit(root);
  return out;
}

/* ---------------- coda di una sessione ---------------- */

export interface StudyQueue {
  learn: Card[];
  review: Card[];
  news: Card[];
  /** carte in apprendimento che scadono più tardi oggi (oltre l'anticipo consentito) */
  learnLater: Card[];
  presetOf: (deckId: string) => Preset;
  presetOfCard: (c: Pick<Card, 'deckId' | 'originalDeckId'>) => Preset;
  deckIds: string[];
}

/** Ordine delle nuove e dei ripassi secondo le opzioni. */
function sortNew(list: Card[], p: Preset, today: number) {
  if (p.newOrder === 'random') list.sort((a, b) => seeded(a.id + today) - seeded(b.id + today));
  else list.sort((a, b) => a.newPosition - b.newPosition);
}
function sortReview(list: Card[], p: Preset, today: number) {
  if (p.reviewOrder === 'random') list.sort((a, b) => seeded(a.id + today) - seeded(b.id + today));
  else if (p.reviewOrder === 'difficulty') list.sort((a, b) => b.difficulty - a.difficulty || a.due - b.due);
  else list.sort((a, b) => a.due - b.due);
}

/**
 * Carte dei mazzi indicati, nel modo più veloce (misurato con 50.000 carte in un browser):
 *  - se sono gran parte della collezione: tutta la tabella e poi un filtro (~0,5 s);
 *  - altrimenti: una lettura dell'indice per ogni mazzo (`equals` usa getAll, molto più veloce di `anyOf`).
 * I conteggi per mazzo costano pochi millisecondi perché non leggono le carte.
 */
async function loadCards(ids: string[]): Promise<Card[]> {
  const [counts, total] = await Promise.all([Promise.all(ids.map((id) => db.cards.where('deckId').equals(id).count())), db.cards.count()]);
  const mine = counts.reduce((a, b) => a + b, 0);
  if (mine > 2000 && mine > total * 0.3) {
    const set = new Set(ids);
    return (await db.cards.toArray()).filter((c) => set.has(c.deckId));
  }
  const parts = await Promise.all(ids.filter((_, i) => counts[i] > 0).map((id) => db.cards.where('deckId').equals(id).toArray()));
  return parts.flat();
}

/**
 * Note eliminate: le loro carte non si studiano. Ogni nota eliminata ha un lotto del cestino (`trashBatch`),
 * che è indicizzato: così non serve rileggere tutte le note.
 */
async function deletedNoteIds(): Promise<Set<string>> {
  const keys = await db.notes.where('trashBatch').above('').primaryKeys();
  return new Set(keys as string[]);
}

/**
 * Costruisce la coda per studiare `rootId` (con i sottomazzi).
 */
export async function buildQueue(rootId: string, now = Date.now()): Promise<StudyQueue> {
  const dsh = dayStartHour();
  const [decks, presetList] = await Promise.all([db.decks.toArray(), db.presets.toArray()]);
  const tree = makeTree(decks);
  const presets = new Map(presetList.map((p) => [p.id, p]));
  const presetOf = (id: string) => presetFor(tree.byId, presets, id);
  const ids = studyDeckIds(decks, rootId);
  // le carte prestate a un mazzo filtrato usano le opzioni del loro mazzo di casa
  const presetOfCard = (c: Pick<Card, 'deckId' | 'originalDeckId'>) => presetOf(c.originalDeckId ?? c.deckId);

  const today = studyDay(now, dsh);
  const dayEnd = endOfStudyDay(now, dsh);
  const dayStart = dayEnd - DAY_MS;
  const [cards, logs, deadNotes] = await Promise.all([loadCards(ids), db.revlog.where('ts').aboveOrEqual(dayStart).toArray(), deletedNoteIds()]);

  const cardDeck = new Map(cards.map((c) => [c.id, c.deckId]));
  const done = doneTodayByDeck(logs, cardDeck);
  // mazzi filtrati: tutte le carte subito disponibili, senza limiti giornalieri
  const filtered = new Set([...tree.byId.values()].filter((d) => d.filter).map((d) => d.id));
  const learn: Card[] = [];
  const learnLater: Card[] = [];
  const ownNew = new Map<string, Card[]>();
  const ownRev = new Map<string, Card[]>();
  for (const c of cards) {
    if (!isAvailable(c, today) || deadNotes.has(c.noteId)) continue;
    if (isLearning(c)) {
      if (c.due <= now + LEARN_AHEAD_MS) learn.push(c);
      else if (c.due < dayEnd) learnLater.push(c);
    } else if (c.state === CardState.New) pushTo(ownNew, c.deckId, c);
    else if (c.due < dayEnd || filtered.has(c.deckId)) pushTo(ownRev, c.deckId, c);
  }

  // selezione gerarchica con i limiti
  const newDone = new Map<string, number>();
  const revDone = new Map<string, number>();
  const select = (id: string): { n: Card[]; r: Card[] } => {
    const p = presetOf(id);
    const n = [...(ownNew.get(id) ?? [])];
    const r = [...(ownRev.get(id) ?? [])];
    sortNew(n, p, today);
    sortReview(r, p, today);
    for (const ch of tree.children.get(id) ?? []) {
      const sub = select(ch.id);
      n.push(...sub.n);
      r.push(...sub.r);
    }
    if (filtered.has(id)) return { n, r };
    const nLeft = Math.max(0, p.newPerDay - subtreeSum(tree, id, (x) => done.get(x)?.news ?? 0, newDone));
    const rLeft = Math.max(0, p.reviewsPerDay - subtreeSum(tree, id, (x) => done.get(x)?.reviews ?? 0, revDone));
    return { n: n.slice(0, nLeft), r: r.slice(0, rLeft) };
  };
  let sel: { n: Card[]; r: Card[] } = { n: [], r: [] };
  if (rootId === ALL_DECKS) {
    // tutti i mazzi: ogni mazzo principale con i suoi limiti
    for (const root of tree.children.get(null) ?? []) {
      const x = select(root.id);
      sel.n.push(...x.n);
      sel.r.push(...x.r);
    }
  } else if (tree.byId.has(rootId)) sel = select(rootId);
  const rootPreset = rootId === ALL_DECKS ? (presets.get(DEFAULT_PRESET_ID) ?? defaultPreset()) : presetOf(rootId);
  sortNew(sel.n, rootPreset, today);
  sortReview(sel.r, rootPreset, today);
  learn.sort((a, b) => a.due - b.due);
  learnLater.sort((a, b) => a.due - b.due);
  return {
    learn,
    review: sel.r,
    news: sel.n,
    learnLater,
    presetOf,
    presetOfCard,
    deckIds: ids,
  };
}

/** Le carte in apprendimento possono essere mostrate fino a 20 minuti prima della scadenza a fine coda (come Anki). */
export const LEARN_AHEAD_MS = 20 * 60_000;

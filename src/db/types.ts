/**
 * Tipi dei record salvati nel database locale (IndexedDB).
 *
 * Ogni record sincronizzabile ha:
 *  - `id`        identificativo casuale, uguale su tutti i dispositivi
 *  - `updatedAt` timestamp HLC (vedi hlc.ts) dell'ultima modifica: decide chi vince in sync
 *  - `deletedAt` se valorizzato il record è nel cestino (eliminazione morbida)
 *  - `trashBatch` raggruppa gli elementi eliminati con un'unica azione (per "Annulla" e cestino)
 */

export interface Syncable {
  id: string;
  updatedAt: string;
  deletedAt?: number | null;
  trashBatch?: string | null;
}

/** Ricerca salvata di un mazzo filtrato (vedi browse/filtered.ts). */
export interface DeckFilter {
  query: string;
  limit: number;
  /** se true i ripassi nel mazzo filtrato aggiornano la programmazione */
  reschedule: boolean;
  /** ordine con cui scegliere le carte quando sono più del limite */
  order?: FilterOrder;
}
export type FilterOrder = 'due' | 'random' | 'added' | 'lapses';

export interface Deck extends Syncable {
  /** nome del solo livello (senza "::") */
  name: string;
  parentId: string | null;
  description: string;
  /** chiave di colore della palette (vedi lib/deckStyle.ts) o stringa vuota */
  color: string;
  /** chiave dell'icona (vedi lib/deckStyle.ts) o stringa vuota */
  icon: string;
  /** preset di opzioni proprio; null = eredita dal padre */
  presetId: string | null;
  collapsed: boolean;
  createdAt: number;
  filter?: DeckFilter | null;
}

export type NoteType =
  | 'basic'
  | 'basic-reverse'
  | 'quiz-single'
  | 'quiz-multi'
  | 'true-false'
  | 'cloze'
  | 'typed';

/** Opzione di un quiz (testo in Markdown). */
export interface QuizOption {
  text: string;
  correct: boolean;
}

export interface Note extends Syncable {
  type: NoteType;
  /**
   * Campi del contenuto in Markdown; dipendono dal tipo (vedi cards/model.ts):
   *  basic, basic-reverse, typed: front, back (+ extra)
   *  quiz-single, quiz-multi:     question, explanation (+ options)
   *  true-false:                  statement, explanation (+ truth)
   *  cloze:                       text, extra
   */
  fields: Record<string, string>;
  /** opzioni dei quiz */
  options?: QuizOption[];
  /** non rimescolare le opzioni (utile per "Tutte le precedenti") */
  lockOrder?: boolean;
  /** risposta corretta del vero/falso */
  truth?: boolean;
  tags: string[];
  /** note personali, visibili solo nel retro */
  personal: string;
  source: string;
  /** id esterno dal file di import: reimportare aggiorna invece di duplicare */
  extId?: string | null;
  /** impronta del testo importato (riconosce i file reimportati senza modifiche) */
  srcHash?: string | null;
  createdAt: number;
  modifiedAt: number;
}

/** Stato di apprendimento, come in Anki/FSRS. */
export const CardState = {
  New: 0,
  Learning: 1,
  Review: 2,
  Relearning: 3,
} as const;
export type CardState = (typeof CardState)[keyof typeof CardState];

export interface Card extends Syncable {
  noteId: string;
  /** indice della carta dentro la nota (0 = A→B, 1 = B→A, n = lacuna cN…) */
  ord: number;
  deckId: string;
  /** mazzo originale se la carta è temporaneamente in un mazzo filtrato */
  originalDeckId?: string | null;
  state: CardState;
  /** scadenza (ms epoch) */
  due: number;
  /** posizione nella coda delle nuove */
  newPosition: number;
  stability: number;
  difficulty: number;
  /** intervallo corrente in giorni */
  interval: number;
  /** fattore di facilità per SM-2 (2.5 = 250%) */
  ease: number;
  reps: number;
  lapses: number;
  /** passo di apprendimento corrente */
  step: number;
  lastReview: number | null;
  suspended: boolean;
  /** seppellita fino a questo giorno di studio (numero di giorno) */
  buriedUntil: number | null;
  /** bandierina 0 = nessuna, 1-7 colori */
  flag: number;
  leech: boolean;
}

export interface ReviewLog {
  id: string;
  updatedAt: string;
  cardId: string;
  /** momento della risposta (ms epoch) */
  ts: number;
  /** 1 Di nuovo, 2 Difficile, 3 Buono, 4 Facile */
  rating: 1 | 2 | 3 | 4;
  stateBefore: CardState;
  interval: number;
  /** tempo impiegato (ms) */
  duration: number;
  /** mazzo della carta al momento della risposta (per i limiti giornalieri e le statistiche) */
  deckId?: string;
  /** risposta annullata ("Annulla" in studio): resta come record cancellato per la sincronizzazione */
  deletedAt?: number | null;
}

export interface MediaFile {
  /** nome del file usato nelle carte (es. "cuore.png") */
  id: string;
  updatedAt: string;
  mime: string;
  size: number;
  /** impronta SHA-256 del contenuto, usata per la sync */
  hash: string;
  /** contenuto; null se arrivato dalla sync ma non ancora scaricato */
  blob: Blob | null;
  deletedAt?: number | null;
}

export interface Preset extends Syncable {
  name: string;
  algorithm: 'fsrs' | 'sm2';
  newPerDay: number;
  reviewsPerDay: number;
  /** minuti */
  learningSteps: number[];
  relearningSteps: number[];
  /** ritenzione desiderata FSRS (0.7–0.99) */
  retention: number;
  maximumInterval: number;
  newOrder: 'added' | 'random';
  reviewOrder: 'due' | 'random' | 'difficulty';
  leechThreshold: number;
  buryRelated: boolean;
}

/** Versione di un record scartata dalla sync in un conflitto (solo locale, recuperabile). */
export interface Conflict {
  id: string;
  table: 'decks' | 'notes' | 'presets' | 'templates';
  recordId: string;
  record: Record<string, unknown>;
  /** quando è stata scartata (ms) */
  at: number;
  /** chi ha vinto: la versione dell'altro dispositivo o quella di questo */
  winner: 'remote' | 'local';
}

/** Backup locale della collezione (solo su questo dispositivo). */
export interface Backup {
  id: string;
  at: number;
  reason: 'auto' | 'manuale' | 'prima del ripristino';
  notes: number;
  cards: number;
  size: number;
  /** collezione compressa (JSON gzip, senza il contenuto dei file multimediali) */
  data: Blob;
}

/** Coppie chiave/valore: impostazioni e stato locale. */
export interface KV {
  key: string;
  value: unknown;
}

/** Modello di carta riutilizzabile ("Definizione", "Formula + esempio"…). */
export interface Template extends Syncable {
  name: string;
  type: NoteType;
  fields: Record<string, string>;
  options?: QuizOption[];
  tags: string[];
  createdAt: number;
}

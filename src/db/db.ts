/**
 * Database locale (IndexedDB tramite Dexie).
 * Tutti i dati dell'app vivono qui; la sync (fase 6) copia le differenze altrove.
 */
import Dexie, { type Table } from 'dexie';
import type { Backup, Card, Conflict, Deck, KV, MediaFile, Note, Preset, ReviewLog, Template } from './types';
import { hlcNow } from './hlc';

export class FlashcardDB extends Dexie {
  decks!: Table<Deck, string>;
  notes!: Table<Note, string>;
  cards!: Table<Card, string>;
  revlog!: Table<ReviewLog, string>;
  media!: Table<MediaFile, string>;
  presets!: Table<Preset, string>;
  kv!: Table<KV, string>;
  templates!: Table<Template, string>;
  conflicts!: Table<Conflict, string>;
  backups!: Table<Backup, string>;

  constructor(name = 'flashcards') {
    super(name);
    this.version(1).stores({
      decks: 'id, parentId, updatedAt, trashBatch',
      notes: 'id, extId, updatedAt, *tags, trashBatch',
      cards: 'id, noteId, deckId, due, state, updatedAt, trashBatch',
      revlog: 'id, cardId, ts, updatedAt',
      media: 'id, hash, updatedAt',
      presets: 'id, updatedAt',
      kv: 'key',
    });
    // v2: modelli di carta
    this.version(2).stores({ templates: 'id, updatedAt' });
    // v3: versioni scartate dalla sync
    this.version(3).stores({ conflicts: 'id, recordId, at', backups: 'id, at' });
  }
}

export let db = new FlashcardDB();

/** Solo per i test: usa un database nuovo e vuoto. */
export function _resetDbForTests(name: string): FlashcardDB {
  db = new FlashcardDB(name);
  return db;
}

export const DEFAULT_PRESET_ID = 'default';

export function defaultPreset(): Preset {
  return {
    id: DEFAULT_PRESET_ID,
    updatedAt: '000000000000000:0000:init',
    name: 'Predefinito',
    algorithm: 'fsrs',
    newPerDay: 20,
    reviewsPerDay: 200,
    learningSteps: [1, 10],
    relearningSteps: [10],
    retention: 0.9,
    maximumInterval: 36500,
    newOrder: 'added',
    reviewOrder: 'due',
    leechThreshold: 8,
    buryRelated: true,
  };
}

/** Crea i dati minimi al primo avvio. */
export async function ensureSeed(): Promise<void> {
  await db.transaction('rw', db.presets, async () => {
    if (!(await db.presets.get(DEFAULT_PRESET_ID))) {
      await db.presets.put(defaultPreset());
    }
  });
}

/** Lettura/scrittura impostazioni chiave-valore. */
export async function getKV<T>(key: string, fallback: T): Promise<T> {
  const row = await db.kv.get(key);
  return row ? (row.value as T) : fallback;
}

export async function setKV(key: string, value: unknown): Promise<void> {
  await db.kv.put({ key, value });
}

export { hlcNow };

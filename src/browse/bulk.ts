/**
 * Operazioni in blocco sulle note del browser: tag, trova e sostituisci, eliminazione, duplicati.
 * Ogni operazione restituisce ciò che serve per "Annulla".
 */
import { db, hlcNow } from '../db/db';
import { newId } from '../db/hlc';
import type { Note } from '../db/types';
import { draftFromNote, normalizeTags, updateNote } from '../cards/model';
import { fold, noteTitle } from './search';

/** Ripristina copie precedenti delle note (per "Annulla"), riallineando le carte. */
export async function restoreNotes(before: Note[]): Promise<void> {
  for (const n of before) {
    try {
      await updateNote(n.id, draftFromNote(n));
    } catch {
      await db.notes.put({ ...n, updatedAt: hlcNow() });
    }
  }
}

async function patchNotes(ids: string[], fn: (n: Note) => Partial<Note> | null): Promise<Note[]> {
  return db.transaction('rw', db.notes, async () => {
    const notes = (await db.notes.bulkGet(ids)).filter((n): n is Note => !!n && !n.deletedAt);
    const before: Note[] = [];
    const now = Date.now();
    for (const n of notes) {
      const patch = fn(n);
      if (!patch) continue;
      before.push({ ...n });
      await db.notes.update(n.id, {
        ...patch,
        updatedAt: hlcNow(),
        modifiedAt: now,
      });
    }
    return before;
  });
}

export function addTags(noteIds: string[], tags: string[]): Promise<Note[]> {
  const add = normalizeTags(tags);
  return patchNotes(noteIds, (n) => {
    const next = normalizeTags([...n.tags, ...add]);
    return next.length === n.tags.length ? null : { tags: next };
  });
}

/** Toglie i tag indicati (e i loro sotto-tag). */
export function removeTags(noteIds: string[], tags: string[]): Promise<Note[]> {
  const rm = normalizeTags(tags).map(fold);
  return patchNotes(noteIds, (n) => {
    const next = n.tags.filter((t) => !rm.some((r) => fold(t) === r || fold(t).startsWith(r + '::')));
    return next.length === n.tags.length ? null : { tags: next };
  });
}

/** Mette nel cestino più note insieme, con un unico lotto (per "Annulla" e per il cestino). */
export async function trashNotes(noteIds: string[]): Promise<string> {
  const batch = newId();
  const now = Date.now();
  await db.transaction('rw', db.notes, db.cards, async () => {
    for (const id of noteIds) {
      const n = await db.notes.get(id);
      if (!n || n.deletedAt) continue;
      await db.notes.update(id, {
        deletedAt: now,
        trashBatch: batch,
        updatedAt: hlcNow(),
      });
      const cards = await db.cards.where('noteId').equals(id).toArray();
      for (const c of cards)
        if (!c.deletedAt)
          await db.cards.update(c.id, {
            deletedAt: now,
            trashBatch: batch,
            updatedAt: hlcNow(),
          });
    }
  });
  return batch;
}

/* ---------------- trova e sostituisci ---------------- */

export type ReplaceField = 'all' | 'question' | 'answer' | 'options' | 'personal' | 'source';

export const REPLACE_FIELDS: { id: ReplaceField; label: string }[] = [
  { id: 'all', label: 'Tutti i campi' },
  { id: 'question', label: 'Domanda / fronte / testo' },
  { id: 'answer', label: 'Risposta / retro / spiegazione' },
  { id: 'options', label: 'Opzioni dei quiz' },
  { id: 'personal', label: 'Note personali' },
  { id: 'source', label: 'Fonte' },
];

const QUESTION_KEYS = ['front', 'question', 'statement', 'text'];
const ANSWER_KEYS = ['back', 'explanation', 'extra'];

export interface ReplaceSpec {
  find: string;
  replace: string;
  field: ReplaceField;
  regex: boolean;
  matchCase: boolean;
}

/** Espressione da cercare; lancia un errore comprensibile se l'espressione regolare non è valida. */
export function replaceRegex(spec: ReplaceSpec): RegExp {
  const src = spec.regex ? spec.find : spec.find.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  try {
    return new RegExp(src, spec.matchCase ? 'g' : 'gi');
  } catch {
    throw new Error('Espressione regolare non valida');
  }
}

/** Nota con le sostituzioni applicate (null se non cambia nulla) e numero di sostituzioni. */
export function replaceInNote(n: Note, spec: ReplaceSpec, re = replaceRegex(spec)): { note: Note; count: number } | null {
  if (!spec.find) return null;
  let count = 0;
  // con l'espressione regolare $1, $2… nel testo sostitutivo; senza, il testo è letterale
  const rep = spec.regex ? spec.replace : spec.replace.replace(/\$/g, '$$$$');
  const sub = (s: string) => {
    re.lastIndex = 0;
    const m = s.match(re);
    if (!m) return s;
    count += m.length;
    re.lastIndex = 0;
    return s.replace(re, rep);
  };
  const f = spec.field;
  const fields = { ...n.fields };
  for (const k of Object.keys(fields)) {
    if (f === 'all' || (f === 'question' && QUESTION_KEYS.includes(k)) || (f === 'answer' && ANSWER_KEYS.includes(k))) fields[k] = sub(fields[k]);
  }
  const options = n.options && (f === 'all' || f === 'options') ? n.options.map((o) => ({ ...o, text: sub(o.text) })) : n.options;
  const personal = f === 'all' || f === 'personal' ? sub(n.personal) : n.personal;
  const source = f === 'all' || f === 'source' ? sub(n.source) : n.source;
  if (!count) return null;
  return { note: { ...n, fields, options, personal, source }, count };
}

export interface ReplaceResult {
  notes: number;
  replacements: number;
  /** note non salvate perché il risultato non è valido (es. campo obbligatorio vuoto) */
  failed: number;
  before: Note[];
}

/** Anteprima: quante note e quante sostituzioni. */
export async function previewReplace(noteIds: string[], spec: ReplaceSpec): Promise<{ notes: number; replacements: number }> {
  const re = replaceRegex(spec);
  const notes = (await db.notes.bulkGet(noteIds)).filter((n): n is Note => !!n && !n.deletedAt);
  let count = 0;
  let touched = 0;
  for (const n of notes) {
    const r = replaceInNote(n, spec, re);
    if (r) {
      touched++;
      count += r.count;
    }
  }
  return { notes: touched, replacements: count };
}

export async function applyReplace(noteIds: string[], spec: ReplaceSpec): Promise<ReplaceResult> {
  const re = replaceRegex(spec);
  const notes = (await db.notes.bulkGet(noteIds)).filter((n): n is Note => !!n && !n.deletedAt);
  const out: ReplaceResult = {
    notes: 0,
    replacements: 0,
    failed: 0,
    before: [],
  };
  for (const n of notes) {
    const r = replaceInNote(n, spec, re);
    if (!r) continue;
    try {
      // updateNote riallinea le carte (es. lacune cloze aggiunte o tolte)
      await updateNote(n.id, draftFromNote(r.note));
      out.before.push(n);
      out.notes++;
      out.replacements += r.count;
    } catch {
      out.failed++;
    }
  }
  return out;
}

/* ---------------- duplicati ---------------- */

/** Chiave di confronto: testo principale senza formattazione, maiuscole, accenti e spazi. */
export function duplicateKey(n: Note): string {
  return fold(noteTitle(n)).replace(/[^\p{L}\p{N}]+/gu, '');
}

/** Gruppi di note con lo stesso testo principale (almeno due), dal più numeroso. */
export function findDuplicates(notes: Note[]): Note[][] {
  const groups = new Map<string, Note[]>();
  for (const n of notes) {
    if (n.deletedAt) continue;
    const k = duplicateKey(n);
    if (!k || k === 'senzatesto') continue;
    {
      const list = groups.get(k);
      if (list) list.push(n);
      else groups.set(k, [n]);
    }
  }
  return [...groups.values()]
    .filter((g) => g.length > 1)
    .map((g) => g.sort((a, b) => a.createdAt - b.createdAt))
    .sort((a, b) => b.length - a.length || fold(noteTitle(a[0])).localeCompare(fold(noteTitle(b[0]))));
}

/**
 * Motore di import comune a .md, .zip e cartella:
 *  1. planImport: decide per ogni carta se crearla, aggiornarla o saltarla (anteprima, nessuna scrittura)
 *  2. applyImport: scrive nel database, importa le immagini citate e riscrive i loro nomi.
 *
 * Regole:
 *  - carta con @id già presente → aggiornata (i progressi di studio restano); se il testo è identico → saltata
 *  - carta senza id identica a una già presente → saltata (reimportare lo stesso file non duplica)
 *  - i mazzi mancanti vengono creati ("A::B::C")
 */
import { db } from '../db/db';
import type { Note } from '../db/types';
import { createNote, updateNote, type NoteDraft } from '../cards/model';
import { ensureDeckPath } from '../lib/decks';
import { addMedia } from '../lib/media';
import { isLocalMedia, mediaName } from '../render/markdown';
import type { ParsedCard } from './mdFormat';

export interface SourcedCard extends ParsedCard {
  /** percorso del file da cui viene (per i messaggi e le immagini relative) */
  file: string;
}

export interface FileIssue {
  file: string;
  line: number;
  message: string;
}

export type PlanAction = 'create' | 'update' | 'skip';

export interface PlanItem {
  card: SourcedCard;
  action: PlanAction;
  reason: string;
  noteId?: string;
}

export interface ImportPlan {
  items: PlanItem[];
  errors: FileIssue[];
  /** mazzi che verranno creati */
  newDecks: string[];
}

export interface ImportSummary {
  created: number;
  updated: number;
  skipped: number;
  errors: FileIssue[];
  /** carte create/aggiornate per mazzo */
  decks: string[];
}

/** Cerca un file citato (percorso relativo al file .md). */
export type MediaResolver = (fromFile: string, ref: string) => Promise<Blob | null>;

const deckKey = (p: string) =>
  p
    .split('::')
    .map((x) => x.trim().toLocaleLowerCase())
    .filter(Boolean)
    .join('::');

/** Percorsi completi dei mazzi esistenti (in minuscolo). */
async function existingDeckPaths(): Promise<Set<string>> {
  const decks = (await db.decks.toArray()).filter((d) => !d.deletedAt);
  const byId = new Map(decks.map((d) => [d.id, d]));
  const out = new Set<string>();
  for (const d of decks) {
    const parts: string[] = [];
    let x: typeof d | undefined = d;
    let guard = 0;
    while (x && guard++ < 100) {
      parts.unshift(x.name);
      x = x.parentId ? byId.get(x.parentId) : undefined;
    }
    out.add(deckKey(parts.join('::')));
  }
  return out;
}

export async function planImport(cards: SourcedCard[], errors: FileIssue[] = []): Promise<ImportPlan> {
  const notes = (await db.notes.toArray()).filter((n) => !n.deletedAt);
  const byExt = new Map<string, Note>();
  const byId = new Map<string, Note>();
  const byHash = new Map<string, Note>();
  for (const n of notes) {
    byId.set(n.id, n);
    if (n.extId) byExt.set(n.extId, n);
    if (n.srcHash) byHash.set(n.srcHash, n);
  }
  const decks = await existingDeckPaths();
  const newDecks = new Set<string>();
  const seenIds = new Map<string, SourcedCard>();
  const seenHash = new Set<string>();
  const items: PlanItem[] = [];
  const errs = [...errors];

  for (const card of cards) {
    if (card.extId) {
      const prev = seenIds.get(card.extId);
      if (prev) {
        errs.push({ file: card.file, line: card.line, message: `Id «${card.extId}» ripetuto (già usato alla riga ${prev.line} di ${prev.file}).` });
        continue;
      }
      seenIds.set(card.extId, card);
      const existing = byExt.get(card.extId) ?? byId.get(card.extId);
      if (existing) {
        if (existing.srcHash === card.srcHash) items.push({ card, action: 'skip', reason: 'invariata', noteId: existing.id });
        else items.push({ card, action: 'update', reason: 'modificata', noteId: existing.id });
        if (!decks.has(deckKey(card.deck))) newDecks.add(card.deck);
        continue;
      }
    } else {
      const dup = byHash.get(card.srcHash);
      if (dup || seenHash.has(card.srcHash)) {
        items.push({ card, action: 'skip', reason: dup ? 'già presente' : 'ripetuta nel file', noteId: dup?.id });
        continue;
      }
    }
    seenHash.add(card.srcHash);
    items.push({ card, action: 'create', reason: 'nuova' });
    if (!decks.has(deckKey(card.deck))) newDecks.add(card.deck);
  }
  return { items, errors: errs, newDecks: [...newDecks] };
}

const MD_MEDIA_RE = /(!\[[^\]\n]*\]\()([^)\s\n]+)((?:\s+"[^"\n]*")?\))/g;

/** Importa le immagini citate nel testo e riscrive i riferimenti con il nome salvato. */
async function importMediaRefs(
  text: string,
  file: string,
  resolve: MediaResolver,
  cache: Map<string, string | null>,
  missing: (ref: string) => void,
): Promise<string> {
  const refs = [...text.matchAll(MD_MEDIA_RE)].map((m) => m[2]).filter((r) => isLocalMedia(r));
  if (!refs.length) return text;
  const map = new Map<string, string>();
  for (const ref of refs) {
    const key = `${file}\u0000${ref}`;
    let name = cache.get(key);
    if (name === undefined) {
      const blob = await resolve(file, mediaName(ref));
      if (blob) name = await addMedia(blob, mediaName(ref).split('/').pop() || 'file');
      else name = (await db.media.get(mediaName(ref))) ? mediaName(ref) : null;
      cache.set(key, name);
      if (!name) missing(ref);
    }
    if (name) map.set(ref, name);
  }
  return text.replace(MD_MEDIA_RE, (m, a: string, ref: string, b: string) => (map.has(ref) ? `${a}${map.get(ref)}${b}` : m));
}

export async function applyImport(plan: ImportPlan, resolve: MediaResolver, onProgress?: (done: number, total: number) => void): Promise<ImportSummary> {
  const summary: ImportSummary = { created: 0, updated: 0, skipped: 0, errors: [...plan.errors], decks: [] };
  const deckIds = new Map<string, string>();
  const mediaCache = new Map<string, string | null>();
  const touched = new Set<string>();
  const todo = plan.items;
  let done = 0;
  for (const item of todo) {
    done++;
    if (item.action === 'skip') {
      summary.skipped++;
      continue;
    }
    const c = item.card;
    try {
      const dk = deckKey(c.deck);
      let deckId = deckIds.get(dk);
      if (!deckId) {
        deckId = (await ensureDeckPath(c.deck)).id;
        deckIds.set(dk, deckId);
      }
      const missing = (ref: string) => summary.errors.push({ file: c.file, line: c.line, message: `File non trovato: ${ref} (la carta è stata importata senza).` });
      const fields: Record<string, string> = {};
      for (const [k, v] of Object.entries(c.fields)) fields[k] = await importMediaRefs(v, c.file, resolve, mediaCache, missing);
      const options = c.options ? await Promise.all(c.options.map(async (o) => ({ ...o, text: await importMediaRefs(o.text, c.file, resolve, mediaCache, missing) }))) : undefined;
      const draft: NoteDraft = { type: c.type, fields, options, truth: c.truth, lockOrder: c.lockOrder, tags: c.tags, personal: c.personal, source: c.source };
      const extra: Partial<Note> = { extId: c.extId, srcHash: c.srcHash };
      if (item.action === 'update' && item.noteId) {
        await updateNote(item.noteId, draft, deckId, extra);
        summary.updated++;
      } else {
        await createNote(draft, deckId, extra);
        summary.created++;
      }
      touched.add(c.deck);
    } catch (e) {
      summary.errors.push({ file: c.file, line: c.line, message: (e as Error).message });
    }
    if (onProgress && (done % 20 === 0 || done === todo.length)) onProgress(done, todo.length);
  }
  summary.decks = [...touched];
  return summary;
}

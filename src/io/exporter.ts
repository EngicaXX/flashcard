/**
 * Esportazione: un mazzo (con i sottomazzi) o tutta la collezione
 *  - .zip nel formato nativo: un file .md per mazzo + immagini, reimportabile senza perdite
 *  - .apkg per tornare ad Anki
 *  - collezione completa: .zip con i .md, le immagini e una copia esatta dei dati (collezione.json)
 */
import { db } from '../db/db';
import type { Card, Deck, Note } from '../db/types';
import { buildApkg } from './anki';
import { serializeCardFile, type ExportNote } from './mdFormat';
import { makeZip } from './files';
import { isLocalMedia, mediaName } from '../render/markdown';

export const ALL = 'tutti';

interface Selection {
  decks: Deck[];
  paths: Map<string, string>;
  notes: Note[];
  cards: Card[];
  /** mazzo "principale" di ogni nota (quello della sua prima carta) */
  noteDeck: Map<string, string>;
}

function pathOf(byId: Map<string, Deck>, id: string): string {
  const parts: string[] = [];
  let d = byId.get(id);
  let guard = 0;
  while (d && guard++ < 100) {
    parts.unshift(d.name);
    d = d.parentId ? byId.get(d.parentId) : undefined;
  }
  return parts.join('::');
}

async function select(rootId: string): Promise<Selection> {
  const all = (await db.decks.toArray()).filter((d) => !d.deletedAt);
  const byId = new Map(all.map((d) => [d.id, d]));
  let decks: Deck[];
  if (rootId === ALL) decks = all;
  else {
    const ids = new Set<string>([rootId]);
    let grew = true;
    while (grew) {
      grew = false;
      for (const d of all) if (d.parentId && ids.has(d.parentId) && !ids.has(d.id)) (ids.add(d.id), (grew = true));
    }
    decks = all.filter((d) => ids.has(d.id));
  }
  const deckIds = new Set(decks.map((d) => d.id));
  const cards = (
    await db.cards
      .where('deckId')
      .anyOf([...deckIds])
      .toArray()
  ).filter((c) => !c.deletedAt);
  const noteIds = [...new Set(cards.map((c) => c.noteId))];
  const notes = (await db.notes.bulkGet(noteIds)).filter((n): n is Note => !!n && !n.deletedAt);
  const live = new Set(notes.map((n) => n.id));
  const noteDeck = new Map<string, string>();
  for (const c of [...cards].sort((a, b) => a.ord - b.ord)) if (!noteDeck.has(c.noteId)) noteDeck.set(c.noteId, c.deckId);
  const paths = new Map(decks.map((d) => [d.id, pathOf(byId, d.id)]));
  return {
    decks,
    paths,
    notes,
    cards: cards.filter((c) => live.has(c.noteId)),
    noteDeck,
  };
}

/** Nomi dei file citati dalle note. */
function referencedMedia(notes: Note[]): Set<string> {
  const out = new Set<string>();
  const re = /!\[[^\]\n]*\]\(([^)\s\n]+)/g;
  for (const n of notes) {
    const texts = [...Object.values(n.fields), ...(n.options ?? []).map((o) => o.text), n.personal];
    for (const t of texts) for (const m of (t ?? '').matchAll(re)) if (isLocalMedia(m[1])) out.add(mediaName(m[1]));
  }
  return out;
}

async function mediaFiles(names: Set<string>): Promise<{ name: string; blob: Blob }[]> {
  const rows = await db.media.bulkGet([...names]);
  return rows.filter((m) => m && !m.deletedAt && m.blob).map((m) => ({ name: m!.id, blob: m!.blob! }));
}

const fileNameFor = (path: string) =>
  `${
    path
      .replace(/::/g, ' - ')
      .replace(/[\\/:*?"<>|]+/g, '_')
      .trim() || 'mazzo'
  }.md`;

function toExportNote(n: Note, deck: string): ExportNote {
  return { ...n, id: n.extId ?? n.id, deck };
}

export const safeName = (s: string) =>
  s
    .replace(/::/g, ' - ')
    .replace(/[\\/:*?"<>|]+/g, '_')
    .trim() || 'flashcard';

/** File .md per mazzo (il mazzo di ogni nota è quello della sua prima carta). */
function markdownFiles(sel: Selection): Map<string, string> {
  const byDeck = new Map<string, Note[]>();
  for (const n of sel.notes) {
    const d = sel.noteDeck.get(n.id)!;
    {
      const list = byDeck.get(d);
      if (list) list.push(n);
      else byDeck.set(d, [n]);
    }
  }
  const files = new Map<string, string>();
  for (const [deckId, notes] of byDeck) {
    const path = sel.paths.get(deckId) ?? 'Importate';
    notes.sort((a, b) => a.createdAt - b.createdAt);
    files.set(
      fileNameFor(path),
      serializeCardFile(
        path,
        notes.map((n) => toExportNote(n, path)),
      ),
    );
  }
  return files;
}

export async function exportMarkdownZip(rootId: string): Promise<{ blob: Blob; notes: number; media: number }> {
  const sel = await select(rootId);
  const files = new Map<string, Blob | string>(markdownFiles(sel));
  const media = await mediaFiles(referencedMedia(sel.notes));
  for (const m of media) files.set(m.name, m.blob);
  return {
    blob: await makeZip(files),
    notes: sel.notes.length,
    media: media.length,
  };
}

export async function exportApkg(rootId: string): Promise<{ blob: Blob; notes: number; media: number }> {
  const sel = await select(rootId);
  const cardIds = new Set(sel.cards.map((c) => c.id));
  const revlog = (
    await db.revlog
      .where('cardId')
      .anyOf([...cardIds])
      .toArray()
  ).filter((r) => !r.deletedAt);
  const media = await mediaFiles(referencedMedia(sel.notes));
  const blob = await buildApkg({
    decks: sel.decks.map((d) => ({ id: d.id, path: sel.paths.get(d.id)! })),
    notes: sel.notes,
    cards: sel.cards,
    revlog,
    media,
  });
  return { blob, notes: sel.notes.length, media: media.length };
}

/** Collezione completa: .md + immagini + copia esatta di tutti i dati (per backup e ripristino). */
export async function exportCollection(): Promise<{
  blob: Blob;
  notes: number;
  media: number;
}> {
  const sel = await select(ALL);
  const files = new Map<string, Blob | string>();
  for (const [name, text] of markdownFiles(sel)) files.set(`carte/${name}`, text);
  const allMedia = (await db.media.toArray()).filter((m) => !m.deletedAt);
  for (const m of allMedia) if (m.blob) files.set(`carte/${m.id}`, m.blob);
  const data = {
    formato: 'flashcard-collezione',
    versione: 1,
    esportato: new Date().toISOString(),
    decks: await db.decks.toArray(),
    notes: await db.notes.toArray(),
    cards: await db.cards.toArray(),
    revlog: await db.revlog.toArray(),
    presets: await db.presets.toArray(),
    templates: await db.templates.toArray(),
    media: allMedia.map(({ blob: _b, ...m }) => m),
  };
  files.set('collezione.json', JSON.stringify(data));
  return {
    blob: await makeZip(files),
    notes: sel.notes.length,
    media: allMedia.length,
  };
}

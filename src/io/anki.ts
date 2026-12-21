/**
 * Import ed export di mazzi Anki (.apkg / .colpkg).
 *
 * Import: legge sia i pacchetti "vecchi" (collection.anki2/anki21, schema 11 con JSON) sia quelli
 * recenti (collection.anki21b compresso zstd, schema 18 con tabelle notetypes/fields/templates).
 * I campi HTML diventano Markdown; formule MathJax \(…\) diventano $…$; immagini e audio vengono
 * importati; la programmazione (intervalli, scadenze, sospese, bandierine) e la cronologia sono mantenute.
 *
 * Export: pacchetto .apkg nel formato classico (schema 11), apribile da qualunque versione di Anki.
 */
import { unzipSync, zipSync, strToU8, type Zippable } from 'fflate';
import type { Database, SqlJsStatic } from 'sql.js';
import { db, hlcNow } from '../db/db';
import { newId } from '../db/hlc';
import { CardState, type Card, type Note, type NoteType, type ReviewLog } from '../db/types';
import { cardOrds, cleanDraft, newCard, normalizeTags, updateNote, validateDraft, type NoteDraft } from '../cards/model';
import { ensureDeckPath } from '../lib/decks';
import { addMedia } from '../lib/media';
import { renderMarkdownForExport } from '../render/markdown';
import { hashText } from './mdFormat';
import { mimeFromName } from './files';

/* ---------------- SQLite (sql.js, caricato solo quando serve) ---------------- */

let sqlPromise: Promise<SqlJsStatic> | null = null;
export function loadSql(): Promise<SqlJsStatic> {
  if (!sqlPromise) {
    sqlPromise = (async () => {
      const init = (await import('sql.js')).default;
      if (import.meta.env?.VITEST) return init();
      const url = (await import('sql.js/dist/sql-wasm.wasm?url')).default;
      return init({ locateFile: () => url });
    })();
  }
  return sqlPromise;
}

function rows<T = Record<string, unknown>>(d: Database, sql: string): T[] {
  const res = d.exec(sql);
  if (!res.length) return [];
  const { columns, values } = res[0];
  return values.map((v) => Object.fromEntries(columns.map((c, i) => [c, v[i]])) as T);
}

const hasTable = (d: Database, name: string) => rows(d, `SELECT name FROM sqlite_master WHERE type='table' AND name='${name}'`).length > 0;
const hasColumn = (d: Database, table: string, col: string) => rows<{ name: string }>(d, `PRAGMA table_info(${table})`).some((r) => r.name === col);

/* ---------------- zstd e protobuf minimi (pacchetti recenti) ---------------- */

const isZstd = (b: Uint8Array) => b.length > 4 && b[0] === 0x28 && b[1] === 0xb5 && b[2] === 0x2f && b[3] === 0xfd;

async function unzstd(b: Uint8Array): Promise<Uint8Array> {
  if (!isZstd(b)) return b;
  const { decompress } = await import('fzstd');
  return decompress(b);
}

/** Legge i campi di primo livello di un messaggio protobuf: numero → valori (varint o byte). */
function protoFields(buf: Uint8Array): Map<number, (number | Uint8Array)[]> {
  const out = new Map<number, (number | Uint8Array)[]>();
  let i = 0;
  const varint = () => {
    let r = 0;
    let shift = 0;
    for (;;) {
      const b = buf[i++];
      r += (b & 0x7f) * 2 ** shift;
      if (!(b & 0x80) || i >= buf.length) break;
      shift += 7;
    }
    return r;
  };
  while (i < buf.length) {
    const key = varint();
    const field = Math.floor(key / 8);
    const wire = key & 7;
    let val: number | Uint8Array;
    if (wire === 0) val = varint();
    else if (wire === 2) {
      const len = varint();
      val = buf.subarray(i, i + len);
      i += len;
    } else if (wire === 1) {
      i += 8;
      continue;
    } else if (wire === 5) {
      i += 4;
      continue;
    } else break;
    {
      const list = out.get(field);
      if (list) list.push(val);
      else out.set(field, [val]);
    }
  }
  return out;
}
const dec = new TextDecoder();
const protoStr = (m: Map<number, (number | Uint8Array)[]>, f: number) => {
  const v = m.get(f)?.[0];
  return v instanceof Uint8Array ? dec.decode(v) : '';
};

/* ---------------- HTML di Anki → Markdown ---------------- */

type Turndown = import('turndown');
let turndown: Turndown | null = null;
async function getTurndown(): Promise<Turndown> {
  if (turndown) return turndown;
  const TD = (await import('turndown')).default;
  const gfm = await import('turndown-plugin-gfm');
  const td = new TD({
    headingStyle: 'atx',
    codeBlockStyle: 'fenced',
    bulletListMarker: '-',
    emDelimiter: '*',
    br: '  ',
  });
  td.use([gfm.tables, gfm.strikethrough]);
  td.addRule('underline', {
    filter: ['u', 'ins'],
    replacement: (c) => (c.trim() ? `++${c}++` : c),
  });
  td.addRule('mark', {
    filter: ['mark'],
    replacement: (c) => (c.trim() ? `==${c}==` : c),
  });
  // <br> come a capo semplice (il Markdown dell'app va a capo con un solo invio)
  td.addRule('br', { filter: 'br', replacement: () => '\n' });
  td.addRule('img', {
    filter: 'img',
    replacement: (_c, node) => {
      const el = node as HTMLElement;
      const src = el.getAttribute('src') ?? '';
      if (!src) return '';
      const w = el.getAttribute('width') || /width:\s*(\d+(?:\.\d+)?(?:px|%))/.exec(el.getAttribute('style') ?? '')?.[1];
      const width = w ? `{width=${/^\d+$/.test(w) ? `${w}px` : w}}` : '';
      return `![](${src.replace(/ /g, '%20')})${width}`;
    },
  });
  turndown = td;
  return td;
}

/** Testo semplice di un frammento HTML (per il contenuto delle formule). */
function htmlText(html: string): string {
  const d = new DOMParser().parseFromString(`<body>${html.replace(/<br\s*\/?>/gi, '\n')}</body>`, 'text/html');
  return d.body.textContent ?? '';
}

/** Converte un campo di Anki in Markdown. `media` rinomina i file importati. */
export async function ankiHtmlToMarkdown(html: string, media: Map<string, string> = new Map()): Promise<string> {
  const td = await getTurndown();
  const math: string[] = [];
  const keep = (s: string) => {
    math.push(s);
    return `FCMATHX${math.length - 1}X`;
  };
  let h = html
    // formule: MathJax di Anki e vecchio [latex]
    .replace(/\\\(([\s\S]*?)\\\)/g, (_m, t: string) => keep(`$${htmlText(t).trim()}$`))
    .replace(/\\\[([\s\S]*?)\\\]/g, (_m, t: string) => keep(`$$${htmlText(t).trim()}$$`))
    .replace(/\[\$\$\]([\s\S]*?)\[\/\$\$\]/g, (_m, t: string) => keep(`$$${htmlText(t).trim()}$$`))
    .replace(/\[\$\]([\s\S]*?)\[\/\$\]/g, (_m, t: string) => keep(`$${htmlText(t).trim()}$`))
    .replace(/\[latex\]([\s\S]*?)\[\/latex\]/gi, (_m, t: string) => keep(`$$${htmlText(t).trim()}$$`))
    // audio: [sound:file.mp3]
    .replace(/\[sound:([^\]]+)\]/g, (_m, f: string) => `<img src="${(media.get(f) ?? f).replace(/"/g, '&quot;')}">`);
  // immagini rinominate
  h = h.replace(/(<img[^>]*\bsrc=["'])([^"']+)(["'])/gi, (m, a: string, src: string, b: string) => {
    const name = decodeURIComponent(src);
    return media.has(name) ? `${a}${media.get(name)}${b}` : m;
  });
  let md = td.turndown(h);
  md = md.replace(/FCMATHX(\d+)X/g, (_m, n) => math[Number(n)]);
  return md
    .replace(/^(\s*)(-|\d+\.)[ ]{2,}/gm, '$1$2 ') // "-   voce" → "- voce"
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/* ---------------- lettura del pacchetto ---------------- */

interface AnkiModel {
  id: string;
  name: string;
  cloze: boolean;
  fields: string[];
  templates: { qfmt: string; afmt: string }[];
}

/** Campi citati da un modello di carta: {{Campo}}, {{text:Campo}}, {{cloze:Campo}}, {{type:Campo}}… */
function refs(tpl: string): string[] {
  const out: string[] = [];
  for (const m of tpl.matchAll(/\{\{([^{}]+?)\}\}/g)) {
    const raw = m[1].trim();
    if (/^[#^/!]/.test(raw)) continue;
    const name = raw.split(':').pop()!.trim();
    if (['FrontSide', 'Tags', 'Deck', 'Subdeck', 'Card', 'CardFlag', 'Type'].includes(name)) continue;
    if (!out.includes(name)) out.push(name);
  }
  return out;
}

export interface AnkiPackage {
  models: Map<string, AnkiModel>;
  decks: Map<string, string>;
  notes: {
    id: string;
    guid: string;
    mid: string;
    tags: string;
    flds: string[];
    mod: number;
  }[];
  cards: {
    id: string;
    nid: string;
    did: string;
    odid: string;
    ord: number;
    type: number;
    queue: number;
    due: number;
    ivl: number;
    factor: number;
    reps: number;
    lapses: number;
    flags: number;
    data: string;
  }[];
  revlog: {
    id: number;
    cid: string;
    ease: number;
    ivl: number;
    type: number;
    time: number;
  }[];
  /** nome del file → contenuto */
  media: Map<string, Uint8Array>;
  /** inizio della collezione (s): giorno 0 delle scadenze dei ripassi */
  crt: number;
}

export async function readAnkiPackage(file: Blob): Promise<AnkiPackage> {
  let zip: Record<string, Uint8Array>;
  try {
    zip = unzipSync(new Uint8Array(await file.arrayBuffer()));
  } catch {
    throw new Error('Il file non è un pacchetto Anki valido (.apkg/.colpkg).');
  }
  const colName = ['collection.anki21b', 'collection.anki21', 'collection.anki2'].find((n) => zip[n]);
  if (!colName) throw new Error('Nel pacchetto manca la collezione di Anki.');
  const colBytes = await unzstd(zip[colName]);
  const SQL = await loadSql();
  const d = new SQL.Database(colBytes);
  try {
    const col = rows<{ crt: number; models: string; decks: string }>(d, 'SELECT crt, models, decks FROM col')[0];
    const models = new Map<string, AnkiModel>();
    const decks = new Map<string, string>();
    if (hasTable(d, 'notetypes')) {
      // schema 18
      for (const r of rows<{ id: number; name: string; config: Uint8Array }>(d, 'SELECT id, name, config FROM notetypes')) {
        const kind = protoFields(r.config ?? new Uint8Array()).get(1)?.[0];
        models.set(String(r.id), {
          id: String(r.id),
          name: r.name,
          cloze: kind === 1,
          fields: [],
          templates: [],
        });
      }
      for (const r of rows<{ ntid: number; ord: number; name: string }>(d, 'SELECT ntid, ord, name FROM fields')) {
        const m = models.get(String(r.ntid));
        if (m) m.fields[r.ord] = r.name;
      }
      for (const r of rows<{ ntid: number; ord: number; config: Uint8Array }>(d, 'SELECT ntid, ord, config FROM templates')) {
        const m = models.get(String(r.ntid));
        const p = protoFields(r.config ?? new Uint8Array());
        if (m) m.templates[r.ord] = { qfmt: protoStr(p, 1), afmt: protoStr(p, 2) };
      }
      for (const r of rows<{ id: number; name: string }>(d, 'SELECT id, name FROM decks')) decks.set(String(r.id), r.name.split('\x1f').join('::'));
    } else {
      const ms = JSON.parse(col.models || '{}') as Record<
        string,
        {
          name: string;
          type: number;
          flds: { name: string; ord: number }[];
          tmpls: { qfmt: string; afmt: string; ord: number }[];
        }
      >;
      for (const [id, m] of Object.entries(ms)) {
        const fields: string[] = [];
        for (const f of m.flds) fields[f.ord] = f.name;
        const templates: AnkiModel['templates'] = [];
        for (const t of m.tmpls) templates[t.ord] = { qfmt: t.qfmt, afmt: t.afmt };
        models.set(id, {
          id,
          name: m.name,
          cloze: m.type === 1,
          fields,
          templates,
        });
      }
      const ds = JSON.parse(col.decks || '{}') as Record<string, { name: string }>;
      for (const [id, dk] of Object.entries(ds)) decks.set(id, dk.name);
    }
    const notes = rows<{
      id: number;
      guid: string;
      mid: number;
      tags: string;
      flds: string;
      mod: number;
    }>(d, 'SELECT id, guid, mid, tags, flds, mod FROM notes').map((n) => ({
      id: String(n.id),
      guid: n.guid,
      mid: String(n.mid),
      tags: n.tags,
      flds: n.flds.split('\x1f'),
      mod: n.mod,
    }));
    const dataCol = hasColumn(d, 'cards', 'data') ? 'data' : "'' AS data";
    const cards = rows<Record<string, number | string>>(
      d,
      `SELECT id, nid, did, odid, ord, type, queue, due, ivl, factor, reps, lapses, flags, ${dataCol} FROM cards`,
    ).map((c) => ({
      id: String(c.id),
      nid: String(c.nid),
      did: String(c.did),
      odid: String(c.odid),
      ord: Number(c.ord),
      type: Number(c.type),
      queue: Number(c.queue),
      due: Number(c.due),
      ivl: Number(c.ivl),
      factor: Number(c.factor),
      reps: Number(c.reps),
      lapses: Number(c.lapses),
      flags: Number(c.flags),
      data: String(c.data ?? ''),
    }));
    const revlog = rows<{
      id: number;
      cid: number;
      ease: number;
      ivl: number;
      type: number;
      time: number;
    }>(d, 'SELECT id, cid, ease, ivl, type, time FROM revlog').map((r) => ({
      ...r,
      cid: String(r.cid),
    }));

    // file multimediali
    const media = new Map<string, Uint8Array>();
    const mediaRaw = zip.media;
    if (mediaRaw) {
      let entries: [string, string][] = [];
      const txt = dec.decode(mediaRaw.subarray(0, 1)) === '{' ? dec.decode(mediaRaw) : null;
      if (txt) entries = Object.entries(JSON.parse(txt) as Record<string, string>);
      else {
        const p = protoFields(await unzstd(mediaRaw));
        entries = (p.get(1) ?? []).map((e, i) => [String(i), protoStr(protoFields(e as Uint8Array), 1)]);
      }
      for (const [key, name] of entries) if (zip[key] && name) media.set(name, zip[key]);
    }
    return { models, decks, notes, cards, revlog, media, crt: Number(col.crt) };
  } finally {
    d.close();
  }
}

/* ---------------- conversione in note dell'app ---------------- */

interface Converted {
  draft: NoteDraft;
  /** ord di Anki → ord dell'app */
  ordMap: (ankiOrd: number) => number | null;
}

async function convertNote(n: AnkiPackage['notes'][number], m: AnkiModel, media: Map<string, string>): Promise<Converted> {
  const val = new Map(m.fields.map((f, i) => [f, n.flds[i] ?? '']));
  const md = async (name: string) => ankiHtmlToMarkdown(val.get(name) ?? '', media);
  const tags = normalizeTags(n.tags.split(/\s+/).filter(Boolean));
  const join = async (names: string[]) => (await Promise.all(names.map(md))).filter((x) => x.trim()).join('\n\n');
  const base = { tags, personal: '', source: '', lockOrder: false };

  if (m.cloze) {
    const t0 = m.templates[0];
    const textField = refs(t0?.qfmt ?? '').find((f) => val.has(f)) ?? m.fields[0];
    const extra = m.fields.filter((f) => f !== textField);
    return {
      draft: {
        ...base,
        type: 'cloze',
        fields: { text: await md(textField), extra: await join(extra) },
      },
      ordMap: (o) => o + 1,
    };
  }
  const t0 = m.templates[0] ?? { qfmt: `{{${m.fields[0]}}}`, afmt: '' };
  const qf = refs(t0.qfmt).filter((f) => val.has(f));
  const front = qf.length ? qf : [m.fields[0]];
  const typed = /\{\{type:/.test(t0.qfmt);
  const backFields = refs(t0.afmt).filter((f) => val.has(f) && !front.includes(f));
  const back = backFields.length ? backFields : m.fields.filter((f) => !front.includes(f));
  // due modelli, il secondo con fronte/retro invertiti → fronte/retro + inversa
  const t1 = m.templates[1];
  const reverse = !!t1 && m.templates.length === 2 && refs(t1.qfmt).some((f) => back.includes(f));
  const draft: NoteDraft = {
    ...base,
    type: typed ? 'typed' : reverse ? 'basic-reverse' : 'basic',
    fields: {
      front: await join(front),
      back: (await join(typed ? back.slice(0, 1) : back)) || ' ',
    },
  };
  if (typed) draft.fields.extra = await join(back.slice(1));
  return {
    draft,
    ordMap: (o) => (reverse ? (o <= 1 ? o : null) : o === 0 ? 0 : null),
  };
}

/** Programmazione di una carta di Anki tradotta per l'app. */
function scheduleFrom(c: AnkiPackage['cards'][number], crt: number, now: number): Partial<Card> {
  const DAY = 86_400_000;
  const flag = c.flags & 7;
  const suspended = c.queue === -1;
  let fsrs: { s?: number; d?: number } = {};
  try {
    fsrs = c.data ? JSON.parse(c.data) : {};
  } catch {
    /* niente dati FSRS */
  }
  const base: Partial<Card> = {
    flag,
    suspended,
    reps: c.reps,
    lapses: c.lapses,
    ease: c.factor ? c.factor / 1000 : 2.5,
  };
  if (c.type === 0) return { ...base, state: CardState.New, due: 0, newPosition: now + c.due };
  const isLearn = c.type === 1 || c.type === 3;
  let due: number;
  if (isLearn && c.queue !== 3) due = c.due * 1000;
  else due = (crt + c.due * 86400) * 1000;
  if (c.due > 1e9 && !isLearn) due = c.due * 1000; // già in secondi
  const ivl = Math.max(0, c.ivl);
  const stability = fsrs.s ?? Math.max(ivl, 0.5);
  const difficulty = fsrs.d ?? Math.min(10, Math.max(1, 11 - ((c.factor || 2500) / 1000 - 1.3) * 5));
  return {
    ...base,
    state: c.type === 2 ? CardState.Review : c.type === 3 ? CardState.Relearning : CardState.Learning,
    due,
    interval: ivl,
    stability,
    difficulty,
    step: 0,
    lastReview: c.type === 2 ? due - ivl * DAY : now,
  };
}

export interface AnkiImportResult {
  created: number;
  updated: number;
  skipped: number;
  cards: number;
  media: number;
  reviews: number;
  errors: string[];
  decks: string[];
}

export interface AnkiPreview {
  notes: number;
  cards: number;
  media: number;
  reviews: number;
  decks: string[];
  /** note già presenti (importate prima): verranno aggiornate o saltate */
  existing: number;
}

export function previewAnki(p: AnkiPackage, existingGuids: Set<string>): AnkiPreview {
  const used = new Set(p.cards.map((c) => (c.odid && c.odid !== '0' ? c.odid : c.did)));
  return {
    notes: p.notes.length,
    cards: p.cards.length,
    media: p.media.size,
    reviews: p.revlog.length,
    decks: [...used].map((id) => p.decks.get(id) ?? 'Importate da Anki').sort(),
    existing: p.notes.filter((n) => existingGuids.has(`anki:${n.guid}`)).length,
  };
}

export async function existingAnkiIds(): Promise<Set<string>> {
  const out = new Set<string>();
  await db.notes
    .where('extId')
    .startsWith('anki:')
    .each((n) => {
      if (!n.deletedAt && n.extId) out.add(n.extId);
    });
  return out;
}

/** Importa il pacchetto nel database. */
export async function importAnki(p: AnkiPackage, onProgress?: (done: number, total: number) => void): Promise<AnkiImportResult> {
  const res: AnkiImportResult = {
    created: 0,
    updated: 0,
    skipped: 0,
    cards: 0,
    media: 0,
    reviews: 0,
    errors: [],
    decks: [],
  };
  const now = Date.now();

  // file multimediali citati dalle note
  const allText = p.notes.map((n) => n.flds.join('\n')).join('\n');
  const mediaNames = new Map<string, string>();
  for (const [name, bytes] of p.media) {
    if (!allText.includes(name) && !allText.includes(encodeURI(name))) continue;
    try {
      const final = await addMedia(new Blob([bytes as BlobPart], { type: mimeFromName(name) }), name);
      mediaNames.set(name, final);
      res.media++;
    } catch (e) {
      res.errors.push(`File ${name}: ${(e as Error).message}`);
    }
  }

  // mazzi
  const deckIds = new Map<string, string>();
  const deckFor = async (ankiDid: string): Promise<string> => {
    const name = (p.decks.get(ankiDid) ?? 'Importate da Anki').replace(/^Default$/, 'Predefinito Anki');
    let id = deckIds.get(name);
    if (!id) {
      id = (await ensureDeckPath(name)).id;
      deckIds.set(name, id);
      res.decks.push(name);
    }
    return id;
  };

  const existing = new Map<string, Note>();
  await db.notes
    .where('extId')
    .startsWith('anki:')
    .each((n) => {
      if (!n.deletedAt && n.extId) existing.set(n.extId, n);
    });

  const cardsByNote = new Map<string, AnkiPackage['cards']>();
  for (const c of p.cards) {
    const list = cardsByNote.get(c.nid);
    if (list) list.push(c);
    else cardsByNote.set(c.nid, [c]);
  }
  const newNotes: Note[] = [];
  const newCards: Card[] = [];
  const cardIdMap = new Map<string, { id: string; deckId: string }>();

  let done = 0;
  for (const n of p.notes) {
    done++;
    if (onProgress && done % 50 === 0) onProgress(done, p.notes.length);
    const m = p.models.get(n.mid);
    if (!m) {
      res.errors.push(`Nota ${n.id}: tipo di nota sconosciuto.`);
      continue;
    }
    try {
      const conv = await convertNote(n, m, mediaNames);
      const err = validateDraft(conv.draft);
      if (err) {
        res.errors.push(`Nota «${conv.draft.fields.front ?? conv.draft.fields.text ?? n.id}»: ${err}`.slice(0, 200));
        continue;
      }
      const ankiCards = (cardsByNote.get(n.id) ?? []).sort((a, b) => a.ord - b.ord);
      const firstDeck = ankiCards[0] ? (ankiCards[0].odid && ankiCards[0].odid !== '0' ? ankiCards[0].odid : ankiCards[0].did) : '1';
      const extId = `anki:${n.guid}`;
      const srcHash = hashText(JSON.stringify([n.flds, n.tags, m.id]));
      const prev = existing.get(extId);
      if (prev) {
        if (prev.srcHash === srcHash) res.skipped++;
        else {
          await updateNote(prev.id, conv.draft, undefined, { srcHash });
          res.updated++;
        }
        continue;
      }
      const c = cleanDraft(conv.draft);
      const note: Note = {
        id: newId(),
        updatedAt: hlcNow(),
        deletedAt: null,
        trashBatch: null,
        ...c,
        extId,
        srcHash,
        createdAt: Number(n.id) || now,
        modifiedAt: (n.mod || 0) * 1000 || now,
      };
      const wanted = new Set(cardOrds(note));
      const made = new Set<number>();
      for (const ac of ankiCards) {
        const ord = conv.ordMap(ac.ord);
        if (ord == null || !wanted.has(ord) || made.has(ord)) continue;
        made.add(ord);
        const deckId = await deckFor(ac.odid && ac.odid !== '0' ? ac.odid : ac.did);
        const card = {
          ...newCard(note.id, deckId, ord, now),
          ...scheduleFrom(ac, p.crt, now),
        } as Card;
        newCards.push(card);
        cardIdMap.set(ac.id, { id: card.id, deckId });
      }
      // carte richieste dalla nota ma assenti nel pacchetto
      const fallbackDeck = await deckFor(firstDeck);
      for (const ord of wanted) if (!made.has(ord)) newCards.push(newCard(note.id, fallbackDeck, ord, now));
      newNotes.push(note);
      res.created++;
    } catch (e) {
      res.errors.push(`Nota ${n.id}: ${(e as Error).message}`);
    }
  }

  // cronologia delle risposte delle carte create
  const logs: ReviewLog[] = [];
  const seenCard = new Set<string>();
  for (const r of [...p.revlog].sort((a, b) => a.id - b.id)) {
    const target = cardIdMap.get(r.cid);
    if (!target || r.type > 3 || r.ease < 1 || r.ease > 4) continue;
    const first = !seenCard.has(r.cid);
    seenCard.add(r.cid);
    logs.push({
      id: newId(),
      updatedAt: hlcNow(),
      cardId: target.id,
      ts: r.id,
      rating: r.ease as ReviewLog['rating'],
      stateBefore: r.type === 0 ? (first ? CardState.New : CardState.Learning) : r.type === 2 ? CardState.Relearning : CardState.Review,
      interval: r.ivl > 0 ? r.ivl : 0,
      duration: Math.min(Math.max(0, r.time), 120_000),
      deckId: target.deckId,
      deletedAt: null,
    });
  }

  const CHUNK = 2000;
  for (let i = 0; i < newNotes.length; i += CHUNK) await db.notes.bulkPut(newNotes.slice(i, i + CHUNK));
  for (let i = 0; i < newCards.length; i += CHUNK) await db.cards.bulkPut(newCards.slice(i, i + CHUNK));
  for (let i = 0; i < logs.length; i += CHUNK) await db.revlog.bulkPut(logs.slice(i, i + CHUNK));
  res.cards = newCards.length;
  res.reviews = logs.length;
  onProgress?.(p.notes.length, p.notes.length);
  return res;
}

/* ---------------- export .apkg ---------------- */

const SCHEMA11 = `
CREATE TABLE col (id integer primary key, crt integer not null, mod integer not null, scm integer not null, ver integer not null, dty integer not null, usn integer not null, ls integer not null, conf text not null, models text not null, decks text not null, dconf text not null, tags text not null);
CREATE TABLE notes (id integer primary key, guid text not null, mid integer not null, mod integer not null, usn integer not null, tags text not null, flds text not null, sfld integer not null, csum integer not null, flags integer not null, data text not null);
CREATE TABLE cards (id integer primary key, nid integer not null, did integer not null, ord integer not null, mod integer not null, usn integer not null, type integer not null, queue integer not null, due integer not null, ivl integer not null, factor integer not null, reps integer not null, lapses integer not null, left integer not null, odue integer not null, odid integer not null, flags integer not null, data text not null);
CREATE TABLE revlog (id integer primary key, cid integer not null, usn integer not null, ease integer not null, ivl integer not null, lastIvl integer not null, factor integer not null, time integer not null, type integer not null);
CREATE TABLE graves (usn integer not null, oid integer not null, type integer not null);
CREATE INDEX ix_notes_usn on notes (usn);
CREATE INDEX ix_cards_usn on cards (usn);
CREATE INDEX ix_revlog_usn on revlog (usn);
CREATE INDEX ix_cards_nid on cards (nid);
CREATE INDEX ix_cards_sched on cards (did, queue, due);
CREATE INDEX ix_revlog_cid on revlog (cid);
CREATE INDEX ix_notes_csum on notes (csum);
`;

const CSS = `.card { font-family: -apple-system, "Segoe UI", Roboto, sans-serif; font-size: 20px; text-align: left; color: black; background: white; line-height: 1.5; }
.nightMode .card { color: #eee; background: #1e1e1e; }
img { max-width: 100%; }
.cloze { font-weight: bold; color: #4f46e5; }
.nightMode .cloze { color: #a5b4fc; }
.callout { border-left: 4px solid #4f46e5; padding: 6px 12px; margin: 8px 0; background: rgba(79,70,229,.08); border-radius: 6px; }
.callout-title { font-weight: bold; }
figure { margin: 8px auto; } figure svg { max-width: 100%; height: auto; }
table { border-collapse: collapse; } td, th { border: 1px solid #999; padding: 4px 8px; }
mark { background: #fde68a; }
.c-rosso{color:#dc2626}.c-verde{color:#16a34a}.c-blu{color:#2563eb}.c-arancione{color:#ea580c}.c-viola{color:#9333ea}.c-rosa{color:#db2777}.c-giallo{color:#ca8a04}.c-grigio{color:#6b7280}.c-ciano{color:#0891b2}`;

function model(id: number, name: string, type: 0 | 1, fields: string[], tmpls: { name: string; qfmt: string; afmt: string }[]) {
  return {
    id,
    name,
    type,
    mod: Math.floor(Date.now() / 1000),
    usn: -1,
    sortf: 0,
    did: 1,
    tmpls: tmpls.map((t, ord) => ({
      ...t,
      ord,
      did: null,
      bqfmt: '',
      bafmt: '',
    })),
    flds: fields.map((f, ord) => ({
      name: f,
      ord,
      sticky: false,
      rtl: false,
      font: 'Arial',
      size: 20,
      media: [],
    })),
    css: CSS,
    latexPre:
      '\\documentclass[12pt]{article}\n\\special{papersize=3in,5in}\n\\usepackage[utf8]{inputenc}\n\\usepackage{amssymb,amsmath}\n\\pagestyle{empty}\n\\setlength{\\parindent}{0in}\n\\begin{document}\n',
    latexPost: '\\end{document}',
    req: type === 1 ? [[0, 'any', [0]]] : tmpls.map((_, i) => [i, 'any', [i === 0 ? 0 : 1]]),
    tags: [],
    vers: [],
  };
}

const MID = {
  basic: 1700000000001,
  reverse: 1700000000002,
  cloze: 1700000000003,
  typed: 1700000000004,
};

const MODELS = {
  [MID.basic]: model(
    MID.basic,
    'Flashcard: Fronte/retro',
    0,
    ['Fronte', 'Retro', 'Note'],
    [
      {
        name: 'Carta 1',
        qfmt: '{{Fronte}}',
        afmt: '{{FrontSide}}<hr id=answer>{{Retro}}{{#Note}}<hr><div style="font-size:.8em;opacity:.8">{{Note}}</div>{{/Note}}',
      },
    ],
  ),
  [MID.reverse]: model(
    MID.reverse,
    'Flashcard: Fronte/retro + inversa',
    0,
    ['Fronte', 'Retro', 'Note'],
    [
      {
        name: 'Carta 1',
        qfmt: '{{Fronte}}',
        afmt: '{{FrontSide}}<hr id=answer>{{Retro}}',
      },
      {
        name: 'Carta 2',
        qfmt: '{{Retro}}',
        afmt: '{{FrontSide}}<hr id=answer>{{Fronte}}',
      },
    ],
  ),
  [MID.cloze]: model(
    MID.cloze,
    'Flashcard: Cloze',
    1,
    ['Testo', 'Extra'],
    [
      {
        name: 'Cloze',
        qfmt: '{{cloze:Testo}}',
        afmt: '{{cloze:Testo}}<br>{{Extra}}',
      },
    ],
  ),
  [MID.typed]: model(
    MID.typed,
    'Flashcard: Risposta scritta',
    0,
    ['Fronte', 'Retro', 'Extra'],
    [
      {
        name: 'Carta 1',
        qfmt: '{{Fronte}}<br>{{type:Retro}}',
        afmt: '{{Fronte}}<hr id=answer>{{type:Retro}}<br>{{Extra}}',
      },
    ],
  ),
};

const LETTERS = 'ABCDEFGH';

/** Campi Anki per una nota dell'app (i quiz diventano fronte/retro con le opzioni). */
export function ankiFieldsFor(n: Pick<Note, 'type' | 'fields' | 'options' | 'truth' | 'personal'>): { mid: number; flds: string[] } {
  const h = (s: string | undefined) => renderMarkdownForExport(s ?? '');
  const f = n.fields;
  switch (n.type as NoteType) {
    case 'basic':
      return { mid: MID.basic, flds: [h(f.front), h(f.back), h(n.personal)] };
    case 'basic-reverse':
      return { mid: MID.reverse, flds: [h(f.front), h(f.back), h(n.personal)] };
    case 'typed':
      return {
        mid: MID.typed,
        flds: [h(f.front), (f.back ?? '').trim(), h(f.extra)],
      };
    case 'cloze':
      return {
        mid: MID.cloze,
        flds: [h(f.text), h([f.extra, n.personal].filter((x) => x?.trim()).join('\n\n'))],
      };
    case 'true-false':
      return {
        mid: MID.basic,
        flds: [h(`${f.statement ?? ''}\n\n*Vero o falso?*`), h(`**${n.truth ? 'Vero' : 'Falso'}**\n\n${f.explanation ?? ''}`), h(n.personal)],
      };
    case 'quiz-single':
    case 'quiz-multi': {
      const opts = n.options ?? [];
      const q = `${f.question ?? ''}\n\n${opts.map((o, i) => `**${LETTERS[i]}.** ${o.text}`).join('\n\n')}`;
      const right = opts.map((o, i) => (o.correct ? `**${LETTERS[i]}.** ${o.text}` : null)).filter(Boolean);
      return {
        mid: MID.basic,
        flds: [h(q), h(`${right.join('\n\n')}\n\n${f.explanation ?? ''}`), h(n.personal)],
      };
    }
  }
}

async function sha1Int(text: string): Promise<number> {
  const plain = text.replace(/<[^>]+>/g, '').trim();
  const d = new Uint8Array(await crypto.subtle.digest('SHA-1', new TextEncoder().encode(plain)));
  return ((d[0] << 24) >>> 0) + (d[1] << 16) + (d[2] << 8) + d[3];
}

/** Guid in stile Anki (stabile: derivato dall'id della nota). */
function guidFor(id: string): string {
  return id.replace(/[^A-Za-z0-9]/g, '').slice(0, 16) || newId();
}

export interface ExportInput {
  decks: { id: string; path: string }[];
  notes: Note[];
  cards: Card[];
  revlog: ReviewLog[];
  media: { name: string; blob: Blob }[];
}

/** Crea un pacchetto .apkg con mazzi, carte, programmazione, cronologia e file. */
export async function buildApkg(input: ExportInput): Promise<Blob> {
  const SQL = await loadSql();
  const d = new SQL.Database();
  d.run(SCHEMA11);
  const now = Date.now();
  const nowS = Math.floor(now / 1000);
  const crtDate = new Date(now);
  crtDate.setHours(4, 0, 0, 0);
  const crt = Math.floor(crtDate.getTime() / 1000) - 3650 * 86400; // giorno 0 lontano nel passato
  const dayIndex = (ms: number) => Math.max(0, Math.round((ms / 1000 - crt) / 86400));

  // mazzi: id numerici
  const deckNum = new Map<string, number>();
  const decksJson: Record<string, unknown> = {};
  const deckEntry = (id: number, name: string) => ({
    id,
    name,
    mod: nowS,
    usn: -1,
    collapsed: false,
    browserCollapsed: false,
    desc: '',
    dyn: 0,
    conf: 1,
    extendNew: 0,
    extendRev: 0,
    newToday: [0, 0],
    revToday: [0, 0],
    lrnToday: [0, 0],
    timeToday: [0, 0],
  });
  decksJson['1'] = deckEntry(1, 'Default');
  input.decks.forEach((dk, i) => {
    const num = 1700000100000 + i;
    deckNum.set(dk.id, num);
    decksJson[String(num)] = deckEntry(num, dk.path);
  });
  const dconf = {
    '1': {
      id: 1,
      name: 'Default',
      mod: 0,
      usn: 0,
      maxTaken: 60,
      autoplay: true,
      timer: 0,
      replayq: true,
      dyn: false,
      new: {
        bury: true,
        delays: [1, 10],
        initialFactor: 2500,
        ints: [1, 4, 0],
        order: 1,
        perDay: 20,
      },
      rev: {
        bury: true,
        ease4: 1.3,
        ivlFct: 1,
        maxIvl: 36500,
        perDay: 200,
        hardFactor: 1.2,
      },
      lapse: {
        delays: [10],
        leechAction: 1,
        leechFails: 8,
        minInt: 1,
        mult: 0,
      },
    },
  };
  const conf = {
    nextPos: 1,
    estTimes: true,
    activeDecks: [1],
    sortType: 'noteFld',
    timeLim: 0,
    sortBackwards: false,
    addToCur: true,
    curDeck: 1,
    newSpread: 0,
    dueCounts: true,
    curModel: String(MID.basic),
    collapseTime: 1200,
    schedVer: 2,
  };
  d.run('INSERT INTO col VALUES (1, ?, ?, ?, 11, 0, 0, 0, ?, ?, ?, ?, ?)', [
    crt,
    now,
    now,
    JSON.stringify(conf),
    JSON.stringify(MODELS),
    JSON.stringify(decksJson),
    JSON.stringify(dconf),
    '{}',
  ]);

  // note
  const noteNum = new Map<string, number>();
  let seq = 0;
  const uniq = () => now * 10 + seq++;
  for (const n of input.notes) {
    const { mid, flds } = ankiFieldsFor(n);
    const id = Math.min(n.createdAt * 10 + (seq++ % 10), Number.MAX_SAFE_INTEGER);
    noteNum.set(n.id, id);
    const sfld = flds[0].replace(/<[^>]+>/g, '');
    d.run("INSERT INTO notes VALUES (?, ?, ?, ?, -1, ?, ?, ?, ?, 0, '')", [
      id,
      guidFor(n.extId?.replace(/^anki:/, '') ?? n.id),
      mid,
      Math.floor(n.modifiedAt / 1000),
      n.tags.length ? ` ${n.tags.join(' ')} ` : '',
      flds.join('\x1f'),
      sfld,
      await sha1Int(flds[0]),
    ]);
  }

  // carte
  const cardNum = new Map<string, number>();
  const noteType = new Map(input.notes.map((n) => [n.id, n.type]));
  for (const c of input.cards) {
    const nid = noteNum.get(c.noteId);
    const did = deckNum.get(c.deckId);
    if (!nid || !did) continue;
    const t = noteType.get(c.noteId);
    const ord = t === 'cloze' ? c.ord - 1 : t === 'basic-reverse' ? c.ord : 0;
    const id = uniq();
    cardNum.set(c.id, id);
    let type = 0;
    let queue = 0;
    let due = 0;
    if (c.state === CardState.New) due = seq;
    else if (c.state === CardState.Review) {
      type = 2;
      queue = 2;
      due = dayIndex(c.due);
    } else {
      type = c.state === CardState.Relearning ? 3 : 1;
      queue = 1;
      due = Math.floor(c.due / 1000);
    }
    if (c.suspended) queue = -1;
    const data =
      c.state !== CardState.New && c.stability
        ? JSON.stringify({
            s: +c.stability.toFixed(4),
            d: +c.difficulty.toFixed(4),
          })
        : '';
    d.run('INSERT INTO cards VALUES (?, ?, ?, ?, ?, -1, ?, ?, ?, ?, ?, ?, ?, 0, 0, 0, ?, ?)', [
      id,
      nid,
      did,
      ord,
      nowS,
      type,
      queue,
      due,
      Math.round(c.interval),
      Math.round((c.ease || 2.5) * 1000),
      c.reps,
      c.lapses,
      c.flag & 7,
      data,
    ]);
  }

  // cronologia
  for (const r of input.revlog) {
    const cid = cardNum.get(r.cardId);
    if (!cid || r.deletedAt) continue;
    const type = r.stateBefore === CardState.Review ? 1 : r.stateBefore === CardState.Relearning ? 2 : 0;
    d.run('INSERT OR IGNORE INTO revlog VALUES (?, ?, -1, ?, ?, 0, 0, ?, ?)', [r.ts, cid, r.rating, Math.round(r.interval), r.duration, type]);
  }

  const bytes = d.export();
  d.close();
  const zip: Zippable = { 'collection.anki2': bytes };
  const mediaMap: Record<string, string> = {};
  for (let i = 0; i < input.media.length; i++) {
    mediaMap[String(i)] = input.media[i].name;
    zip[String(i)] = new Uint8Array(await input.media[i].blob.arrayBuffer());
  }
  zip.media = strToU8(JSON.stringify(mediaMap));
  return new Blob([zipSync(zip, { level: 6 }) as BlobPart], {
    type: 'application/octet-stream',
  });
}

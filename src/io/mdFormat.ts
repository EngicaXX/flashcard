/**
 * Formato nativo dei file di carte (.md), pensato per essere scritto a mano o da Claude Code.
 * Documentato in FORMATO_CARTE.md (parte 2). In breve:
 *
 *   ---
 *   mazzo: Storia::Roma antica
 *   tag: [roma, esame]
 *   ---
 *
 *   ### Q
 *   @id: roma-001
 *   Chi fu il **primo re** di Roma?
 *   ### A
 *   Romolo.
 *
 *   ---
 *
 *   ### QUIZ
 *   Domanda…
 *   - [ ] sbagliata
 *   - [x] giusta
 *   ### SPIEGAZIONE
 *   …
 *
 * Ogni carta inizia con un titolo `###` di tipo (Q, QR, QUIZ, QUIZ MULTIPLA, VERO, FALSO, VF, CLOZE, SCRITTA)
 * ed è seguita da sezioni `###` (A, SPIEGAZIONE, EXTRA, NOTE, FONTE). Le righe `@chiave: valore`
 * subito dopo il titolo sono i metadati della carta (id, mazzo, tag, fonte, ordine).
 */
import type { NoteType, QuizOption } from '../db/types';
import { normalizeTags, validateDraft, type NoteDraft } from '../cards/model';

export interface ParsedCard extends NoteDraft {
  /** riga (da 1) in cui inizia la carta */
  line: number;
  deck: string;
  extId: string | null;
  /** impronta del testo sorgente: reimportare un file invariato non cambia nulla */
  srcHash: string;
}

export interface ParseIssue {
  line: number;
  message: string;
}

export interface ParseResult {
  cards: ParsedCard[];
  errors: ParseIssue[];
  /** mazzo indicato nell'intestazione del file */
  deck: string | null;
}

/* ---------------- titoli riconosciuti ---------------- */

type StartKind = { type: NoteType; truth?: boolean; forceMulti?: boolean; needsTruth?: boolean };

const START: Record<string, StartKind> = {
  Q: { type: 'basic' },
  D: { type: 'basic' },
  DOMANDA: { type: 'basic' },
  FRONTE: { type: 'basic' },
  QR: { type: 'basic-reverse' },
  'Q+R': { type: 'basic-reverse' },
  'Q+INVERSA': { type: 'basic-reverse' },
  INVERSA: { type: 'basic-reverse' },
  QUIZ: { type: 'quiz-single' },
  'QUIZ MULTIPLA': { type: 'quiz-multi', forceMulti: true },
  'QUIZ MULTI': { type: 'quiz-multi', forceMulti: true },
  MULTIPLA: { type: 'quiz-multi', forceMulti: true },
  VERO: { type: 'true-false', truth: true },
  FALSO: { type: 'true-false', truth: false },
  VF: { type: 'true-false', needsTruth: true },
  'VERO/FALSO': { type: 'true-false', needsTruth: true },
  'VERO FALSO': { type: 'true-false', needsTruth: true },
  CLOZE: { type: 'cloze' },
  LACUNE: { type: 'cloze' },
  COMPLETAMENTO: { type: 'cloze' },
  SCRITTA: { type: 'typed' },
  'RISPOSTA SCRITTA': { type: 'typed' },
};

type SubKind = 'answer' | 'explanation' | 'extra' | 'personal' | 'source' | 'options';
const SUB: Record<string, SubKind> = {
  A: 'answer',
  R: 'answer',
  RISPOSTA: 'answer',
  RETRO: 'answer',
  SPIEGAZIONE: 'explanation',
  EXTRA: 'extra',
  NOTE: 'personal',
  'NOTE PERSONALI': 'personal',
  NOTA: 'personal',
  FONTE: 'source',
  RIFERIMENTO: 'source',
  OPZIONI: 'options',
};

const HEADING_RE = /^###[ \t]+(.+?)[ \t]*#*[ \t]*$/;
const FENCE_RE = /^[ \t]{0,3}(`{3,}|~{3,})/;
const META_RE = /^@([a-zA-Zà-ù]+)\s*:?\s*(.*)$/;

const keyOf = (title: string) =>
  title
    .trim()
    .toUpperCase()
    .replace(/[:.]$/, '')
    .replace(/\s+/g, ' ');

/** Impronta veloce di una stringa (cyrb53), sufficiente per riconoscere testo invariato. */
export function hashText(s: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const ch = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

/** Lista nell'intestazione: "[a, b]", "a, b" o "a b". */
function parseList(v: string): string[] {
  const t = v.trim().replace(/^\[|\]$/g, '');
  return t
    .split(t.includes(',') ? ',' : /\s+/)
    .map((x) => x.trim().replace(/^["']|["']$/g, ''))
    .filter(Boolean);
}

const unquote = (v: string) => v.trim().replace(/^["']|["']$/g, '').trim();

function parseFrontmatter(lines: string[]): { meta: Record<string, string>; end: number } {
  const meta: Record<string, string> = {};
  let i = 0;
  while (i < lines.length && !lines[i].trim()) i++;
  if (lines[i]?.trim() !== '---') return { meta, end: 0 };
  for (let j = i + 1; j < lines.length; j++) {
    if (lines[j].trim() === '---' || lines[j].trim() === '...') return { meta, end: j + 1 };
    const m = /^\s*([\wà-ù-]+)\s*:\s*(.*)$/i.exec(lines[j]);
    if (m) meta[m[1].toLowerCase()] = m[2];
  }
  return { meta: {}, end: 0 }; // intestazione non chiusa: la si ignora
}

/** Toglie righe vuote in testa e in coda e un separatore `---` finale (tra due carte). */
function trimBlock(lines: string[]): string {
  const l = [...lines];
  const blank = (s: string | undefined) => s !== undefined && !s.trim();
  while (l.length && blank(l[l.length - 1])) l.pop();
  if (l.length && /^(-{3,}|\*{3,}|_{3,})\s*$/.test(l[l.length - 1])) l.pop();
  while (l.length && blank(l[l.length - 1])) l.pop();
  while (l.length && blank(l[0])) l.shift();
  return l.join('\n');
}

/**
 * Estrae le opzioni di un quiz: l'ultimo elenco "- [ ]" / "- [x]" della sezione.
 * Le righe rientrate sotto un'opzione ne fanno parte (opzioni su più righe).
 */
export function extractOptions(text: string): { rest: string; options: QuizOption[] } {
  const lines = text.split('\n');
  const OPT = /^\s{0,3}[-*+]\s+\[([ xX])\]\s?(.*)$/;
  let end = lines.length;
  while (end > 0 && !lines[end - 1].trim()) end--;
  // risali finché le righe sono opzioni, continuazioni rientrate o righe vuote
  let firstOpt = -1;
  for (let i = end - 1; i >= 0; i--) {
    if (OPT.test(lines[i])) firstOpt = i;
    else if (!/^\s{2,}\S/.test(lines[i]) && lines[i].trim()) break;
  }
  if (firstOpt === -1) return { rest: text, options: [] };
  const start = firstOpt;
  const options: QuizOption[] = [];
  for (const line of lines.slice(start, end)) {
    const m = OPT.exec(line);
    if (m) options.push({ text: m[2].trim(), correct: m[1] !== ' ' });
    else if (options.length && line.trim()) options[options.length - 1].text += '\n' + line.replace(/^\s{2,4}/, '');
  }
  return { rest: trimBlock(lines.slice(0, start)), options };
}

interface RawCard {
  line: number;
  kind: StartKind;
  title: string;
  meta: Record<string, string>;
  main: string[];
  subs: { kind: SubKind; line: number; lines: string[] }[];
}

/** Legge un file .md e restituisce le carte trovate e gli errori riga per riga. */
export function parseCardFile(text: string, opts: { defaultDeck?: string | null; fileName?: string } = {}): ParseResult {
  const lines = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
  const { meta, end } = parseFrontmatter(lines);
  const fileDeck = unquote(meta.mazzo ?? meta.deck ?? '') || null;
  const fileTags = parseList(meta.tag ?? meta.tags ?? '');
  const fileSource = unquote(meta.fonte ?? meta.source ?? '');
  const idPrefix = unquote(meta['id-prefisso'] ?? meta.prefisso ?? '');
  const errors: ParseIssue[] = [];

  const raws: RawCard[] = [];
  let cur: RawCard | null = null;
  let target: string[] | null = null;
  let fence: string | null = null;
  let metaPhase = false;

  for (let i = end; i < lines.length; i++) {
    const line = lines[i];
    // dentro un blocco di codice nulla è un titolo
    const f = FENCE_RE.exec(line);
    if (fence) {
      if (f && f[1][0] === fence[0] && f[1].length >= fence.length && !line.trim().slice(f[1].length).trim()) fence = null;
      target?.push(line);
      continue;
    }
    if (f) {
      fence = f[1];
      target?.push(line);
      metaPhase = false;
      continue;
    }
    const h = HEADING_RE.exec(line);
    if (h) {
      const k = keyOf(h[1]);
      const start = START[k];
      if (start) {
        cur = { line: i + 1, kind: start, title: k, meta: {}, main: [], subs: [] };
        raws.push(cur);
        target = cur.main;
        metaPhase = true;
        continue;
      }
      const sub = SUB[k];
      if (sub && cur) {
        const s = { kind: sub, line: i + 1, lines: [] as string[] };
        cur.subs.push(s);
        target = s.lines;
        metaPhase = false;
        continue;
      }
      if (!cur && (sub || /^[A-Z ]{1,20}$/.test(k))) {
        errors.push({ line: i + 1, message: `Sezione «${h[1].trim()}» fuori da una carta: ogni carta inizia con ### Q, ### QUIZ, ### CLOZE…` });
        continue;
      }
    }
    if (!cur) continue; // testo prima della prima carta: ignorato (titoli, commenti)
    if (metaPhase) {
      if (!line.trim()) continue;
      const m = META_RE.exec(line.trim());
      if (m) {
        cur.meta[m[1].toLowerCase()] = m[2].trim();
        continue;
      }
      metaPhase = false;
    }
    target!.push(line);
  }

  const cards: ParsedCard[] = [];
  for (const r of raws) {
    try {
      const card = buildCard(r, { fileDeck: fileDeck ?? opts.defaultDeck ?? null, fileTags, fileSource, idPrefix });
      cards.push(card);
    } catch (e) {
      errors.push({ line: r.line, message: (e as Error).message });
    }
  }
  if (raws.length === 0 && errors.length === 0) {
    errors.push({ line: 1, message: 'Nessuna carta trovata: ogni carta deve iniziare con un titolo come ### Q, ### QUIZ o ### CLOZE.' });
  }
  return { cards, errors, deck: fileDeck };
}

function buildCard(r: RawCard, ctx: { fileDeck: string | null; fileTags: string[]; fileSource: string; idPrefix: string }): ParsedCard {
  const main = trimBlock(r.main);
  const sub = (k: SubKind) =>
    r.subs
      .filter((s) => s.kind === k)
      .map((s) => trimBlock(s.lines))
      .filter(Boolean)
      .join('\n\n');
  const has = (k: SubKind) => r.subs.some((s) => s.kind === k);
  const m = r.meta;
  const deck = unquote(m.mazzo ?? m.deck ?? '') || ctx.fileDeck;
  if (!deck) throw new Error('Mazzo non indicato: aggiungi "mazzo:" nell\'intestazione del file o "@mazzo:" nella carta.');
  const tags = normalizeTags([...ctx.fileTags, ...parseList(m.tag ?? m.tags ?? '')]);
  const rawId = unquote(m.id ?? '');
  const extId = rawId ? (ctx.idPrefix && !rawId.includes(':') ? `${ctx.idPrefix}${rawId}` : rawId) : null;
  const source = unquote(m.fonte ?? m.source ?? '') || sub('source') || ctx.fileSource;
  const personal = sub('personal');

  let type = r.kind.type;
  const fields: Record<string, string> = {};
  let options: QuizOption[] | undefined;
  let truth: boolean | undefined;
  let lockOrder: boolean | undefined;

  switch (type) {
    case 'basic':
    case 'basic-reverse':
    case 'typed': {
      fields.front = main;
      fields.back = sub('answer');
      const extra = sub('extra') || sub('explanation');
      if (type === 'typed') fields.extra = extra;
      else if (extra) fields.back = [fields.back, extra].filter(Boolean).join('\n\n');
      if (!has('answer')) throw new Error(`Manca la sezione ### A (risposta) nella carta ### ${r.title}.`);
      break;
    }
    case 'quiz-single':
    case 'quiz-multi': {
      const fromOpts = has('options') ? extractOptions(sub('options')) : null;
      const fromMain = extractOptions(main);
      const ex = fromOpts && fromOpts.options.length ? { rest: main, options: fromOpts.options } : fromMain;
      fields.question = ex.rest;
      fields.explanation = sub('explanation') || sub('answer') || sub('extra');
      options = ex.options;
      const correct = options.filter((o) => o.correct).length;
      if (!r.kind.forceMulti && (correct > 1 || /^(multipla|multi|più risposte)$/i.test(m.tipo ?? ''))) type = 'quiz-multi';
      lockOrder = /^(fisso|fissa|bloccato|si|sì|true)$/i.test((m.ordine ?? '').trim()) || (m.bloccato !== undefined && m.bloccato !== 'no');
      if (options.length === 0) throw new Error('Quiz senza opzioni: elenca le risposte come "- [ ] sbagliata" e "- [x] giusta".');
      break;
    }
    case 'true-false': {
      fields.statement = main;
      fields.explanation = sub('explanation') || sub('extra');
      truth = r.kind.truth;
      if (r.kind.needsTruth) {
        const a = sub('answer').trim().toLowerCase();
        if (/^(vero|v|true|sì|si)\b/.test(a)) truth = true;
        else if (/^(falso|f|false|no)\b/.test(a)) truth = false;
        else throw new Error('Carta ### VF: scrivi "vero" o "falso" nella sezione ### RISPOSTA (oppure usa ### VERO / ### FALSO).');
      }
      break;
    }
    case 'cloze':
      fields.text = main;
      fields.extra = [sub('extra'), sub('answer'), sub('explanation')].filter(Boolean).join('\n\n');
      break;
  }

  const draft: NoteDraft = { type, fields, options, truth, lockOrder, tags, personal, source };
  const err = validateDraft(draft);
  if (err) throw new Error(err);
  const srcHash = hashText(JSON.stringify([type, fields, options ?? null, truth ?? null, !!lockOrder, tags, personal, source, deck]));
  return { ...draft, line: r.line, deck, extId, srcHash };
}

/* ---------------- scrittura (export) ---------------- */

export interface ExportNote extends NoteDraft {
  id: string;
  deck: string;
}

const TITLE: Record<NoteType, string> = {
  basic: 'Q',
  'basic-reverse': 'QR',
  typed: 'SCRITTA',
  'quiz-single': 'QUIZ',
  'quiz-multi': 'QUIZ MULTIPLA',
  'true-false': 'VERO',
  cloze: 'CLOZE',
};

/** Rientra le righe successive di un'opzione su più righe. */
const optionText = (t: string) => t.split('\n').join('\n  ');

/** Scrive un file .md con le note indicate (reimportabile senza perdite). */
export function serializeCardFile(deck: string, notes: ExportNote[]): string {
  const out: string[] = ['---', `mazzo: ${deck}`, '---', ''];
  notes.forEach((n, i) => {
    if (i > 0) out.push('---', '');
    const title = n.type === 'true-false' ? (n.truth ? 'VERO' : 'FALSO') : TITLE[n.type];
    out.push(`### ${title}`);
    out.push(`@id: ${n.id}`);
    if (n.deck !== deck) out.push(`@mazzo: ${n.deck}`);
    if (n.tags.length) out.push(`@tag: ${n.tags.join(', ')}`);
    if (n.lockOrder) out.push('@ordine: fisso');
    if (n.source) out.push(`@fonte: ${n.source.replace(/\n/g, ' ')}`);
    const f = n.fields;
    switch (n.type) {
      case 'basic':
      case 'basic-reverse':
      case 'typed':
        out.push(f.front ?? '', '### A', f.back ?? '');
        if (n.type === 'typed' && f.extra?.trim()) out.push('### EXTRA', f.extra);
        break;
      case 'quiz-single':
      case 'quiz-multi':
        out.push(f.question ?? '', '');
        for (const o of n.options ?? []) out.push(`- [${o.correct ? 'x' : ' '}] ${optionText(o.text)}`);
        if (f.explanation?.trim()) out.push('### SPIEGAZIONE', f.explanation);
        break;
      case 'true-false':
        out.push(f.statement ?? '');
        if (f.explanation?.trim()) out.push('### SPIEGAZIONE', f.explanation);
        break;
      case 'cloze':
        out.push(f.text ?? '');
        if (f.extra?.trim()) out.push('### EXTRA', f.extra);
        break;
    }
    if (n.personal.trim()) out.push('### NOTE', n.personal);
    out.push('');
  });
  return out.join('\n');
}

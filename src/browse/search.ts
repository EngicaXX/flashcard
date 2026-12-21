/**
 * Ricerca delle carte, usata dal browser delle carte e dai mazzi filtrati.
 *
 * Sintassi (documentata anche in FORMATO_CARTE.md e nell'aiuto della pagina Cerca):
 *   parole            tutte le parole devono comparire (in qualunque campo, note, fonte, tag, formule)
 *   "frase esatta"    le parole in quell'ordine
 *   -parola           esclude
 *   a OR b            una delle due;  ( … ) per raggruppare
 *   *                 jolly dentro una parola o un valore (es. anat*)
 *   mazzo:Storia      mazzo e sottomazzi (mazzo:"Storia::Roma antica")
 *   tag:roma          tag e sotto-tag (roma::impero); tag:nessuno = senza tag
 *   tipo:quiz         base, inversa, quiz, scelta, multipla, vf, cloze, scritta
 *   stato:nuova       nuova, apprendimento, ripasso, giovane, matura, scaduta, sospesa, sepolta, sanguisuga, filtrata
 *   bandiera:1        1–7 o colore (rossa, arancione, verde, blu, rosa, turchese, viola); bandiera:0 = nessuna
 *   sbagliate:7       risposte "Di nuovo" negli ultimi 7 giorni
 *   ripassate:7       studiate negli ultimi 7 giorni
 *   aggiunte:7        create negli ultimi 7 giorni;  modificate:7 idem per le modifiche
 *   scadenza:3        da ripassare entro 3 giorni (0 = oggi)
 *   errori:>3         numero di errori (lapses);  intervallo:>=30 intervallo in giorni
 *   nota:<id>         una nota precisa
 * Maiuscole e accenti non contano.
 */
import { CardState, type Card, type Deck, type Note, type NoteType, type ReviewLog } from '../db/types';
import { deckPaths } from '../lib/deckTree';
import { endOfStudyDay, studyDay } from '../lib/counts';

const DAY = 86_400_000;

/* ---------------- albero della query ---------------- */

export type QNode =
  | { k: 'and'; a: QNode[] }
  | { k: 'or'; a: QNode[] }
  | { k: 'not'; a: QNode }
  | { k: 'term'; key: string | null; value: string; phrase: boolean };

/** Minuscole e senza accenti. */
export function fold(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

interface Tok {
  t: 'word' | 'lp' | 'rp' | 'or' | 'not';
  key?: string | null;
  value?: string;
  phrase?: boolean;
}

function tokenize(q: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < q.length) {
    const ch = q[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (ch === '(') {
      out.push({ t: 'lp' });
      i++;
      continue;
    }
    if (ch === ')') {
      out.push({ t: 'rp' });
      i++;
      continue;
    }
    if (ch === '-' && i + 1 < q.length && !/\s/.test(q[i + 1])) {
      out.push({ t: 'not' });
      i++;
      continue;
    }
    // parola, eventualmente chiave:valore, con parti tra virgolette
    let key: string | null = null;
    let value = '';
    let phrase = false;
    const readQuoted = () => {
      i++; // apre "
      let s = '';
      while (i < q.length && q[i] !== '"') s += q[i++];
      i++; // chiude "
      phrase = true;
      return s;
    };
    if (ch === '"') value = readQuoted();
    else {
      let s = '';
      while (i < q.length && !/[\s()]/.test(q[i])) {
        if (q[i] === ':' && key === null && s && /^[\p{L}_]+$/u.test(s)) {
          key = fold(s);
          s = '';
          i++;
          if (q[i] === '"') {
            s = readQuoted();
            break;
          }
          continue;
        }
        s += q[i++];
      }
      value = s;
    }
    if (key === null && !phrase && (value === 'OR' || value === 'or')) out.push({ t: 'or' });
    else out.push({ t: 'word', key, value, phrase });
  }
  return out;
}

/** Trasforma il testo della ricerca in un albero (AND implicito, OR, -, parentesi). */
export function parseQuery(q: string): QNode {
  const toks = tokenize(q);
  let p = 0;
  const parseOr = (): QNode => {
    const parts = [parseAnd()];
    while (toks[p]?.t === 'or') {
      p++;
      parts.push(parseAnd());
    }
    return parts.length === 1 ? parts[0] : { k: 'or', a: parts };
  };
  const parseAnd = (): QNode => {
    const parts: QNode[] = [];
    while (p < toks.length && toks[p].t !== 'rp' && toks[p].t !== 'or') {
      const n = parseUnary();
      if (n) parts.push(n);
    }
    return parts.length === 1 ? parts[0] : { k: 'and', a: parts };
  };
  const parseUnary = (): QNode | null => {
    const tk = toks[p++];
    if (tk.t === 'not') {
      if (p >= toks.length || toks[p].t === 'rp' || toks[p].t === 'or') return null;
      const inner = parseUnary();
      return inner ? { k: 'not', a: inner } : null;
    }
    if (tk.t === 'lp') {
      const inner = parseOr();
      if (toks[p]?.t === 'rp') p++;
      return inner;
    }
    return { k: 'term', key: tk.key ?? null, value: tk.value ?? '', phrase: !!tk.phrase };
  };
  let root = parseOr();
  // parentesi chiuse in più: ignora e continua
  while (p < toks.length) {
    p++;
    const rest = parseOr();
    root = { k: 'and', a: [root, rest] };
  }
  return root;
}

/** Chiavi della ricerca che richiedono la cronologia delle risposte, con i giorni necessari. */
export function revlogDaysNeeded(n: QNode): number {
  if (n.k === 'term') {
    if (n.key && REVLOG_KEYS.has(n.key)) return Math.max(1, Number(n.value) || 1);
    return 0;
  }
  if (n.k === 'not') return revlogDaysNeeded(n.a);
  return Math.max(0, ...n.a.map(revlogDaysNeeded));
}

/* ---------------- valutazione ---------------- */

export interface SearchData {
  cards: Card[];
  notes: Map<string, Note>;
  decks: Deck[];
  /** risposte recenti (servono solo per sbagliate:/ripassate:) */
  logs?: ReviewLog[];
  now: number;
  dayStartHour: number;
}

const KEY_ALIASES: Record<string, string> = {
  mazzo: 'deck',
  deck: 'deck',
  tag: 'tag',
  tipo: 'type',
  type: 'type',
  stato: 'is',
  is: 'is',
  e: 'is',
  bandiera: 'flag',
  bandierina: 'flag',
  flag: 'flag',
  sbagliate: 'again',
  sbagliata: 'again',
  ripassate: 'rated',
  studiate: 'rated',
  rated: 'rated',
  aggiunte: 'added',
  aggiunta: 'added',
  added: 'added',
  modificate: 'edited',
  modificata: 'edited',
  edited: 'edited',
  scadenza: 'due',
  scade: 'due',
  due: 'due',
  errori: 'lapses',
  lapses: 'lapses',
  intervallo: 'ivl',
  ivl: 'ivl',
  nota: 'nid',
  nid: 'nid',
  carta: 'cid',
  cid: 'cid',
};
const REVLOG_KEYS = new Set(['sbagliate', 'sbagliata', 'ripassate', 'studiate', 'rated']);

const TYPE_ALIASES: Record<string, NoteType[]> = {
  base: ['basic'],
  basic: ['basic'],
  'fronte-retro': ['basic'],
  fronteretro: ['basic'],
  inversa: ['basic-reverse'],
  reverse: ['basic-reverse'],
  quiz: ['quiz-single', 'quiz-multi'],
  scelta: ['quiz-single'],
  singola: ['quiz-single'],
  multipla: ['quiz-multi'],
  vf: ['true-false'],
  verofalso: ['true-false'],
  'vero-falso': ['true-false'],
  cloze: ['cloze'],
  completamento: ['cloze'],
  scritta: ['typed'],
  typed: ['typed'],
};

const FLAG_NAMES: Record<string, number> = { nessuna: 0, rossa: 1, arancione: 2, verde: 3, blu: 4, rosa: 5, turchese: 6, viola: 7 };

/** Valore con jolly `*` → espressione regolare (su testo già normalizzato). */
function wildcard(v: string, whole: boolean): RegExp {
  const esc = v.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
  return new RegExp(whole ? `^${esc}$` : esc);
}

/** Confronto numerico "3", ">3", ">=3", "<3", "<=3", "=3". */
function numCompare(spec: string): ((x: number) => boolean) | null {
  const m = /^(>=|<=|>|<|=)?\s*(\d+(?:[.,]\d+)?)$/.exec(spec.trim());
  if (!m) return null;
  const n = Number(m[2].replace(',', '.'));
  switch (m[1]) {
    case '>':
      return (x) => x > n;
    case '>=':
      return (x) => x >= n;
    case '<':
      return (x) => x < n;
    case '<=':
      return (x) => x <= n;
    default:
      return (x) => x === n;
  }
}

/** Testo ricercabile di una nota (con cache per non ricalcolarlo a ogni ricerca). */
const textCache = new Map<string, { v: string; text: string }>();
export function noteText(n: Note): string {
  const hit = textCache.get(n.id);
  if (hit && hit.v === n.updatedAt) return hit.text;
  const parts = [...Object.values(n.fields), ...(n.options ?? []).map((o) => o.text), n.personal, n.source, n.tags.join(' ')];
  // i segni di formattazione (**grassetto**, ~~barrato~~, ==evidenziato==) non devono spezzare le frasi;
  // il resto (formule comprese, es. x_1 o \frac) resta com'è
  const text = fold(parts.join('\n')).replace(/\*+|~~|==|\+\+|__/g, '');
  textCache.set(n.id, { v: n.updatedAt, text });
  return text;
}

/** Mazzo "di casa" della carta (quello originale se è in un mazzo filtrato). */
export const homeDeck = (c: Card) => c.originalDeckId ?? c.deckId;

type Pred = (c: Card, n: Note) => boolean;

/**
 * Compila la query in una funzione che dice se una carta corrisponde.
 * Le chiavi sconosciute vengono cercate come testo ("fonte:x" → cerca "fonte:x").
 */
export function compileQuery(root: QNode, data: Omit<SearchData, 'cards' | 'notes'>): Pred {
  const paths = deckPaths(data.decks);
  const foldedPaths = new Map([...paths].map(([id, p]) => [id, fold(p)]));
  const dsh = data.dayStartHour;
  const dayEnd = endOfStudyDay(data.now, dsh);
  const today = studyDay(data.now, dsh);
  const sinceDays = (days: number) => dayEnd - Math.max(1, days) * DAY;

  // indici della cronologia costruiti solo se servono
  let againSince: Map<string, number> | null = null;
  let ratedSince: Map<string, number> | null = null;
  const lastTs = (which: 'again' | 'rated') => {
    if (which === 'again' && againSince) return againSince;
    if (which === 'rated' && ratedSince) return ratedSince;
    const m = new Map<string, number>();
    for (const l of data.logs ?? []) {
      if (l.deletedAt) continue;
      if (which === 'again' && l.rating !== 1) continue;
      if ((m.get(l.cardId) ?? 0) < l.ts) m.set(l.cardId, l.ts);
    }
    if (which === 'again') againSince = m;
    else ratedSince = m;
    return m;
  };

  const text = (value: string, phrase: boolean): Pred => {
    const v = fold(value);
    if (!v) return () => true;
    if (!phrase && v.includes('*')) {
      const re = wildcard(v, false);
      return (_c, n) => re.test(noteText(n));
    }
    return (_c, n) => noteText(n).includes(v);
  };

  const term = (key: string | null, value: string, phrase: boolean): Pred => {
    const k = key ? KEY_ALIASES[key] : null;
    if (key && !k) return text(`${key}:${value}`, phrase);
    const v = fold(value.trim());
    switch (k) {
      case null:
        return text(value, phrase);
      case 'deck': {
        if (!v) return () => true;
        const re = v.includes('*') ? wildcard(v, true) : null;
        const match = new Set<string>();
        for (const [id, p] of foldedPaths) {
          // senza jolly: il mazzo o un suo sottomazzo; con il jolly basta che corrisponda il mazzo o un antenato
          const levels = p.split('::');
          const hit = re ? levels.some((_, i) => re.test(levels.slice(0, i + 1).join('::'))) : p === v || p.startsWith(v + '::');
          if (hit) match.add(id);
        }
        // un mazzo filtrato trova le carte che contiene in questo momento
        return (c) => match.has(homeDeck(c)) || match.has(c.deckId);
      }
      case 'tag': {
        if (v === 'nessuno' || v === 'none') return (_c, n) => n.tags.length === 0;
        const re = v.includes('*') ? wildcard(v, true) : null;
        return (_c, n) =>
          n.tags.some((t) => {
            const ft = fold(t);
            return re ? re.test(ft) : ft === v || ft.startsWith(v + '::');
          });
      }
      case 'type': {
        const types = TYPE_ALIASES[v];
        return types ? (_c, n) => types.includes(n.type) : () => false;
      }
      case 'is':
        return isPred(v, data.now, today, dayEnd);
      case 'flag': {
        const n = v in FLAG_NAMES ? FLAG_NAMES[v] : Number(v);
        return Number.isFinite(n) ? (c) => (c.flag ?? 0) === n : () => false;
      }
      case 'again':
      case 'rated': {
        const from = sinceDays(Number(v) || 1);
        return (c) => (lastTs(k)!.get(c.id) ?? 0) >= from;
      }
      case 'added': {
        const from = sinceDays(Number(v) || 1);
        return (_c, n) => n.createdAt >= from;
      }
      case 'edited': {
        const from = sinceDays(Number(v) || 1);
        return (_c, n) => n.modifiedAt >= from;
      }
      case 'due': {
        const until = dayEnd + Math.max(0, Number(v) || 0) * DAY;
        return (c) => c.state !== CardState.New && c.due < until;
      }
      case 'lapses': {
        const cmp = numCompare(v);
        return cmp ? (c) => cmp(c.lapses) : () => false;
      }
      case 'ivl': {
        const cmp = numCompare(v);
        return cmp ? (c) => c.state !== CardState.New && cmp(Math.round(c.interval)) : () => false;
      }
      case 'nid':
        return (c) => c.noteId === value.trim();
      case 'cid':
        return (c) => c.id === value.trim();
    }
    return () => true;
  };

  const build = (n: QNode): Pred => {
    switch (n.k) {
      case 'term':
        return term(n.key, n.value, n.phrase);
      case 'not': {
        const a = build(n.a);
        return (c, note) => !a(c, note);
      }
      case 'and': {
        const ps = n.a.map(build);
        return (c, note) => ps.every((p) => p(c, note));
      }
      case 'or': {
        const ps = n.a.map(build);
        return (c, note) => ps.some((p) => p(c, note));
      }
    }
  };
  return build(root);
}

function isPred(v: string, now: number, today: number, dayEnd: number): Pred {
  const learning = (c: Card) => c.state === CardState.Learning || c.state === CardState.Relearning;
  switch (v) {
    case 'nuova':
    case 'nuove':
    case 'new':
      return (c) => c.state === CardState.New;
    case 'apprendimento':
    case 'learn':
      return (c) => learning(c);
    case 'ripasso':
    case 'review':
      return (c) => c.state === CardState.Review;
    case 'giovane':
    case 'young':
      return (c) => c.state === CardState.Review && c.interval < 21;
    case 'matura':
    case 'mature':
      return (c) => c.state === CardState.Review && c.interval >= 21;
    case 'scaduta':
    case 'scadute':
    case 'oggi':
      return (c) => c.state !== CardState.New && !c.suspended && c.due < (learning(c) ? Math.max(now, dayEnd) : dayEnd);
    case 'sospesa':
    case 'sospese':
    case 'suspended':
      return (c) => c.suspended;
    case 'sepolta':
    case 'sepolte':
    case 'buried':
      return (c) => c.buriedUntil != null && c.buriedUntil > today;
    case 'sanguisuga':
    case 'leech':
      return (c) => !!c.leech;
    case 'filtrata':
    case 'filtrate':
      return (c) => !!c.originalDeckId;
  }
  return () => false;
}

/** Applica la ricerca: carte vive di note vive che corrispondono. */
export function searchCards(query: string, data: SearchData): Card[] {
  const pred = compileQuery(parseQuery(query), data);
  const out: Card[] = [];
  for (const c of data.cards) {
    if (c.deletedAt) continue;
    const n = data.notes.get(c.noteId);
    if (!n || n.deletedAt) continue;
    if (pred(c, n)) out.push(c);
  }
  return out;
}

/* ---------------- ordinamento ---------------- */

export type SortKey = 'created' | 'modified' | 'due' | 'interval' | 'lapses' | 'deck' | 'question' | 'type' | 'reviews';

/** Testo principale della nota (prima riga utile), per l'elenco e l'ordinamento. */
export function noteTitle(n: Note): string {
  const f = n.fields;
  const main = f.front ?? f.question ?? f.statement ?? f.text ?? '';
  const t = main
    .replace(/\{\{c\d+::([^}]*?)(::[^}]*)?\}\}/g, '[$1]')
    .replace(/!\[[^\]]*\]\([^)]*\)(\{[^}]*\})?/g, '🖼')
    .replace(/```[\s\S]*?```/g, '▦')
    .replace(/\$\$([\s\S]*?)\$\$/g, '$1')
    .replace(/\$([^$\n]+)\$/g, '$1')
    .replace(/[*_~=`#>]+/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]*)\]\{[^}]*\}/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
  return t || '(senza testo)';
}

export function sortCards(cards: Card[], key: SortKey, desc: boolean, notes: Map<string, Note>, paths: Map<string, string>): Card[] {
  const val = (c: Card): number | string => {
    const n = notes.get(c.noteId)!;
    switch (key) {
      case 'created':
        return n.createdAt * 100 + c.ord;
      case 'modified':
        return n.modifiedAt;
      case 'due':
        // nuove in fondo, in ordine di inserimento
        return c.state === CardState.New ? 9e15 + c.newPosition : c.due;
      case 'interval':
        return c.state === CardState.New ? -1 : c.interval;
      case 'lapses':
        return c.lapses;
      case 'reviews':
        return c.reps;
      case 'deck':
        return fold(paths.get(homeDeck(c)) ?? '');
      case 'question':
        return fold(noteTitle(n));
      case 'type':
        return n.type;
    }
  };
  const keyed = cards.map((c) => ({ c, v: val(c) }));
  keyed.sort((a, b) => {
    const r = typeof a.v === 'number' && typeof b.v === 'number' ? a.v - b.v : String(a.v).localeCompare(String(b.v), 'it');
    return desc ? -r : r;
  });
  return keyed.map((k) => k.c);
}

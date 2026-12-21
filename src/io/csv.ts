/**
 * Import da CSV/TSV (es. esportazioni di Anki "Note in testo semplice", fogli di calcolo).
 * L'utente sceglie a cosa corrisponde ogni colonna; le righe diventano carte fronte/retro
 * (o cloze, se il fronte contiene {{c1::…}}).
 */
import { normalizeTags, validateDraft, type NoteDraft } from '../cards/model';
import { hashText } from './mdFormat';
import type { FileIssue, SourcedCard } from './importer';

export type ColumnRole = 'front' | 'back' | 'extra' | 'tags' | 'deck' | 'id' | 'ignore';

export const ROLE_LABEL: Record<ColumnRole, string> = {
  front: 'Fronte',
  back: 'Retro',
  extra: 'Extra (sul retro)',
  tags: 'Tag',
  deck: 'Mazzo',
  id: 'Id',
  ignore: 'Ignora',
};

/** Indovina il separatore guardando le prime righe. */
export function detectDelimiter(text: string): string {
  const sample = text
    .split(/\r?\n/)
    .filter((l) => l.trim() && !l.startsWith('#'))
    .slice(0, 10);
  let best = ',';
  let bestScore = -1;
  for (const d of ['\t', ';', ',', '|']) {
    const counts = sample.map((l) => l.split(d).length - 1);
    const min = Math.min(...counts);
    if (min > 0 && min > bestScore) {
      best = d;
      bestScore = min;
    }
  }
  return best;
}

/** CSV con virgolette ("a, b", "con ""virgolette"""), righe su più linee dentro le virgolette. */
export function parseDelimited(text: string, delimiter = detectDelimiter(text)): { rows: string[][]; meta: Record<string, string> } {
  const meta: Record<string, string> = {};
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  let i = 0;
  const src = text.replace(/^\uFEFF/, '');
  let lineStart = true;
  while (i < src.length) {
    const ch = src[i];
    // intestazioni di Anki: "#separator:tab", "#html:true", "#tags column:3"
    if (lineStart && ch === '#' && !quoted) {
      const end = src.indexOf('\n', i);
      const line = src.slice(i + 1, end === -1 ? undefined : end).trim();
      const m = /^([^:]+):(.*)$/.exec(line);
      if (m) meta[m[1].trim().toLowerCase()] = m[2].trim();
      i = end === -1 ? src.length : end + 1;
      continue;
    }
    lineStart = false;
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i += 2;
          continue;
        }
        quoted = false;
      } else cell += ch;
      i++;
      continue;
    }
    if (ch === '"' && cell === '') {
      quoted = true;
      i++;
      continue;
    }
    if (ch === delimiter) {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(cell);
      if (row.some((c) => c.trim())) rows.push(row);
      row = [];
      cell = '';
      lineStart = true;
    } else cell += ch;
    i++;
  }
  row.push(cell);
  if (row.some((c) => c.trim())) rows.push(row);
  return { rows, meta };
}

/** Ruoli proposti per le colonne (dalla riga di intestazione, se c'è). */
export function guessRoles(header: string[], columns: number): { roles: ColumnRole[]; hasHeader: boolean } {
  const names: Record<string, ColumnRole> = {
    fronte: 'front',
    front: 'front',
    domanda: 'front',
    question: 'front',
    testo: 'front',
    text: 'front',
    retro: 'back',
    back: 'back',
    risposta: 'back',
    answer: 'back',
    extra: 'extra',
    note: 'extra',
    tag: 'tags',
    tags: 'tags',
    mazzo: 'deck',
    deck: 'deck',
    id: 'id',
    guid: 'id',
  };
  const byName = header.map((h) => names[h.trim().toLowerCase()]);
  const hasHeader = byName.filter(Boolean).length >= 2;
  const roles: ColumnRole[] = [];
  for (let i = 0; i < columns; i++) roles.push(hasHeader ? (byName[i] ?? 'ignore') : i === 0 ? 'front' : i === 1 ? 'back' : i === 2 ? 'tags' : 'ignore');
  return { roles, hasHeader };
}

const looksHtml = (s: string) => /<\/?(b|i|u|br|div|span|img|p|ul|ol|li|sub|sup|font)\b/i.test(s);

/** Righe → carte da importare. `toMd` converte l'HTML (righe esportate da Anki). */
export async function rowsToCards(
  rows: string[][],
  roles: ColumnRole[],
  opts: { file: string; deck: string; skipHeader: boolean; toMd: (html: string) => Promise<string> },
): Promise<{ cards: SourcedCard[]; errors: FileIssue[] }> {
  const cards: SourcedCard[] = [];
  const errors: FileIssue[] = [];
  const col = (r: string[], role: ColumnRole) =>
    roles
      .map((ro, i) => (ro === role ? (r[i] ?? '').trim() : ''))
      .filter(Boolean)
      .join('\n\n');
  for (let i = opts.skipHeader ? 1 : 0; i < rows.length; i++) {
    const r = rows[i];
    const line = i + 1;
    const conv = async (s: string) => (looksHtml(s) ? opts.toMd(s) : s);
    const front = await conv(col(r, 'front'));
    const back = await conv(col(r, 'back'));
    const extra = await conv(col(r, 'extra'));
    const tags = normalizeTags(col(r, 'tags').split(/[\s,;]+/));
    const deck = col(r, 'deck').replace(/\s*::\s*/g, '::') || opts.deck;
    const extId = col(r, 'id') || null;
    const cloze = /\{\{c\d+::/.test(front);
    const draft: NoteDraft = cloze
      ? { type: 'cloze', fields: { text: front, extra: [back, extra].filter(Boolean).join('\n\n') }, tags, personal: '', source: '' }
      : { type: 'basic', fields: { front, back: [back, extra].filter(Boolean).join('\n\n') }, tags, personal: '', source: '' };
    const err = validateDraft(draft);
    if (err) {
      errors.push({ file: opts.file, line, message: err });
      continue;
    }
    cards.push({ ...draft, line, deck, extId, file: opts.file, srcHash: hashText(JSON.stringify([draft.type, draft.fields, tags, deck])) });
  }
  return { cards, errors };
}

const SEPARATORS: Record<string, string> = { tab: '\t', comma: ',', semicolon: ';', pipe: '|', space: ' ' };

/** Legge un CSV/TSV rispettando l'intestazione "#separator:" delle esportazioni di Anki. */
export function parseCsvAuto(text: string, forced?: string): { rows: string[][]; meta: Record<string, string>; delimiter: string } {
  const first = parseDelimited(text, forced ?? detectDelimiter(text));
  const sep = SEPARATORS[(first.meta.separator ?? '').toLowerCase()] ?? (first.meta.separator?.length === 1 ? first.meta.separator : undefined);
  const delimiter = forced ?? sep ?? detectDelimiter(text);
  const res = delimiter === (forced ?? detectDelimiter(text)) ? first : parseDelimited(text, delimiter);
  return { ...res, delimiter };
}

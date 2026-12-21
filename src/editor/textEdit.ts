/**
 * Operazioni di testo dei pulsanti della barra strumenti (pure: testo + selezione → testo + selezione).
 * Tenute separate dal componente per poterle testare.
 */

export interface TextState {
  value: string;
  start: number;
  end: number;
}

/** Avvolge la selezione (o una parola segnaposto) tra `before` e `after`; se già avvolta la toglie. */
export function wrap(s: TextState, before: string, after = before, placeholder = 'testo'): TextState {
  const { value, start, end } = s;
  const sel = value.slice(start, end);
  // già avvolta (marcatori appena fuori dalla selezione) → rimuovi
  if (value.slice(start - before.length, start) === before && value.slice(end, end + after.length) === after && (sel || before !== after)) {
    return {
      value: value.slice(0, start - before.length) + sel + value.slice(end + after.length),
      start: start - before.length,
      end: end - before.length,
    };
  }
  const inner = sel || placeholder;
  return {
    value: value.slice(0, start) + before + inner + after + value.slice(end),
    start: start + before.length,
    end: start + before.length + inner.length,
  };
}

/** Inizio e fine delle righe toccate dalla selezione. */
function lineRange(value: string, start: number, end: number): [number, number] {
  const a = value.lastIndexOf('\n', start - 1) + 1;
  let b = value.indexOf('\n', end > start && value[end - 1] === '\n' ? end - 1 : end);
  if (b < 0) b = value.length;
  return [a, b];
}

/**
 * Aggiunge (o toglie, se tutte le righe lo hanno già) un prefisso a ogni riga selezionata.
 * `prefix` può dipendere dal numero di riga (elenchi numerati).
 */
export function prefixLines(s: TextState, prefix: (i: number) => string, matcher: RegExp): TextState {
  const [a, b] = lineRange(s.value, s.start, s.end);
  const lines = s.value.slice(a, b).split('\n');
  const all = lines.every((l) => matcher.test(l) || !l.trim());
  const out = lines.map((l, i) => {
    if (!l.trim() && lines.length > 1) return l;
    if (all) return l.replace(matcher, '');
    // sostituisce un eventuale altro prefisso di titolo/elenco
    return prefix(i) + l.replace(/^(#{1,6}\s+|[-*+]\s+(\[[ xX]\]\s+)?|\d+[.)]\s+|>\s?)/, '');
  });
  const text = out.join('\n');
  return { value: s.value.slice(0, a) + text + s.value.slice(b), start: a, end: a + text.length };
}

/** Inserisce un testo al posto della selezione; `cursor` = posizione del cursore dentro il testo inserito (predefinito: alla fine). */
export function insert(s: TextState, text: string, cursor?: [number, number]): TextState {
  const value = s.value.slice(0, s.start) + text + s.value.slice(s.end);
  const [c0, c1] = cursor ?? [text.length, text.length];
  return { value, start: s.start + c0, end: s.start + c1 };
}

/** Inserisce un blocco su righe proprie (lascia una riga vuota prima e dopo se serve). */
export function insertBlock(s: TextState, block: string, cursorInBlock?: [number, number]): TextState {
  const before = s.value.slice(0, s.start);
  const after = s.value.slice(s.end);
  const pre = before === '' || before.endsWith('\n\n') ? '' : before.endsWith('\n') ? '\n' : '\n\n';
  const post = after === '' || after.startsWith('\n\n') ? '' : after.startsWith('\n') ? '\n' : '\n\n';
  const text = pre + block + post;
  const offset = pre.length;
  const [c0, c1] = cursorInBlock ?? [block.length, block.length];
  return { value: before + text + after, start: s.start + offset + c0, end: s.start + offset + c1 };
}

/** Prossimo numero di lacuna presente nel testo. */
function maxCloze(value: string): number {
  let max = 0;
  for (const m of value.matchAll(/\{\{c(\d+)::/g)) max = Math.max(max, Number(m[1]));
  return max;
}

/** Trasforma la selezione in una lacuna {{cN::…}}. `same` = stesso numero dell'ultima lacuna. */
export function cloze(s: TextState, same = false): TextState {
  const max = maxCloze(s.value);
  const n = same ? Math.max(1, max) : max + 1;
  return wrap(s, `{{c${n}::`, '}}', 'risposta');
}

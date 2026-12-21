/**
 * Carte "cloze" (completamento): Roma fu fondata nel {{c1::753 a.C.}}.
 *  - {{c1::risposta}}            lacuna numero 1
 *  - {{c1::risposta::indizio}}   con indizio mostrato al posto dei puntini
 *  - stesso numero = stessa carta (lacune nascoste insieme)
 * Le parentesi graffe della risposta (es. LaTeX \frac{1}{2}) sono gestite contando i livelli.
 * Le lacune possono stare anche dentro una formula: vengono rese con \color.
 */

export interface ClozeMatch {
  start: number;
  end: number;
  n: number;
  answer: string;
  hint?: string;
}

/** Trova tutte le lacune del testo. */
export function findClozes(text: string): ClozeMatch[] {
  const out: ClozeMatch[] = [];
  const re = /\{\{c(\d+)::/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    let depth = 0;
    let i = m.index + m[0].length;
    let end = -1;
    for (; i < text.length; i++) {
      const ch = text[i];
      if (ch === '\\') {
        i++;
        continue;
      }
      if (ch === '{') depth++;
      else if (ch === '}') {
        if (depth === 0 && text[i + 1] === '}') {
          end = i;
          break;
        }
        depth = Math.max(0, depth - 1);
      }
    }
    if (end < 0) break; // lacuna non chiusa: ignorata
    const body = text.slice(m.index + m[0].length, end);
    // l'indizio è dopo l'ultimo "::" al livello 0
    let answer = body;
    let hint: string | undefined;
    let d = 0;
    for (let j = body.length - 1; j > 0; j--) {
      const ch = body[j];
      if (ch === '}') d++;
      else if (ch === '{') d--;
      else if (d === 0 && ch === ':' && body[j - 1] === ':') {
        answer = body.slice(0, j - 1);
        hint = body.slice(j + 1);
        break;
      }
    }
    out.push({ start: m.index, end: end + 2, n: Number(m[1]), answer, hint });
    re.lastIndex = end + 2;
  }
  return out;
}

/** Numeri di lacuna presenti (ordinati, senza ripetizioni). */
export function clozeNumbers(text: string): number[] {
  return [...new Set(findClozes(text).map((c) => c.n))].sort((a, b) => a - b);
}

/** Prossimo numero libero (per il pulsante "Nuova lacuna"). */
export function nextClozeNumber(text: string): number {
  const nums = clozeNumbers(text);
  return nums.length ? Math.max(...nums) + 1 : 1;
}

/** Intervalli [inizio, fine) del testo che sono dentro formule $…$ o $$…$$. */
function mathRanges(text: string): [number, number][] {
  const out: [number, number][] = [];
  let i = 0;
  while (i < text.length) {
    if (text[i] === '\\') {
      i += 2;
      continue;
    }
    if (text[i] === '$') {
      const display = text[i + 1] === '$';
      const open = display ? 2 : 1;
      let j = i + open;
      while (j < text.length) {
        if (text[j] === '\\') {
          j += 2;
          continue;
        }
        if (text[j] === '$' && (!display || text[j + 1] === '$')) break;
        j++;
      }
      if (j >= text.length) break;
      out.push([i, j + open]);
      i = j + open;
      continue;
    }
    i++;
  }
  return out;
}

const ACCENT = '#6366f1';

/**
 * Markdown di un lato della carta per la lacuna `active`.
 *  - fronte: la lacuna attiva diventa […] (o l'indizio), le altre mostrano la risposta
 *  - retro: la lacuna attiva è rivelata ed evidenziata
 */
export function renderClozeSide(text: string, active: number, side: 'front' | 'back'): string {
  const clozes = findClozes(text);
  if (!clozes.length) return text;
  const math = mathRanges(text);
  const inMath = (pos: number) => math.some(([a, b]) => pos > a && pos < b);
  let out = '';
  let last = 0;
  for (const c of clozes) {
    out += text.slice(last, c.start);
    last = c.end;
    const isActive = c.n === active;
    if (inMath(c.start)) {
      if (!isActive) out += `{${c.answer}}`;
      else if (side === 'front') out += `{\\color{${ACCENT}}{[${c.hint ? `\\text{${c.hint.replace(/[{}\\]/g, '')}}` : '\\dots'}]}}`;
      else out += `{\\color{${ACCENT}}{${c.answer}}}`;
      continue;
    }
    if (!isActive) out += c.answer;
    else if (side === 'front') out += `[${c.hint ? c.hint : '…'}]{.cloze${c.hint ? ' .cloze-hint' : ''}}`;
    else out += `[${c.answer}]{.cloze-reveal}`;
  }
  out += text.slice(last);
  return out;
}

/**
 * Confronto della risposta scritta con quella attesa (carte "Risposta scritta").
 * Diff a livello di carattere (sottosequenza comune più lunga), come in Anki.
 */

export interface DiffPart {
  text: string;
  kind: 'same' | 'wrong' | 'missing';
}

/** Testo semplice da confrontare: niente Markdown, spazi compattati. */
export function plainAnswer(md: string): string {
  return md
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)(\{[^}]*\})?/g, ' ')
    .replace(/\[([^\]]*)\]\{[^}]*\}/g, '$1')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/(\*\*|__|~~|==|\+\+|`)/g, '')
    .replace(/(^|\s)[*_](\S[^*_]*)[*_]/g, '$1$2')
    .replace(/^\s*[-*+]\s+|^\s*#+\s+/gm, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function norm(s: string): string {
  return s.normalize('NFC').replace(/\s+/g, ' ').trim();
}

/** Giusta se uguale ignorando maiuscole e spazi in più. */
export function isTypedCorrect(typed: string, expected: string): boolean {
  return norm(typed).toLocaleLowerCase() === norm(expected).toLocaleLowerCase();
}

/**
 * Restituisce due sequenze: cosa hai scritto (giusto/sbagliato) e cosa mancava.
 * `typed` evidenzia i caratteri in più o errati; `expected` quelli mancanti.
 */
export function diffAnswer(typedRaw: string, expectedRaw: string): { typed: DiffPart[]; expected: DiffPart[] } {
  const a = [...norm(typedRaw)];
  const b = [...norm(expectedRaw)];
  const eq = (x: string, y: string) => x.toLocaleLowerCase() === y.toLocaleLowerCase();
  // tabella LCS (risposte brevi: la dimensione resta piccola)
  const n = a.length;
  const m = b.length;
  const L: number[][] = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--) L[i][j] = eq(a[i], b[j]) ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const typed: DiffPart[] = [];
  const expected: DiffPart[] = [];
  const push = (list: DiffPart[], text: string, kind: DiffPart['kind']) => {
    const lastPart = list[list.length - 1];
    if (lastPart && lastPart.kind === kind) lastPart.text += text;
    else list.push({ text, kind });
  };
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (eq(a[i], b[j])) {
      push(typed, a[i], 'same');
      push(expected, b[j], 'same');
      i++;
      j++;
    } else if (L[i + 1][j] >= L[i][j + 1]) {
      push(typed, a[i++], 'wrong');
    } else {
      push(expected, b[j++], 'missing');
    }
  }
  while (i < n) push(typed, a[i++], 'wrong');
  while (j < m) push(expected, b[j++], 'missing');
  return { typed, expected };
}

/**
 * Plugin markdown-it per le formule LaTeX con KaTeX.
 *   $...$     formula in linea
 *   $$...$$   formula a blocco (anche su più righe)
 *   \$        dollaro letterale
 * Regole "alla pandoc" per non confondere i prezzi: dopo il $ di apertura non c'è
 * uno spazio, prima di quello di chiusura nemmeno, e dopo la chiusura non c'è una cifra.
 * Un errore di sintassi produce un riquadro con il messaggio, senza rompere la carta.
 */
import type { MarkdownIt as MD, StateBlock, StateInline } from 'markdown-it';
import katex from 'katex';
import 'katex/contrib/mhchem';
import { esc } from './svgUtil';

/** Macro comuni in italiano/scuola. */
const MACROS: Record<string, string> = {
  '\\R': '\\mathbb{R}',
  '\\N': '\\mathbb{N}',
  '\\Z': '\\mathbb{Z}',
  '\\Q': '\\mathbb{Q}',
  '\\C': '\\mathbb{C}',
  '\\sen': '\\operatorname{sen}',
  '\\tg': '\\operatorname{tg}',
  '\\arcsen': '\\operatorname{arcsen}',
  '\\arctg': '\\operatorname{arctg}',
};

export function renderTex(tex: string, display: boolean): string {
  try {
    return katex.renderToString(tex, {
      displayMode: display,
      throwOnError: true,
      strict: 'ignore',
      trust: false,
      macros: { ...MACROS },
      output: 'htmlAndMathml',
    });
  } catch (e) {
    const msg = (e as Error).message.replace(/^KaTeX parse error:\s*/, '');
    return `<span class="math-error${display ? ' block' : ''}" title="${esc(tex)}"><strong>Errore nella formula:</strong> ${esc(msg)}<code>${esc(tex)}</code></span>`;
  }
}

function mathInline(state: StateInline, silent: boolean): boolean {
  const src = state.src;
  const start = state.pos;
  if (src[start] !== '$') return false;
  // $$...$$ in linea → formula a blocco dentro il paragrafo
  const display = src[start + 1] === '$';
  const open = display ? 2 : 1;
  if (!display) {
    const next = src[start + 1];
    if (next === undefined || /\s/.test(next)) return false;
  }
  let pos = start + open;
  while (pos < src.length) {
    if (src[pos] === '\\') {
      pos += 2;
      continue;
    }
    if (src[pos] === '$') {
      if (display) {
        if (src[pos + 1] === '$') break;
      } else {
        const prev = src[pos - 1];
        const after = src[pos + 1];
        if (!/\s/.test(prev) && !(after && /\d/.test(after))) break;
      }
    }
    pos++;
  }
  if (pos >= src.length) return false;
  const content = src.slice(start + open, pos);
  if (!content.trim()) return false;
  if (!silent) {
    const tok = state.push(display ? 'math_display' : 'math_inline', 'math', 0);
    tok.content = content;
    tok.markup = display ? '$$' : '$';
  }
  state.pos = pos + open;
  return true;
}

function mathBlock(state: StateBlock, startLine: number, endLine: number, silent: boolean): boolean {
  let pos = state.bMarks[startLine] + state.tShift[startLine];
  let max = state.eMarks[startLine];
  if (state.src.slice(pos, pos + 2) !== '$$') return false;
  pos += 2;
  let first = state.src.slice(pos, max);
  let last = '';
  let next = startLine;
  let found = false;
  if (first.trim().endsWith('$$') && first.trim().length > 2) {
    // $$ ... $$ su una riga sola
    first = first.trim().slice(0, -2);
    found = true;
  }
  if (silent) return true;
  while (!found) {
    next++;
    if (next >= endLine) break;
    pos = state.bMarks[next] + state.tShift[next];
    max = state.eMarks[next];
    const line = state.src.slice(pos, max);
    if (line.trim().endsWith('$$')) {
      last = line.trim().slice(0, -2);
      found = true;
    }
  }
  if (!found) return false;
  state.line = next + 1;
  const tok = state.push('math_display', 'math', 0);
  tok.block = true;
  tok.content =
    (first.trim() ? first + '\n' : '') + state.getLines(startLine + 1, next, state.tShift[startLine], true) + (last.trim() ? last : '');
  tok.map = [startLine, state.line];
  tok.markup = '$$';
  return true;
}

/** `slot` riceve l'HTML fidato e restituisce un segnaposto (vedi markdown.ts). */
export function mathPlugin(md: MD, slot: (html: string) => string, raw?: (tex: string, display: boolean) => string | null): void {
  md.inline.ruler.after('escape', 'math_inline', mathInline);
  md.block.ruler.after('blockquote', 'math_block', mathBlock, { alt: ['paragraph', 'reference', 'blockquote', 'list'] });
  // `raw` (esportazione) può restituire la formula come testo, es. \(…\) per Anki
  md.renderer.rules.math_inline = (tokens, idx) => raw?.(tokens[idx].content, false) ?? slot(renderTex(tokens[idx].content, false));
  md.renderer.rules.math_display = (tokens, idx) => raw?.(tokens[idx].content, true) ?? slot(`<div class="math-display">${renderTex(tokens[idx].content, true)}</div>`);
}

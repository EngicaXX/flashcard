/**
 * Utilità comuni ai disegni generati (plot, chart, geo):
 * colori leggibili in entrambi i temi, etichette con LaTeX, numeri "belli" sugli assi,
 * opzioni "chiave=valore" e lettura di righe.
 */
import katex from 'katex';
import { compile } from './expr';

/** Colori con nome italiano (e inglese). Funzionano sia in tema chiaro sia scuro. */
export const NAMED_COLORS: Record<string, string> = {
  blu: '#3b82f6',
  blue: '#3b82f6',
  rosso: '#ef4444',
  red: '#ef4444',
  verde: '#22c55e',
  green: '#22c55e',
  arancione: '#f97316',
  arancio: '#f97316',
  orange: '#f97316',
  viola: '#a855f7',
  purple: '#a855f7',
  rosa: '#ec4899',
  pink: '#ec4899',
  ciano: '#06b6d4',
  azzurro: '#0ea5e9',
  cyan: '#06b6d4',
  giallo: '#eab308',
  yellow: '#eab308',
  marrone: '#a16207',
  brown: '#a16207',
  grigio: '#94a3b8',
  gray: '#94a3b8',
  grey: '#94a3b8',
  nero: 'currentColor',
  black: 'currentColor',
  testo: 'currentColor',
};

/** Ordine dei colori automatici per serie/funzioni successive. */
export const PALETTE = ['#3b82f6', '#ef4444', '#22c55e', '#f97316', '#a855f7', '#06b6d4', '#ec4899', '#eab308'];

export function color(name: string | undefined, index = 0): string {
  if (!name) return PALETTE[index % PALETTE.length];
  const n = name.trim().toLowerCase();
  if (NAMED_COLORS[n]) return NAMED_COLORS[n];
  if (/^#[0-9a-f]{3,8}$/i.test(n)) return n;
  return PALETTE[index % PALETTE.length];
}

export function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

/** Numero formattato all'italiana (virgola decimale), senza zeri inutili. */
export function fmt(n: number): string {
  if (Math.abs(n) < 1e-10) return '0';
  const r = Math.abs(n) >= 1000 || Number.isInteger(n) ? n : Number(n.toPrecision(6));
  return String(r).replace('-', '−').replace('.', ',');
}

/** Passo "bello" (1, 2, 5 × 10^k) per avere circa `target` tacche. */
export function niceStep(range: number, target = 8): number {
  if (!isFinite(range) || range <= 0) return 1;
  const raw = range / target;
  const pow = Math.pow(10, Math.floor(Math.log10(raw)));
  const m = raw / pow;
  const nice = m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10;
  return nice * pow;
}

export function ticks(min: number, max: number, target = 8): number[] {
  const step = niceStep(max - min, target);
  const out: number[] = [];
  for (let v = Math.ceil(min / step) * step; v <= max + step * 1e-9; v += step) out.push(Math.round(v / step) * step);
  return out;
}

/**
 * Etichetta di testo in SVG. Se contiene $...$ viene resa con KaTeX dentro un foreignObject,
 * così le formule appaiono identiche al resto della carta.
 */
export function label(
  text: string,
  x: number,
  y: number,
  opts: { anchor?: 'start' | 'middle' | 'end'; baseline?: 'top' | 'middle' | 'bottom'; color?: string; size?: number; weight?: number } = {},
): string {
  const size = opts.size ?? 13;
  const fill = opts.color ?? 'currentColor';
  if (text.includes('$')) {
    const html = text
      .split(/(\$[^$]+\$)/g)
      .map((part) =>
        part.startsWith('$') && part.endsWith('$') && part.length > 2
          ? katex.renderToString(part.slice(1, -1), { throwOnError: false, output: 'html', strict: 'ignore' })
          : esc(part),
      )
      .join('');
    const w = 220;
    const h = size * 3.2;
    const ax = opts.anchor ?? 'start';
    const bx = opts.baseline ?? 'middle';
    const left = ax === 'start' ? x : ax === 'middle' ? x - w / 2 : x - w;
    const top = bx === 'top' ? y : bx === 'middle' ? y - h / 2 : y - h;
    const justify = ax === 'start' ? 'flex-start' : ax === 'middle' ? 'center' : 'flex-end';
    const align = bx === 'top' ? 'flex-start' : bx === 'middle' ? 'center' : 'flex-end';
    return `<foreignObject x="${left}" y="${top}" width="${w}" height="${h}" overflow="visible"><div xmlns="http://www.w3.org/1999/xhtml" class="svg-label" style="display:flex;width:100%;height:100%;justify-content:${justify};align-items:${align};font-size:${size}px;color:${fill};font-weight:${opts.weight ?? 400}">${html}</div></foreignObject>`;
  }
  const anchor = opts.anchor ?? 'start';
  const db = opts.baseline === 'top' ? 'hanging' : opts.baseline === 'bottom' ? 'auto' : 'central';
  return `<text x="${x}" y="${y}" text-anchor="${anchor}" dominant-baseline="${db}" font-size="${size}" fill="${fill}"${opts.weight ? ` font-weight="${opts.weight}"` : ''}>${esc(text)}</text>`;
}

/**
 * Divide una riga in parte principale e opzioni: "y = x^2 | colore=rosso | etichetta=$f$"
 * → { main: "y = x^2", opts: { colore: "rosso", etichetta: "$f$" }, flags: [] }
 */
export function splitOptions(line: string): { main: string; opts: Record<string, string>; flags: string[] } {
  const parts = line.split('|');
  const main = parts.shift()!.trim();
  const opts: Record<string, string> = {};
  const flags: string[] = [];
  for (const p of parts) {
    const m = /^\s*([\p{L}_-]+)\s*[=:]\s*(.*?)\s*$/u.exec(p);
    if (m) opts[m[1].toLowerCase()] = m[2];
    else if (p.trim()) flags.push(p.trim().toLowerCase());
  }
  return { main, opts, flags };
}

/** Righe utili (senza vuote né commenti che iniziano con # o //). */
export function lines(src: string): { text: string; n: number }[] {
  return src
    .split(/\r?\n/)
    // "//" a fine riga introduce un commento (non dentro un URL come https://)
    .map((text, i) => ({ text: text.replace(/(^|\s)\/\/.*$/, '').trim(), n: i + 1 }))
    .filter((l) => l.text && !l.text.startsWith('#') && !l.text.startsWith('//'));
}

/** Legge un numero o un'espressione costante (es. "2", "-1,5", "pi/2", "2π", "sqrt(2)"). */
export function parseNum(s: string): number {
  const t = s.trim().replace(/(\d),(\d)/g, '$1.$2');
  const v = compile(t, [])({});
  if (!Number.isFinite(v)) throw new Error(`Numero non valido: "${s.trim()}"`);
  return v;
}

/** Errore con numero di riga, mostrato all'utente. */
export class DrawError extends Error {
  constructor(message: string, line?: number) {
    super(line ? `Riga ${line}: ${message}` : message);
  }
}

export const yes = (v: string | undefined) => v !== undefined && /^(s[iì]|yes|true|1|on)$/i.test(v.trim());
export const no = (v: string | undefined) => v !== undefined && /^(no|false|0|off)$/i.test(v.trim());

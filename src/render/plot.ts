/**
 * Blocco ```plot: grafici di funzioni disegnati dall'equazione.
 *
 * Esempio:
 *   x: -4, 4
 *   y = x^2 - 3 | etichetta=$x^2-3$
 *   y = sin(x) | colore=rosso
 *   x = 2 | tratteggio
 *   punto (1, -2) "A"
 *   area x^2 - 3 tra -1 e 1
 *
 * Sintassi completa in FORMATO_CARTE.md.
 */
import { compile, type Compiled } from './expr';
import { color, DrawError, esc, fmt, label, lines, no, parseNum, splitOptions, ticks, yes } from './svgUtil';

interface Fn {
  name: string;
  f: Compiled;
  color: string;
  label?: string;
  dashed: boolean;
  width: number;
  domain?: [number, number];
}

interface Pt {
  x: number;
  y: number;
  text?: string;
  color: string;
  hollow: boolean;
}

interface Area {
  f: Compiled;
  g?: Compiled;
  from?: number;
  to?: number;
  color: string;
}

interface VLine {
  x: number;
  color: string;
  dashed: boolean;
  label?: string;
}

interface Txt {
  x: number;
  y: number;
  text: string;
  color: string;
}

/** Divide un intervallo "a, b" / "a; b" / "a .. b" / "da a a b". */
export function parseRange(s: string, n?: number): [number, number] {
  const t = s.trim().replace(/^da\s+/i, '');
  const parts = t.includes(';') ? t.split(';') : t.includes('..') ? t.split('..') : / a /.test(t) ? t.split(/ a /) : t.split(/,\s+|\s*,\s*(?=[-+−]?\s*[\d.pπ(])/);
  if (parts.length !== 2) throw new DrawError(`intervallo non valido "${s}" (usa per esempio: -4, 4)`, n);
  const a = parseNum(parts[0]);
  const b = parseNum(parts[1]);
  if (!(b > a)) throw new DrawError(`l'intervallo deve andare dal più piccolo al più grande`, n);
  return [a, b];
}

function parsePoint(s: string, n: number): [number, number] {
  const m = /^\(\s*(.+?)\s*[,;]\s*(.+?)\s*\)$/.exec(s.trim());
  if (!m) throw new DrawError(`punto non valido "${s}" (usa per esempio: (1, 2))`, n);
  return [parseNum(m[1]), parseNum(m[2])];
}

const W = 480;

export function renderPlot(src: string): string {
  let xr: [number, number] = [-5, 5];
  let yr: [number, number] | null = null;
  let title = '';
  let grid = true;
  let axes = true;
  let equal = false;
  let H = 320;
  let axisLabels: [string, string] = ['x', 'y'];
  let legend: boolean | null = null;
  const fns: Fn[] = [];
  const named = new Map<string, Compiled>();
  const pts: Pt[] = [];
  const areas: Area[] = [];
  const vlines: VLine[] = [];
  const texts: Txt[] = [];

  for (const { text, n } of lines(src)) {
    const { main, opts, flags } = splitOptions(text);
    const lower = main.toLowerCase();
    const kv = /^([\p{L}]+)\s*:\s*(.*)$/u.exec(main);
    try {
      if (kv && ['x', 'y', 'titolo', 'title', 'griglia', 'grid', 'assi', 'axes', 'etichette', 'labels', 'altezza', 'height', 'proporzioni', 'legenda'].includes(kv[1].toLowerCase())) {
        const k = kv[1].toLowerCase();
        const v = kv[2];
        if (k === 'x') xr = parseRange(v, n);
        else if (k === 'y') yr = parseRange(v, n);
        else if (k === 'titolo' || k === 'title') title = v;
        else if (k === 'griglia' || k === 'grid') grid = !no(v);
        else if (k === 'assi' || k === 'axes') axes = !no(v);
        else if (k === 'etichette' || k === 'labels') {
          const [a, b] = v.split(',').map((s) => s.trim());
          axisLabels = [a ?? 'x', b ?? 'y'];
        } else if (k === 'altezza' || k === 'height') H = Math.min(900, Math.max(120, parseNum(v)));
        else if (k === 'proporzioni') equal = /ugual|equal|1:1/i.test(v);
        else if (k === 'legenda') legend = yes(v) || !no(v);
        continue;
      }
      // funzione: y = …  oppure  f(x) = …
      const fm = /^(y|[\p{L}][\p{L}\d_']*\s*\(\s*x\s*\))\s*=\s*(.+)$/u.exec(main);
      if (fm) {
        const name = fm[1].replace(/\s+/g, '');
        const f = compile(fm[2], ['x']);
        if (name !== 'y') named.set(name.replace(/\(x\)$/, ''), f);
        fns.push({
          name: name === 'y' ? `y = ${fm[2].trim()}` : `${name} = ${fm[2].trim()}`,
          f,
          color: color(opts.colore ?? opts.color, fns.length),
          label: opts.etichetta ?? opts.label,
          dashed: flags.includes('tratteggio') || flags.includes('dashed'),
          width: opts.spessore ? parseNum(opts.spessore) : 2.25,
          domain: opts.dominio ? parseRange(opts.dominio, n) : undefined,
        });
        continue;
      }
      // retta verticale: x = 2
      const vm = /^x\s*=\s*(.+)$/.exec(main);
      if (vm) {
        vlines.push({
          x: parseNum(vm[1]),
          color: color(opts.colore ?? opts.color ?? 'grigio'),
          dashed: !flags.includes('continua'),
          label: opts.etichetta ?? opts.label,
        });
        continue;
      }
      if (lower.startsWith('punto ') || lower.startsWith('point ')) {
        // punto (1, 2) "A"   oppure   punto A (1, 2)
        const rest = main.slice(main.indexOf(' ') + 1).trim();
        const m = /^(?:([\p{L}][\p{L}\d_']*)\s*)?(\(.*?\))\s*(?:"(.*)")?$/u.exec(rest);
        if (!m) throw new DrawError(`punto non valido (usa: punto (1, 2) "A")`, n);
        const [x, y] = parsePoint(m[2], n);
        pts.push({ x, y, text: m[3] ?? m[1], color: color(opts.colore ?? opts.color ?? 'testo'), hollow: flags.includes('vuoto') || flags.includes('aperto') });
        continue;
      }
      if (lower.startsWith('area ')) {
        // area f(x) tra a e b   |   area tra f e g [da a a b]
        let rest = main.slice(5).trim();
        let from: number | undefined;
        let to: number | undefined;
        const range = /\s+(?:tra|da|between|from)\s+(\S+)\s+(?:e|a|and|to)\s+(\S+)\s*$/i.exec(rest);
        let g: Compiled | undefined;
        const between = /^tra\s+(.+?)\s+e\s+(.+?)(?:\s+da\s+(\S+)\s+a\s+(\S+))?$/i.exec(rest);
        if (between) {
          // area tra f e g da a a b
          const fA = named.get(between[1]) ?? compile(between[1]);
          g = named.get(between[2]) ?? compile(between[2]);
          if (between[3]) {
            from = parseNum(between[3]);
            to = parseNum(between[4]);
          }
          areas.push({ f: fA, g, from, to, color: color(opts.colore ?? opts.color, areas.length) });
          continue;
        }
        if (range) {
          from = parseNum(range[1]);
          to = parseNum(range[2]);
          rest = rest.slice(0, range.index).trim();
        }
        const f = named.get(rest.replace(/\(x\)$/, '')) ?? compile(rest);
        areas.push({ f, from, to, color: color(opts.colore ?? opts.color, areas.length) });
        continue;
      }
      if (lower.startsWith('testo ') || lower.startsWith('text ')) {
        const m = /^\S+\s+(\(.*?\))\s*"(.*)"$/.exec(main);
        if (!m) throw new DrawError(`testo non valido (usa: testo (1, 2) "ciao")`, n);
        const [x, y] = parsePoint(m[1], n);
        texts.push({ x, y, text: m[2], color: color(opts.colore ?? opts.color ?? 'testo') });
        continue;
      }
      throw new DrawError(`non capisco "${main}". Righe valide: y = …, f(x) = …, x = …, punto, area, testo, x:, y:, titolo:`, n);
    } catch (e) {
      if (e instanceof DrawError) throw e;
      throw new DrawError((e as Error).message, n);
    }
  }

  // ---- intervallo verticale automatico ----
  const [x0, x1] = xr;
  const SAMPLES = 600;
  if (!yr) {
    const vals: number[] = [];
    for (const fn of fns) {
      for (let i = 0; i <= 200; i++) {
        const x = x0 + ((x1 - x0) * i) / 200;
        const y = fn.f({ x });
        if (Number.isFinite(y)) vals.push(y);
      }
    }
    for (const p of pts) vals.push(p.y);
    vals.sort((a, b) => a - b);
    if (vals.length === 0) yr = [-5, 5];
    else {
      const lo = vals[Math.floor(vals.length * 0.02)];
      const hi = vals[Math.ceil(vals.length * 0.98) - 1];
      let a = Math.min(lo, 0);
      let b = Math.max(hi, 0);
      // includi lo zero solo se è vicino ai dati, così l'asse x resta visibile quando ha senso
      if (lo > 0 && lo > (hi - lo) * 0.6) a = lo;
      if (hi < 0 && -hi > (hi - lo) * 0.6) b = hi;
      if (b - a < 1e-9) {
        a -= 1;
        b += 1;
      }
      const pad = (b - a) * 0.1;
      yr = [a - pad, b + pad];
    }
  }
  let [y0, y1] = yr;

  // ---- geometria ----
  const top = title ? 34 : 14;
  const m = { l: 12, r: 14, t: top, b: 14 };
  let pw = W - m.l - m.r;
  let ph = H - m.t - m.b;
  if (equal) {
    // stessa scala su x e y: allarga l'intervallo che serve
    const sx = pw / (x1 - x0);
    const sy = ph / (y1 - y0);
    if (sx < sy) {
      const c = (y0 + y1) / 2;
      const half = ph / sx / 2;
      [y0, y1] = [c - half, c + half];
    } else {
      const c = (x0 + x1) / 2;
      const half = pw / sy / 2;
      xr = [c - half, c + half];
    }
  }
  const [X0, X1] = xr;
  const sx = (x: number) => m.l + ((x - X0) / (X1 - X0)) * pw;
  const sy = (y: number) => m.t + ((y1 - y) / (y1 - y0)) * ph;
  pw = Math.max(pw, 1);
  ph = Math.max(ph, 1);
  const id = 'c' + Math.random().toString(36).slice(2, 8);
  const out: string[] = [];
  out.push(`<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" class="draw plot" role="img" aria-label="${esc(title || 'Grafico di funzione')}">`);
  out.push(`<defs><clipPath id="${id}"><rect x="${m.l}" y="${m.t}" width="${pw}" height="${ph}"/></clipPath></defs>`);
  if (title) out.push(label(title, W / 2, 16, { anchor: 'middle', size: 15, weight: 600 }));

  const xt = ticks(X0, X1, 10);
  const yt = ticks(y0, y1, 8);
  if (grid) {
    out.push(`<g class="grid" stroke="currentColor" stroke-opacity="0.12" stroke-width="1">`);
    for (const t of xt) out.push(`<line x1="${sx(t)}" y1="${m.t}" x2="${sx(t)}" y2="${m.t + ph}"/>`);
    for (const t of yt) out.push(`<line x1="${m.l}" y1="${sy(t)}" x2="${m.l + pw}" y2="${sy(t)}"/>`);
    out.push(`</g>`);
  }

  // aree
  for (const a of areas) {
    const from = Math.max(a.from ?? X0, X0);
    const to = Math.min(a.to ?? X1, X1);
    const upper: string[] = [];
    const lower: string[] = [];
    for (let i = 0; i <= 300; i++) {
      const x = from + ((to - from) * i) / 300;
      const y = a.f({ x });
      const yb = a.g ? a.g({ x }) : 0;
      if (!Number.isFinite(y) || !Number.isFinite(yb)) continue;
      upper.push(`${sx(x).toFixed(2)},${sy(y).toFixed(2)}`);
      lower.unshift(`${sx(x).toFixed(2)},${sy(yb).toFixed(2)}`);
    }
    if (upper.length) out.push(`<polygon clip-path="url(#${id})" points="${[...upper, ...lower].join(' ')}" fill="${a.color}" fill-opacity="0.22" stroke="none"/>`);
  }

  // assi
  if (axes) {
    const ax = y0 <= 0 && y1 >= 0 ? sy(0) : sy(y0);
    const ay = X0 <= 0 && X1 >= 0 ? sx(0) : sx(X0);
    out.push(`<g class="axes" stroke="currentColor" stroke-opacity="0.75" stroke-width="1.25">`);
    out.push(`<line x1="${m.l}" y1="${ax}" x2="${m.l + pw + 6}" y2="${ax}"/>`);
    out.push(`<line x1="${ay}" y1="${m.t + ph}" x2="${ay}" y2="${m.t - 6}"/>`);
    out.push(`<path d="M${m.l + pw + 8},${ax} l-7,-3.5 v7 z" fill="currentColor" stroke="none"/>`);
    out.push(`<path d="M${ay},${m.t - 8} l-3.5,7 h7 z" fill="currentColor" stroke="none"/>`);
    out.push(`</g>`);
    out.push(`<g class="ticks" fill="currentColor" fill-opacity="0.7" font-size="11">`);
    const below = ax + 13 > m.t + ph ? ax - 10 : ax + 12;
    for (const t of xt) {
      if (Math.abs(t) < 1e-12 || sx(t) > m.l + pw - 8 || sx(t) < m.l + 4) continue;
      out.push(`<line x1="${sx(t)}" y1="${ax - 3}" x2="${sx(t)}" y2="${ax + 3}" stroke="currentColor" stroke-opacity="0.6"/>`);
      out.push(`<text x="${sx(t)}" y="${below}" text-anchor="middle" dominant-baseline="central">${fmt(t)}</text>`);
    }
    const leftSide = ay - 6 < m.l + 18;
    for (const t of yt) {
      if (Math.abs(t) < 1e-12 || sy(t) < m.t + 8 || sy(t) > m.t + ph - 4) continue;
      out.push(`<line x1="${ay - 3}" y1="${sy(t)}" x2="${ay + 3}" y2="${sy(t)}" stroke="currentColor" stroke-opacity="0.6"/>`);
      out.push(`<text x="${leftSide ? ay + 6 : ay - 6}" y="${sy(t)}" text-anchor="${leftSide ? 'start' : 'end'}" dominant-baseline="central">${fmt(t)}</text>`);
    }
    if (X0 < 0 && X1 > 0 && y0 < 0 && y1 > 0) out.push(`<text x="${ay - 6}" y="${ax + 12}" text-anchor="end" dominant-baseline="central">0</text>`);
    out.push(`</g>`);
    out.push(label(axisLabels[0], m.l + pw + 2, ax - 12, { anchor: 'end', size: 13 }));
    out.push(label(axisLabels[1], ay + 10, m.t + 2, { anchor: 'start', size: 13 }));
  }

  // rette verticali
  for (const v of vlines) {
    if (v.x < X0 || v.x > X1) continue;
    out.push(`<line x1="${sx(v.x)}" y1="${m.t}" x2="${sx(v.x)}" y2="${m.t + ph}" stroke="${v.color}" stroke-width="1.5" ${v.dashed ? 'stroke-dasharray="6 5"' : ''}/>`);
    if (v.label) out.push(label(v.label, sx(v.x) + 5, m.t + 10, { color: v.color }));
  }

  // funzioni
  const R = y1 - y0;
  for (const fn of fns) {
    const from = Math.max(fn.domain?.[0] ?? X0, X0);
    const to = Math.min(fn.domain?.[1] ?? X1, X1);
    let d = '';
    let pen = false;
    let prev: number | null = null;
    for (let i = 0; i <= SAMPLES; i++) {
      const x = from + ((to - from) * i) / SAMPLES;
      let y = fn.f({ x });
      if (!Number.isFinite(y)) {
        pen = false;
        prev = null;
        continue;
      }
      y = Math.max(y0 - R, Math.min(y1 + R, y));
      if (prev !== null && Math.abs(y - prev) > R * 1.5) pen = false; // asintoto verticale
      d += `${pen ? 'L' : 'M'}${sx(x).toFixed(2)},${sy(y).toFixed(2)}`;
      pen = true;
      prev = y;
    }
    out.push(`<path clip-path="url(#${id})" d="${d}" fill="none" stroke="${fn.color}" stroke-width="${fn.width}" stroke-linejoin="round" stroke-linecap="round" ${fn.dashed ? 'stroke-dasharray="7 5"' : ''}/>`);
  }

  // punti
  for (const p of pts) {
    if (p.x < X0 || p.x > X1 || p.y < y0 || p.y > y1) continue;
    out.push(`<circle cx="${sx(p.x)}" cy="${sy(p.y)}" r="4.5" fill="${p.hollow ? 'var(--bg-elev, #fff)' : p.color}" stroke="${p.color}" stroke-width="2"/>`);
    if (p.text) out.push(label(p.text, sx(p.x) + 8, sy(p.y) - 10, { color: p.color, size: 13, weight: 600 }));
  }
  for (const t of texts) out.push(label(t.text, sx(t.x), sy(t.y), { color: t.color, anchor: 'middle' }));

  // legenda
  const showLegend = legend ?? (fns.length > 1 || fns.some((f) => f.label));
  if (showLegend && fns.length) {
    const lx = m.l + 10;
    let ly = m.t + 10;
    const rows = fns.map((f) => f.label ?? f.name);
    const lw = Math.min(220, 40 + Math.max(...rows.map((r) => (r.includes('$') ? 90 : r.length * 6.6))));
    out.push(`<rect x="${lx - 6}" y="${ly - 8}" width="${lw}" height="${rows.length * 20 + 6}" rx="6" fill="var(--bg-elev, #fff)" fill-opacity="0.85" stroke="currentColor" stroke-opacity="0.12"/>`);
    fns.forEach((f, i) => {
      out.push(`<line x1="${lx}" y1="${ly + 3}" x2="${lx + 20}" y2="${ly + 3}" stroke="${f.color}" stroke-width="3" ${f.dashed ? 'stroke-dasharray="5 4"' : ''}/>`);
      out.push(label(rows[i], lx + 28, ly + 3, { size: 12 }));
      ly += 20;
    });
  }

  out.push(`</svg>`);
  return out.join('');
}

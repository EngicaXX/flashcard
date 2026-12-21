/**
 * Blocco ```geo: figure geometriche con punti con nome.
 *
 *   A = (0, 0)
 *   B = (4, 0)
 *   C = (1, 3)
 *   poligono A B C | riempi=blu
 *   segmento A C | colore=rosso | etichetta=$b$
 *   cerchio A 2
 *   vettore B C
 *   angolo B A C | etichetta=$\alpha$
 *   angolo retto A B C
 *
 * Scala uguale su x e y; la finestra si adatta da sola (o con "finestra: xmin, ymin, xmax, ymax").
 */
import { color, DrawError, esc, fmt, label, lines, no, parseNum, splitOptions, ticks, yes } from './svgUtil';

type P = [number, number];

interface Shape {
  kind: 'segment' | 'line' | 'ray' | 'vector' | 'polygon' | 'circle' | 'angle' | 'right' | 'text' | 'polyline';
  pts: P[];
  r?: number;
  color: string;
  fill?: string;
  dashed: boolean;
  label?: string;
  width: number;
}

const W = 480;

export function renderGeo(src: string): string {
  const points = new Map<string, { p: P; hidden: boolean; color: string; label?: string; pos?: string }>();
  const shapes: Shape[] = [];
  let win: [number, number, number, number] | null = null;
  let grid = false;
  let axes = false;
  let H = 340;
  let title = '';

  const coord = (tok: string, n: number): P => {
    const t = tok.trim();
    if (points.has(t)) return points.get(t)!.p;
    const m = /^\(\s*(.+?)\s*[,;]\s*(.+?)\s*\)$/.exec(t);
    if (m) return [parseNum(m[1]), parseNum(m[2])];
    throw new DrawError(`punto "${t}" non definito (definiscilo prima, es. ${t} = (1, 2))`, n);
  };

  /** Divide "A B (1,2) C" in token, rispettando le parentesi. */
  const tokens = (s: string): string[] => s.match(/\([^)]*\)|[^\s,]+/g) ?? [];

  for (const { text, n } of lines(src)) {
    const { main, opts, flags } = splitOptions(text);
    const col = color(opts.colore ?? opts.color ?? 'testo');
    const dashed = flags.includes('tratteggio') || flags.includes('tratteggiato') || flags.includes('dashed');
    const lab = opts.etichetta ?? opts.label;
    const width = opts.spessore ? parseNum(opts.spessore) : 2;
    try {
      const kv = /^([\p{L}]+)\s*:\s*(.*)$/u.exec(main);
      if (kv) {
        const k = kv[1].toLowerCase();
        const v = kv[2];
        if (k === 'finestra' || k === 'window') {
          const a = v.split(/[;,]\s*/).map(parseNum);
          if (a.length !== 4) throw new DrawError('finestra: servono 4 numeri (xmin, ymin, xmax, ymax)', n);
          win = [a[0], a[1], a[2], a[3]];
        } else if (k === 'griglia' || k === 'grid') grid = yes(v) || !no(v);
        else if (k === 'assi' || k === 'axes') axes = yes(v) || !no(v);
        else if (k === 'altezza' || k === 'height') H = Math.min(900, Math.max(120, parseNum(v)));
        else if (k === 'titolo' || k === 'title') title = v;
        else throw new DrawError(`impostazione sconosciuta "${k}"`, n);
        continue;
      }
      // definizione di punto: A = (1, 2)  |  punto A (1, 2)  |  M = medio A B
      const def = /^(?:punto\s+|point\s+)?([\p{Lu}][\p{L}\d_']*)\s*=?\s*(\(.*\))$/u.exec(main);
      const mid = /^([\p{Lu}][\p{L}\d_']*)\s*=\s*(?:medio|punto medio|midpoint)\s+(.+)$/iu.exec(main);
      if (def || mid) {
        let p: P;
        let name: string;
        if (def) {
          name = def[1];
          p = coord(def[2], n);
        } else {
          name = mid![1];
          const [a, b] = tokens(mid![2]).map((t) => coord(t, n));
          if (!a || !b) throw new DrawError('punto medio: servono due punti', n);
          p = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        }
        points.set(name, {
          p,
          hidden: flags.includes('nascosto') || flags.includes('hidden'),
          color: color(opts.colore ?? opts.color ?? 'testo'),
          label: lab,
          pos: opts.posizione,
        });
        continue;
      }
      const [cmd, ...rest] = main.split(/\s+/);
      const args = tokens(rest.join(' '));
      const c = cmd.toLowerCase();
      if (['segmento', 'segment', 'retta', 'line', 'semiretta', 'ray', 'vettore', 'vector'].includes(c)) {
        if (args.length !== 2) throw new DrawError(`${c}: servono due punti`, n);
        const kind = c.startsWith('seg') ? 'segment' : c === 'retta' || c === 'line' ? 'line' : c.startsWith('semi') || c === 'ray' ? 'ray' : 'vector';
        shapes.push({ kind, pts: args.map((a) => coord(a, n)), color: col, dashed, label: lab, width });
        continue;
      }
      if (['poligono', 'polygon', 'triangolo', 'triangle', 'quadrilatero', 'spezzata', 'polyline'].includes(c)) {
        if (args.length < 2) throw new DrawError(`${c}: servono almeno due punti`, n);
        const fill = opts.riempi ?? opts.fill;
        shapes.push({
          kind: c === 'spezzata' || c === 'polyline' ? 'polyline' : 'polygon',
          pts: args.map((a) => coord(a, n)),
          color: col,
          fill: fill ? color(fill) : undefined,
          dashed,
          label: lab,
          width,
        });
        continue;
      }
      if (c === 'cerchio' || c === 'circle' || c === 'circonferenza') {
        // cerchio A 2  |  cerchio A B  (centro A, passa per B)
        if (args.length !== 2) throw new DrawError('cerchio: usa "cerchio A 2" (centro e raggio) o "cerchio A B" (centro e un punto)', n);
        const center = coord(args[0], n);
        let r: number;
        if (points.has(args[1]) || args[1].startsWith('(')) {
          const q = coord(args[1], n);
          r = Math.hypot(q[0] - center[0], q[1] - center[1]);
        } else r = parseNum(args[1]);
        const fill = opts.riempi ?? opts.fill;
        shapes.push({ kind: 'circle', pts: [center], r, color: col, fill: fill ? color(fill) : undefined, dashed, label: lab, width });
        continue;
      }
      if (c === 'angolo' || c === 'angle') {
        // angolo B A C  (vertice al centro)   |   angolo retto B A C
        let a = args;
        let right = false;
        if (a[0]?.toLowerCase() === 'retto' || a[0]?.toLowerCase() === 'right') {
          right = true;
          a = a.slice(1);
        }
        if (a.length !== 3) throw new DrawError('angolo: servono tre punti, con il vertice al centro (es. angolo B A C)', n);
        shapes.push({
          kind: right ? 'right' : 'angle',
          pts: a.map((t) => coord(t, n)),
          color: opts.colore || opts.color ? col : color('arancione'),
          dashed,
          label: lab,
          width: 1.5,
          r: opts.raggio ? parseNum(opts.raggio) : undefined,
        });
        continue;
      }
      if (c === 'testo' || c === 'text' || c === 'etichetta') {
        const m = /^\S+\s+(\(.*?\)|[\p{L}][\p{L}\d_']*)\s+"(.*)"$/u.exec(main);
        if (!m) throw new DrawError('testo: usa testo (1, 2) "ciao" oppure testo A "ciao"', n);
        shapes.push({ kind: 'text', pts: [coord(m[1], n)], color: col, dashed: false, label: m[2], width: 1 });
        continue;
      }
      throw new DrawError(`non capisco "${main}"`, n);
    } catch (e) {
      if (e instanceof DrawError) throw e;
      throw new DrawError((e as Error).message, n);
    }
  }

  // ---- finestra automatica ----
  if (!win) {
    const xs: number[] = [];
    const ys: number[] = [];
    for (const { p } of points.values()) {
      xs.push(p[0]);
      ys.push(p[1]);
    }
    for (const s of shapes) {
      for (const p of s.pts) {
        xs.push(p[0]);
        ys.push(p[1]);
      }
      if (s.kind === 'circle' && s.r) {
        const [cx, cy] = s.pts[0];
        xs.push(cx - s.r, cx + s.r);
        ys.push(cy - s.r, cy + s.r);
      }
    }
    if (axes) {
      xs.push(0);
      ys.push(0);
    }
    if (!xs.length) {
      xs.push(-5, 5);
      ys.push(-5, 5);
    }
    let [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const span = Math.max(x1 - x0, y1 - y0, 1);
    const pad = span * 0.14;
    win = [x0 - pad, y0 - pad, x1 + pad, y1 + pad];
  }
  // scala uguale: adatta la finestra alle proporzioni del disegno
  let [x0, y0, x1, y1] = win;
  const top = title ? 30 : 0;
  const ph = H - top;
  const scale = Math.min(W / (x1 - x0), ph / (y1 - y0));
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  x0 = cx - W / scale / 2;
  x1 = cx + W / scale / 2;
  y0 = cy - ph / scale / 2;
  y1 = cy + ph / scale / 2;
  const sx = (x: number) => (x - x0) * scale;
  const sy = (y: number) => top + (y1 - y) * scale;
  const S = (p: P) => `${sx(p[0]).toFixed(2)},${sy(p[1]).toFixed(2)}`;

  const out: string[] = [];
  const id = 'g' + Math.random().toString(36).slice(2, 8);
  out.push(`<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" class="draw geo" role="img" aria-label="${esc(title || 'Figura geometrica')}">`);
  out.push(`<defs><clipPath id="${id}"><rect x="0" y="${top}" width="${W}" height="${ph}"/></clipPath>`);
  out.push(`<marker id="${id}a" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="context-stroke"/></marker></defs>`);
  if (title) out.push(label(title, W / 2, 15, { anchor: 'middle', size: 15, weight: 600 }));

  if (grid || axes) {
    const xt = ticks(x0, x1, 12);
    const yt = ticks(y0, y1, 10);
    if (grid) {
      out.push(`<g stroke="currentColor" stroke-opacity="0.1">`);
      for (const t of xt) out.push(`<line x1="${sx(t)}" y1="${top}" x2="${sx(t)}" y2="${H}"/>`);
      for (const t of yt) out.push(`<line x1="0" y1="${sy(t)}" x2="${W}" y2="${sy(t)}"/>`);
      out.push('</g>');
    }
    if (axes) {
      out.push(`<g stroke="currentColor" stroke-opacity="0.7" stroke-width="1.2"><line x1="0" y1="${sy(0)}" x2="${W}" y2="${sy(0)}"/><line x1="${sx(0)}" y1="${top}" x2="${sx(0)}" y2="${H}"/></g>`);
      out.push(`<g fill="currentColor" fill-opacity="0.65" font-size="10.5">`);
      for (const t of xt) if (Math.abs(t) > 1e-9) out.push(`<text x="${sx(t)}" y="${sy(0) + 12}" text-anchor="middle" dominant-baseline="central">${fmt(t)}</text>`);
      for (const t of yt) if (Math.abs(t) > 1e-9) out.push(`<text x="${sx(0) - 6}" y="${sy(t)}" text-anchor="end" dominant-baseline="central">${fmt(t)}</text>`);
      out.push('</g>');
    }
  }

  const dash = (s: Shape) => (s.dashed ? ' stroke-dasharray="7 5"' : '');
  const far = (x1 - x0 + y1 - y0) * 4;
  out.push(`<g clip-path="url(#${id})" stroke-linecap="round" stroke-linejoin="round">`);
  // prima i riempimenti, poi i contorni
  for (const s of shapes) {
    if (s.kind === 'polygon' && s.fill) out.push(`<polygon points="${s.pts.map(S).join(' ')}" fill="${s.fill}" fill-opacity="0.2" stroke="none"/>`);
    if (s.kind === 'circle' && s.fill) out.push(`<circle cx="${sx(s.pts[0][0])}" cy="${sy(s.pts[0][1])}" r="${s.r! * scale}" fill="${s.fill}" fill-opacity="0.18" stroke="none"/>`);
  }
  for (const s of shapes) {
    const [a, b, c] = s.pts;
    const stroke = `stroke="${s.color}" stroke-width="${s.width}"${dash(s)}`;
    switch (s.kind) {
      case 'segment':
        out.push(`<line x1="${sx(a[0])}" y1="${sy(a[1])}" x2="${sx(b[0])}" y2="${sy(b[1])}" ${stroke}/>`);
        if (s.label) out.push(edgeLabel(s.label, a, b, sx, sy, s.color));
        break;
      case 'vector':
        out.push(`<line x1="${sx(a[0])}" y1="${sy(a[1])}" x2="${sx(b[0])}" y2="${sy(b[1])}" ${stroke} marker-end="url(#${id}a)"/>`);
        if (s.label) out.push(edgeLabel(s.label, a, b, sx, sy, s.color));
        break;
      case 'line':
      case 'ray': {
        const d = [b[0] - a[0], b[1] - a[1]];
        const len = Math.hypot(d[0], d[1]) || 1;
        const u = [d[0] / len, d[1] / len];
        const start: P = s.kind === 'line' ? [a[0] - u[0] * far, a[1] - u[1] * far] : a;
        const end: P = [a[0] + u[0] * far, a[1] + u[1] * far];
        out.push(`<line x1="${sx(start[0])}" y1="${sy(start[1])}" x2="${sx(end[0])}" y2="${sy(end[1])}" ${stroke}/>`);
        if (s.label) out.push(edgeLabel(s.label, a, b, sx, sy, s.color));
        break;
      }
      case 'polygon':
      case 'polyline':
        out.push(`<${s.kind} points="${s.pts.map(S).join(' ')}" fill="none" ${stroke}/>`);
        if (s.label) {
          const g: P = [s.pts.reduce((t, p) => t + p[0], 0) / s.pts.length, s.pts.reduce((t, p) => t + p[1], 0) / s.pts.length];
          out.push(label(s.label, sx(g[0]), sy(g[1]), { anchor: 'middle', color: s.color }));
        }
        break;
      case 'circle':
        out.push(`<circle cx="${sx(a[0])}" cy="${sy(a[1])}" r="${s.r! * scale}" fill="none" ${stroke}/>`);
        if (s.label) out.push(label(s.label, sx(a[0] + s.r! * 0.72), sy(a[1] + s.r! * 0.72) - 8, { color: s.color }));
        break;
      case 'angle':
      case 'right': {
        // a = primo lato, b = vertice, c = secondo lato
        const v = b;
        const ang = (p: P) => Math.atan2(p[1] - v[1], p[0] - v[0]);
        let a1 = ang(a);
        let a2 = ang(c);
        let delta = a2 - a1;
        while (delta <= -Math.PI) delta += 2 * Math.PI;
        while (delta > Math.PI) delta -= 2 * Math.PI;
        const rpx = s.r ? s.r * scale : 22;
        const rr = rpx / scale;
        if (s.kind === 'right') {
          const u1: P = [Math.cos(a1) * rr * 0.75, Math.sin(a1) * rr * 0.75];
          const u2: P = [Math.cos(a2) * rr * 0.75, Math.sin(a2) * rr * 0.75];
          const p1: P = [v[0] + u1[0], v[1] + u1[1]];
          const p2: P = [v[0] + u1[0] + u2[0], v[1] + u1[1] + u2[1]];
          const p3: P = [v[0] + u2[0], v[1] + u2[1]];
          out.push(`<polyline points="${[p1, p2, p3].map(S).join(' ')}" fill="none" stroke="${s.color}" stroke-width="1.5"/>`);
        } else {
          a2 = a1 + delta;
          const p1: P = [v[0] + Math.cos(a1) * rr, v[1] + Math.sin(a1) * rr];
          const p2: P = [v[0] + Math.cos(a2) * rr, v[1] + Math.sin(a2) * rr];
          const sweep = delta > 0 ? 0 : 1; // y dello schermo è invertita
          out.push(`<path d="M${S(v)} L${S(p1)} A${rpx},${rpx} 0 0 ${sweep} ${S(p2)} Z" fill="${s.color}" fill-opacity="0.18" stroke="${s.color}" stroke-width="1.5"/>`);
        }
        if (s.label) {
          const midA = a1 + delta / 2;
          const lr = rr * 1.75;
          out.push(label(s.label, sx(v[0] + Math.cos(midA) * lr), sy(v[1] + Math.sin(midA) * lr), { anchor: 'middle', color: s.color }));
        }
        break;
      }
      case 'text':
        out.push(label(s.label ?? '', sx(a[0]), sy(a[1]), { anchor: 'middle', color: s.color }));
        break;
    }
  }
  out.push('</g>');

  // punti sopra a tutto, con il nome vicino (spostato lontano dal baricentro della figura)
  const all = [...points.values()].map((p) => p.p);
  const gx = all.reduce((t, p) => t + p[0], 0) / (all.length || 1);
  const gy = all.reduce((t, p) => t + p[1], 0) / (all.length || 1);
  for (const [name, pt] of points) {
    if (pt.hidden) continue;
    const [x, y] = pt.p;
    out.push(`<circle cx="${sx(x)}" cy="${sy(y)}" r="3.5" fill="${pt.color}"/>`);
    let dx = x - gx;
    let dy = y - gy;
    const len = Math.hypot(dx, dy);
    if (len < 1e-9) {
      dx = 0.7;
      dy = 0.7;
    } else {
      dx /= len;
      dy /= len;
    }
    const pos = pt.pos?.toLowerCase();
    if (pos) {
      dx = pos.includes('destra') ? 1 : pos.includes('sinistra') ? -1 : 0;
      dy = pos.includes('sopra') ? 1 : pos.includes('sotto') ? -1 : 0;
    }
    out.push(
      label(pt.label ?? name, sx(x) + dx * 14, sy(y) - dy * 14, {
        anchor: dx > 0.3 ? 'start' : dx < -0.3 ? 'end' : 'middle',
        color: pt.color,
        size: 14,
        weight: 600,
      }),
    );
  }
  out.push('</svg>');
  return out.join('');
}

function edgeLabel(text: string, a: P, b: P, sx: (x: number) => number, sy: (y: number) => number, col: string): string {
  const mx = (sx(a[0]) + sx(b[0])) / 2;
  const my = (sy(a[1]) + sy(b[1])) / 2;
  // normale al segmento (in pixel), per spostare l'etichetta di lato
  let nx = -(sy(b[1]) - sy(a[1]));
  let ny = sx(b[0]) - sx(a[0]);
  const l = Math.hypot(nx, ny) || 1;
  nx /= l;
  ny /= l;
  if (ny > 0) {
    nx = -nx;
    ny = -ny;
  }
  return label(text, mx + nx * 14, my + ny * 14, { anchor: 'middle', color: col });
}

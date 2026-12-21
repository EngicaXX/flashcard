/**
 * Blocco ```chart: grafici di dati da una piccola tabella.
 *
 *   tipo: barre            (barre | linee | torta | dispersione)
 *   titolo: Popolazione
 *   | Anno | Italia | Spagna |
 *   |------|--------|--------|
 *   | 2000 | 57     | 40     |
 *   | 2020 | 59     | 47     |
 *
 * La tabella può essere anche in formato CSV (virgole, punti e virgola o tabulazioni).
 * Prima riga = intestazioni; prima colonna = categorie (o x numeriche per linee/dispersione).
 */
import { color, DrawError, esc, fmt, label, lines, ticks } from './svgUtil';

type Kind = 'bar' | 'line' | 'pie' | 'scatter';

const KINDS: Record<string, Kind> = {
  barre: 'bar',
  barra: 'bar',
  istogramma: 'bar',
  bar: 'bar',
  bars: 'bar',
  linee: 'line',
  linea: 'line',
  line: 'line',
  lines: 'line',
  torta: 'pie',
  pie: 'pie',
  dispersione: 'scatter',
  punti: 'scatter',
  scatter: 'scatter',
};

function splitRow(line: string): string[] {
  if (line.startsWith('|')) return line.replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
  if (line.includes('\t')) return line.split('\t').map((c) => c.trim());
  if (line.includes(';')) return line.split(';').map((c) => c.trim());
  return line.split(',').map((c) => c.trim());
}

function num(s: string): number {
  const t = s.replace(/\s/g, '').replace('−', '-');
  // "1.234,5" (italiano) o "1234.5"
  const v = /,\d+$/.test(t) && !/\.\d+$/.test(t) ? Number(t.replace(/\./g, '').replace(',', '.')) : Number(t.replace(/,/g, ''));
  return v;
}

const W = 480;

export function renderChart(src: string): string {
  let kind: Kind = 'bar';
  let title = '';
  let axis: [string, string] = ['', ''];
  let colors: string[] = [];
  let H = 300;
  const rows: string[][] = [];
  for (const { text, n } of lines(src)) {
    const kv = /^([\p{L}]+)\s*:\s*(.*)$/u.exec(text);
    if (kv && !text.startsWith('|')) {
      const k = kv[1].toLowerCase();
      const v = kv[2].trim();
      if (k === 'tipo' || k === 'type') {
        const kk = KINDS[v.toLowerCase()];
        if (!kk) throw new DrawError(`tipo "${v}" sconosciuto: usa barre, linee, torta o dispersione`, n);
        kind = kk;
        continue;
      }
      if (k === 'titolo' || k === 'title') {
        title = v;
        continue;
      }
      if (k === 'assi' || k === 'asse' || k === 'axes') {
        const [a, b] = v.split(',').map((s) => s.trim());
        axis = [a ?? '', b ?? ''];
        continue;
      }
      if (k === 'colori' || k === 'colors') {
        colors = v.split(',').map((s) => s.trim());
        continue;
      }
      if (k === 'altezza' || k === 'height') {
        H = Math.min(800, Math.max(150, Number(v) || 300));
        continue;
      }
    }
    if (/^\|?\s*:?-{2,}/.test(text)) continue; // riga separatrice di tabella Markdown
    rows.push(splitRow(text));
  }
  if (rows.length < 2) throw new DrawError('servono una riga di intestazione e almeno una riga di dati');
  const header = rows[0];
  const data = rows.slice(1);
  const series = header.slice(1);
  if (series.length === 0) throw new DrawError('servono almeno due colonne: categoria e valore');
  const values = data.map((r, i) =>
    series.map((_, j) => {
      const v = num(r[j + 1] ?? '');
      if (!Number.isFinite(v)) throw new DrawError(`valore non numerico "${r[j + 1] ?? ''}" nella riga ${i + 2} della tabella`);
      return v;
    }),
  );
  const cats = data.map((r) => r[0] ?? '');
  const col = (i: number) => color(colors[i], i);

  const out: string[] = [];
  out.push(`<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" class="draw chart" role="img" aria-label="${esc(title || 'Grafico')}">`);
  const top = title ? 36 : 14;
  if (title) out.push(label(title, W / 2, 16, { anchor: 'middle', size: 15, weight: 600 }));

  if (kind === 'pie') {
    const vals = values.map((v) => Math.max(0, v[0]));
    const total = vals.reduce((a, b) => a + b, 0);
    if (total <= 0) throw new DrawError('la somma dei valori della torta deve essere positiva');
    const cy = top + (H - top - 10) / 2;
    const r = Math.min((H - top - 20) / 2, 120);
    const cx = 30 + r;
    let a0 = -Math.PI / 2;
    vals.forEach((v, i) => {
      const a1 = a0 + (v / total) * Math.PI * 2;
      const large = a1 - a0 > Math.PI ? 1 : 0;
      const p = (a: number) => `${(cx + r * Math.cos(a)).toFixed(2)},${(cy + r * Math.sin(a)).toFixed(2)}`;
      const c = color(colors[i], i);
      if (vals.filter((x) => x > 0).length === 1 && v > 0) out.push(`<circle cx="${cx}" cy="${cy}" r="${r}" fill="${c}"/>`);
      else out.push(`<path d="M${cx},${cy} L${p(a0)} A${r},${r} 0 ${large} 1 ${p(a1)} Z" fill="${c}" stroke="var(--bg-elev, #fff)" stroke-width="2"/>`);
      const mid = (a0 + a1) / 2;
      const pct = (v / total) * 100;
      if (pct >= 6) {
        out.push(`<text x="${cx + r * 0.62 * Math.cos(mid)}" y="${cy + r * 0.62 * Math.sin(mid)}" text-anchor="middle" dominant-baseline="central" font-size="12" font-weight="600" fill="#fff">${fmt(Math.round(pct))}%</text>`);
      }
      a0 = a1;
    });
    // legenda a destra
    const lx = cx + r + 30;
    let ly = cy - (cats.length * 22) / 2 + 8;
    cats.forEach((c, i) => {
      out.push(`<rect x="${lx}" y="${ly - 6}" width="12" height="12" rx="3" fill="${color(colors[i], i)}"/>`);
      out.push(label(`${c} (${fmt(vals[i])})`, lx + 20, ly, { size: 13 }));
      ly += 22;
    });
    out.push('</svg>');
    return out.join('');
  }

  // ---- assi cartesiani (barre, linee, dispersione) ----
  const numericX = kind !== 'bar' && cats.every((c) => Number.isFinite(num(c)));
  const xs = numericX ? cats.map(num) : cats.map((_, i) => i);
  const all = values.flat();
  let ymin = Math.min(0, ...all);
  let ymax = Math.max(0, ...all);
  if (kind === 'scatter' || kind === 'line') {
    ymin = Math.min(...all);
    ymax = Math.max(...all);
    const pad = (ymax - ymin || 1) * 0.1;
    ymin = ymin >= 0 && ymin - pad < 0 ? 0 : ymin - pad;
    ymax += pad;
  } else ymax += (ymax - ymin || 1) * 0.08;
  const yt = ticks(ymin, ymax, 6);
  ymin = Math.min(ymin, yt[0]);
  ymax = Math.max(ymax, yt[yt.length - 1]);
  const legendH = series.length > 1 ? 24 : 0;
  const m = { l: 46, r: 14, t: top + legendH, b: axis[0] ? 44 : 30 };
  const pw = W - m.l - m.r;
  const ph = H - m.t - m.b;
  const sy = (y: number) => m.t + ((ymax - y) / (ymax - ymin || 1)) * ph;
  let sx: (i: number) => number;
  let band = 0;
  if (numericX) {
    const xmin = Math.min(...xs);
    const xmax = Math.max(...xs);
    const pad = kind === 'scatter' ? (xmax - xmin || 1) * 0.06 : 0;
    sx = (x) => m.l + 10 + ((x - xmin + pad) / (xmax - xmin + 2 * pad || 1)) * (pw - 20);
  } else {
    band = pw / cats.length;
    sx = (i) => m.l + band * (i + 0.5);
  }

  // griglia e asse y
  out.push(`<g stroke="currentColor" stroke-opacity="0.12">`);
  for (const t of yt) out.push(`<line x1="${m.l}" y1="${sy(t)}" x2="${m.l + pw}" y2="${sy(t)}"/>`);
  out.push(`</g><g fill="currentColor" fill-opacity="0.7" font-size="11">`);
  for (const t of yt) out.push(`<text x="${m.l - 8}" y="${sy(t)}" text-anchor="end" dominant-baseline="central">${fmt(t)}</text>`);
  out.push('</g>');
  out.push(`<line x1="${m.l}" y1="${sy(Math.max(ymin, Math.min(0, ymax)))}" x2="${m.l + pw}" y2="${sy(Math.max(ymin, Math.min(0, ymax)))}" stroke="currentColor" stroke-opacity="0.6"/>`);

  // etichette x
  out.push(`<g fill="currentColor" fill-opacity="0.75" font-size="11">`);
  if (numericX) {
    const xmin = Math.min(...xs);
    const xmax = Math.max(...xs);
    for (const t of ticks(xmin, xmax, 7)) out.push(`<text x="${sx(t)}" y="${m.t + ph + 14}" text-anchor="middle">${fmt(t)}</text>`);
  } else {
    const every = Math.ceil(cats.length / Math.max(1, Math.floor(pw / 46)));
    cats.forEach((c, i) => {
      if (i % every) return;
      const t = c.length > 12 ? c.slice(0, 11) + '…' : c;
      out.push(`<text x="${sx(i)}" y="${m.t + ph + 14}" text-anchor="middle">${esc(t)}</text>`);
    });
  }
  out.push('</g>');
  if (axis[0]) out.push(label(axis[0], m.l + pw / 2, H - 10, { anchor: 'middle', size: 12 }));
  if (axis[1]) out.push(label(axis[1], 4, m.t - 10, { size: 12 }));

  // dati
  const base = sy(Math.max(ymin, Math.min(0, ymax)));
  if (kind === 'bar') {
    const inner = band * 0.72;
    const bw = inner / series.length;
    values.forEach((row, i) => {
      row.forEach((v, j) => {
        const x = sx(i) - inner / 2 + j * bw;
        const y = sy(v);
        const h = Math.abs(base - y);
        out.push(`<rect x="${x + 1}" y="${Math.min(y, base)}" width="${Math.max(1, bw - 2)}" height="${h}" rx="${Math.min(4, bw / 4)}" fill="${col(j)}"/>`);
      });
    });
  } else {
    series.forEach((_, j) => {
      const pts = values.map((row, i) => [sx(xs[i]), sy(row[j])] as const);
      if (kind === 'line') {
        out.push(`<path d="${pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(2)},${p[1].toFixed(2)}`).join('')}" fill="none" stroke="${col(j)}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>`);
      }
      for (const p of pts) out.push(`<circle cx="${p[0]}" cy="${p[1]}" r="${kind === 'line' ? 3.5 : 4.5}" fill="${col(j)}" ${kind === 'line' ? 'stroke="var(--bg-elev, #fff)" stroke-width="1.5"' : 'fill-opacity="0.85"'}/>`);
    });
  }

  // legenda
  if (series.length > 1) {
    let lx = m.l;
    const ly = top + 4;
    series.forEach((s, j) => {
      out.push(`<rect x="${lx}" y="${ly - 5}" width="12" height="12" rx="3" fill="${col(j)}"/>`);
      out.push(label(s, lx + 18, ly + 1, { size: 12 }));
      lx += 36 + Math.min(140, s.length * 7);
    });
  }
  out.push('</svg>');
  return out.join('');
}

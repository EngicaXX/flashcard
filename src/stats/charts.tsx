/**
 * Grafici delle statistiche in SVG, senza librerie esterne.
 * Colori dalla palette validata (stats.css): serie in ordine fisso, calendario con una sola tinta.
 * Ogni grafico ha un suggerimento al passaggio (o al tocco) e una vista tabella.
 */
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Table2 } from 'lucide-react';

/** Larghezza del contenitore, aggiornata quando cambia. */
function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setW(el.clientWidth);
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

/** Valore "comodo" per la scala (1, 2, 5 × 10^n). */
function niceMax(v: number): number {
  if (v <= 0) return 4;
  const p = 10 ** Math.floor(Math.log10(v));
  // multipli pari: la metà della scala resta un numero intero
  for (const m of [1, 2, 4, 6, 8, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}

export interface Series {
  name: string;
  /** variabile CSS del colore, es. "var(--series-1)" */
  color: string;
}

export interface TableData {
  head: string[];
  rows: (string | number)[][];
}

/** Riquadro di un grafico con titolo, legenda e pulsante "Tabella". */
export function ChartCard({
  title,
  subtitle,
  legend,
  table,
  children,
  extra,
}: {
  title: string;
  subtitle?: ReactNode;
  legend?: { name: string; color: string; value?: string }[];
  table?: TableData;
  children: ReactNode;
  extra?: ReactNode;
}) {
  const [showTable, setShowTable] = useState(false);
  return (
    <section className="surface chart-card">
      <div className="chart-head">
        <div>
          <h2>{title}</h2>
          {subtitle && <p className="chart-sub">{subtitle}</p>}
        </div>
        <div className="chart-tools">
          {extra}
          {table && (
            <button className={`icon-btn sm ${showTable ? 'active' : ''}`} onClick={() => setShowTable((v) => !v)} aria-pressed={showTable} aria-label="Mostra come tabella" title="Tabella">
              <Table2 size={16} />
            </button>
          )}
        </div>
      </div>
      {legend && legend.length > 1 && (
        <ul className="chart-legend">
          {legend.map((l) => (
            <li key={l.name}>
              <span className="swatch-dot" style={{ background: l.color }} />
              {l.name}
              {l.value != null && <strong>{l.value}</strong>}
            </li>
          ))}
        </ul>
      )}
      {showTable && table ? <DataTable table={table} /> : children}
    </section>
  );
}

function DataTable({ table }: { table: TableData }) {
  return (
    <div className="chart-table-wrap">
      <table className="chart-table">
        <thead>
          <tr>
            {table.head.map((h) => (
              <th key={h}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {table.rows.map((r, i) => (
            <tr key={i}>
              {r.map((v, j) => (
                <td key={j}>{typeof v === 'number' ? v.toLocaleString('it-IT') : v}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/* ---------------- barre impilate ---------------- */

export interface BarDatum {
  /** etichetta sull'asse (può essere vuota per non affollare) */
  label: string;
  /** titolo del suggerimento */
  title: string;
  values: number[];
}

/**
 * Barre verticali impilate. `series` in ordine fisso, dal basso verso l'alto.
 * Barre sottili con estremità arrotondata, griglia leggera, 2 px di stacco tra i segmenti.
 */
export function StackedBars({
  data,
  series,
  height = 180,
  format = (v: number) => v.toLocaleString('it-IT'),
  highlightLast = false,
}: {
  data: BarDatum[];
  series: Series[];
  height?: number;
  format?: (v: number) => string;
  highlightLast?: boolean;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const padL = 34;
  const padB = 22;
  const padT = 8;
  const padR = 14;
  const plotW = Math.max(0, width - padL - padR);
  const plotH = height - padB - padT;
  const totals = data.map((d) => d.values.reduce((a, b) => a + b, 0));
  const max = niceMax(Math.max(...totals, 0));
  const step = data.length ? plotW / data.length : 0;
  const barW = Math.max(2, Math.min(28, step * 0.62));
  const y = (v: number) => padT + plotH - (v / max) * plotH;
  const ticks = max >= 2 ? [0, max / 2, max] : [0, max];

  return (
    <div className="chart" ref={ref} style={{ height }} onMouseLeave={() => setHover(null)}>
      {width > 0 && (
        <svg width={width} height={height} role="img" aria-label="Grafico a barre">
          {ticks.map((t) => (
            <g key={t}>
              <line x1={padL} x2={width - padR} y1={y(t)} y2={y(t)} className="grid" />
              <text x={padL - 6} y={y(t) + 4} className="axis" textAnchor="end">
                {format(t)}
              </text>
            </g>
          ))}
          {data.map((d, i) => {
            const cx = padL + step * i + step / 2;
            let acc = 0;
            const segs = d.values.map((v, s) => {
              const y0 = y(acc);
              acc += v;
              const y1 = y(acc);
              return { s, v, top: y1, h: Math.max(0, y0 - y1) };
            });
            const visible = segs.filter((g) => g.v > 0);
            const topSeg = visible[visible.length - 1];
            return (
              <g key={i} className={hover === i ? 'bar hovered' : hover != null ? 'bar dim' : 'bar'}>
                {visible.map((g) => {
                  // 2 px di stacco tra segmenti; solo il segmento più alto ha gli angoli arrotondati
                  const gap = g === topSeg ? 0 : 2;
                  const h = Math.max(1, g.h - gap);
                  const r = g === topSeg ? Math.min(4, barW / 2, h) : 0;
                  const x = cx - barW / 2;
                  const yTop = g.top + gap;
                  return r > 0 ? (
                    <path
                      key={g.s}
                      d={`M${x},${yTop + h} V${yTop + r} Q${x},${yTop} ${x + r},${yTop} H${x + barW - r} Q${x + barW},${yTop} ${x + barW},${yTop + r} V${yTop + h} Z`}
                      fill={series[g.s].color}
                    />
                  ) : (
                    <rect key={g.s} x={x} y={yTop} width={barW} height={h} fill={series[g.s].color} />
                  );
                })}
                {highlightLast && i === data.length - 1 && <circle cx={cx} cy={height - padB + 14} r={2.5} className="today-dot" />}
                {d.label && (
                  <text x={cx} y={height - 6} className="axis" textAnchor="middle">
                    {d.label}
                  </text>
                )}
                {/* area sensibile più larga della barra */}
                <rect x={padL + step * i} y={padT} width={step} height={plotH} fill="transparent" onMouseEnter={() => setHover(i)} onClick={() => setHover(i)} />
              </g>
            );
          })}
          <line x1={padL} x2={width - padR} y1={y(0)} y2={y(0)} className="baseline" />
        </svg>
      )}
      {hover != null && data[hover] && (
        <Tooltip x={padL + step * hover + step / 2} width={width}>
          <div className="tt-title">{data[hover].title}</div>
          {series.length > 1 &&
            series.map((s, i) =>
              data[hover].values[i] ? (
                <div key={s.name} className="tt-row">
                  <span className="swatch-dot" style={{ background: s.color }} />
                  {s.name}
                  <strong>{format(data[hover].values[i])}</strong>
                </div>
              ) : null,
            )}
          <div className="tt-row tt-total">
            {series.length > 1 ? 'Totale' : series[0].name}
            <strong>{format(totals[hover])}</strong>
          </div>
        </Tooltip>
      )}
    </div>
  );
}

function Tooltip({ x, width, children }: { x: number; width: number; children: ReactNode }) {
  const left = Math.min(Math.max(8, x - 90), Math.max(8, width - 188));
  return (
    <div className="chart-tooltip" style={{ left }} role="status">
      {children}
    </div>
  );
}

/* ---------------- linea (percentuali) ---------------- */

export function PercentLine({ points, height = 160, name }: { points: { label: string; title: string; value: number | null; n: number }[]; height?: number; name: string }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const padL = 38;
  const padB = 22;
  const padT = 10;
  const plotW = Math.max(0, width - padL - 10);
  const plotH = height - padB - padT;
  const vals = points.map((p) => p.value).filter((v): v is number => v != null);
  // scala che parte da un valore sensato, non da 0, per vedere le variazioni
  const lo = vals.length ? Math.max(0, Math.floor((Math.min(...vals) - 5) / 10) * 10) : 0;
  const hi = 100;
  const step = points.length > 1 ? plotW / (points.length - 1) : 0;
  const x = (i: number) => padL + step * i;
  const y = (v: number) => padT + plotH - ((v - lo) / (hi - lo)) * plotH;
  // segmenti continui (le settimane senza ripassi interrompono la linea)
  const paths: string[] = [];
  let cur = '';
  points.forEach((p, i) => {
    if (p.value == null) {
      if (cur) paths.push(cur);
      cur = '';
      return;
    }
    cur += `${cur ? 'L' : 'M'}${x(i)},${y(p.value)}`;
  });
  if (cur) paths.push(cur);
  const every = Math.max(1, Math.ceil(points.length / Math.max(2, Math.floor(plotW / 70))));
  const ticks = [lo, (lo + hi) / 2, hi];

  return (
    <div className="chart" ref={ref} style={{ height }} onMouseLeave={() => setHover(null)}>
      {width > 0 && (
        <svg width={width} height={height} role="img" aria-label={name}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={padL} x2={width - 10} y1={y(t)} y2={y(t)} className="grid" />
              <text x={padL - 6} y={y(t) + 4} className="axis" textAnchor="end">
                {Math.round(t)}%
              </text>
            </g>
          ))}
          {paths.map((d, i) => (
            <path key={i} d={d} className="line" />
          ))}
          {points.map((p, i) =>
            p.value != null && (hover === i || points.filter((q) => q.value != null).length < 3) ? (
              <circle key={i} cx={x(i)} cy={y(p.value)} r={4.5} className="line-dot" />
            ) : null,
          )}
          {hover != null && <line x1={x(hover)} x2={x(hover)} y1={padT} y2={padT + plotH} className="crosshair" />}
          {points.map((p, i) =>
            p.label && i % every === 0 ? (
              <text key={'l' + i} x={x(i)} y={height - 6} className="axis" textAnchor="middle">
                {p.label}
              </text>
            ) : null,
          )}
          {points.map((_, i) => (
            <rect key={'h' + i} x={x(i) - Math.max(step, 12) / 2} y={padT} width={Math.max(step, 12)} height={plotH} fill="transparent" onMouseEnter={() => setHover(i)} onClick={() => setHover(i)} />
          ))}
        </svg>
      )}
      {hover != null && points[hover] && (
        <Tooltip x={x(hover)} width={width}>
          <div className="tt-title">{points[hover].title}</div>
          <div className="tt-row tt-total">
            {points[hover].value == null ? 'Nessun ripasso' : `${points[hover].value!.toLocaleString('it-IT')}% giuste`}
            {points[hover].n > 0 && <strong>{points[hover].n} ripassi</strong>}
          </div>
        </Tooltip>
      )}
    </div>
  );
}

/* ---------------- calendario annuale ---------------- */

const MONTHS = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'];
const WEEKDAYS = ['L', '', 'M', '', 'V', '', 'D'];

/**
 * Calendario dell'ultimo anno (stile "heatmap"): una colonna per settimana, da lunedì a domenica.
 * Intensità in 4 livelli di una sola tinta, scalati sul massimo dell'anno.
 */
export function Heatmap({ counts, today, toDate }: { counts: Map<number, number>; today: number; toDate: (day: number) => Date }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<{ day: number; x: number } | null>(null);
  const padL = 18;
  const padT = 16;
  const gap = 3;
  // su schermi stretti si mostrano meno settimane (sempre fino a oggi) invece di tagliare le più recenti
  const weeks = width ? Math.max(8, Math.min(53, Math.floor((width - padL + gap) / (7 + gap)))) : 53;
  // lunedì della prima colonna
  const todayDow = (toDate(today).getDay() + 6) % 7;
  const start = today - todayDow - (weeks - 1) * 7;
  const cell = Math.max(7, Math.min(14, Math.floor((width - padL - (weeks - 1) * gap) / weeks)));
  const height = padT + 7 * (cell + gap);
  const vals = [...counts.entries()].filter(([d]) => d >= start && d <= today).map(([, v]) => v);
  const max = Math.max(1, ...vals);
  const level = (v: number) => (v <= 0 ? 0 : Math.min(4, Math.ceil((v / max) * 4)));
  const months: { x: number; label: string }[] = [];
  for (let w = 0; w < weeks; w++) {
    const first = toDate(start + w * 7);
    const prev = toDate(start + (w - 1) * 7);
    if (w === 0 || first.getMonth() !== prev.getMonth()) months.push({ x: padL + w * (cell + gap), label: MONTHS[first.getMonth()] });
  }
  const svgW = padL + weeks * (cell + gap);

  return (
    <div className="chart heatmap" ref={ref} style={{ height }} onMouseLeave={() => setHover(null)}>
      {width > 0 && (
        <svg width={Math.min(width, svgW)} height={height} role="img" aria-label={`Calendario di attività delle ultime ${weeks} settimane`}>
          {months.map((m, i) =>
            i > 0 && m.x - months[i - 1].x < 24 ? null : (
              <text key={i} x={m.x} y={10} className="axis">
                {m.label}
              </text>
            ),
          )}
          {WEEKDAYS.map((d, i) =>
            d ? (
              <text key={i} x={0} y={padT + i * (cell + gap) + cell - 1} className="axis">
                {d}
              </text>
            ) : null,
          )}
          {Array.from({ length: weeks * 7 }, (_, k) => {
            const day = start + k;
            if (day > today) return null;
            const w = Math.floor(k / 7);
            const dow = k % 7;
            const v = counts.get(day) ?? 0;
            const cx = padL + w * (cell + gap);
            return (
              <rect
                key={k}
                x={cx}
                y={padT + dow * (cell + gap)}
                width={cell}
                height={cell}
                rx={2}
                className={`heat l${level(v)} ${hover?.day === day ? 'hovered' : ''} ${day === today ? 'is-today' : ''}`}
                onMouseEnter={() => setHover({ day, x: cx })}
                onClick={() => setHover({ day, x: cx })}
              />
            );
          })}
        </svg>
      )}
      {hover && (
        <Tooltip x={hover.x} width={width}>
          <div className="tt-title">{toDate(hover.day).toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</div>
          <div className="tt-row tt-total">
            {(counts.get(hover.day) ?? 0) === 1 ? '1 risposta' : `${(counts.get(hover.day) ?? 0).toLocaleString('it-IT')} risposte`}
          </div>
        </Tooltip>
      )}
    </div>
  );
}

export function HeatLegend() {
  return (
    <span className="heat-legend" aria-hidden>
      meno
      {[0, 1, 2, 3, 4].map((l) => (
        <svg key={l} width={11} height={11}>
          <rect width={11} height={11} rx={2} className={`heat l${l}`} />
        </svg>
      ))}
      più
    </span>
  );
}

/* ---------------- barra segmentata (distribuzione) ---------------- */

export function SegmentBar({ parts }: { parts: { name: string; value: number; color: string }[] }) {
  const total = parts.reduce((s, p) => s + p.value, 0);
  const [hover, setHover] = useState<number | null>(null);
  if (!total) return <p className="hint">Nessuna carta.</p>;
  return (
    <div className="segbar-wrap">
      <div className="segbar" role="img" aria-label={parts.map((p) => `${p.name}: ${p.value}`).join(', ')} onMouseLeave={() => setHover(null)}>
        {parts.map((p, i) =>
          p.value ? (
            <span
              key={p.name}
              className={`seg ${hover != null && hover !== i ? 'dim' : ''}`}
              style={{ flexGrow: p.value, background: p.color }}
              onMouseEnter={() => setHover(i)}
              title={`${p.name}: ${p.value.toLocaleString('it-IT')} (${Math.round((p.value / total) * 100)}%)`}
            />
          ) : null,
        )}
      </div>
      <ul className="segbar-legend">
        {parts.map((p, i) => (
          <li key={p.name} className={hover === i ? 'active' : ''}>
            <span className="swatch-dot" style={{ background: p.color }} />
            <span className="seg-name">{p.name}</span>
            <strong>{p.value.toLocaleString('it-IT')}</strong>
            <span className="subtle">{Math.round((p.value / total) * 100)}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

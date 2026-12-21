/** Pagina Statistiche: oggi, serie, calendario, previsione, risposte per giorno, % giuste, distribuzione, carte difficili. */
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { BarChart3, Flame, Pencil } from 'lucide-react';
import { db } from '../db/db';
import { PageHeader } from '../ui/layout/AppShell';
import { useNow } from '../ui/hooks';
import { buildTree, deckPaths, descendantIds, flattenTree } from '../lib/deckTree';
import { studyDay } from '../lib/counts';
import { useSettings } from '../lib/settings';
import { homeDeck, noteTitle } from '../browse/search';
import { ChartCard, Heatmap, HeatLegend, PercentLine, SegmentBar, StackedBars } from './charts';
import {
  activityByDay,
  dayDate,
  distribution,
  forecast,
  formatDuration,
  hardestCards,
  retention,
  retentionByWeek,
  reviewsByDay,
  streaks,
  todaySummary,
} from './stats';
import './stats.css';

const PERIODS: [number, string][] = [
  [30, '1 mese'],
  [90, '3 mesi'],
  [365, '1 anno'],
];

const S1 = 'var(--series-1)';
const S2 = 'var(--series-2)';
const S3 = 'var(--series-3)';
const S4 = 'var(--series-4)';

const fmtDay = (d: Date, opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short' }) => d.toLocaleDateString('it-IT', opts);

export function StatsPage() {
  const [deckId, setDeckId] = useState('');
  const [period, setPeriod] = useState(30);
  const [settings] = useSettings();
  const dsh = settings.dayStartHour;
  const now = useNow();

  const raw = useLiveQuery(async () => {
    const [decks, cards, logs, notes] = await Promise.all([db.decks.toArray(), db.cards.toArray(), db.revlog.toArray(), db.notes.toArray()]);
    return { decks, cards, logs, notes };
  }, []);

  const data = useMemo(() => {
    if (!raw) return null;
    const liveNotes = new Map(raw.notes.filter((n) => !n.deletedAt).map((n) => [n.id, n]));
    let cards = raw.cards.filter((c) => !c.deletedAt && liveNotes.has(c.noteId));
    let logs = raw.logs.filter((l) => !l.deletedAt);
    if (deckId) {
      const ids = new Set(descendantIds(raw.decks, deckId));
      const cardDeck = new Map(raw.cards.map((c) => [c.id, homeDeck(c)]));
      cards = cards.filter((c) => ids.has(homeDeck(c)));
      logs = logs.filter((l) => ids.has(l.deckId ?? cardDeck.get(l.cardId) ?? ''));
    }
    return { cards, logs, notes: liveNotes };
  }, [raw, deckId]);

  const deckOptions = useMemo(() => (raw ? flattenTree(buildTree(raw.decks)).filter((n) => !n.deck.filter) : []), [raw]);
  const paths = useMemo(() => (raw ? deckPaths(raw.decks) : new Map<string, string>()), [raw]);

  if (!data) return null;
  const input = { cards: data.cards, logs: data.logs, now, dayStartHour: dsh };
  const today = studyDay(now, dsh);

  return (
    <div className="page stats-page">
      <PageHeader title="Statistiche" />
      <div className="stats-filters">
        <select className="input" value={deckId} onChange={(e) => setDeckId(e.target.value)} aria-label="Mazzo">
          <option value="">Tutti i mazzi</option>
          {deckOptions.map((n) => (
            <option key={n.deck.id} value={n.deck.id}>
              {'\u00a0\u00a0'.repeat(n.depth)}
              {n.deck.name}
            </option>
          ))}
        </select>
      </div>

      {data.cards.length === 0 && data.logs.length === 0 ? (
        <div className="empty surface">
          <div className="empty-icon">
            <BarChart3 size={28} />
          </div>
          <h3>Ancora niente da mostrare</h3>
          <p>Le statistiche si riempiono man mano che aggiungi e studi le carte.</p>
        </div>
      ) : (
        <>
          <Overview input={input} />
          <ChartCard title="Attività" subtitle="Risposte date ogni giorno" extra={<HeatLegend />} table={heatTable(input)}>
            <Heatmap counts={activityByDay(input)} today={today} toDate={dayDate} />
          </ChartCard>
          <div className="stats-grid">
            <ForecastChart input={input} />
            <DistributionCard cards={data.cards} />
          </div>
          <ReviewsChart input={input} period={period} setPeriod={setPeriod} />
          <RetentionChart input={input} />
          <HardestCards input={input} notes={data.notes} paths={paths} />
        </>
      )}
    </div>
  );
}

type Input = Parameters<typeof todaySummary>[0] & { cards: Parameters<typeof forecast>[0]['cards'] };

function Overview({ input }: { input: Input }) {
  const t = todaySummary(input);
  const s = streaks(input);
  const r30 = retention(input, 30);
  return (
    <section className="surface overview">
      <div className="ov-item">
        <span className="ov-label">Oggi</span>
        <span className="ov-value">{t.reviews.toLocaleString('it-IT')}</span>
        <span className="ov-sub">
          {t.reviews === 1 ? 'risposta' : 'risposte'} in {formatDuration(t.timeMs)}
          {t.correct != null && ` · ${t.correct}% giuste`}
        </span>
      </div>
      <div className="ov-item">
        <span className="ov-label">Serie</span>
        <span className="ov-value">
          <Flame size={22} className={s.current ? 'flame on' : 'flame'} aria-hidden /> {s.current} {s.current === 1 ? 'giorno' : 'giorni'}
        </span>
        <span className="ov-sub">
          {s.current && !s.studiedToday ? 'studia oggi per continuarla · ' : ''}record {s.longest} · {s.daysStudied} giorni di studio in tutto
        </span>
      </div>
      <div className="ov-item">
        <span className="ov-label">Ripassi giusti (30 giorni)</span>
        <span className="ov-value">{r30.pct == null ? '—' : `${r30.pct.toLocaleString('it-IT')}%`}</span>
        <span className="ov-sub">{r30.total ? `${r30.correct.toLocaleString('it-IT')} su ${r30.total.toLocaleString('it-IT')} ripassi` : 'nessun ripasso ancora'}</span>
      </div>
    </section>
  );
}

function heatTable(input: Input) {
  const counts = activityByDay(input);
  const today = studyDay(input.now, input.dayStartHour);
  const rows = [...counts.entries()]
    .filter(([d]) => d > today - 366)
    .sort((a, b) => b[0] - a[0])
    .map(([d, n]) => [fmtDay(dayDate(d), { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }), n]);
  return { head: ['Giorno', 'Risposte'], rows };
}

function ForecastChart({ input }: { input: Input }) {
  const [days, setDays] = useState(30);
  const f = forecast(input, days);
  const today = studyDay(input.now, input.dayStartHour);
  const total = f.reduce((s, x) => s + x.young + x.mature, 0);
  const data = f.map((x, i) => {
    const d = dayDate(today + i);
    return {
      label: i === 0 ? 'oggi' : i % (days > 31 ? 14 : 7) === 0 ? fmtDay(d) : '',
      title: i === 0 ? 'Oggi (comprese quelle in ritardo)' : i === 1 ? 'Domani' : fmtDay(d, { weekday: 'long', day: 'numeric', month: 'long' }),
      values: [x.young, x.mature],
    };
  });
  return (
    <ChartCard
      title="Previsione"
      subtitle={`${total.toLocaleString('it-IT')} ripassi nei prossimi ${days} giorni`}
      legend={[
        { name: 'Giovani', color: S1 },
        { name: 'Mature (≥ 21 giorni)', color: S2 },
      ]}
      extra={
        <select className="input mini-select" value={days} onChange={(e) => setDays(Number(e.target.value))} aria-label="Periodo della previsione">
          <option value={7}>7 giorni</option>
          <option value={30}>30 giorni</option>
          <option value={90}>90 giorni</option>
        </select>
      }
      table={{ head: ['Giorno', 'Giovani', 'Mature', 'Totale'], rows: data.map((d, i) => [d.title, f[i].young, f[i].mature, f[i].young + f[i].mature]) }}
    >
      <StackedBars
        data={data}
        series={[
          { name: 'Giovani', color: S1 },
          { name: 'Mature', color: S2 },
        ]}
      />
    </ChartCard>
  );
}

function DistributionCard({ cards }: { cards: Input['cards'] }) {
  const d = distribution(cards);
  const parts = [
    { name: 'Nuove', value: d.new, color: S1 },
    { name: 'In apprendimento', value: d.learning, color: S2 },
    { name: 'Giovani', value: d.young, color: S3 },
    { name: 'Mature', value: d.mature, color: S4 },
    { name: 'Sospese', value: d.suspended, color: 'var(--series-neutral)' },
  ];
  const total = parts.reduce((s, p) => s + p.value, 0);
  return (
    <ChartCard title="Carte" subtitle={`${total.toLocaleString('it-IT')} in tutto · mature = intervallo di almeno 21 giorni`}>
      <SegmentBar parts={parts} />
    </ChartCard>
  );
}

function ReviewsChart({ input, period, setPeriod }: { input: Input; period: number; setPeriod: (n: number) => void }) {
  const [metric, setMetric] = useState<'count' | 'time'>('count');
  const days = reviewsByDay(input, period);
  // con periodi lunghi si raggruppa per settimana
  const group = period > 90 ? 7 : 1;
  const buckets: typeof days = [];
  for (let i = days.length % group; i < days.length; i += group) {
    const slice = days.slice(i, i + group);
    buckets.push(slice.reduce((a, b) => ({ day: a.day, new: a.new + b.new, learn: a.learn + b.learn, review: a.review + b.review, relearn: a.relearn + b.relearn, timeMs: a.timeMs + b.timeMs })));
  }
  const totalCount = days.reduce((s, d) => s + d.new + d.learn + d.review + d.relearn, 0);
  const totalTime = days.reduce((s, d) => s + d.timeMs, 0);
  const active = days.filter((d) => d.new + d.learn + d.review + d.relearn > 0).length;
  const label = (b: (typeof days)[number], i: number) => {
    const d = dayDate(b.day);
    if (group > 1) return d.getDate() <= 7 ? fmtDay(d, { month: 'short' }) : '';
    return i === buckets.length - 1 ? 'oggi' : (buckets.length - 1 - i) % (period > 31 ? 14 : 7) === 0 && i > 2 ? fmtDay(d) : '';
  };
  const title = (b: (typeof days)[number]) =>
    group > 1 ? `Settimana dal ${fmtDay(dayDate(b.day), { day: 'numeric', month: 'long' })}` : fmtDay(dayDate(b.day), { weekday: 'long', day: 'numeric', month: 'long' });
  const series = [
    { name: 'Nuove', color: S1 },
    { name: 'Apprendimento', color: S2 },
    { name: 'Ripasso', color: S3 },
    { name: 'Riapprendimento', color: S4 },
  ];
  return (
    <ChartCard
      title={metric === 'count' ? 'Risposte per giorno' : 'Tempo di studio'}
      subtitle={
        metric === 'count'
          ? `${totalCount.toLocaleString('it-IT')} risposte in ${active} giorni di studio · media ${active ? Math.round(totalCount / active) : 0} al giorno`
          : `${formatDuration(totalTime)} in tutto · media ${formatDuration(active ? totalTime / active : 0)} nei giorni di studio`
      }
      legend={metric === 'count' ? series : undefined}
      extra={
        <>
          <select className="input mini-select" value={metric} onChange={(e) => setMetric(e.target.value as 'count' | 'time')} aria-label="Cosa mostrare">
            <option value="count">Risposte</option>
            <option value="time">Tempo</option>
          </select>
          <select className="input mini-select" value={period} onChange={(e) => setPeriod(Number(e.target.value))} aria-label="Periodo">
            {PERIODS.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </>
      }
      table={{
        head: [group > 1 ? 'Settimana' : 'Giorno', 'Nuove', 'Apprendimento', 'Ripasso', 'Riapprendimento', 'Tempo'],
        rows: [...buckets].reverse().map((b) => [title(b), b.new, b.learn, b.review, b.relearn, formatDuration(b.timeMs)]),
      }}
    >
      {metric === 'count' ? (
        <StackedBars data={buckets.map((b, i) => ({ label: label(b, i), title: title(b), values: [b.new, b.learn, b.review, b.relearn] }))} series={series} />
      ) : (
        <StackedBars
          data={buckets.map((b, i) => ({ label: label(b, i), title: title(b), values: [Math.round(b.timeMs / 60_000)] }))}
          series={[{ name: 'Minuti', color: S1 }]}
          format={(v) => `${Math.round(v)}′`}
        />
      )}
    </ChartCard>
  );
}

function RetentionChart({ input }: { input: Input }) {
  const weeks = retentionByWeek(input, 26);
  const r7 = retention(input, 7);
  const r365 = retention(input, 365);
  const points = weeks.map((w, i) => {
    const d = dayDate(w.startDay);
    return {
      label: i === weeks.length - 1 ? 'questa sett.' : d.getDate() <= 7 ? fmtDay(d, { month: 'short' }) : '',
      title: `Settimana dal ${fmtDay(d, { day: 'numeric', month: 'long' })}`,
      value: w.pct,
      n: w.total,
    };
  });
  return (
    <ChartCard
      title="Ripassi giusti nel tempo"
      subtitle={`Ultima settimana ${r7.pct?.toLocaleString('it-IT') ?? '—'}% · ultimo anno ${r365.pct?.toLocaleString('it-IT') ?? '—'}% · conta le carte già imparate (non le nuove)`}
      table={{ head: ['Settimana', '% giuste', 'Ripassi'], rows: [...points].reverse().map((p) => [p.title, p.value == null ? '—' : `${p.value}%`, p.n]) }}
    >
      {r365.total ? <PercentLine points={points} name="Percentuale di ripassi giusti per settimana" /> : <p className="hint">Ancora nessun ripasso di carte già imparate.</p>}
    </ChartCard>
  );
}

function HardestCards({ input, notes, paths }: { input: Input; notes: Map<string, Parameters<typeof noteTitle>[0]>; paths: Map<string, string> }) {
  const hard = hardestCards(input.cards, input.logs, notes, 10);
  return (
    <ChartCard title="Carte più difficili" subtitle="Quelle sbagliate più volte: modificale, dividile o aggiungi un esempio">
      {hard.length === 0 ? (
        <p className="hint">Nessuna carta sbagliata finora. Ottimo!</p>
      ) : (
        <>
          <ol className="hard-list">
            {hard.map((h) => (
              <li key={h.card.id}>
                <Link to={`/carta/${h.note.id}`} className="hard-item">
                  <span className="hard-main">
                    <span className="hard-title">{noteTitle(h.note)}</span>
                    <span className="hard-meta">
                      {paths.get(homeDeck(h.card))?.split('::').pop()}
                      {h.note.type === 'basic-reverse' ? (h.card.ord === 1 ? ' · B→A' : ' · A→B') : h.note.type === 'cloze' ? ` · c${h.card.ord}` : ''} · {h.again} {h.again === 1 ? 'errore' : 'errori'} su {h.answers} risposte
                      {h.card.leech ? ' · sanguisuga' : ''}
                    </span>
                  </span>
                  <span className="hard-pct" aria-label={`${h.againPct}% sbagliate`}>
                    {h.againPct}%
                  </span>
                  <Pencil size={15} className="subtle" aria-hidden />
                </Link>
              </li>
            ))}
          </ol>
          <Link className="btn btn-sm btn-ghost" to="/cerca?q=errori%3A%3E0">
            Vedi tutte le carte con errori
          </Link>
        </>
      )}
    </ChartCard>
  );
}

/** Schermata principale: riepilogo del giorno, grande pulsante "Studia", elenco dei mazzi. */
import { BellRing, FileUp, FolderPlus, Layers, Play, Plus, Sparkles } from 'lucide-react';
import { useEffect } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../db/db';
import { shouldShowInAppReminder, syncReminderConfig } from '../../lib/reminder';
import '../../study/study.css';
import { PageHeader } from '../layout/AppShell';
import { DeckTree } from '../DeckTree';
import { useDeckActions } from '../deckActions';
import { useDeckCounts, useDeckTree } from '../hooks';
import { useNavigate } from 'react-router-dom';
import { ALL_DECKS } from '../../study/queue';
import { endOfStudyDay, studyDay, ZERO } from '../../lib/counts';
import { dayStartHour } from '../../lib/settings';
import { CardState } from '../../db/types';
import './pages.css';

/** Prima carta in ripasso dopo oggi (con l'indice sulla scadenza: legge poche carte anche in collezioni grandi). */
async function nextDueLabel(): Promise<string | null> {
  const now = Date.now();
  const dsh = dayStartHour();
  const dayEnd = endOfStudyDay(now, dsh);
  let first: number | null = null;
  await db.cards
    .where('due')
    .aboveOrEqual(dayEnd)
    .until(() => first !== null)
    .each((c) => {
      if (first === null && !c.deletedAt && !c.suspended && c.state !== CardState.New) first = c.due;
    });
  if (first === null) return null;
  const days = studyDay(first, dsh) - studyDay(now, dsh);
  if (days <= 1) return 'domani';
  if (days < 7) return `tra ${days} giorni`;
  return `il ${new Date(first).toLocaleDateString('it-IT', { day: 'numeric', month: 'long' })}`;
}

function greeting(): string {
  const h = new Date().getHours();
  if (h < 5) return 'Buonanotte';
  if (h < 13) return 'Buongiorno';
  if (h < 18) return 'Buon pomeriggio';
  return 'Buonasera';
}

export function HomePage() {
  const data = useDeckTree();
  const counts = useDeckCounts();
  const actions = useDeckActions();
  const navigate = useNavigate();

  const totals = (data?.tree ?? []).reduce(
    (acc, n) => {
      const c = counts?.get(n.deck.id) ?? ZERO;
      return { new: acc.new + c.new, learn: acc.learn + c.learn, review: acc.review + c.review, total: acc.total + c.total };
    },
    { ...ZERO },
  );
  const due = totals.new + totals.learn + totals.review;
  const nextDue = useLiveQuery(() => (due === 0 ? nextDueLabel() : Promise.resolve(null)), [due]);
  const lastStudy = useLiveQuery(async () => (await db.revlog.orderBy('ts').last())?.ts ?? null, []);
  // il service worker del promemoria conosce le carte di oggi
  useEffect(() => {
    if (counts) void syncReminderConfig({ due });
  }, [counts, due]);

  if (!data) return null;

  return (
    <div className="page">
      <PageHeader
        title={greeting()}
        subtitle={new Date().toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' })}
      />

      {lastStudy !== undefined && shouldShowInAppReminder(due, lastStudy) && (
        <div className="reminder-banner" role="status">
          <BellRing size={18} /> Promemoria: oggi non hai ancora studiato. Ti aspettano {due} carte.
        </div>
      )}
      <section className="today surface">
        <div className="today-stats">
          <Stat label="Nuove" value={totals.new} cls="new" />
          <Stat label="In apprendimento" value={totals.learn} cls="learn" />
          <Stat label="Da ripassare" value={totals.review} cls="review" />
        </div>
        <button
          className="btn btn-primary btn-lg study-btn"
          disabled={due === 0}
          onClick={() => navigate(`/studia/${ALL_DECKS}`)}
        >
          <Play size={20} fill="currentColor" /> Studia
        </button>
        {due === 0 && totals.total > 0 && (
          <p className="today-note">
            <Sparkles size={16} /> Nessuna carta oggi: ottimo lavoro!{nextDue ? ` Prossimo ripasso ${nextDue}.` : ''}
          </p>
        )}
        {counts && totals.total === 0 && (
          <div className="today-empty">
            <p className="today-note">Non hai ancora carte. Scrivine una o importa un file (.md, Anki, CSV).</p>
            <div className="today-empty-actions">
              <button className="btn" onClick={() => navigate('/aggiungi')}>
                <Plus size={16} /> Aggiungi carta
              </button>
              <button className="btn" onClick={() => navigate('/importa')}>
                <FileUp size={16} /> Importa
              </button>
            </div>
          </div>
        )}
      </section>

      <section className="deck-section">
        <div className="section-head">
          <h2>Mazzi</h2>
          <div className="section-legend" aria-hidden>
            <span className="count new">Nuove</span>
            <span className="count learn">Appr.</span>
            <span className="count review">Ripasso</span>
          </div>
          <button className="btn btn-sm" onClick={() => void actions.create(null)}>
            <FolderPlus size={16} /> Nuovo mazzo
          </button>
        </div>
        {data.tree.length === 0 ? (
          <div className="empty surface">
            <div className="empty-icon">
              <Layers size={30} />
            </div>
            <h3>Crea il tuo primo mazzo</h3>
            <p>I mazzi possono contenere sottomazzi senza limiti, come Medicina::Anatomia::Cuore.</p>
            <button className="btn btn-primary" style={{ marginTop: 8 }} onClick={() => void actions.create(null)}>
              <FolderPlus size={18} /> Nuovo mazzo
            </button>
          </div>
        ) : (
          <div className="surface deck-list">
            <DeckTree tree={data.tree} decks={data.decks} counts={counts} variant="main" />
          </div>
        )}
      </section>
    </div>
  );
}

export function Stat({ label, value, cls }: { label: string; value: number; cls: string }) {
  return (
    <div className="stat">
      <span className={`stat-value count ${cls} ${value ? '' : 'zero'}`}>{value}</span>
      <span className="stat-label">{label}</span>
    </div>
  );
}

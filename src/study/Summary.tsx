/** Riepilogo di fine sessione (o schermata "niente da studiare oggi") con la prossima scadenza. */
import { useNavigate } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { CheckCircle2, ClipboardCheck, PartyPopper, Undo2, Zap } from 'lucide-react';
import { db } from '../db/db';
import { CardState } from '../db/types';
import { studyDeckIds } from './queue';
import { endOfStudyDay, studyDay } from '../lib/counts';
import { dayStartHour } from '../lib/settings';
import type { SessionStats } from './session';
import { RATING_LABEL } from './CardStage';
import type { Rating } from './scheduler';

export function formatDuration(ms: number): string {
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min ${String(s % 60).padStart(2, '0')} s`;
  return `${Math.floor(m / 60)} h ${m % 60} min`;
}

function whenLabel(due: number, now: number): string {
  const dsh = dayStartHour();
  const days = studyDay(due, dsh) - studyDay(now, dsh);
  if (days <= 0) return 'più tardi oggi';
  if (days === 1) return 'domani';
  if (days < 7) return `tra ${days} giorni`;
  return `il ${new Date(due).toLocaleDateString('it-IT', { day: 'numeric', month: 'long' })}`;
}

/** Prossima scadenza nel mazzo (sottomazzi inclusi): quando e quante carte. */
export function useNextDue(deckId: string) {
  return useLiveQuery(async () => {
    const decks = await db.decks.toArray();
    const ids = studyDeckIds(decks, deckId);
    const cards = (await db.cards.where('deckId').anyOf(ids).toArray()).filter((c) => !c.deletedAt && !c.suspended && c.state !== CardState.New);
    const now = Date.now();
    const dayEnd = endOfStudyDay(now, dayStartHour());
    const future = cards.filter((c) => c.due >= dayEnd).sort((a, b) => a.due - b.due);
    if (!future.length) return null;
    const first = future[0].due;
    const firstDay = studyDay(first, dayStartHour());
    const count = future.filter((c) => studyDay(c.due, dayStartHour()) === firstDay).length;
    return { when: whenLabel(first, now), count };
  }, [deckId]);
}

export function Summary({ deckId, stats, emptyStart, onUndo }: { deckId: string; stats: SessionStats; emptyStart: boolean; onUndo?: () => void }) {
  const navigate = useNavigate();
  const next = useNextDue(deckId);
  const pct = stats.studied ? Math.round((stats.correct / stats.studied) * 100) : 0;
  const nextLine = next ? `Prossimo ripasso ${next.when}: ${next.count} cart${next.count === 1 ? 'a' : 'e'}.` : null;

  const extra = (
    <div className="summary-extra">
      <button className="btn" onClick={() => navigate(`/studia/${deckId}?modo=veloce`, { replace: true })}>
        <Zap size={16} /> Ripasso veloce
      </button>
      <button className="btn" onClick={() => navigate(`/studia/${deckId}?modo=esame`, { replace: true })}>
        <ClipboardCheck size={16} /> Modalità esame
      </button>
    </div>
  );

  if (emptyStart && stats.studied === 0) {
    return (
      <div className="study-empty">
        <PartyPopper size={44} strokeWidth={1.5} className="accent-icon" />
        <h2>Nessuna carta oggi: ottimo lavoro!</h2>
        <p>{nextLine ?? 'Aggiungi nuove carte a questo mazzo per iniziare a studiarle.'}</p>
        <p className="hint">Vuoi ripassare lo stesso? Le modalità qui sotto non cambiano la programmazione.</p>
        {extra}
        <button className="btn btn-primary btn-lg" onClick={() => navigate('/')}>
          Torna ai mazzi
        </button>
      </div>
    );
  }

  const max = Math.max(1, ...stats.byRating);
  return (
    <div className="study-empty summary">
      <CheckCircle2 size={44} strokeWidth={1.5} className="ok-icon" />
      <h2>Sessione completata</h2>
      <div className="summary-stats">
        <div>
          <strong>{stats.studied}</strong>
          <span>carte studiate</span>
        </div>
        <div>
          <strong>{formatDuration(stats.timeMs)}</strong>
          <span>tempo</span>
        </div>
        <div>
          <strong>{pct}%</strong>
          <span>risposte giuste</span>
        </div>
      </div>
      <div className="summary-bars">
        {([1, 2, 3, 4] as Rating[]).map((r) => (
          <div key={r} className="summary-bar">
            <span className="sb-label">{RATING_LABEL[r]}</span>
            <span className="sb-track">
              <span className={`sb-fill r${r}`} style={{ width: `${(stats.byRating[r - 1] / max) * 100}%` }} />
            </span>
            <span className="sb-n">{stats.byRating[r - 1]}</span>
          </div>
        ))}
      </div>
      {nextLine && <p>{nextLine}</p>}
      <div className="summary-actions">
        {onUndo && (
          <button className="btn btn-ghost" onClick={onUndo}>
            <Undo2 size={16} /> Annulla ultima
          </button>
        )}
        <button className="btn btn-primary btn-lg" onClick={() => navigate('/')}>
          Torna ai mazzi
        </button>
      </div>
      {extra}
    </div>
  );
}

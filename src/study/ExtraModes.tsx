/**
 * Modalità che non cambiano la programmazione:
 *  - Ripasso veloce: tutte le carte del mazzo in ordine casuale; "Ancora" la ripropone poco dopo.
 *  - Esame: solo quiz e vero/falso, un tentativo per domanda, punteggio finale.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ClipboardCheck, Trophy, Zap } from 'lucide-react';
import { db } from '../db/db';
import type { Card, Note } from '../db/types';
import { studyDeckIds } from './queue';
import { markdownToText } from '../render/markdown';
import { CardStage } from './CardStage';
import { StudyTop, typingOrDialog } from './StudyChrome';
import { formatDuration } from './Summary';

function shuffle<T>(a: T[]): T[] {
  const b = [...a];
  for (let i = b.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [b[i], b[j]] = [b[j], b[i]];
  }
  return b;
}

/** Carte vive del mazzo (con sottomazzi) insieme alle loro note. */
async function loadDeckCards(deckId: string): Promise<{ card: Card; note: Note }[]> {
  const decks = await db.decks.toArray();
  const ids = studyDeckIds(decks, deckId);
  const cards = (await db.cards.where('deckId').anyOf(ids).toArray()).filter((c) => !c.deletedAt && !c.suspended);
  const notes = new Map((await db.notes.bulkGet([...new Set(cards.map((c) => c.noteId))])).filter((n): n is Note => !!n && !n.deletedAt).map((n) => [n.id, n]));
  return cards.filter((c) => notes.has(c.noteId)).map((c) => ({ card: c, note: notes.get(c.noteId)! }));
}

/* ======================= Ripasso veloce ======================= */

export function CramStudy({ deckId, title }: { deckId: string; title: string }) {
  const navigate = useNavigate();
  const [queue, setQueue] = useState<{ card: Card; note: Note }[] | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [seed, setSeed] = useState(1);
  const total = useRef(0);
  const again = useRef(new Set<string>());
  const started = useRef(Date.now());

  useEffect(() => {
    void loadDeckCards(deckId).then((l) => {
      total.current = l.length;
      setQueue(shuffle(l));
    });
  }, [deckId]);

  const next = useCallback(
    (ok: boolean) => {
      setQueue((q) => {
        if (!q?.length) return q;
        const [first, ...rest] = q;
        if (!ok) {
          again.current.add(first.card.id);
          rest.splice(Math.min(rest.length, 4), 0, first);
        }
        return rest;
      });
      setRevealed(false);
      setSeed(Math.floor(Math.random() * 1e9));
    },
    [],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (typingOrDialog(e)) return;
      if (e.key === 'Escape') return navigate(-1);
      if (!queue?.length) return;
      if (!revealed && (e.key === ' ' || e.key === 'Enter')) return void (e.preventDefault(), setRevealed(true));
      if (revealed && e.key === '1') next(false);
      if (revealed && (e.key === ' ' || e.key === 'Enter' || e.key === '3')) {
        e.preventDefault();
        next(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (!queue) return <div className="study-shell" />;
  const done = total.current - new Set(queue.map((x) => x.card.id)).size;
  const cur = queue[0];

  return (
    <div className="study-shell">
      <StudyTop
        title={title}
        onClose={() => navigate(-1)}
        progress={total.current ? done / total.current : 1}
        subtitle={
          <span className="mode-badge">
            <Zap size={13} /> Ripasso veloce · {done}/{total.current}
          </span>
        }
      />
      {!cur ? (
        <div className="study-empty summary">
          <Zap size={44} strokeWidth={1.5} className="accent-icon" />
          <h2>{total.current ? 'Ripasso veloce completato' : 'Nessuna carta da ripassare'}</h2>
          {total.current > 0 && (
            <div className="summary-stats">
              <div>
                <strong>{total.current}</strong>
                <span>carte</span>
              </div>
              <div>
                <strong>{Math.round(((total.current - again.current.size) / total.current) * 100)}%</strong>
                <span>ricordate al primo colpo</span>
              </div>
              <div>
                <strong>{formatDuration(Date.now() - started.current)}</strong>
                <span>tempo</span>
              </div>
            </div>
          )}
          <p className="hint">La programmazione dei ripassi non è stata modificata.</p>
          <button className="btn btn-primary btn-lg" onClick={() => navigate('/')}>
            Torna ai mazzi
          </button>
        </div>
      ) : (
        <>
          <main className="study-main">
            <CardStage key={cur.card.id + seed} note={cur.note} ord={cur.card.ord} flag={cur.card.flag} revealed={revealed} onReveal={() => setRevealed(true)} seed={seed} />
          </main>
          <footer className="study-bottom">
            {!revealed ? (
              <button className="btn btn-primary btn-lg show-answer" onClick={() => setRevealed(true)}>
                Mostra risposta <kbd>Spazio</kbd>
              </button>
            ) : (
              <div className="rating-row two">
                <button className="rate-btn r1" onClick={() => next(false)}>
                  <span className="rate-label">Ancora</span>
                  <kbd>1</kbd>
                </button>
                <button className="rate-btn r3" onClick={() => next(true)}>
                  <span className="rate-label">Ricordata</span>
                  <kbd>Spazio</kbd>
                </button>
              </div>
            )}
          </footer>
        </>
      )}
    </div>
  );
}

/* ======================= Esame ======================= */

const QUIZ_TYPES = new Set(['quiz-single', 'quiz-multi', 'true-false']);

export function ExamStudy({ deckId, title }: { deckId: string; title: string }) {
  const navigate = useNavigate();
  const [pool, setPool] = useState<{ card: Card; note: Note }[] | null>(null);
  const [items, setItems] = useState<{ card: Card; note: Note }[] | null>(null);
  const [i, setI] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [results, setResults] = useState<boolean[]>([]);
  const answered = useRef(false);
  const started = useRef(Date.now());

  useEffect(() => {
    void loadDeckCards(deckId).then((l) => setPool(l.filter((x) => QUIZ_TYPES.has(x.note.type))));
  }, [deckId]);

  const begin = (n: number) => {
    setItems(shuffle(pool!).slice(0, n));
    started.current = Date.now();
  };
  const record = (ok: boolean) => {
    if (answered.current) return;
    answered.current = true;
    setResults((r) => [...r, ok]);
  };
  const giveUp = () => {
    record(false);
    setRevealed(true);
  };
  const advance = () => {
    answered.current = false;
    setRevealed(false);
    setI((x) => x + 1);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (typingOrDialog(e)) return;
      if (e.key === 'Escape') return navigate(-1);
      if (items && revealed && i < items.length && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault();
        advance();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (!pool) return <div className="study-shell" />;
  const top = (extra?: React.ReactNode, progress?: number) => (
    <StudyTop
      title={title}
      onClose={() => navigate(-1)}
      progress={progress}
      subtitle={
        <span className="mode-badge">
          <ClipboardCheck size={13} /> Esame{extra}
        </span>
      }
    />
  );

  if (!items) {
    const sizes = [10, 20, 50].filter((n) => n < pool.length);
    return (
      <div className="study-shell">
        {top()}
        <div className="study-empty">
          <ClipboardCheck size={44} strokeWidth={1.5} className="accent-icon" />
          <h2>Modalità esame</h2>
          {pool.length === 0 ? (
            <p>In questo mazzo non ci sono quiz o domande vero/falso.</p>
          ) : (
            <>
              <p>
                {pool.length} domand{pool.length === 1 ? 'a' : 'e'} a scelta multipla o vero/falso. Una sola risposta per domanda, punteggio alla fine. La programmazione dei ripassi non
                cambia.
              </p>
              <div className="summary-extra">
                {sizes.map((n) => (
                  <button key={n} className="btn" onClick={() => begin(n)}>
                    {n} domande
                  </button>
                ))}
                <button className="btn btn-primary" onClick={() => begin(pool.length)}>
                  Tutte ({pool.length})
                </button>
              </div>
            </>
          )}
          <button className="btn btn-ghost" onClick={() => navigate(-1)}>
            Indietro
          </button>
        </div>
      </div>
    );
  }

  if (i >= items.length) {
    const ok = results.filter(Boolean).length;
    const pct = Math.round((ok / items.length) * 100);
    const wrong = items.filter((_, k) => !results[k]);
    return (
      <div className="study-shell">
        {top()}
        <div className="study-empty summary">
          <Trophy size={44} strokeWidth={1.5} className={pct >= 60 ? 'ok-icon' : 'accent-icon'} />
          <h2>
            {ok}/{items.length} — {pct}%
          </h2>
          <p>{pct >= 90 ? 'Eccellente!' : pct >= 75 ? 'Molto bene.' : pct >= 60 ? 'Sufficiente: ripassa gli errori.' : 'Da ripassare: guarda le domande sbagliate.'} Tempo: {formatDuration(Date.now() - started.current)}.</p>
          {wrong.length > 0 && (
            <div className="exam-wrong surface">
              <div className="md-label">Risposte sbagliate</div>
              {wrong.map((w) => (
                <Link key={w.card.id} to={`/carta/${w.note.id}`} className="card-row">
                  <span className="card-row-title">{markdownToText(w.note.fields.question ?? w.note.fields.statement ?? '') || '(senza testo)'}</span>
                </Link>
              ))}
            </div>
          )}
          <div className="summary-actions">
            <button
              className="btn"
              onClick={() => {
                setItems(null);
                setI(0);
                setResults([]);
              }}
            >
              Ripeti
            </button>
            <button className="btn btn-primary btn-lg" onClick={() => navigate('/')}>
              Torna ai mazzi
            </button>
          </div>
        </div>
      </div>
    );
  }

  const cur = items[i];
  return (
    <div className="study-shell">
      {top(` · ${i + 1}/${items.length} · ${results.filter(Boolean).length} giuste`, i / items.length)}
      <main className="study-main">
        <CardStage key={cur.card.id} note={cur.note} ord={cur.card.ord} flag={0} revealed={revealed} onReveal={() => setRevealed(true)} onAnswer={record} seed={i + 1} />
      </main>
      <footer className="study-bottom">
        {revealed ? (
          <button className="btn btn-primary btn-lg show-answer" onClick={advance}>
            {i + 1 < items.length ? 'Avanti' : 'Vedi il risultato'} <kbd>Invio</kbd>
          </button>
        ) : (
          <button className="btn btn-ghost" onClick={giveUp}>
            Non lo so
          </button>
        )}
      </footer>
    </div>
  );
}

/**
 * Schermata di studio (#/studia/:id). Tre modalità:
 *  - normale: ripetizione spaziata (FSRS/SM-2) con coda del giorno
 *  - ?modo=veloce: ripasso veloce di tutto il mazzo, senza toccare la programmazione
 *  - ?modo=esame: solo quiz, punteggio finale, senza toccare la programmazione
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { CalendarClock, EyeOff, Flag, MoreHorizontal, Pencil, RotateCcw, Undo2, PauseCircle, Timer } from 'lucide-react';
import { db } from '../db/db';
import type { Card } from '../db/types';
import { fullNameOf } from '../lib/deckTree';
import { useSettings } from '../lib/settings';
import { Dialog, Menu, useDialogs, useToast, type MenuItem } from '../ui/components/overlays';
import { NoteEditor } from '../editor/NoteEditor';
import { StudySession } from './session';
import { ALL_DECKS } from './queue';
import { syncReminderConfig } from '../lib/reminder';
import { FLAGS, buryCards, rescheduleCards, resetCards, restoreCards, setFlag, setSuspended } from './cardActions';
import { formatDelay, type Rating } from './scheduler';
import { CardStage, RATING_LABEL } from './CardStage';
import { CramStudy, ExamStudy } from './ExtraModes';
import { StudyTop, typingOrDialog, useNote } from './StudyChrome';
import { Summary } from './Summary';
import './study.css';

export function StudyPage() {
  const { id = '' } = useParams();
  const [params] = useSearchParams();
  const mode = params.get('modo');
  const all = id === ALL_DECKS;
  const deck = useLiveQuery(async () => (all ? null : ((await db.decks.get(id)) ?? false)), [id]);
  const decks = useLiveQuery(() => db.decks.toArray(), []);
  const title = all ? 'Tutti i mazzi' : deck && decks ? fullNameOf(decks, deck.id) : '';
  if (deck === undefined) return null;
  if (!all && (!deck || deck.deletedAt)) return <StudyMissing />;
  if (mode === 'veloce') return <CramStudy deckId={id} title={title} />;
  if (mode === 'esame') return <ExamStudy deckId={id} title={title} />;
  return <NormalStudy deckId={id} title={title} />;
}

function StudyMissing() {
  const navigate = useNavigate();
  return (
    <div className="study-shell">
      <div className="study-empty">
        <h2>Mazzo non trovato</h2>
        <button className="btn" onClick={() => navigate('/')}>
          Torna ai mazzi
        </button>
      </div>
    </div>
  );
}

function NormalStudy({ deckId, title }: { deckId: string; title: string }) {
  const navigate = useNavigate();
  const toast = useToast();
  const dialogs = useDialogs();
  const [settings] = useSettings();
  const session = useRef<StudySession | null>(null);
  const [card, setCard] = useState<Card | null>(null);
  const [status, setStatus] = useState<'loading' | 'card' | 'wait' | 'done'>('loading');
  const [revealed, setRevealed] = useState(false);
  const [suggested, setSuggested] = useState<Rating | null>(null);
  const [seed, setSeed] = useState(1);
  const [menu, setMenu] = useState<HTMLElement | null>(null);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [, tick] = useState(0);
  const shownAt = useRef(Date.now());
  const [note, reloadNote] = useNote(card?.noteId);
  const startedEmpty = useRef<boolean | null>(null);

  const show = useCallback((c: Card | null) => {
    const s = session.current!;
    setCard(c);
    setRevealed(false);
    setSuggested(null);
    setSeed(Math.floor(Math.random() * 1e9));
    shownAt.current = Date.now();
    if (c) setStatus('card');
    else setStatus(s.isFinished() ? 'done' : 'wait');
  }, []);

  // avvio
  useEffect(() => {
    let ok = true;
    void StudySession.start(deckId).then((s) => {
      if (!ok) return;
      session.current = s;
      const c = s.current();
      startedEmpty.current = !c && s.isFinished();
      show(c);
    });
    return () => {
      ok = false;
    };
  }, [deckId, show]);

  // attesa delle carte in apprendimento: ricontrolla ogni 5 s
  useEffect(() => {
    if (status !== 'wait') return;
    const t = setInterval(() => {
      const s = session.current!;
      const c = s.current();
      if (c) show(c);
      else tick((x) => x + 1);
    }, 5000);
    return () => clearInterval(t);
  }, [status, show]);

  // nota eliminata da un'altra parte: passa oltre
  useEffect(() => {
    if (note === null && card && session.current) void session.current.afterCardChange().then(() => show(session.current!.current()));
  }, [note, card, show]);

  const preview = useMemo(() => (card && session.current ? session.current.preview(card) : null), [card, revealed]); // eslint-disable-line react-hooks/exhaustive-deps

  const rate = useCallback(
    async (r: Rating) => {
      const s = session.current;
      if (!s || !card || busy) return;
      setBusy(true);
      try {
        const res = await s.answer(card, r, Date.now() - shownAt.current);
        if (s.stats.studied === 1) void syncReminderConfig({ studiedNow: true });
        if (res.leech) {
          toast.show(`Carta "sanguisuga": sbagliata ${res.card.lapses} volte. Conviene riscriverla.`, {
            actionLabel: 'Sospendi',
            duration: 8000,
            onAction: () => void setSuspended([res.card.id], true).then(() => s.afterCardChange()),
          });
        }
        show(s.current());
      } finally {
        setBusy(false);
      }
    },
    [card, busy, show, toast],
  );

  const undo = useCallback(async () => {
    const s = session.current;
    if (!s?.canUndo) return;
    const c = await s.undo();
    show(c);
    toast.show('Ultima risposta annullata');
  }, [show, toast]);

  // azioni sulla carta corrente
  const withUndo = async (label: string, fn: () => Promise<Card[]>) => {
    const s = session.current!;
    const before = await fn();
    await s.afterCardChange();
    show(s.current());
    toast.show(label, {
      actionLabel: 'Annulla',
      onAction: () => void restoreCards(before).then(() => s.afterCardChange()).then(() => show(s.current())),
    });
  };
  const suspend = () => card && withUndo('Carta sospesa', () => setSuspended([card.id], true));
  const bury = () => card && withUndo('Carta seppellita fino a domani', () => buryCards([card.id]));
  const flag = async (n: number) => {
    if (!card) return;
    const f = card.flag === n ? 0 : n;
    await setFlag([card.id], f);
    setCard({ ...card, flag: f });
  };
  const reset = async () => {
    if (!card) return;
    if (!(await dialogs.confirm({ title: 'Reimpostare la carta?', message: 'Tornerà tra le carte nuove e perderà i progressi (la cronologia delle risposte resta).', confirmLabel: 'Reimposta' }))) return;
    await withUndo('Carta reimpostata come nuova', () => resetCards([card.id]));
  };
  const reschedule = async () => {
    if (!card) return;
    const v = await dialogs.prompt({ title: 'Riprogramma', label: 'Tra quanti giorni?', initial: '1', hint: '0 = oggi', confirmLabel: 'Riprogramma' });
    const d = v == null ? NaN : Number(v.replace(',', '.'));
    if (!Number.isFinite(d) || d < 0) return;
    await withUndo(d === 0 ? 'Carta riprogrammata per oggi' : `Carta riprogrammata tra ${Math.round(d)} giorni`, () => rescheduleCards([card.id], d));
  };

  const exit = useCallback(() => navigate(-1), [navigate]);

  // scorciatoie da tastiera
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (typingOrDialog(e) || editing) return;
      const k = e.key;
      if (k === 'Escape') return exit();
      if ((k === 'z' || k === 'Z') && !e.altKey) return void (e.preventDefault(), undo());
      if (status !== 'card' || !card) return;
      if ((e.ctrlKey || e.metaKey) && /^[1-7]$/.test(k)) return void (e.preventDefault(), flag(Number(k)));
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      // prima della risposta, nei quiz le lettere scelgono le opzioni (le gestisce la carta)
      const quiz = note && ['quiz-single', 'quiz-multi', 'true-false'].includes(note.type);
      if (quiz && !revealed && (k.length === 1 && /[a-h]/i.test(k) || (note.type === 'quiz-multi' && (k === ' ' || k === 'Enter')))) return;
      if (k === 'e' || k === 'E') return void (e.preventDefault(), setEditing(true));
      if (k === '@' || k === 's' || k === 'S') return void suspend();
      if (k === '-' || k === 'b' || k === 'B') return void bury();
      if (!revealed) {
        if (k === ' ' || k === 'Enter') {
          e.preventDefault();
          setRevealed(true);
        }
        return;
      }
      if (k === ' ' || k === 'Enter') {
        e.preventDefault();
        void rate(suggested ?? 3);
      } else if (/^[1-4]$/.test(k)) void rate(Number(k) as Rating);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const s = session.current;
  const counts = s?.counts();
  const kind = card ? StudySession.kindOf(card) : null;
  const total = s ? s.stats.studied + (counts ? counts.new + counts.learn + counts.review : 0) : 0;

  const menuItems: (MenuItem | 'sep')[] = [
    { label: 'Modifica carta (E)', icon: <Pencil size={16} />, onSelect: () => setEditing(true) },
    { label: 'Annulla ultima risposta (Z)', icon: <Undo2 size={16} />, onSelect: () => void undo(), disabled: !s?.canUndo },
    'sep',
    ...FLAGS.map<MenuItem>((f) => ({
      label: `${card?.flag === f.n ? 'Togli bandierina' : 'Bandierina'} ${f.name.toLowerCase()} (Ctrl+${f.n})`,
      icon: <Flag size={16} color={f.color} fill={card?.flag === f.n ? f.color : 'none'} />,
      onSelect: () => void flag(f.n),
    })),
    'sep',
    { label: 'Seppellisci fino a domani (B)', icon: <EyeOff size={16} />, onSelect: () => void bury() },
    { label: 'Sospendi (S)', icon: <PauseCircle size={16} />, onSelect: () => void suspend() },
    { label: 'Riprogramma…', icon: <CalendarClock size={16} />, onSelect: () => void reschedule() },
    { label: 'Reimposta come nuova…', icon: <RotateCcw size={16} />, danger: true, onSelect: () => void reset() },
  ];

  if (status === 'loading') return <div className="study-shell" />;

  if (status === 'done') {
    return (
      <div className="study-shell">
        <StudyTop title={title} onClose={exit} />
        <Summary deckId={deckId} stats={s!.stats} emptyStart={!!startedEmpty.current} onUndo={s?.canUndo ? () => void undo() : undefined} />
      </div>
    );
  }

  return (
    <div className="study-shell">
      <StudyTop
        title={title}
        onClose={exit}
        progress={total ? s!.stats.studied / total : 0}
        subtitle={
          counts && (
            <span className="study-counts">
              <span className={`c-new ${kind === 'new' ? 'active' : ''}`}>{counts.new}</span>
              <span className={`c-learn ${kind === 'learn' ? 'active' : ''}`}>{counts.learn}</span>
              <span className={`c-review ${kind === 'review' ? 'active' : ''}`}>{counts.review}</span>
            </span>
          )
        }
      >
        <button className="icon-btn" onClick={() => void undo()} disabled={!s?.canUndo} aria-label="Annulla ultima risposta" title="Annulla (Z)">
          <Undo2 size={19} />
        </button>
        <button className="icon-btn" onClick={(e) => setMenu(e.currentTarget)} disabled={status !== 'card'} aria-label="Azioni sulla carta" title="Azioni sulla carta">
          <MoreHorizontal size={20} />
        </button>
      </StudyTop>

      {status === 'wait' && (
        <div className="study-empty">
          <Timer size={40} strokeWidth={1.5} />
          <h2>Pausa breve</h2>
          <p>
            Le carte in apprendimento torneranno tra{' '}
            <strong>{formatDelay({ intervalDays: 0, delayMs: Math.max(0, (s!.nextLearnDue() ?? Date.now()) - Date.now()) })}</strong>. Puoi aspettare qui o tornare più tardi.
          </p>
          <button className="btn" onClick={exit}>
            Termina per ora
          </button>
        </div>
      )}

      {status === 'card' && card && note && (
        <>
          <main className="study-main">
            <CardStage
              key={card.id + ':' + seed}
              note={note}
              ord={card.ord}
              flag={card.flag}
              revealed={revealed}
              onReveal={() => setRevealed(true)}
              onAnswer={(ok) => setSuggested(ok ? 3 : 1)}
              seed={seed}
              swipe={settings.swipe}
              onSwipe={(r) => void rate(r)}
            />
          </main>
          <footer className="study-bottom">
            {!revealed ? (
              <button className="btn btn-primary btn-lg show-answer" onClick={() => setRevealed(true)}>
                Mostra risposta <kbd>Spazio</kbd>
              </button>
            ) : (
              <div className="rating-row" role="group" aria-label="Valutazione">
                {([1, 2, 3, 4] as Rating[]).map((r) => (
                  <button key={r} className={`rate-btn r${r} ${suggested === r ? 'suggested' : ''}`} onClick={() => void rate(r)} disabled={busy}>
                    {settings.showIntervals && preview && <span className="rate-ivl">{formatDelay(preview[r])}</span>}
                    <span className="rate-label">{RATING_LABEL[r]}</span>
                    <kbd>{r}</kbd>
                  </button>
                ))}
              </div>
            )}
            {revealed && suggested && <p className="suggest-note">{suggested === 3 ? 'Risposta giusta: consigliato «Buono»' : 'Risposta sbagliata: consigliato «Di nuovo»'} — puoi scegliere un altro pulsante.</p>}
          </footer>
        </>
      )}

      {menu && <Menu anchor={menu} items={menuItems} onClose={() => setMenu(null)} />}
      {editing && card && (
        <Dialog open onClose={() => setEditing(false)} title="Modifica carta" width={1180}>
          <NoteEditor
            noteId={card.noteId}
            embedded
            onClose={async () => {
              setEditing(false);
              // chiusa senza salvare, o carta eliminata dall'editor
              const fresh = await db.cards.get(card.id);
              if (!fresh || fresh.deletedAt) {
                await session.current!.afterCardChange();
                show(session.current!.current());
              }
            }}
            onSaved={async () => {
              setEditing(false);
              reloadNote();
              const fresh = await db.cards.get(card.id);
              if (!fresh || fresh.deletedAt || fresh.deckId !== card.deckId) {
                await session.current!.afterCardChange();
                show(session.current!.current());
              }
            }}
          />
        </Dialog>
      )}
    </div>
  );
}

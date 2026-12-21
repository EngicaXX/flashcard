/**
 * Una carta come appare in studio, per ogni tipo.
 * Usata dall'anteprima dell'editor e (fase 4) dalla sessione di studio.
 *
 * - `revealed`: retro visibile. Se diventa true dall'esterno (es. tasto spazio) i quiz
 *   mostrano comunque la soluzione.
 * - `onAnswer(correct)`: esito di quiz, vero/falso e risposta scritta (serve a suggerire la valutazione).
 * - `onImageResize`: se presente, le immagini si possono ridimensionare trascinandone l'angolo.
 */
import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Check, X } from 'lucide-react';
import type { NoteType, QuizOption } from '../db/types';
import { RichContent } from '../render/RichContent';
import { renderClozeSide } from './cloze';
import { diffAnswer, isTypedCorrect, plainAnswer } from './diff';
import './cardview.css';

export interface CardContent {
  type: NoteType;
  fields: Record<string, string>;
  options?: QuizOption[];
  lockOrder?: boolean;
  truth?: boolean;
  personal: string;
  source: string;
}

interface Props {
  note: CardContent;
  ord: number;
  revealed: boolean;
  onReveal: () => void;
  onAnswer?: (correct: boolean) => void;
  /** cambia a ogni ripasso: decide l'ordine delle opzioni */
  seed?: number;
  onImageResize?: (field: string, index: number, pct: number) => void;
  /** in studio: rispondi ai quiz con la tastiera */
  keyboard?: boolean;
}

/** Generatore pseudo-casuale con seme (stesso seme = stesso ordine). */
function mulberry32(a: number) {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffledIndexes(n: number, seed: number): number[] {
  const idx = Array.from({ length: n }, (_, i) => i);
  const rnd = mulberry32(seed);
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [idx[i], idx[j]] = [idx[j], idx[i]];
  }
  return idx;
}

const LETTERS = 'ABCDEFGH';

/** Callback di ridimensionamento delle immagini (solo nell'anteprima dell'editor). */
const ResizeCtx = createContext<Props['onImageResize']>(undefined);

/** Contenuto di un campo della carta. */
function Rich({ field, md, className }: { field: string; md: string; className?: string }) {
  const resize = useContext(ResizeCtx);
  const cb = useMemo(() => (resize ? (i: number, pct: number) => resize(field, i, pct) : undefined), [resize, field]);
  return <RichContent markdown={md} className={className} onImageResize={cb} />;
}

export function CardView({ note, ord, revealed, onReveal, onAnswer, seed = 1, onImageResize, keyboard }: Props) {
  const f = (k: string) => note.fields[k] ?? '';

  let body: React.ReactNode;
  switch (note.type) {
    case 'basic':
    case 'basic-reverse': {
      const [qf, af] = ord === 1 ? ['back', 'front'] : ['front', 'back'];
      body = (
        <>
          <Rich field={qf} md={f(qf)} className="cv-q" />
          {revealed && (
            <div className="cv-answer">
              <hr className="cv-divider" />
              <Rich field={af} md={f(af)} />
            </div>
          )}
        </>
      );
      break;
    }
    case 'cloze':
      body = (
        <>
          <Rich field="text" md={renderClozeSide(f('text'), ord, revealed ? 'back' : 'front')} className="cv-q" />
          {revealed && f('extra').trim() && (
            <div className="cv-answer">
              <hr className="cv-divider" />
              <Rich field="extra" md={f('extra')} />
            </div>
          )}
        </>
      );
      break;
    case 'typed':
      body = <TypedCard note={note} revealed={revealed} onReveal={onReveal} onAnswer={onAnswer} />;
      break;
    case 'true-false':
      body = <TrueFalseCard note={note} revealed={revealed} onReveal={onReveal} onAnswer={onAnswer} keyboard={keyboard} />;
      break;
    case 'quiz-single':
    case 'quiz-multi':
      body = <QuizCard note={note} revealed={revealed} onReveal={onReveal} onAnswer={onAnswer} seed={seed} keyboard={keyboard} />;
      break;
  }

  return (
    <ResizeCtx.Provider value={onImageResize}>
    <div className={`cardview type-${note.type}`}>
      {body}
      {revealed && note.personal.trim() && (
        <div className="cv-personal">
          <div className="cv-personal-title">Note personali</div>
          <Rich field="personal" md={note.personal} />
        </div>
      )}
      {revealed && note.source.trim() && (
        <div className="cv-source">
          Fonte: <RichContent markdown={note.source} className="inline" />
        </div>
      )}
    </div>
    </ResizeCtx.Provider>
  );
}

interface SubProps {
  note: CardContent;
  revealed: boolean;
  onReveal: () => void;
  onAnswer?: (correct: boolean) => void;
  keyboard?: boolean;
}

function TypedCard({ note, revealed, onReveal, onAnswer }: SubProps) {
  const [typed, setTyped] = useState('');
  const [submitted, setSubmitted] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const expected = plainAnswer(note.fields.back ?? '');
  useEffect(() => {
    if (!revealed) {
      setSubmitted(null);
      setTyped('');
    }
  }, [revealed, note.fields.front]);

  const submit = () => {
    setSubmitted(typed);
    onAnswer?.(isTypedCorrect(typed, expected));
    onReveal();
  };
  const shown = submitted ?? (revealed ? typed : null);
  const diff = shown !== null ? diffAnswer(shown, expected) : null;
  const correct = shown !== null && isTypedCorrect(shown, expected);

  return (
    <>
      <Rich field="front" md={note.fields.front ?? ''} className="cv-q" />
      {!revealed ? (
        <form
          className="cv-typed-form"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <input
            ref={inputRef}
            className="input cv-typed-input"
            placeholder="Scrivi la risposta…"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            onKeyDown={(e) => e.stopPropagation()}
          />
          <button className="btn btn-primary" type="submit">
            Controlla
          </button>
        </form>
      ) : (
        <div className="cv-answer">
          <hr className="cv-divider" />
          {diff && shown ? (
            <div className={`cv-typed-result ${correct ? 'ok' : 'ko'}`}>
              <div className="cv-typed-row">
                <span className="cv-typed-label">{correct ? <Check size={16} /> : <X size={16} />} La tua risposta</span>
                <span className="cv-diff">
                  {diff.typed.map((p, i) => (
                    <span key={i} className={`d-${p.kind}`}>
                      {p.text}
                    </span>
                  ))}
                </span>
              </div>
              {!correct && (
                <div className="cv-typed-row">
                  <span className="cv-typed-label">Risposta esatta</span>
                  <span className="cv-diff">
                    {diff.expected.map((p, i) => (
                      <span key={i} className={`d-${p.kind}`}>
                        {p.text}
                      </span>
                    ))}
                  </span>
                </div>
              )}
            </div>
          ) : (
            <Rich field="back" md={note.fields.back ?? ''} />
          )}
          {(note.fields.extra ?? '').trim() && <Rich field="extra" md={note.fields.extra} className="cv-explain" />}
        </div>
      )}
    </>
  );
}

/** Tasti per rispondere ai quiz in studio (A, B, C… / V e F / Invio per confermare). */
function useAnswerKeys(enabled: boolean, handler: (key: string) => boolean) {
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      if (document.querySelector('.dialog-overlay, .menu-overlay, .lightbox')) return;
      if (ref.current(e.key)) e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [enabled]);
}

function TrueFalseCard({ note, revealed, onReveal, onAnswer, keyboard }: SubProps) {
  const [chosen, setChosen] = useState<boolean | null>(null);
  useEffect(() => {
    if (!revealed) setChosen(null);
  }, [revealed, note.fields.statement]);
  const choose = (v: boolean) => {
    if (revealed) return;
    setChosen(v);
    onAnswer?.(v === note.truth);
    onReveal();
  };
  useAnswerKeys(!!keyboard && !revealed, (k) => {
    const l = k.toLowerCase();
    if (l === 'v') choose(true);
    else if (l === 'f') choose(false);
    else return false;
    return true;
  });
  const cls = (v: boolean) => {
    if (!revealed) return '';
    if (v === note.truth) return 'correct';
    if (v === chosen) return 'wrong';
    return 'dim';
  };
  return (
    <>
      <Rich field="statement" md={note.fields.statement ?? ''} className="cv-q" />
      <div className="cv-tf">
        <button className={`cv-option tf ${cls(true)}`} onClick={() => choose(true)} disabled={revealed}>
          <Check size={18} /> Vero
        </button>
        <button className={`cv-option tf ${cls(false)}`} onClick={() => choose(false)} disabled={revealed}>
          <X size={18} /> Falso
        </button>
      </div>
      {revealed && (
        <div className="cv-answer">
          <p className={`cv-verdict ${chosen === null ? '' : chosen === note.truth ? 'ok' : 'ko'}`}>
            {chosen === null ? `L'affermazione è ${note.truth ? 'vera' : 'falsa'}.` : chosen === note.truth ? 'Giusto!' : `Sbagliato: è ${note.truth ? 'vera' : 'falsa'}.`}
          </p>
          {(note.fields.explanation ?? '').trim() && <Rich field="explanation" md={note.fields.explanation} className="cv-explain" />}
        </div>
      )}
    </>
  );
}

function QuizCard({ note, revealed, onReveal, onAnswer, seed, keyboard }: SubProps & { seed: number }) {
  const options = useMemo(() => (note.options ?? []).filter((o) => o.text.trim()), [note.options]);
  const order = useMemo(() => (note.lockOrder ? options.map((_, i) => i) : shuffledIndexes(options.length, seed)), [options, note.lockOrder, seed]);
  const multi = note.type === 'quiz-multi';
  const [selected, setSelected] = useState<Set<number>>(new Set());
  useEffect(() => {
    if (!revealed) setSelected(new Set());
  }, [revealed, seed, note.fields.question]);

  const finish = (sel: Set<number>) => {
    const correct = options.every((o, i) => o.correct === sel.has(i));
    onAnswer?.(correct);
    onReveal();
  };
  const click = (i: number) => {
    if (revealed) return;
    if (!multi) {
      const sel = new Set([i]);
      setSelected(sel);
      finish(sel);
      return;
    }
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(i)) n.delete(i);
      else n.add(i);
      return n;
    });
  };
  const state = (i: number) => {
    const o = options[i];
    if (!revealed) return selected.has(i) ? 'selected' : '';
    if (o.correct && selected.has(i)) return 'correct';
    if (o.correct) return selected.size && multi ? 'missed' : 'correct';
    if (selected.has(i)) return 'wrong';
    return 'dim';
  };
  useAnswerKeys(!!keyboard && !revealed, (k) => {
    const pos = LETTERS.indexOf(k.toUpperCase());
    if (k.length === 1 && pos >= 0 && pos < order.length) {
      click(order[pos]);
      return true;
    }
    if (multi && (k === 'Enter' || k === ' ') && selected.size) {
      finish(selected);
      return true;
    }
    return false;
  });
  const allRight = revealed && selected.size > 0 && options.every((o, i) => o.correct === selected.has(i));

  return (
    <>
      <Rich field="question" md={note.fields.question ?? ''} className="cv-q" />
      {multi && !revealed && <p className="cv-hint">Seleziona tutte le risposte corrette, poi conferma.</p>}
      <div className="cv-options" role={multi ? 'group' : 'radiogroup'}>
        {order.map((i, pos) => (
          <button
            key={i}
            className={`cv-option ${state(i)}`}
            onClick={() => click(i)}
            aria-pressed={selected.has(i)}
            disabled={revealed}
          >
            <span className="cv-letter">{LETTERS[pos]}</span>
            <span className="cv-option-text">
              <Rich field={`option:${i}`} md={options[i].text} />
            </span>
            {revealed && (state(i) === 'correct' || state(i) === 'missed') && <Check size={18} className="cv-mark" />}
            {revealed && state(i) === 'wrong' && <X size={18} className="cv-mark" />}
          </button>
        ))}
      </div>
      {multi && !revealed && (
        <button className="btn btn-primary cv-confirm" onClick={() => finish(selected)} disabled={selected.size === 0}>
          Conferma
        </button>
      )}
      {revealed && (
        <div className="cv-answer">
          {selected.size > 0 && <p className={`cv-verdict ${allRight ? 'ok' : 'ko'}`}>{allRight ? 'Giusto!' : multi ? 'Non del tutto: guarda le risposte segnate.' : 'Sbagliato.'}</p>}
          {(note.fields.explanation ?? '').trim() && <Rich field="explanation" md={note.fields.explanation} className="cv-explain" />}
        </div>
      )}
    </>
  );
}

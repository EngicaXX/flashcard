/** Pezzi dell'editor: cronologia annulla/ripristina, scelta mazzo, tipo, tag, opzioni dei quiz. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Check, Lock, Plus, Trash2, X } from 'lucide-react';
import { db } from '../db/db';
import type { NoteType, QuizOption } from '../db/types';
import { TYPES } from '../cards/model';
import { buildTree, flattenTree } from '../lib/deckTree';
import { useDecks } from '../ui/hooks';
import { MarkdownField } from './MarkdownField';

/* ---------------- Cronologia (annulla / ripristina) ---------------- */

/**
 * Stato con cronologia. Le modifiche ravvicinate dello stesso tipo (digitazione) si uniscono
 * in un solo passo, così "Annulla" torna indietro di una parola/frase e non di una lettera.
 */
export function useHistoryState<T>(initial: T | (() => T)) {
  const [state, setStateRaw] = useState(initial);
  const cur = useRef(state);
  const past = useRef<T[]>([]);
  const future = useRef<T[]>([]);
  const last = useRef<{ t: number; key: string }>({ t: 0, key: '' });
  const [, force] = useState(0);

  const set = useCallback((next: T | ((p: T) => T), mergeKey?: string) => {
    const prev = cur.current;
    const n = typeof next === 'function' ? (next as (p: T) => T)(prev) : next;
    if (n === prev) return;
    const now = Date.now();
    const merge = mergeKey && last.current.key === mergeKey && now - last.current.t < 900;
    if (!merge) {
      past.current.push(prev);
      if (past.current.length > 300) past.current.shift();
    }
    last.current = { t: now, key: mergeKey ?? '' };
    future.current = [];
    cur.current = n;
    setStateRaw(n);
  }, []);

  const undo = useCallback(() => {
    const p = past.current.pop();
    if (p === undefined) return;
    future.current.push(cur.current);
    cur.current = p;
    last.current = { t: 0, key: '' };
    setStateRaw(p);
  }, []);
  const redo = useCallback(() => {
    const f = future.current.pop();
    if (f === undefined) return;
    past.current.push(cur.current);
    cur.current = f;
    last.current = { t: 0, key: '' };
    setStateRaw(f);
  }, []);
  /** Sostituisce lo stato e azzera la cronologia (nuova carta, carta caricata). */
  const reset = useCallback((v: T) => {
    past.current = [];
    future.current = [];
    cur.current = v;
    setStateRaw(v);
    force((x) => x + 1);
  }, []);

  return { state, set, undo, redo, reset, canUndo: past.current.length > 0, canRedo: future.current.length > 0 };
}

/* ---------------- Mazzo ---------------- */

export const NEW_DECK = '__new__';

export function DeckSelect({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const decks = useDecks();
  // i mazzi filtrati contengono carte "in prestito": non si scelgono come mazzo
  const flat = useMemo(() => (decks ? flattenTree(buildTree(decks)).filter((n) => !n.deck.filter) : []), [decks]);
  return (
    <select className="input deck-select" value={value} onChange={(e) => onChange(e.target.value)} aria-label="Mazzo">
      {!value && <option value="">Scegli un mazzo…</option>}
      {flat.map((n) => (
        <option key={n.deck.id} value={n.deck.id}>
          {'\u00a0\u00a0\u00a0'.repeat(n.depth)}
          {n.deck.name}
        </option>
      ))}
      <option value={NEW_DECK}>＋ Nuovo mazzo…</option>
    </select>
  );
}

/* ---------------- Tipo ---------------- */

export function TypePicker({ value, onChange }: { value: NoteType; onChange: (t: NoteType) => void }) {
  const row = useRef<HTMLDivElement>(null);
  // il tipo scelto resta visibile quando la fila scorre in orizzontale (telefono); niente scorrimento verticale
  useEffect(() => {
    const el = row.current;
    const chip = el?.querySelector<HTMLElement>('.type-chip.active');
    if (!el || !chip) return;
    const l = chip.offsetLeft - el.offsetLeft;
    if (l < el.scrollLeft || l + chip.offsetWidth > el.scrollLeft + el.clientWidth) el.scrollTo({ left: l - 16, behavior: 'smooth' });
  }, [value]);
  return (
    <div className="type-picker" role="radiogroup" aria-label="Tipo di carta" ref={row}>
      {TYPES.map((t) => (
        <button
          key={t.type}
          type="button"
          role="radio"
          aria-checked={value === t.type}
          className={`type-chip ${value === t.type ? 'active' : ''}`}

          title={t.description}
          onClick={() => onChange(t.type)}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

/* ---------------- Tag ---------------- */

export function TagInput({ value, onChange }: { value: string[]; onChange: (t: string[]) => void }) {
  const [text, setText] = useState('');
  const [focus, setFocus] = useState(false);
  const all = useLiveQuery(async () => (await db.notes.orderBy('tags').uniqueKeys()) as string[], []);
  const suggestions = useMemo(() => {
    const q = text.trim().toLowerCase().replace(/^#/, '');
    const have = new Set(value.map((v) => v.toLowerCase()));
    return (all ?? []).filter((t) => !have.has(t.toLowerCase()) && (!q || t.toLowerCase().includes(q))).slice(0, 8);
  }, [all, text, value]);

  /** Aggiunge uno o più tag (separati da spazi o virgole, es. testo incollato). */
  const add = (t: string, rest = '') => {
    const next = [...value];
    for (const part of t.split(/[,\s]+/)) {
      const clean = part.trim().replace(/^#/, '');
      if (clean && !next.some((v) => v.toLowerCase() === clean.toLowerCase())) next.push(clean);
    }
    if (next.length !== value.length) onChange(next);
    setText(rest);
  };
  return (
    <div className="tag-input-wrap">
      <div className={`tag-input input ${focus ? 'focus' : ''}`}>
        {value.map((t) => (
          <span key={t} className="tag-chip">
            {t}
            <button type="button" aria-label={`Togli ${t}`} onClick={() => onChange(value.filter((v) => v !== t))}>
              <X size={12} />
            </button>
          </span>
        ))}
        <input
          value={text}
          placeholder={value.length ? '' : 'Aggiungi tag (es. esame, storia::roma)'}
          onChange={(e) => {
            const v = e.target.value;
            // separatore digitato o incollato: i tag completi diventano etichette, l'ultimo pezzo resta da finire
            const m = /^(.*[,\s])([^,\s]*)$/.exec(v);
            if (m) add(m[1], m[2]);
            else setText(v);
          }}
          onFocus={() => setFocus(true)}
          onBlur={() => {
            setTimeout(() => setFocus(false), 150);
            if (text.trim()) add(text);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              add(text);
            } else if (e.key === 'Backspace' && !text && value.length) onChange(value.slice(0, -1));
          }}
          aria-label="Tag"
        />
      </div>
      {focus && suggestions.length > 0 && (
        <div className="tag-suggest" role="listbox">
          {suggestions.map((s) => (
            <button key={s} type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => add(s)}>
              {s}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/* ---------------- Opzioni dei quiz ---------------- */

const LETTERS = 'ABCDEFGH';

export function QuizOptionsEditor({
  multi,
  options,
  lockOrder,
  onChange,
  onLockChange,
}: {
  multi: boolean;
  options: QuizOption[];
  lockOrder: boolean;
  onChange: (o: QuizOption[], mergeKey?: string) => void;
  onLockChange: (v: boolean) => void;
}) {
  const setCorrect = (i: number) => {
    if (multi) onChange(options.map((o, j) => (j === i ? { ...o, correct: !o.correct } : o)));
    else onChange(options.map((o, j) => ({ ...o, correct: j === i })));
  };
  return (
    <div className="quiz-options">
      <div className="md-label-row">
        <span className="md-label">Opzioni</span>
        <span className="hint">{multi ? 'Segna tutte quelle corrette' : 'Segna quella corretta'}</span>
      </div>
      {options.map((o, i) => (
        <div key={i} className={`quiz-option-row ${o.correct ? 'is-correct' : ''}`}>
          <button
            type="button"
            className={`correct-toggle ${multi ? 'multi' : ''} ${o.correct ? 'on' : ''}`}
            onClick={() => setCorrect(i)}
            aria-pressed={o.correct}
            title={o.correct ? 'Corretta' : 'Segna come corretta'}
          >
            {o.correct ? <Check size={16} strokeWidth={3} /> : LETTERS[i]}
          </button>
          <div className="quiz-option-field">
            <MarkdownField
              id={`opt-${i}`}
              compact
              rows={1}
              value={o.text}
              placeholder={`Opzione ${LETTERS[i]}${o.correct ? ' (corretta)' : ''}`}
              onChange={(v) => onChange(options.map((x, j) => (j === i ? { ...x, text: v } : x)), `opt-${i}`)}
            />
          </div>
          <button
            type="button"
            className="icon-btn sm"
            disabled={options.length <= 2}
            onClick={() => onChange(options.filter((_, j) => j !== i))}
            aria-label={`Elimina opzione ${LETTERS[i]}`}
            title="Elimina opzione"
          >
            <Trash2 size={16} />
          </button>
        </div>
      ))}
      <div className="quiz-options-foot">
        <button type="button" className="btn btn-sm" disabled={options.length >= 8} onClick={() => onChange([...options, { text: '', correct: false }])}>
          <Plus size={16} /> Aggiungi opzione
        </button>
        <label className="check-label" title="Utile per opzioni come «Tutte le precedenti»">
          <input type="checkbox" checked={lockOrder} onChange={(e) => onLockChange(e.target.checked)} />
          <Lock size={14} /> Ordine fisso (non rimescolare)
        </label>
      </div>
    </div>
  );
}

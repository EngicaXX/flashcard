/**
 * Editor di una carta (nuova o esistente).
 *  - campi in Markdown con barra strumenti; anteprima "come in studio" affiancata (computer) o sotto (telefono)
 *  - bozza salvata automaticamente: chiudere l'app non perde nulla
 *  - annulla/ripristina (Ctrl+Z / Ctrl+Y), salva con Ctrl+Invio
 *  - aggiunta rapida: dopo "Aggiungi" l'editor resta aperto sullo stesso mazzo e tipo
 *  - modelli riutilizzabili
 * Usato dalla pagina /aggiungi, dalla pagina /carta/:id e (fase 4) dalla sessione di studio.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Eye, EyeOff, LayoutTemplate, Redo2, Trash2, Undo2 } from 'lucide-react';
import { db } from '../db/db';
import type { Note } from '../db/types';
import {
  TYPE_BY_ID,
  cardOrds,
  convertDraft,
  createNote,
  draftFromNote,
  emptyDraft,
  isQuiz,
  trashNote,
  updateNote,
  validateDraft,
  type NoteDraft,
} from '../cards/model';
import { CardView } from '../cards/CardView';
import { setImageWidth } from '../render/markdown';
import { createDeck, restoreBatch } from '../lib/decks';
import { fullNameOf } from '../lib/deckTree';
import { Menu, useDialogs, useToast, type MenuItem } from '../ui/components/overlays';
import { useDecks } from '../ui/hooks';
import { MarkdownField, type MarkdownFieldHandle } from './MarkdownField';
import { DeckSelect, NEW_DECK, QuizOptionsEditor, TagInput, TypePicker, useHistoryState } from './parts';
import { deleteTemplate, draftFromTemplate, ensureTemplates, saveTemplate } from './templates';
import './editor.css';

interface Props {
  /** carta da modificare; assente = nuova carta */
  noteId?: string;
  initialDeckId?: string | null;
  onSaved?: (note: Note) => void;
  onClose?: () => void;
  /** dentro un dialogo (studio): niente intestazione grande */
  embedded?: boolean;
}

const LAST_DECK = 'fc.lastDeck';
const LAST_TYPE = 'fc.lastType';
const draftKey = (noteId?: string) => (noteId ? `fc.draft.edit.${noteId}` : 'fc.draft.add');

interface StoredDraft {
  draft: NoteDraft;
  deckId: string;
  at: number;
}

function readStored(key: string): StoredDraft | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as StoredDraft) : null;
  } catch {
    return null;
  }
}

function hasContent(d: NoteDraft): boolean {
  return (
    Object.values(d.fields).some((v) => v.trim()) ||
    (d.options ?? []).some((o) => o.text.trim()) ||
    !!d.personal.trim() ||
    !!d.source.trim()
  );
}

/** Bozza vuota per una nuova carta, mantenendo tipo e tag della carta precedente. */
function freshDraft(prev?: NoteDraft): NoteDraft {
  const type = prev?.type ?? ((localStorage.getItem(LAST_TYPE) as NoteDraft['type'] | null) ?? 'basic');
  const d = emptyDraft(TYPE_BY_ID[type] ? type : 'basic');
  return { ...d, tags: prev ? [...prev.tags] : [] };
}

export function NoteEditor({ noteId, initialDeckId, onSaved, onClose, embedded }: Props) {
  const isEdit = !!noteId;
  const toast = useToast();
  const dialogs = useDialogs();
  const decks = useDecks();
  const { state: draft, set, undo, redo, reset, canUndo, canRedo } = useHistoryState<NoteDraft>(() => freshDraft());
  const [deckId, setDeckId] = useState<string>('');
  const [loaded, setLoaded] = useState(false);
  const [original, setOriginal] = useState<Note | null>(null);
  const [missing, setMissing] = useState(false);
  const [restoreOffer, setRestoreOffer] = useState<StoredDraft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [added, setAdded] = useState(0);
  const [previewOrd, setPreviewOrd] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [tplMenu, setTplMenu] = useState<HTMLElement | null>(null);
  const firstField = useRef<MarkdownFieldHandle>(null);
  const templates = useLiveQuery(async () => (await db.templates.toArray()).filter((t) => !t.deletedAt).sort((a, b) => a.createdAt - b.createdAt), []);

  // ---- caricamento iniziale ----
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      await ensureTemplates();
      if (noteId) {
        const note = await db.notes.get(noteId);
        const cards = await db.cards.where('noteId').equals(noteId).toArray();
        if (cancelled) return;
        if (!note || note.deletedAt) {
          setMissing(true);
          setLoaded(true);
          return;
        }
        const live = cards.find((c) => !c.deletedAt) ?? cards[0];
        const d = draftFromNote(note);
        setOriginal(note);
        reset(d);
        setDeckId(live?.originalDeckId ?? live?.deckId ?? '');
        const stored = readStored(draftKey(noteId));
        if (stored && JSON.stringify(stored.draft) !== JSON.stringify(d) && stored.at > note.modifiedAt) setRestoreOffer(stored);
        else localStorage.removeItem(draftKey(noteId));
      } else {
        const stored = readStored(draftKey());
        if (stored && hasContent(stored.draft)) {
          reset(stored.draft);
          setDeckId(initialDeckId ?? stored.deckId);
          toast.show('Bozza ripristinata', {
            actionLabel: 'Scarta',
            onAction: () => {
              localStorage.removeItem(draftKey());
              reset(freshDraft());
            },
          });
        } else {
          setDeckId(initialDeckId ?? localStorage.getItem(LAST_DECK) ?? '');
        }
      }
      setLoaded(true);
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [noteId]);

  // mazzo valido: se quello ricordato non esiste più, usa il primo
  useEffect(() => {
    if (!decks || !loaded) return;
    // un mazzo filtrato non può essere il mazzo di una carta
    const live = decks.filter((d) => !d.deletedAt && !d.filter);
    if (!live.some((d) => d.id === deckId) && live.length) setDeckId(initialDeckId && live.some((d) => d.id === initialDeckId) ? initialDeckId : live[0].id);
  }, [decks, deckId, loaded, initialDeckId]);

  // ---- bozza automatica ----
  useEffect(() => {
    if (!loaded || missing) return;
    const t = setTimeout(() => {
      const key = draftKey(noteId);
      const unchanged = original && JSON.stringify(draftFromNote(original)) === JSON.stringify(draft);
      if ((!isEdit && !hasContent(draft)) || unchanged) localStorage.removeItem(key);
      else localStorage.setItem(key, JSON.stringify({ draft, deckId, at: Date.now() } satisfies StoredDraft));
    }, 400);
    return () => clearTimeout(t);
  }, [draft, deckId, loaded, missing, noteId, isEdit, original]);

  // anteprima: carta valida per il tipo
  const ords = useMemo(() => cardOrds(draft), [draft]);
  const ord = ords.includes(previewOrd) ? previewOrd : (ords[0] ?? 0);
  useEffect(() => setError(null), [draft]);

  // ---- modifiche ----
  const setField = (key: string, v: string) => set((d) => ({ ...d, fields: { ...d.fields, [key]: v } }), `f-${key}`);
  const changeType = (t: NoteDraft['type']) => {
    set((d) => convertDraft(d, t));
    setRevealed(false);
    localStorage.setItem(LAST_TYPE, t);
  };
  const onImageResize = useCallback(
    (field: string, index: number, pct: number) =>
      set((d) => {
        if (field.startsWith('option:')) {
          const i = Number(field.slice(7));
          // nell'anteprima le opzioni vuote non compaiono: l'indice è tra quelle con testo
          const filled = (d.options ?? []).map((o, j) => [o, j] as const).filter(([o]) => o.text.trim());
          const j = filled[i]?.[1];
          if (j === undefined) return d;
          return { ...d, options: d.options!.map((o, k) => (k === j ? { ...o, text: setImageWidth(o.text, index, pct) } : o)) };
        }
        if (field === 'personal') return { ...d, personal: setImageWidth(d.personal, index, pct) };
        return { ...d, fields: { ...d.fields, [field]: setImageWidth(d.fields[field] ?? '', index, pct) } };
      }),
    [set],
  );

  const pickDeck = async (id: string) => {
    if (id !== NEW_DECK) return setDeckId(id);
    const name = await dialogs.prompt({ title: 'Nuovo mazzo', label: 'Nome', placeholder: 'es. Medicina::Anatomia', hint: 'Usa :: per creare sottomazzi.', confirmLabel: 'Crea' });
    if (!name?.trim()) return;
    const deck = await createDeck(name);
    setDeckId(deck.id);
  };

  // ---- salvataggio ----
  const save = async () => {
    const err = validateDraft(draft);
    if (err) {
      setError(err);
      return;
    }
    let target = deckId;
    if (!target || !decks?.some((d) => d.id === target && !d.deletedAt)) {
      // nessun mazzo: ne crea uno predefinito
      target = (await createDeck('Predefinito')).id;
      setDeckId(target);
    }
    try {
      if (isEdit && noteId) {
        const note = await updateNote(noteId, draft, target);
        localStorage.removeItem(draftKey(noteId));
        setOriginal(note);
        toast.show('Modifiche salvate');
        onSaved?.(note);
      } else {
        const note = await createNote(draft, target);
        localStorage.removeItem(draftKey());
        localStorage.setItem(LAST_DECK, target);
        setAdded((n) => n + 1);
        const deckName = decks ? fullNameOf(decks, target) : '';
        toast.show(`Carta aggiunta${deckName ? ` a ${deckName}` : ''}`, {
          actionLabel: 'Annulla',
          onAction: () => void trashNote(note.id).then(() => setAdded((n) => Math.max(0, n - 1))),
        });
        reset(freshDraft(draft));
        setRevealed(false);
        setPreviewOrd(0);
        onSaved?.(note);
        setTimeout(() => firstField.current?.focus(), 30);
      }
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const remove = async () => {
    if (!noteId) return;
    const n = cardOrds(draft).length;
    const ok = await dialogs.confirm({
      title: 'Eliminare la carta?',
      message: n > 1 ? `La nota genera ${n} carte: verranno spostate tutte nel cestino.` : 'Verrà spostata nel cestino; potrai annullare.',
      confirmLabel: 'Elimina',
      danger: true,
    });
    if (!ok) return;
    const batch = await trashNote(noteId);
    localStorage.removeItem(draftKey(noteId));
    toast.show('Carta eliminata', { actionLabel: 'Annulla', onAction: () => void restoreBatch(batch) });
    onClose?.();
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    const mod = e.ctrlKey || e.metaKey;
    if (!mod) return;
    const k = e.key.toLowerCase();
    if (k === 'enter') {
      e.preventDefault();
      void save();
    } else if (k === 'z' && !e.shiftKey) {
      e.preventDefault();
      undo();
    } else if ((k === 'z' && e.shiftKey) || k === 'y') {
      e.preventDefault();
      redo();
    }
  };

  // ---- modelli ----
  const templateItems = (): (MenuItem | 'sep')[] => [
    ...(templates ?? []).map<MenuItem>((t) => ({
      label: t.name,
      icon: <LayoutTemplate size={16} />,
      onSelect: async () => {
        if (hasContent(draft) && !(await dialogs.confirm({ title: `Usare il modello «${t.name}»?`, message: 'Il contenuto attuale della carta verrà sostituito (puoi annullare con Ctrl+Z).', confirmLabel: 'Usa modello' }))) return;
        set(draftFromTemplate(t, draft));
        setRevealed(false);
      },
    })),
    'sep',
    {
      label: 'Salva questa carta come modello…',
      disabled: !hasContent(draft),
      onSelect: async () => {
        const name = await dialogs.prompt({ title: 'Nuovo modello', label: 'Nome del modello', placeholder: 'es. Farmaco', confirmLabel: 'Salva' });
        if (name?.trim()) {
          await saveTemplate(name, draft);
          toast.show(`Modello «${name.trim()}» salvato`);
        }
      },
    },
    ...((templates ?? []).length
      ? [
          {
            label: 'Elimina un modello…',
            danger: true,
            onSelect: () =>
              setTimeout(() => {
                setTplMenu(document.querySelector<HTMLElement>('.tpl-btn'));
                setDeleting(true);
              }, 0),
          } satisfies MenuItem,
        ]
      : []),
  ];
  const [deleting, setDeleting] = useState(false);
  const deleteItems = (): MenuItem[] =>
    (templates ?? []).map((t) => ({
      label: `Elimina «${t.name}»`,
      danger: true,
      icon: <Trash2 size={16} />,
      onSelect: async () => {
        if (await dialogs.confirm({ title: `Eliminare il modello «${t.name}»?`, confirmLabel: 'Elimina', danger: true })) await deleteTemplate(t.id);
      },
    }));

  if (!loaded) return null;
  if (missing)
    return (
      <div className="empty">
        <h3>Carta non trovata</h3>
        <p>Potrebbe essere stata eliminata.</p>
      </div>
    );

  const typeDef = TYPE_BY_ID[draft.type];
  const ordLabel = (o: number) => (draft.type === 'cloze' ? `c${o}` : draft.type === 'basic-reverse' ? (o === 0 ? 'A → B' : 'B → A') : '');

  return (
    <div className={`note-editor ${embedded ? 'embedded' : ''}`} onKeyDown={onKeyDown}>
      {restoreOffer && (
        <div className="restore-banner">
          <span>C'è una bozza non salvata di questa carta.</span>
          <button
            className="btn btn-sm btn-primary"
            onClick={() => {
              set(restoreOffer.draft);
              setRestoreOffer(null);
            }}
          >
            Ripristina
          </button>
          <button
            className="btn btn-sm btn-ghost"
            onClick={() => {
              localStorage.removeItem(draftKey(noteId));
              setRestoreOffer(null);
            }}
          >
            Scarta
          </button>
        </div>
      )}

      <div className="editor-grid">
        <div className="editor-form">
          <div className="editor-row">
            <label className="field-label">
              Mazzo
              <DeckSelect value={deckId} onChange={(id) => void pickDeck(id)} />
            </label>
            <button className="btn tpl-btn" onClick={(e) => setTplMenu(e.currentTarget)} title="Modelli di carta">
              <LayoutTemplate size={16} /> <span className="hide-sm">Modelli</span>
            </button>
          </div>

          <TypePicker value={draft.type} onChange={changeType} />
          <p className="hint type-desc">{typeDef.description}</p>

          {typeDef.fields.map((f, i) => (
            <MarkdownField
              key={`${draft.type}-${f.key}`}
              ref={i === 0 ? firstField : undefined}
              id={`field-${f.key}`}
              label={f.label}
              optional={f.optional}
              value={draft.fields[f.key] ?? ''}
              placeholder={f.placeholder}
              rows={f.rows}
              clozeTools={draft.type === 'cloze' && f.key === 'text'}
              onChange={(v) => setField(f.key, v)}
            />
          ))}

          {isQuiz(draft.type) && (
            <QuizOptionsEditor
              multi={draft.type === 'quiz-multi'}
              options={draft.options ?? []}
              lockOrder={!!draft.lockOrder}
              onChange={(o, k) => set((d) => ({ ...d, options: o }), k)}
              onLockChange={(v) => set((d) => ({ ...d, lockOrder: v }))}
            />
          )}

          {draft.type === 'true-false' && (
            <div className="tf-pick">
              <span className="md-label">L'affermazione è</span>
              <div className="segmented">
                <button type="button" className={draft.truth === true ? 'active' : ''} onClick={() => set((d) => ({ ...d, truth: true }))}>
                  Vera
                </button>
                <button type="button" className={draft.truth === false ? 'active' : ''} onClick={() => set((d) => ({ ...d, truth: false }))}>
                  Falsa
                </button>
              </div>
            </div>
          )}

          <div className="field-label">
            Tag
            <TagInput value={draft.tags} onChange={(t) => set((d) => ({ ...d, tags: t }))} />
          </div>

          <details className="editor-more" open={!!(draft.personal || draft.source) || undefined}>
            <summary>Note personali e fonte</summary>
            <MarkdownField
              id="field-personal"
              label="Note personali"
              optional
              compact
              value={draft.personal}
              placeholder="Visibili solo sul retro, dopo la risposta"
              onChange={(v) => set((d) => ({ ...d, personal: v }), 'personal')}
            />
            <label className="field-label">
              <span>
                Fonte <span className="md-optional">facoltativo</span>
              </span>
              <input
                className="input"
                value={draft.source}
                placeholder="es. Libro di anatomia, cap. 3, p. 45"
                onChange={(e) => set((d) => ({ ...d, source: e.target.value }), 'source')}
              />
            </label>
            {original && (
              <p className="hint dates">
                Creata il {new Date(original.createdAt).toLocaleString('it-IT')} · modificata il {new Date(original.modifiedAt).toLocaleString('it-IT')}
              </p>
            )}
          </details>
        </div>

        <aside className="editor-preview">
          <div className="preview-head">
            <span className="md-label">Anteprima</span>
            {ords.length > 1 && (
              <div className="segmented sm">
                {ords.map((o) => (
                  <button key={o} type="button" className={o === ord ? 'active' : ''} onClick={() => (setPreviewOrd(o), setRevealed(false))}>
                    {ordLabel(o)}
                  </button>
                ))}
              </div>
            )}
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => setRevealed((r) => !r)}>
              {revealed ? <EyeOff size={16} /> : <Eye size={16} />} {revealed ? 'Nascondi risposta' : 'Mostra risposta'}
            </button>
          </div>
          <div className="preview-card surface">
            {hasContent(draft) ? (
              <CardView
                key={`${draft.type}-${ord}`}
                note={draft}
                ord={ord}
                revealed={revealed}
                onReveal={() => setRevealed(true)}
                onImageResize={onImageResize}
              />
            ) : (
              <p className="preview-empty">Scrivi qualcosa: qui vedrai la carta come apparirà durante lo studio.</p>
            )}
          </div>
          {hasContent(draft) && /!\[[^\]]*\]\([^)]+\)/.test(JSON.stringify(draft)) && (
            <p className="hint">Trascina il bordo destro di un'immagine nell'anteprima per ridimensionarla.</p>
          )}
        </aside>
      </div>

      <div className="editor-footer">
        <div className="footer-left">
          <button className="icon-btn" onClick={undo} disabled={!canUndo} title="Annulla (Ctrl+Z)" aria-label="Annulla">
            <Undo2 size={18} />
          </button>
          <button className="icon-btn" onClick={redo} disabled={!canRedo} title="Ripristina (Ctrl+Y)" aria-label="Ripristina">
            <Redo2 size={18} />
          </button>
          {isEdit && (
            <button className="icon-btn danger" onClick={() => void remove()} title="Elimina carta" aria-label="Elimina carta">
              <Trash2 size={18} />
            </button>
          )}
          {!isEdit && added > 0 && <span className="added-count">{added === 1 ? '1 carta aggiunta' : `${added} carte aggiunte`}</span>}
        </div>
        {error && (
          <span className="editor-error" role="alert">
            {error}
          </span>
        )}
        <div className="footer-right">
          {onClose && (
            <button className="btn btn-ghost" onClick={onClose}>
              {isEdit ? 'Chiudi' : 'Fine'}
            </button>
          )}
          <button className="btn btn-primary" onClick={() => void save()} title="Ctrl+Invio">
            {isEdit ? 'Salva' : 'Aggiungi'}
          </button>
        </div>
      </div>

      {tplMenu && !deleting && <Menu anchor={tplMenu} items={templateItems()} onClose={() => setTplMenu(null)} />}
      {tplMenu && deleting && (
        <Menu
          anchor={tplMenu}
          items={deleteItems()}
          onClose={() => {
            setTplMenu(null);
            setDeleting(false);
          }}
        />
      )}
    </div>
  );
}

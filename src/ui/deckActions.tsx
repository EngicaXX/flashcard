/**
 * Azioni sui mazzi condivise da barra laterale, schermata principale e pagina del mazzo:
 * nuovo, nuovo sottomazzo, rinomina, modifica aspetto, sposta, duplica, elimina (con annulla).
 */
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { DeckOptionsDialog } from '../study/DeckOptions';
import { FilteredDeckDialog } from '../browse/FilteredDialog';
import { emptyFiltered, rebuildFiltered } from '../browse/filtered';
import { Check, CornerDownRight, Home } from 'lucide-react';
import { db } from '../db/db';
import type { Deck } from '../db/types';
import {
  createDeck,
  duplicateDeck,
  moveDeck,
  renameDeck,
  restoreBatch,
  trashDeck,
  updateDeck,
} from '../lib/decks';
import { buildTree, canMove, descendantIds, flattenTree, fullNameOf } from '../lib/deckTree';
import { DECK_COLORS, DECK_ICONS, DeckIcon } from '../lib/deckStyle';
import { Dialog, useDialogs, useToast } from './components/overlays';
import { useDecks } from './hooks';

interface DeckActions {
  create: (parentId?: string | null) => Promise<void>;
  rename: (deck: Deck) => Promise<void>;
  edit: (deck: Deck) => void;
  move: (deck: Deck) => void;
  moveTo: (deckId: string, parentId: string | null) => Promise<void>;
  duplicate: (deck: Deck) => Promise<void>;
  remove: (deck: Deck) => Promise<void>;
  /** opzioni di studio (limiti, algoritmo…) */
  options: (deck: Deck) => void;
  /** crea (deck null) o modifica un mazzo filtrato */
  filter: (deck: Deck | null, query?: string) => void;
  rebuild: (deck: Deck) => Promise<void>;
  empty: (deck: Deck) => Promise<void>;
}

const Ctx = createContext<DeckActions | null>(null);

export function useDeckActions(): DeckActions {
  const v = useContext(Ctx);
  if (!v) throw new Error('DeckActionsProvider mancante');
  return v;
}

export function DeckActionsProvider({ children }: { children: ReactNode }) {
  const { prompt, confirm } = useDialogs();
  const toast = useToast();
  const navigate = useNavigate();
  const decks = useDecks() ?? [];
  const [editing, setEditing] = useState<Deck | null>(null);
  const [moving, setMoving] = useState<Deck | null>(null);
  const [optionsOf, setOptionsOf] = useState<Deck | null>(null);
  const [filtering, setFiltering] = useState<{ deck: Deck | null; query: string } | null>(null);

  const fail = useCallback((e: unknown) => toast.show(e instanceof Error ? e.message : String(e), { tone: 'error' }), [toast]);

  const actions = useMemo<DeckActions>(
    () => ({
      async create(parentId = null) {
        const parentName = parentId ? fullNameOf(decks, parentId) : null;
        const name = await prompt({
          title: parentId ? 'Nuovo sottomazzo' : 'Nuovo mazzo',
          label: 'Nome',
          placeholder: parentId ? 'es. Cuore' : 'es. Medicina',
          hint: parentName
            ? `Verrà creato dentro "${parentName}". Usa "::" per creare più livelli.`
            : 'Usa "::" per creare sottomazzi, es. Medicina::Anatomia::Cuore',
          confirmLabel: 'Crea',
        });
        if (!name) return;
        try {
          const d = await createDeck(name, parentId);
          if (parentId) await updateDeck(parentId, { collapsed: false });
          toast.show(`Mazzo "${d.name}" creato`);
        } catch (e) {
          fail(e);
        }
      },
      async rename(deck) {
        const name = await prompt({ title: 'Rinomina mazzo', label: 'Nome', initial: deck.name, confirmLabel: 'Rinomina' });
        if (!name || name === deck.name) return;
        try {
          await renameDeck(deck.id, name);
        } catch (e) {
          fail(e);
        }
      },
      edit: (deck) => setEditing(deck),
      move: (deck) => setMoving(deck),
      async moveTo(deckId, parentId) {
        const deck = decks.find((d) => d.id === deckId);
        if (!deck || (deck.parentId ?? null) === parentId) return;
        const oldParent = deck.parentId;
        try {
          await moveDeck(deckId, parentId);
          toast.show(parentId ? `Spostato in "${fullNameOf(decks, parentId)}"` : 'Spostato al livello principale', {
            actionLabel: 'Annulla',
            onAction: () => void moveDeck(deckId, oldParent).catch(fail),
          });
        } catch (e) {
          fail(e);
        }
      },
      async duplicate(deck) {
        try {
          const copy = await duplicateDeck(deck.id);
          toast.show(`Creata la copia "${copy.name}"`);
        } catch (e) {
          fail(e);
        }
      },
      options(deck) {
        if (deck.filter) setFiltering({ deck, query: deck.filter.query });
        else setOptionsOf(deck);
      },
      filter(deck, query = '') {
        setFiltering({ deck, query });
      },
      async rebuild(deck) {
        try {
          const n = await rebuildFiltered(deck.id);
          toast.show(n ? `${n} cart${n === 1 ? 'a' : 'e'} nel mazzo filtrato` : 'Nessuna carta corrisponde alla ricerca');
        } catch (e) {
          fail(e);
        }
      },
      async empty(deck) {
        try {
          const n = await emptyFiltered(deck.id);
          toast.show(`${n} cart${n === 1 ? 'a è tornata' : 'e sono tornate'} nei loro mazzi`);
        } catch (e) {
          fail(e);
        }
      },
      async remove(deck) {
        const ids = descendantIds(decks, deck.id);
        const cardCount = await db.cards.where('deckId').anyOf(ids).filter((c) => !c.deletedAt).count();
        const subs = ids.length - 1;
        const parts = [];
        if (subs > 0) parts.push(`${subs} sottomazz${subs === 1 ? 'o' : 'i'}`);
        parts.push(`${cardCount} cart${cardCount === 1 ? 'a' : 'e'}`);
        const ok = await confirm({
          title: `Eliminare "${deck.name}"?`,
          message: deck.filter
            ? 'Il mazzo filtrato verrà eliminato e le sue carte torneranno nei loro mazzi, con i progressi.'
            : `Verranno spostati nel cestino il mazzo, ${parts.join(' e ')}. Potrai recuperarli dal cestino per 30 giorni.`,
          confirmLabel: 'Elimina',
          danger: true,
        });
        if (!ok) return;
        try {
          const batch = await trashDeck(deck.id);
          if (location.hash.includes(deck.id)) navigate('/');
          toast.show(`"${deck.name}" eliminato`, {
            actionLabel: 'Annulla',
            onAction: () => void restoreBatch(batch).catch(fail),
          });
        } catch (e) {
          fail(e);
        }
      },
    }),
    [decks, prompt, confirm, toast, fail, navigate],
  );

  return (
    <Ctx.Provider value={actions}>
      {children}
      {editing && <EditDeckDialog deck={editing} onClose={() => setEditing(null)} />}
      {moving && (
        <MoveDeckDialog
          deck={moving}
          decks={decks}
          onClose={() => setMoving(null)}
          onPick={(parentId) => {
            setMoving(null);
            void actions.moveTo(moving.id, parentId);
          }}
        />
      )}
      {optionsOf && <DeckOptionsDialog deck={optionsOf} onClose={() => setOptionsOf(null)} />}
      {filtering && <FilteredDeckDialog deck={filtering.deck} initialQuery={filtering.query} onClose={() => setFiltering(null)} />}
    </Ctx.Provider>
  );
}

/** Modifica nome, descrizione, colore e icona. */
function EditDeckDialog({ deck, onClose }: { deck: Deck; onClose: () => void }) {
  const [name, setName] = useState(deck.name);
  const [description, setDescription] = useState(deck.description);
  const [color, setColor] = useState(deck.color);
  const [icon, setIcon] = useState(deck.icon);
  const toast = useToast();

  const save = async () => {
    try {
      if (name.trim() && name.trim() !== deck.name) await renameDeck(deck.id, name);
      await updateDeck(deck.id, { description, color, icon });
      onClose();
    } catch (e) {
      toast.show(e instanceof Error ? e.message : String(e), { tone: 'error' });
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title="Modifica mazzo"
      width={520}
      footer={
        <>
          <button className="btn btn-ghost" onClick={onClose}>
            Annulla
          </button>
          <button className="btn btn-primary" onClick={save} disabled={!name.trim()}>
            Salva
          </button>
        </>
      }
    >
      <div className="field">
        <label htmlFor="deck-name">Nome</label>
        <input id="deck-name" className="input" value={name} onChange={(e) => setName(e.target.value)} data-autofocus />
      </div>
      <div className="field">
        <label htmlFor="deck-desc">Descrizione</label>
        <textarea
          id="deck-desc"
          className="textarea"
          rows={3}
          value={description}
          placeholder="Facoltativa: di cosa parla questo mazzo?"
          onChange={(e) => setDescription(e.target.value)}
        />
      </div>
      <div className="field">
        <span className="field-label">Colore</span>
        <div className="swatches">
          <button className={`swatch ${color === '' ? 'selected' : ''}`} onClick={() => setColor('')} title="Nessuno" aria-label="Nessun colore">
            <span style={{ fontSize: 14 }}>∅</span>
          </button>
          {Object.entries(DECK_COLORS).map(([key, c]) => (
            <button
              key={key}
              className={`swatch ${color === key ? 'selected' : ''}`}
              style={{ background: c.value }}
              onClick={() => setColor(key)}
              title={c.label}
              aria-label={c.label}
            />
          ))}
        </div>
      </div>
      <div className="field">
        <span className="field-label">Icona</span>
        <div className="icon-grid">
          <button className={`icon-choice ${icon === '' ? 'selected' : ''}`} onClick={() => setIcon('')} title="Cartella" aria-label="Cartella">
            <DeckIcon icon="" color={color} />
          </button>
          {Object.entries(DECK_ICONS).map(([key, v]) => (
            <button
              key={key}
              className={`icon-choice ${icon === key ? 'selected' : ''}`}
              onClick={() => setIcon(key)}
              title={v.label}
              aria-label={v.label}
            >
              <DeckIcon icon={key} color={color} />
            </button>
          ))}
        </div>
      </div>
    </Dialog>
  );
}

/** Scelta della destinazione di uno spostamento (alternativa al trascinamento). */
function MoveDeckDialog({
  deck,
  decks,
  onClose,
  onPick,
}: {
  deck: Deck;
  decks: Deck[];
  onClose: () => void;
  onPick: (parentId: string | null) => void;
}) {
  const [filter, setFilter] = useState('');
  const options = useMemo(() => {
    const flat = flattenTree(buildTree(decks));
    const f = filter.trim().toLowerCase();
    return flat.filter((n) => canMove(decks, deck.id, n.deck.id) && (!f || n.fullName.toLowerCase().includes(f)));
  }, [decks, deck.id, filter]);

  return (
    <Dialog open onClose={onClose} title={`Sposta "${deck.name}"`} width={480}>
      <input className="input" placeholder="Cerca mazzo…" value={filter} onChange={(e) => setFilter(e.target.value)} data-autofocus />
      <div className="move-list">
        {!filter && (
          <button className="move-item" onClick={() => onPick(null)} disabled={!deck.parentId}>
            <Home size={18} />
            <span>Livello principale</span>
            {!deck.parentId && <Check size={16} className="move-check" />}
          </button>
        )}
        {options.map((n) => (
          <button
            key={n.deck.id}
            className="move-item"
            style={{ paddingLeft: filter ? 12 : 12 + n.depth * 18 }}
            onClick={() => onPick(n.deck.id)}
            disabled={deck.parentId === n.deck.id}
          >
            {n.depth > 0 && !filter ? <CornerDownRight size={14} className="subtle" /> : null}
            <DeckIcon icon={n.deck.icon} color={n.deck.color} />
            <span>{filter ? n.fullName : n.deck.name}</span>
            {deck.parentId === n.deck.id && <Check size={16} className="move-check" />}
          </button>
        ))}
        {options.length === 0 && <p className="hint" style={{ padding: 12 }}>Nessun mazzo trovato.</p>}
      </div>
    </Dialog>
  );
}

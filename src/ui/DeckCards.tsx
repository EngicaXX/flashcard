/** Elenco delle carte di un mazzo (una riga per nota), con apertura nell'editor. */
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { Plus } from 'lucide-react';
import { db } from '../db/db';
import { CardState, type Card, type Note } from '../db/types';
import { TYPE_BY_ID } from '../cards/model';
import { markdownToText } from '../render/markdown';
import { descendantIds } from '../lib/deckTree';
import { useDecks } from './hooks';

const PAGE = 100;

function noteTitle(n: Note): string {
  const f = n.fields;
  const main = f.front ?? f.question ?? f.statement ?? f.text ?? '';
  const text = markdownToText(main.replace(/\{\{c\d+::([^}]*?)(::[^}]*)?\}\}/g, '[$1]').replace(/\$\$?([^$]*)\$\$?/g, '$1'));
  return text || '(senza testo)';
}

function stateLabel(cards: Card[]): { label: string; cls: string } {
  if (cards.every((c) => c.suspended)) return { label: 'Sospesa', cls: 'susp' };
  if (cards.some((c) => c.state === CardState.Learning || c.state === CardState.Relearning)) return { label: 'In apprendimento', cls: 'learn' };
  if (cards.every((c) => c.state === CardState.New)) return { label: 'Nuova', cls: 'new' };
  return { label: 'In ripasso', cls: 'review' };
}

export function DeckCards({ deckId }: { deckId: string }) {
  const decks = useDecks();
  const [withSub, setWithSub] = useState(true);
  const [limit, setLimit] = useState(PAGE);
  const ids = useMemo(() => (decks ? (withSub ? descendantIds(decks, deckId) : [deckId]) : []), [decks, deckId, withSub]);
  const isFiltered = !!decks?.find((d) => d.id === deckId)?.filter;
  const hasSub = useMemo(() => !!decks?.some((d) => d.parentId === deckId && !d.deletedAt), [decks, deckId]);

  const rows = useLiveQuery(async () => {
    if (!ids.length) return [];
    const cards = (await db.cards.where('deckId').anyOf(ids).toArray()).filter((c) => !c.deletedAt);
    const byNote = new Map<string, Card[]>();
    for (const c of cards) {
      const list = byNote.get(c.noteId);
      if (list) list.push(c);
      else byNote.set(c.noteId, [c]);
    }
    const notes = (await db.notes.bulkGet([...byNote.keys()])).filter((n): n is Note => !!n && !n.deletedAt);
    notes.sort((a, b) => b.createdAt - a.createdAt);
    return notes.map((n) => ({ note: n, cards: byNote.get(n.id)! }));
  }, [ids.join(',')]);

  return (
    <section className="deck-section">
      <div className="section-head">
        <h2>Carte {rows && rows.length > 0 && <span className="count-badge">{rows.length}</span>}</h2>
        <div className="section-actions">
          {hasSub && (
            <label className="check-label">
              <input type="checkbox" checked={withSub} onChange={(e) => setWithSub(e.target.checked)} /> con i sottomazzi
            </label>
          )}
          {!isFiltered && (
            <Link className="btn btn-sm" to={`/aggiungi?mazzo=${deckId}`}>
              <Plus size={16} /> Aggiungi carta
            </Link>
          )}
        </div>
      </div>
      {rows && rows.length === 0 && (
        <p className="hint">
          {isFiltered
            ? 'Il mazzo filtrato è vuoto: premi «Ricostruisci» o cambia il filtro.'
            : 'Nessuna carta. Aggiungine una con il pulsante qui sopra o con il «+».'}
        </p>
      )}
      {rows && rows.length > 0 && (
        <div className="surface card-list">
          {rows.slice(0, limit).map(({ note, cards }) => {
            const st = stateLabel(cards);
            return (
              <Link key={note.id} to={`/carta/${note.id}`} className="card-row">
                <span className="card-row-main">
                  <span className="card-row-title">{noteTitle(note)}</span>
                  <span className="card-row-meta">
                    <span className="type-badge">{TYPE_BY_ID[note.type].short}</span>
                    {cards.length > 1 && <span>{cards.length} carte</span>}
                    {note.tags.slice(0, 4).map((t) => (
                      <span key={t} className="tag-mini">
                        #{t}
                      </span>
                    ))}
                  </span>
                </span>
                <span className={`state-pill ${st.cls}`}>{st.label}</span>
              </Link>
            );
          })}
          {rows.length > limit && (
            <button className="btn btn-ghost show-more" onClick={() => setLimit((l) => l + PAGE)}>
              Mostra altre {Math.min(PAGE, rows.length - limit)}
            </button>
          )}
        </div>
      )}
    </section>
  );
}

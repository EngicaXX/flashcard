/** Scheda "Duplicati" del browser: note con lo stesso testo principale. */
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { CheckCircle2, Trash2 } from 'lucide-react';
import { db } from '../db/db';
import type { Note } from '../db/types';
import { TYPE_BY_ID } from '../cards/model';
import { deckPaths } from '../lib/deckTree';
import { restoreBatch } from '../lib/decks';
import { useDialogs, useToast } from '../ui/components/overlays';
import { findDuplicates, trashNotes } from './bulk';
import { homeDeck, noteTitle } from './search';

/** Risposta in breve, per capire quale dei doppioni tenere. */
function answerOf(n: Note): string {
  const f = n.fields;
  const text = f.back ?? f.explanation ?? f.extra ?? '';
  const opt = n.options?.find((o) => o.correct)?.text;
  const plain = noteTitle({ ...n, fields: { front: opt ?? text } });
  return plain === '(senza testo)' ? '' : `→ ${plain}`;
}

export function DuplicatesPanel() {
  const data = useLiveQuery(async () => {
    const [notes, cards, decks] = await Promise.all([db.notes.toArray(), db.cards.toArray(), db.decks.toArray()]);
    const paths = deckPaths(decks);
    const deckOf = new Map<string, string>();
    for (const c of cards) if (!c.deletedAt && !deckOf.has(c.noteId)) deckOf.set(c.noteId, paths.get(homeDeck(c)) ?? '—');
    return { groups: findDuplicates(notes.filter((n) => !n.deletedAt && deckOf.has(n.id))), deckOf };
  }, []);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const { confirm } = useDialogs();
  const toast = useToast();
  const total = useMemo(() => data?.groups.reduce((s, g) => s + g.length, 0) ?? 0, [data]);

  if (!data) return null;
  if (!data.groups.length)
    return (
      <div className="empty surface">
        <div className="empty-icon">
          <CheckCircle2 size={28} />
        </div>
        <h3>Nessun duplicato</h3>
        <p>Non ci sono carte con lo stesso testo sul fronte (o nella domanda).</p>
      </div>
    );

  const toggle = (id: string) =>
    setSel((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const keepOldest = () => setSel(new Set(data.groups.flatMap((g) => g.slice(1).map((n) => n.id))));
  const remove = async () => {
    const ids = [...sel];
    const ok = await confirm({
      title: `Eliminare ${ids.length} cart${ids.length === 1 ? 'a' : 'e'}?`,
      message: ids.length === 1 ? 'Andrà nel cestino, da cui potrai recuperarla per 30 giorni.' : 'Andranno nel cestino, da cui potrai recuperarle per 30 giorni.',
      confirmLabel: 'Elimina',
      danger: true,
    });
    if (!ok) return;
    const batch = await trashNotes(ids);
    setSel(new Set());
    toast.show('Duplicati spostati nel cestino', { actionLabel: 'Annulla', onAction: () => void restoreBatch(batch) });
  };

  return (
    <>
      <div className="results-head">
        <span className="results-count">
          {data.groups.length} grupp{data.groups.length === 1 ? 'o' : 'i'}, {total} carte
        </span>
        <div className="results-tools">
          <button className="btn btn-sm" onClick={keepOldest}>
            Seleziona i doppioni (tieni la più vecchia)
          </button>
          <button className="btn btn-sm btn-danger" disabled={!sel.size} onClick={() => void remove()}>
            <Trash2 size={15} /> Elimina {sel.size || ''}
          </button>
        </div>
      </div>
      <p className="hint">Il confronto ignora formattazione, maiuscole, accenti e punteggiatura.</p>
      <div className="dup-groups">
        {data.groups.map((g) => (
          <section key={g[0].id} className="surface dup-group">
            <h3 className="dup-title">
              {noteTitle(g[0])} <span className="count-badge">{g.length}</span>
            </h3>
            {g.map((n: Note) => (
              <label key={n.id} className={`dup-item ${sel.has(n.id) ? 'selected' : ''}`}>
                <input type="checkbox" checked={sel.has(n.id)} onChange={() => toggle(n.id)} />
                <span className="dup-meta">
                  <span className="dup-answer">{answerOf(n)}</span>
                  <span>{data.deckOf.get(n.id)}</span>
                  <span className="subtle">
                    {TYPE_BY_ID[n.type]?.short} · creata il {new Date(n.createdAt).toLocaleDateString('it-IT')}
                    {n.tags.length ? ` · ${n.tags.join(', ')}` : ''}
                  </span>
                </span>
                <Link to={`/carta/${n.id}`} className="btn btn-sm btn-ghost" onClick={(e) => e.stopPropagation()}>
                  Apri
                </Link>
              </label>
            ))}
          </section>
        ))}
      </div>
    </>
  );
}

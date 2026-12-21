/** Cestino: elementi eliminati negli ultimi 30 giorni, da ripristinare o eliminare per sempre. */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { FileText, History, RotateCcw, Trash2 } from 'lucide-react';
import { PageHeader } from '../layout/AppShell';
import { useDialogs, useToast } from '../components/overlays';
import { DeckIcon } from '../../lib/deckStyle';
import { emptyTrash, listTrash, purgeBatch, restoreEntry, TRASH_DAYS, type TrashEntry } from '../../lib/trash';
import { noteTitle } from '../../browse/search';
import { db } from '../../db/db';
import './pages.css';

const DAY = 86_400_000;

function when(ts: number): string {
  const days = Math.floor((Date.now() - ts) / DAY);
  if (days <= 0) return `oggi alle ${new Date(ts).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })}`;
  if (days === 1) return 'ieri';
  return `${days} giorni fa`;
}

function title(e: TrashEntry): string {
  if (e.fromRestore) return 'Eliminati dal ripristino di un backup';
  if (e.deckNames.length) return e.deckNames.length === 1 ? e.deckNames[0] : `${e.deckNames.length} mazzi`;
  if (e.notes.length === 1) return noteTitle(e.notes[0]);
  return `${e.notes.length} carte`;
}

function detail(e: TrashEntry): string {
  const parts: string[] = [];
  const subs = e.decks.length - e.deckNames.length;
  if (e.deckNames.length) parts.push(e.deckNames.length === 1 ? 'Mazzo' : e.deckNames.join(', '));
  if (subs > 0) parts.push(`${subs} sottomazz${subs === 1 ? 'o' : 'i'}`);
  if (e.cards) parts.push(`${e.cards} cart${e.cards === 1 ? 'a' : 'e'}`);
  else if (!e.decks.length) parts.push(`${e.notes.length} not${e.notes.length === 1 ? 'a' : 'e'}`);
  return parts.join(' · ');
}

export function TrashPage() {
  // si ricarica quando cambiano mazzi, note o carte
  const entries = useLiveQuery(async () => {
    await Promise.all([db.decks.count(), db.notes.count(), db.cards.count()]);
    return listTrash();
  }, []);
  const { confirm } = useDialogs();
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const fail = (e: unknown) => toast.show(e instanceof Error ? e.message : String(e), { tone: 'error' });

  const restore = async (e: TrashEntry) => {
    setBusy(e.batch);
    try {
      await restoreEntry(e.batch);
      toast.show(`Ripristinato: ${title(e)}`);
    } catch (err) {
      fail(err);
    } finally {
      setBusy(null);
    }
  };
  const purge = async (e: TrashEntry) => {
    const ok = await confirm({
      title: 'Eliminare per sempre?',
      message: `«${title(e)}» verrà eliminato definitivamente, anche dagli altri dispositivi alla prossima sincronizzazione. Non si potrà annullare.`,
      confirmLabel: 'Elimina per sempre',
      danger: true,
    });
    if (!ok) return;
    await purgeBatch(e.batch).catch(fail);
  };
  const emptyAll = async () => {
    const ok = await confirm({
      title: 'Svuotare il cestino?',
      message: 'Tutto ciò che è nel cestino verrà eliminato definitivamente. Non si potrà annullare.',
      confirmLabel: 'Svuota',
      danger: true,
    });
    if (!ok) return;
    const n = await emptyTrash().catch(fail);
    if (n) toast.show('Cestino svuotato');
  };

  return (
    <div className="page">
      <PageHeader
        title="Cestino"
        actions={
          entries?.length ? (
            <button className="btn btn-sm btn-ghost" onClick={() => void emptyAll()}>
              <Trash2 size={15} /> Svuota
            </button>
          ) : undefined
        }
      />
      <p className="hint">
        Mazzi e carte eliminati restano qui per {TRASH_DAYS} giorni, con i loro progressi di studio. Per versioni precedenti dell'intera collezione usa i{' '}
        <Link to="/impostazioni#backup">backup</Link>.
      </p>
      {!entries ? null : entries.length === 0 ? (
        <div className="empty surface">
          <div className="empty-icon">
            <Trash2 size={28} />
          </div>
          <h3>Il cestino è vuoto</h3>
          <p>Quando elimini un mazzo o una carta la ritrovi qui.</p>
        </div>
      ) : (
        <div className="surface trash-list">
          {entries.map((e) => {
            const left = Math.max(0, TRASH_DAYS - Math.floor((Date.now() - e.at) / DAY));
            const deck = e.decks.find((d) => !d.parentId || !e.decks.some((x) => x.id === d.parentId));
            return (
              <div key={e.batch} className="trash-item">
                <span className="trash-icon">{e.fromRestore ? <History size={18} /> : deck ? <DeckIcon icon={deck.icon} color={deck.color} /> : <FileText size={18} />}</span>
                <div className="trash-main">
                  <div className="trash-title">{title(e)}</div>
                  <div className="trash-meta">
                    {detail(e)} · eliminat{e.decks.length || e.notes.length > 1 ? 'i' : 'a'} {when(e.at)} · {left === 0 ? 'si elimina oggi' : `ancora ${left} giorn${left === 1 ? 'o' : 'i'}`}
                  </div>
                </div>
                <div className="trash-actions">
                  <button className="btn btn-sm" onClick={() => void restore(e)} disabled={busy === e.batch}>
                    <RotateCcw size={15} /> Ripristina
                  </button>
                  <button className="icon-btn sm" onClick={() => void purge(e)} aria-label={`Elimina per sempre ${title(e)}`} title="Elimina per sempre">
                    <Trash2 size={16} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

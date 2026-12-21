/** Finestra per creare o modificare un mazzo filtrato. */
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { Deck, FilterOrder } from '../db/types';
import { Dialog, useToast } from '../ui/components/overlays';
import { createFiltered, FILTER_ORDERS, updateFilter } from './filtered';
import { renameDeck } from '../lib/decks';

export function FilteredDeckDialog({ deck, initialQuery = '', onClose }: { deck: Deck | null; initialQuery?: string; onClose: () => void }) {
  const f = deck?.filter;
  const [name, setName] = useState(deck?.name ?? 'Ripasso filtrato');
  const [query, setQuery] = useState(f?.query ?? initialQuery);
  const [limit, setLimit] = useState(f?.limit ?? 100);
  const [order, setOrder] = useState<FilterOrder>(f?.order ?? 'due');
  const [reschedule, setReschedule] = useState(f?.reschedule ?? true);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const navigate = useNavigate();

  const save = async () => {
    setBusy(true);
    try {
      const filter = { query: query.trim(), limit: Math.max(1, Math.min(9999, Math.round(limit) || 100)), order, reschedule };
      let id: string;
      let count: number;
      if (deck) {
        if (name.trim() && name.trim() !== deck.name) await renameDeck(deck.id, name);
        count = await updateFilter(deck.id, filter);
        id = deck.id;
      } else {
        const r = await createFiltered(name, filter);
        id = r.deck.id;
        count = r.count;
      }
      onClose();
      toast.show(count ? `${count} cart${count === 1 ? 'a' : 'e'} nel mazzo filtrato` : 'Nessuna carta corrisponde alla ricerca');
      navigate(`/mazzo/${id}`);
    } catch (e) {
      toast.show(e instanceof Error ? e.message : String(e), { tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={deck ? 'Modifica mazzo filtrato' : 'Nuovo mazzo filtrato'}
      width={520}
      footer={
        <>
          <button className="btn btn-ghost" onClick={onClose}>
            Annulla
          </button>
          <button className="btn btn-primary" onClick={() => void save()} disabled={busy || !name.trim()}>
            {deck ? 'Salva e ricostruisci' : 'Crea'}
          </button>
        </>
      }
    >
      <div className="form-grid">
        <label htmlFor="fd-name">Nome</label>
        <input id="fd-name" className="input" value={name} onChange={(e) => setName(e.target.value)} data-autofocus />
        <label htmlFor="fd-query">Ricerca</label>
        <input id="fd-query" className="input mono" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="es. sbagliate:7 tag:esame" />
        <p className="hint">Stessa sintassi della pagina Cerca. Le carte sospese o già in un altro mazzo filtrato restano escluse.</p>
        <div className="form-row">
          <div>
            <label htmlFor="fd-limit">Al massimo</label>
            <input id="fd-limit" className="input" type="number" min={1} max={9999} value={limit} onChange={(e) => setLimit(Number(e.target.value))} />
          </div>
          <div>
            <label htmlFor="fd-order">Scegli</label>
            <select id="fd-order" className="input" value={order} onChange={(e) => setOrder(e.target.value as FilterOrder)}>
              {FILTER_ORDERS.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>
        </div>
        <label className="check-label">
          <input type="checkbox" checked={reschedule} onChange={(e) => setReschedule(e.target.checked)} /> Le risposte aggiornano la programmazione
        </label>
        <p className="hint">
          {reschedule
            ? 'Come uno studio normale: ogni carta torna nel suo mazzo appena la sai.'
            : 'Ripasso senza conseguenze: la programmazione non cambia (come il ripasso veloce).'}
        </p>
      </div>
    </Dialog>
  );
}

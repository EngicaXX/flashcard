/** Pagina di un mazzo: percorso, descrizione, contatori, "Studia", sottomazzi e azioni. */
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, ChevronRight, ClipboardCheck, Filter, FolderPlus, Palette, Play, RefreshCw, SlidersHorizontal, Undo2, Zap } from 'lucide-react';
import { PageHeader } from '../layout/AppShell';
import { DeckMenuButton, DeckTree } from '../DeckTree';
import { useDeckActions } from '../deckActions';
import { useDeckCounts, useDeckTree } from '../hooks';

import { ancestorChain, flattenTree, rebaseDepth } from '../../lib/deckTree';
import { DeckIcon, deckColor } from '../../lib/deckStyle';
import { ZERO } from '../../lib/counts';
import { Stat } from './HomePage';
import { DeckCards } from '../DeckCards';
import './pages.css';

export function DeckPage() {
  const { id } = useParams();
  const data = useDeckTree();
  const counts = useDeckCounts();
  const actions = useDeckActions();
  const navigate = useNavigate();

  if (!data) return null;
  const node = flattenTree(data.tree).find((n) => n.deck.id === id);
  if (!node) {
    return (
      <div className="page">
        <div className="empty">
          <h3>Mazzo non trovato</h3>
          <p>Potrebbe essere stato eliminato.</p>
          <Link className="btn" to="/">
            Torna ai mazzi
          </Link>
        </div>
      </div>
    );
  }
  const { deck } = node;
  const c = counts?.get(deck.id) ?? ZERO;
  const path = ancestorChain(data.decks, deck.id).reverse().slice(0, -1);
  const color = deckColor(deck.color);

  return (
    <div className="page">
      <nav className="crumbs" aria-label="Percorso">
        <Link to="/">Mazzi</Link>
        {path.map((p) => (
          <span key={p.id} className="crumb">
            <ChevronRight size={14} />
            <Link to={`/mazzo/${p.id}`}>{p.name}</Link>
          </span>
        ))}
      </nav>

      <PageHeader
        back={
          <button className="icon-btn back-btn" onClick={() => navigate(-1)} aria-label="Indietro">
            <ArrowLeft size={20} />
          </button>
        }
        title={
          <span className="deck-title">
            <span className="deck-title-icon" style={{ background: color ? `${color}22` : 'var(--bg-sunken)' }}>
              <DeckIcon icon={deck.icon} color={deck.color} size={22} />
            </span>
            {deck.name}
          </span>
        }
        actions={<DeckMenuButton deck={deck} className="icon-btn" />}
      />

      {deck.description ? (
        <p className="deck-desc">{deck.description}</p>
      ) : (
        <button className="add-desc" onClick={() => actions.edit(deck)}>
          <Palette size={15} /> Aggiungi descrizione, colore o icona
        </button>
      )}

      <section className="today surface">
        <div className="today-stats">
          <Stat label="Nuove" value={c.new} cls="new" />
          <Stat label="In apprendimento" value={c.learn} cls="learn" />
          <Stat label="Da ripassare" value={c.review} cls="review" />
        </div>
        <button
          className="btn btn-primary btn-lg study-btn"
          onClick={() => navigate(`/studia/${deck.id}${deck.filter && !deck.filter.reschedule ? '?modo=veloce' : ''}`)}
        >
          <Play size={20} fill="currentColor" /> {c.new + c.learn + c.review === 0 ? 'Apri' : 'Studia'}
        </button>
        <div className="study-modes">
          <button className="btn btn-sm btn-ghost" onClick={() => navigate(`/studia/${deck.id}?modo=veloce`)} disabled={c.total === 0}>
            <Zap size={15} /> Ripasso veloce
          </button>
          <button className="btn btn-sm btn-ghost" onClick={() => navigate(`/studia/${deck.id}?modo=esame`)} disabled={c.total === 0}>
            <ClipboardCheck size={15} /> Modalità esame
          </button>
          <button className="btn btn-sm btn-ghost" onClick={() => actions.options(deck)}>
            {deck.filter ? <Filter size={15} /> : <SlidersHorizontal size={15} />} {deck.filter ? 'Modifica filtro' : 'Opzioni di studio'}
          </button>
        </div>
        <p className="today-note subtle">
          {c.total} cart{c.total === 1 ? 'a' : 'e'} in totale{node.children.length > 0 ? ', sottomazzi inclusi' : ''}
        </p>
      </section>

      {deck.filter ? (
        <section className="deck-section">
          <div className="section-head">
            <h2>Mazzo filtrato</h2>
            <div className="section-actions">
              <button className="btn btn-sm" onClick={() => void actions.rebuild(deck)}>
                <RefreshCw size={15} /> Ricostruisci
              </button>
              <button className="btn btn-sm" onClick={() => void actions.empty(deck)}>
                <Undo2 size={15} /> Svuota
              </button>
            </div>
          </div>
          <div className="surface filter-box">
            <code className="mono">{deck.filter.query || '(tutte le carte)'}</code>
            <p className="hint">
              Al massimo {deck.filter.limit} carte. {deck.filter.reschedule ? 'Le risposte aggiornano la programmazione e ogni carta torna nel suo mazzo appena la sai.' : 'Ripasso senza conseguenze sulla programmazione.'}{' '}
              «Svuota» riporta subito tutte le carte nei loro mazzi; «Ricostruisci» ripete la ricerca.
            </p>
          </div>
        </section>
      ) : (
        <section className="deck-section">
          <div className="section-head">
            <h2>Sottomazzi</h2>
            <button className="btn btn-sm" onClick={() => void actions.create(deck.id)}>
              <FolderPlus size={16} /> Nuovo sottomazzo
            </button>
          </div>
          {node.children.length > 0 ? (
            <div className="surface deck-list">
              <DeckTree tree={rebaseDepth(node.children)} decks={data.decks} counts={counts} variant="main" />
            </div>
          ) : (
            <p className="hint">Nessun sottomazzo. Studiando questo mazzo verranno incluse anche le carte dei sottomazzi che creerai.</p>
          )}
        </section>
      )}

      <DeckCards deckId={deck.id} />
    </div>
  );
}


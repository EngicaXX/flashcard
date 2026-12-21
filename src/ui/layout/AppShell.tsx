/**
 * Struttura della pagina:
 *  - computer (≥ 900 px): barra laterale con albero dei mazzi + contenuto
 *  - telefono: intestazione, contenuto, barra di navigazione in basso
 *  - pulsante "+" sempre raggiungibile; pulsante "Sincronizza" sempre visibile in alto
 */
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { ArrowDownUp, BarChart3, FolderPlus, Layers, Plus, RefreshCw, Search, Settings, Trash2 } from 'lucide-react';
import { formatAgo, syncNow, useSyncStatus } from '../../sync/service';
import { useDeckActions } from '../deckActions';
import { DeckTree } from '../DeckTree';
import { useDeckCounts, useDeckTree } from '../hooks';
import { useToast } from '../components/overlays';
import './layout.css';

const NAV = [
  { to: '/', label: 'Mazzi', Icon: Layers, end: true },
  { to: '/cerca', label: 'Cerca', Icon: Search },
  { to: '/statistiche', label: 'Statistiche', Icon: BarChart3 },
  { to: '/impostazioni', label: 'Impostazioni', Icon: Settings },
];

export function SyncButton() {
  const toast = useToast();
  const navigate = useNavigate();
  const st = useSyncStatus();
  const busy = st.state === 'running';
  const sync = async () => {
    if (busy) return;
    try {
      const r = await syncNow({ folder: true });
      const parts: string[] = [];
      const f = r.folder;
      if (f) parts.push(`cartella «${f.folderName}»: ${f.created} carte nuove, ${f.updated} aggiornate${f.errors.length ? `, ${f.errors.length} errori` : ''}`);
      if (r.sync) {
        const s = r.sync;
        const got = s.received ? (s.received === 1 ? '1 modifica ricevuta' : `${s.received} modifiche ricevute`) : 'nessuna novità';
        const sent = s.sent ? (s.sent === 1 ? ', 1 inviata' : `, ${s.sent} inviate`) : '';
        const conf = s.conflicts ? ` · ${s.conflicts === 1 ? '1 conflitto risolto' : `${s.conflicts} conflitti risolti`}` : '';
        parts.push(`${got}${sent}${conf}`);
      }
      if (!r.sync) {
        if (!parts.length) {
          toast.show('La sincronizzazione tra dispositivi non è ancora configurata.', { actionLabel: 'Configura', onAction: () => navigate('/impostazioni#sync') });
          return;
        }
      }
      const s = parts.join(' · ');
      toast.show(s.charAt(0).toUpperCase() + s.slice(1) + '.', {
        tone: f?.errors.length ? 'error' : 'default',
        ...(f?.errors.length ? { actionLabel: 'Dettagli', duration: 8000, onAction: () => navigate('/importa?dettagli=1') } : {}),
        ...(r.sync?.conflicts ? { actionLabel: 'Vedi', duration: 8000, onAction: () => navigate('/impostazioni#conflitti') } : {}),
      });
    } catch (e) {
      toast.show(e instanceof Error ? e.message : String(e), { tone: 'error', duration: 8000, actionLabel: 'Impostazioni', onAction: () => navigate('/impostazioni#sync') });
    }
  };
  const title =
    st.state === 'running'
      ? (st.message ?? 'Sincronizzazione…')
      : st.state === 'error'
        ? `Errore: ${st.error}`
        : st.state === 'off'
          ? 'Sincronizza (non configurata)'
          : `Sincronizza · ultima: ${formatAgo(st.lastSync)}${st.dirty ? ' · modifiche da inviare' : ''}`;
  return (
    <button className={`sync-btn sync-${st.state} ${st.dirty ? 'sync-dirty' : ''}`} onClick={() => void sync()} title={title} aria-label={title} aria-busy={busy}>
      <RefreshCw size={17} className={busy ? 'spin' : ''} />
      <span className="sync-label">{busy ? 'In corso…' : 'Sincronizza'}</span>
      {(st.state === 'error' || st.dirty) && !busy && <span className="sync-dot" aria-hidden />}
    </button>
  );
}

export function AppShell() {
  const data = useDeckTree();
  const counts = useDeckCounts();
  const actions = useDeckActions();
  const navigate = useNavigate();
  const loc = useLocation();
  // "Aggiungi carta" da una pagina di mazzo propone quel mazzo
  const deckMatch = /^\/mazzo\/([^/]+)/.exec(loc.pathname);
  const addUrl = deckMatch ? `/aggiungi?mazzo=${deckMatch[1]}` : '/aggiungi';
  const hideFab = loc.pathname.startsWith('/aggiungi') || loc.pathname.startsWith('/carta');

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="sidebar-head">
          <div className="brand">
            <span className="brand-mark" aria-hidden>
              <Layers size={18} />
            </span>
            Flashcard
          </div>
          <SyncButton />
        </div>
        <nav className="side-nav">
          {NAV.map(({ to, label, Icon, end }) => (
            <NavLink key={to} to={to} end={end} className="side-nav-item">
              <Icon size={18} />
              {label}
            </NavLink>
          ))}
          {/* solo su computer: su telefono si apre da Impostazioni */}
          <NavLink to="/importa" className="side-nav-item">
            <ArrowDownUp size={18} />
            Importa ed esporta
          </NavLink>
          <NavLink to="/cestino" className="side-nav-item">
            <Trash2 size={18} />
            Cestino
          </NavLink>
        </nav>
        <div className="side-section-head">
          <span>Mazzi</span>
          <button className="icon-btn sm" onClick={() => void actions.create(null)} title="Nuovo mazzo" aria-label="Nuovo mazzo">
            <FolderPlus size={17} />
          </button>
        </div>
        <div className="side-tree">
          {data && data.tree.length > 0 ? (
            <DeckTree tree={data.tree} decks={data.decks} counts={counts} variant="sidebar" />
          ) : (
            <p className="hint" style={{ padding: '4px 12px' }}>
              Ancora nessun mazzo.
            </p>
          )}
        </div>
        <button className="btn btn-primary side-add" onClick={() => navigate(addUrl)}>
          <Plus size={18} /> Aggiungi carta
        </button>
      </aside>

      <main className="main">
        <Outlet />
      </main>

      {!hideFab && (
        <button className="fab" onClick={() => navigate(addUrl)} aria-label="Aggiungi carta">
          <Plus size={26} />
        </button>
      )}

      <nav className="bottom-nav">
        {NAV.map(({ to, label, Icon, end }) => (
          <NavLink key={to} to={to} end={end} className="bottom-nav-item">
            <Icon size={22} />
            <span>{label}</span>
          </NavLink>
        ))}
      </nav>
    </div>
  );
}

/** Intestazione di pagina: titolo a sinistra, azioni a destra; su telefono include il pulsante Sincronizza. */
export function PageHeader({ title, subtitle, actions, back }: { title: React.ReactNode; subtitle?: React.ReactNode; actions?: React.ReactNode; back?: React.ReactNode }) {
  return (
    <header className="page-header">
      <div className="page-header-main">
        {back}
        <div className="page-titles">
          <h1>{title}</h1>
          {subtitle && <div className="page-subtitle">{subtitle}</div>}
        </div>
      </div>
      <div className="page-actions">
        {actions}
        <span className="mobile-only">
          <SyncButton />
        </span>
      </div>
    </header>
  );
}

/**
 * Radice dell'app: provider (avvisi, dialoghi, azioni sui mazzi) e rotte.
 * Si usa HashRouter (#/percorso) così l'app funziona su qualunque hosting statico
 * (GitHub Pages) e offline senza configurare il server.
 */
import { lazy, Suspense, type ReactNode } from 'react';
import { HashRouter, Route, Routes } from 'react-router-dom';
import { DialogsProvider, ToastProvider } from './ui/components/overlays';
import { DeckActionsProvider } from './ui/deckActions';
import { AppShell } from './ui/layout/AppShell';
import { HomePage } from './ui/pages/HomePage';
import { LightboxHost } from './render/Lightbox';

// Le pagine diverse dalla schermata principale si caricano quando servono: l'apertura dell'app
// scarica ed esegue meno codice. Offline funzionano comunque (sono tutte nella cache dell'app).
const DeckPage = lazy(() => import('./ui/pages/DeckPage').then((m) => ({ default: m.DeckPage })));
const GuidePage = lazy(() => import('./ui/pages/GuidePage').then((m) => ({ default: m.GuidePage })));
const StudyPage = lazy(() => import('./study/StudyPage').then((m) => ({ default: m.StudyPage })));
const ImportPage = lazy(() => import('./io/ImportPage').then((m) => ({ default: m.ImportPage })));
const SettingsPage = lazy(() => import('./ui/pages/OtherPages').then((m) => ({ default: m.SettingsPage })));
const StatsPage = lazy(() => import('./stats/StatsPage').then((m) => ({ default: m.StatsPage })));
const BrowsePage = lazy(() => import('./browse/BrowsePage').then((m) => ({ default: m.BrowsePage })));
const TrashPage = lazy(() => import('./ui/pages/TrashPage').then((m) => ({ default: m.TrashPage })));
const AddCardPage = lazy(() => import('./ui/pages/EditorPage').then((m) => ({ default: m.AddCardPage })));
const EditCardPage = lazy(() => import('./ui/pages/EditorPage').then((m) => ({ default: m.EditCardPage })));

/** Pagina caricata su richiesta: mentre arriva non si mostra niente (di solito pochi millisecondi). */
const L = ({ children }: { children: ReactNode }) => <Suspense fallback={<div className="page-loading" aria-busy="true" />}>{children}</Suspense>;

export default function App() {
  return (
    <HashRouter>
      <ToastProvider>
        <DialogsProvider>
          <DeckActionsProvider>
            <Routes>
              {/* studio a tutto schermo, fuori dalla struttura con barre */}
              <Route path="studia/:id" element={<L><StudyPage /></L>} />
              <Route element={<AppShell />}>
                <Route index element={<HomePage />} />
                <Route path="mazzo/:id" element={<L><DeckPage /></L>} />
                <Route path="cerca" element={<L><BrowsePage /></L>} />
                <Route path="statistiche" element={<L><StatsPage /></L>} />
                <Route path="impostazioni" element={<L><SettingsPage /></L>} />
                <Route path="aggiungi" element={<L><AddCardPage /></L>} />
                <Route path="carta/:id" element={<L><EditCardPage /></L>} />
                <Route path="guida" element={<L><GuidePage /></L>} />
                <Route path="importa" element={<L><ImportPage /></L>} />
                <Route path="cestino" element={<L><TrashPage /></L>} />
                <Route path="*" element={<HomePage />} />
              </Route>
            </Routes>
            <LightboxHost />
          </DeckActionsProvider>
        </DialogsProvider>
      </ToastProvider>
    </HashRouter>
  );
}

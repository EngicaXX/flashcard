import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/inter';
import 'katex/dist/katex.min.css';
import './styles/global.css';
import App from './App';
import { initTheme } from './lib/theme';
import { db, ensureSeed } from './db/db';
import { initSync } from './sync/service';
import { purgeExpired } from './lib/trash';

initTheme();

// Chiede al browser di non cancellare i dati locali per mancanza di spazio.
void navigator.storage?.persist?.();

void ensureSeed().then(() => {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
  void initSync();
  // ciò che è nel cestino da più di 30 giorni viene eliminato definitivamente
  setTimeout(() => void purgeExpired().catch(() => {}), 4000);
});

// Utile per il debug dalla console del browser.
(globalThis as unknown as { fcdb: typeof db }).fcdb = db;

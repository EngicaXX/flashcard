/** Impostazioni (tema, testo) e pagine che verranno completate nelle fasi successive. */
import { Link } from 'react-router-dom';
import { ArrowDownUp, BookOpen, Monitor, Moon, Sun, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { PageHeader } from '../layout/AppShell';
import { FONTS, getFontPref, getTextScale, setFontPref, setTextScale, useThemePref, type FontPref } from '../../lib/theme';
import { StudySettingsSection } from '../StudySettings';
import { SyncSettingsSection } from '../../sync/SyncSettings';
import './pages.css';

export function SettingsPage() {
  const [theme, setTheme] = useThemePref();
  const [scale, setScale] = useState(getTextScale());
  const [font, setFont] = useState(getFontPref());
  return (
    <div className="page">
      <PageHeader title="Impostazioni" />
      <section className="surface settings-group">
        <h2>Aspetto</h2>
        <div className="setting-row">
          <div>
            <div className="setting-name">Tema</div>
            <div className="hint">Automatico segue le impostazioni del dispositivo.</div>
          </div>
          <div className="segmented" role="radiogroup" aria-label="Tema">
            {(
              [
                ['light', 'Chiaro', Sun],
                ['dark', 'Scuro', Moon],
                ['auto', 'Auto', Monitor],
              ] as const
            ).map(([v, label, Icon]) => (
              <button key={v} role="radio" aria-checked={theme === v} className={theme === v ? 'active' : ''} onClick={() => setTheme(v)}>
                <Icon size={15} /> {label}
              </button>
            ))}
          </div>
        </div>
        <div className="setting-row">
          <div>
            <div className="setting-name">Dimensione del testo</div>
            <div className="hint">{Math.round(scale * 100)}%</div>
          </div>
          <input
            type="range"
            min={0.85}
            max={1.4}
            step={0.05}
            value={scale}
            aria-label="Dimensione del testo"
            onChange={(e) => {
              const v = Number(e.target.value);
              setScale(v);
              setTextScale(v);
            }}
          />
        </div>
        <div className="setting-row">
          <div>
            <div className="setting-name">Carattere</div>
            <div className="hint" style={{ fontFamily: FONTS[font].stack }}>
              Aa Bb Cc 123 — così appariranno app e carte.
            </div>
          </div>
          <select
            className="input setting-select"
            value={font}
            aria-label="Carattere"
            onChange={(e) => {
              const v = e.target.value as FontPref;
              setFont(v);
              setFontPref(v);
            }}
          >
            {(Object.keys(FONTS) as FontPref[]).map((k) => (
              <option key={k} value={k}>
                {FONTS[k].label}
              </option>
            ))}
          </select>
        </div>
      </section>
      <StudySettingsSection />
      <SyncSettingsSection />
      <section className="surface settings-group">
        <h2>Dati</h2>
        <Link to="/importa" className="setting-row setting-link">
          <div>
            <div className="setting-name">Importa ed esporta</div>
            <div className="hint">File .md e cartella di import, mazzi Anki (.apkg), CSV; esportazione in .zip e .apkg.</div>
          </div>
          <ArrowDownUp size={18} />
        </Link>
        <Link to="/cestino" className="setting-row setting-link">
          <div>
            <div className="setting-name">Cestino</div>
            <div className="hint">Mazzi e carte eliminati negli ultimi 30 giorni, da ripristinare.</div>
          </div>
          <Trash2 size={18} />
        </Link>
      </section>
      <section className="surface settings-group">
        <h2>Aiuto</h2>
        <Link to="/guida" className="setting-row setting-link">
          <div>
            <div className="setting-name">Guida alla formattazione</div>
            <div className="hint">Markdown, formule, immagini, grafici e diagrammi con esempi pronti da copiare.</div>
          </div>
          <BookOpen size={18} />
        </Link>
      </section>
    </div>
  );
}

/** Sezione "Studio" delle impostazioni: inizio giornata, opzioni predefinite, gesti, promemoria. */
import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, DEFAULT_PRESET_ID } from '../db/db';
import { useSettings, type SwipeAction } from '../lib/settings';
import { reminderSupport, setupReminder } from '../lib/reminder';
import { useToast } from './components/overlays';
import { DeckOptionsDialog } from '../study/DeckOptions';
import type { Deck } from '../db/types';

const SWIPE_LABEL: Record<SwipeAction, string> = { 0: 'Nessuna azione', 1: 'Di nuovo', 2: 'Difficile', 3: 'Buono', 4: 'Facile' };
const DIRS = [
  ['left', '← Sinistra'],
  ['right', '→ Destra'],
  ['up', '↑ Su'],
  ['down', '↓ Giù'],
] as const;

export function StudySettingsSection() {
  const [s, set] = useSettings();
  const toast = useToast();
  const [defaults, setDefaults] = useState(false);
  const preset = useLiveQuery(() => db.presets.get(DEFAULT_PRESET_ID), []);
  const support = reminderSupport();

  // un mazzo "finto" radice per modificare il set predefinito con lo stesso dialogo dei mazzi
  const fakeDeck = { id: '__default__', name: 'predefinite', parentId: null, presetId: DEFAULT_PRESET_ID } as unknown as Deck;

  return (
    <>
      <section className="surface settings-group">
        <h2>Studio</h2>
        <div className="setting-row">
          <div>
            <div className="setting-name">Inizio del nuovo giorno</div>
            <div className="hint">Se studi dopo mezzanotte, le carte contano ancora per il giorno prima fino a quest’ora.</div>
          </div>
          <select className="input setting-select" value={s.dayStartHour} onChange={(e) => set({ dayStartHour: Number(e.target.value) })} aria-label="Ora di inizio del giorno">
            {Array.from({ length: 13 }, (_, h) => (
              <option key={h} value={h}>
                {String(h).padStart(2, '0')}:00
              </option>
            ))}
          </select>
        </div>
        <div className="setting-row">
          <div>
            <div className="setting-name">Opzioni predefinite dei mazzi</div>
            <div className="hint">
              {preset ? `${preset.newPerDay} nuove e ${preset.reviewsPerDay} ripassi al giorno, ${preset.algorithm === 'fsrs' ? `FSRS al ${Math.round(preset.retention * 100)}%` : 'SM-2'}.` : ''} Valgono per i mazzi che non
              hanno opzioni proprie.
            </div>
          </div>
          <button className="btn btn-sm" onClick={() => setDefaults(true)}>
            Modifica
          </button>
        </div>
        <div className="setting-row">
          <div>
            <div className="setting-name">Intervalli sui pulsanti</div>
            <div className="hint">Mostra sopra ogni valutazione quando rivedrai la carta.</div>
          </div>
          <input type="checkbox" className="switch" checked={s.showIntervals} onChange={(e) => set({ showIntervals: e.target.checked })} aria-label="Mostra intervalli" />
        </div>
      </section>

      <section className="surface settings-group">
        <h2>Gesti sul telefono</h2>
        <p className="hint">Dopo aver girato la carta, scorri con il dito per valutarla. Il tocco gira la carta.</p>
        {DIRS.map(([dir, label]) => (
          <div className="setting-row" key={dir}>
            <div className="setting-name">{label}</div>
            <select
              className="input setting-select"
              value={s.swipe[dir]}
              onChange={(e) => set({ swipe: { ...s.swipe, [dir]: Number(e.target.value) as SwipeAction } })}
              aria-label={`Scorrimento ${label}`}
            >
              {([0, 1, 2, 3, 4] as SwipeAction[]).map((v) => (
                <option key={v} value={v}>
                  {SWIPE_LABEL[v]}
                </option>
              ))}
            </select>
          </div>
        ))}
      </section>

      <section className="surface settings-group">
        <h2>Scorciatoie da tastiera</h2>
        <div className="shortcut-grid">
          {[
            ['Spazio / Invio', 'Gira la carta; poi «Buono» (o la valutazione suggerita dal quiz)'],
            ['1 2 3 4', 'Di nuovo, Difficile, Buono, Facile'],
            ['Z', 'Annulla l’ultima risposta'],
            ['E', 'Modifica la carta'],
            ['S', 'Sospendi la carta'],
            ['B', 'Seppellisci fino a domani'],
            ['Ctrl + 1…7', 'Bandierina colorata'],
            ['Esc', 'Termina la sessione'],
            ['Ctrl + Invio', 'Nell’editor: salva la carta'],
          ].map(([k, v]) => (
            <div key={k} className="shortcut">
              <kbd>{k}</kbd>
              <span>{v}</span>
            </div>
          ))}
        </div>
      </section>

      <section className="surface settings-group">
        <h2>Promemoria</h2>
        <div className="setting-row">
          <div>
            <div className="setting-name">Promemoria giornaliero</div>
            <div className="hint">
              {support.background
                ? 'Notifica dopo l’ora scelta se non hai ancora studiato (con l’app installata sulla Home; l’orario esatto lo decide il telefono).'
                : 'Su questo dispositivo comparirà un avviso quando apri l’app dopo l’ora scelta.'}
            </div>
          </div>
          <input
            type="checkbox"
            className="switch"
            checked={s.reminder.enabled}
            aria-label="Promemoria giornaliero"
            onChange={async (e) => {
              const enabled = e.target.checked;
              set({ reminder: { ...s.reminder, enabled } });
              toast.show(await setupReminder(enabled));
            }}
          />
        </div>
        {s.reminder.enabled && (
          <div className="setting-row">
            <div className="setting-name">Dalle ore</div>
            <select
              className="input setting-select"
              value={s.reminder.hour}
              aria-label="Ora del promemoria"
              onChange={(e) => {
                set({ reminder: { ...s.reminder, hour: Number(e.target.value) } });
                void setupReminder(true);
              }}
            >
              {Array.from({ length: 24 }, (_, h) => (
                <option key={h} value={h}>
                  {String(h).padStart(2, '0')}:00
                </option>
              ))}
            </select>
          </div>
        )}
      </section>
      {defaults && <DeckOptionsDialog deck={fakeDeck} onClose={() => setDefaults(false)} defaultsOnly />}
    </>
  );
}

/**
 * Opzioni di studio di un mazzo. Le opzioni stanno in "set" (preset) condivisibili tra mazzi;
 * un mazzo può usare un set proprio oppure ereditare quello del mazzo padre (o il predefinito).
 */
import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Copy, Pencil, Trash2 } from 'lucide-react';
import { db, defaultPreset, DEFAULT_PRESET_ID, hlcNow } from '../db/db';
import { newId } from '../db/hlc';
import type { Deck, Preset } from '../db/types';
import { updateDeck } from '../lib/decks';
import { Dialog, useDialogs, useToast } from '../ui/components/overlays';
import { presetFor } from './queue';

/** "1m 10m 1h 1g" → minuti. Accetta anche numeri semplici (minuti). */
export function parseSteps(text: string): number[] | null {
  const out: number[] = [];
  for (const tok of text.split(/[\s,;]+/).filter(Boolean)) {
    const m = /^(\d+(?:[.,]\d+)?)\s*(m|min|h|g|d|s)?$/i.exec(tok);
    if (!m) return null;
    const v = Number(m[1].replace(',', '.'));
    const u = (m[2] ?? 'm').toLowerCase();
    const min = u === 's' ? v / 60 : u === 'h' ? v * 60 : u === 'g' || u === 'd' ? v * 1440 : v;
    if (!(min > 0)) return null;
    out.push(Math.round(min * 100) / 100);
  }
  return out;
}

export function formatSteps(steps: number[]): string {
  return steps.map((m) => (m >= 1440 && m % 1440 === 0 ? `${m / 1440}g` : m >= 60 && m % 60 === 0 ? `${m / 60}h` : `${m}m`)).join(' ');
}

export function DeckOptionsDialog({ deck, onClose, defaultsOnly }: { deck: Deck; onClose: () => void; defaultsOnly?: boolean }) {
  const toast = useToast();
  const dialogs = useDialogs();
  const presets = useLiveQuery(() => db.presets.toArray(), []);
  const decks = useLiveQuery(() => db.decks.toArray(), []);
  const [inherit, setInherit] = useState(!defaultsOnly && deck.presetId == null);
  const [selected, setSelected] = useState<string>(deck.presetId ?? DEFAULT_PRESET_ID);
  const [draft, setDraft] = useState<Preset | null>(null);
  const [learnText, setLearnText] = useState('');
  const [relearnText, setRelearnText] = useState('');

  const byId = useMemo(() => new Map((presets ?? []).map((p) => [p.id, p])), [presets]);
  const deckById = useMemo(() => new Map((decks ?? []).map((d) => [d.id, d])), [decks]);
  // set ereditato (dal padre o predefinito)
  const inherited = useMemo(() => (deck.parentId && decks ? presetFor(deckById, byId, deck.parentId) : (byId.get(DEFAULT_PRESET_ID) ?? defaultPreset())), [deck.parentId, decks, deckById, byId]);
  const activeId = inherit ? inherited.id : selected;

  useEffect(() => {
    const p = byId.get(activeId) ?? (activeId === DEFAULT_PRESET_ID ? defaultPreset() : null);
    if (!p) return;
    setDraft({ ...p });
    setLearnText(formatSteps(p.learningSteps));
    setRelearnText(formatSteps(p.relearningSteps));
  }, [activeId, byId]);

  if (!presets || !decks || !draft) return null;
  const users = decks.filter((d) => !d.deletedAt && d.presetId === draft.id).length;
  const set = <K extends keyof Preset>(k: K, v: Preset[K]) => setDraft((d) => (d ? { ...d, [k]: v } : d));

  const save = async () => {
    const ls = parseSteps(learnText);
    const rs = parseSteps(relearnText);
    if (!ls || !rs) {
      toast.show('Passi non validi: usa per esempio "1m 10m" o "10m 1g".', { tone: 'error' });
      return;
    }
    const p: Preset = {
      ...draft,
      learningSteps: ls,
      relearningSteps: rs,
      newPerDay: Math.max(0, Math.round(draft.newPerDay)),
      reviewsPerDay: Math.max(0, Math.round(draft.reviewsPerDay)),
      maximumInterval: Math.max(1, Math.round(draft.maximumInterval)),
      leechThreshold: Math.max(1, Math.round(draft.leechThreshold)),
      retention: Math.min(0.99, Math.max(0.7, draft.retention)),
      updatedAt: hlcNow(),
    };
    await db.presets.put(p);
    if (!defaultsOnly) await updateDeck(deck.id, { presetId: inherit ? null : p.id });
    toast.show('Opzioni salvate');
    onClose();
  };

  const newPreset = async (copyOf: Preset) => {
    const name = await dialogs.prompt({ title: 'Nuovo set di opzioni', label: 'Nome', initial: `${copyOf.name} (copia)`, confirmLabel: 'Crea' });
    if (!name?.trim()) return;
    const p: Preset = { ...copyOf, id: newId(), name: name.trim(), updatedAt: hlcNow() };
    await db.presets.put(p);
    setInherit(false);
    setSelected(p.id);
  };
  const rename = async () => {
    const name = await dialogs.prompt({ title: 'Rinomina set', label: 'Nome', initial: draft.name, confirmLabel: 'Rinomina' });
    if (name?.trim()) set('name', name.trim());
  };
  const remove = async () => {
    if (draft.id === DEFAULT_PRESET_ID) return;
    if (!(await dialogs.confirm({ title: `Eliminare il set «${draft.name}»?`, message: 'I mazzi che lo usano passeranno a ereditare le opzioni dal mazzo padre.', confirmLabel: 'Elimina', danger: true }))) return;
    for (const d of decks.filter((x) => x.presetId === draft.id)) await updateDeck(d.id, { presetId: null });
    await db.presets.delete(draft.id);
    setInherit(true);
    setSelected(DEFAULT_PRESET_ID);
  };

  const fsrs = draft.algorithm === 'fsrs';
  return (
    <Dialog
      open
      onClose={onClose}
      title={defaultsOnly ? 'Opzioni predefinite dei mazzi' : `Opzioni di studio — ${deck.name}`}
      width={600}
      footer={
        <>
          <button className="btn btn-ghost" onClick={onClose}>
            Annulla
          </button>
          <button className="btn btn-primary" onClick={() => void save()}>
            Salva
          </button>
        </>
      }
    >
      <div className="opts">
        {!defaultsOnly && <div className="opts-source">
          <label className="radio-row">
            <input type="radio" checked={inherit} onChange={() => setInherit(true)} />
            <span>
              Eredita {deck.parentId ? 'dal mazzo padre' : 'le opzioni predefinite'} <span className="hint">(«{inherited.name}»)</span>
            </span>
          </label>
          <label className="radio-row">
            <input type="radio" checked={!inherit} onChange={() => setInherit(false)} />
            <span>Usa un set di opzioni proprio</span>
          </label>
          {!inherit && (
            <div className="opts-preset-row">
              <select className="input" value={selected} onChange={(e) => setSelected(e.target.value)}>
                {presets.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
              <button className="icon-btn" title="Nuovo set (copia di questo)" onClick={() => void newPreset(draft)}>
                <Copy size={17} />
              </button>
              <button className="icon-btn" title="Rinomina set" onClick={() => void rename()}>
                <Pencil size={17} />
              </button>
              <button className="icon-btn danger" title="Elimina set" disabled={draft.id === DEFAULT_PRESET_ID} onClick={() => void remove()}>
                <Trash2 size={17} />
              </button>
            </div>
          )}
          <p className="hint">
            Le modifiche valgono per tutti i mazzi che usano «{draft.name}»{users > 1 ? ` (${users} mazzi)` : ''}
            {draft.id === DEFAULT_PRESET_ID ? ' e per quelli che ereditano le opzioni predefinite' : ''}.
          </p>
        </div>}

        <div className="opts-grid">
          <span className="opt-name">Algoritmo</span>
          <div className="segmented">
            <button className={fsrs ? 'active' : ''} onClick={() => set('algorithm', 'fsrs')}>
              FSRS
            </button>
            <button className={!fsrs ? 'active' : ''} onClick={() => set('algorithm', 'sm2')}>
              SM-2 classico
            </button>
          </div>

          <label className="opt-name" htmlFor="o-new">
            Nuove carte al giorno
          </label>
          <input id="o-new" className="input num" type="number" min={0} value={draft.newPerDay} onChange={(e) => set('newPerDay', Number(e.target.value))} />

          <label className="opt-name" htmlFor="o-rev">
            Ripassi massimi al giorno
          </label>
          <input id="o-rev" className="input num" type="number" min={0} value={draft.reviewsPerDay} onChange={(e) => set('reviewsPerDay', Number(e.target.value))} />

          <label className="opt-name" htmlFor="o-ls">
            Passi di apprendimento
            <span className="hint">es. 1m 10m</span>
          </label>
          <input id="o-ls" className="input" value={learnText} onChange={(e) => setLearnText(e.target.value)} />

          <label className="opt-name" htmlFor="o-rs">
            Passi dopo un errore
            <span className="hint">es. 10m</span>
          </label>
          <input id="o-rs" className="input" value={relearnText} onChange={(e) => setRelearnText(e.target.value)} />

          {fsrs && (
            <>
              <label className="opt-name" htmlFor="o-ret">
                Ritenzione desiderata
                <span className="hint">più alta = ripassi più frequenti</span>
              </label>
              <div className="range-row">
                <input id="o-ret" type="range" min={0.7} max={0.99} step={0.01} value={draft.retention} onChange={(e) => set('retention', Number(e.target.value))} />
                <strong>{Math.round(draft.retention * 100)}%</strong>
              </div>
            </>
          )}

          <label className="opt-name" htmlFor="o-max">
            Intervallo massimo (giorni)
          </label>
          <input id="o-max" className="input num" type="number" min={1} value={draft.maximumInterval} onChange={(e) => set('maximumInterval', Number(e.target.value))} />

          <label className="opt-name" htmlFor="o-no">
            Ordine delle nuove
          </label>
          <select id="o-no" className="input" value={draft.newOrder} onChange={(e) => set('newOrder', e.target.value as Preset['newOrder'])}>
            <option value="added">Come sono state aggiunte</option>
            <option value="random">Casuale</option>
          </select>

          <label className="opt-name" htmlFor="o-ro">
            Ordine dei ripassi
          </label>
          <select id="o-ro" className="input" value={draft.reviewOrder} onChange={(e) => set('reviewOrder', e.target.value as Preset['reviewOrder'])}>
            <option value="due">Per scadenza</option>
            <option value="random">Casuale</option>
            <option value="difficulty">Prima le più difficili</option>
          </select>

          <label className="opt-name" htmlFor="o-leech">
            Carta "sanguisuga" dopo
            <span className="hint">errori</span>
          </label>
          <input id="o-leech" className="input num" type="number" min={1} value={draft.leechThreshold} onChange={(e) => set('leechThreshold', Number(e.target.value))} />

          <span className="opt-name">Carte sorelle</span>
          <label className="check-label">
            <input type="checkbox" checked={draft.buryRelated} onChange={(e) => set('buryRelated', e.target.checked)} />
            Rimanda a domani l'inversa e le altre lacune della stessa nota
          </label>
        </div>
      </div>
    </Dialog>
  );
}

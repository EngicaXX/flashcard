/**
 * Pagina "Importa ed esporta" (#/importa).
 *  - cartella di import (computer): legge i file nuovi o modificati
 *  - file trascinati o scelti: .md, .zip, .apkg/.colpkg, .csv/.tsv (+ immagini)
 *  - anteprima prima di confermare, poi riepilogo con errori riga per riga
 *  - esportazione di un mazzo o della collezione
 */
import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { AlertTriangle, CheckCircle2, Download, FileUp, FolderOpen, FolderSync, Package, RefreshCw, Upload, X } from 'lucide-react';
import { PageHeader } from '../ui/layout/AppShell';
import { useToast } from '../ui/components/overlays';
import { db } from '../db/db';
import { fullNameOf } from '../lib/deckTree';
import { markdownToText } from '../render/markdown';
import { TYPE_BY_ID } from '../cards/model';
import { applyImport, planImport, type FileIssue, type ImportPlan, type MediaResolver } from './importer';
import {
  bundleFromFiles,
  bundleFromZip,
  bundleResolver,
  chooseImportFolder,
  deckFromFileName,
  downloadBlob,
  folderSupported,
  forgetImportFolder,
  getImportFolder,
  mergeBundles,
  parseBundle,
  type Bundle,
} from './files';
import { applyFolderImport, lastFolderSummary, planFolderImport, type FolderPlan } from './folderImport';
import { existingAnkiIds, importAnki, previewAnki, readAnkiPackage, ankiHtmlToMarkdown, type AnkiPackage, type AnkiPreview } from './anki';
import { guessRoles, parseCsvAuto, rowsToCards, ROLE_LABEL, type ColumnRole } from './csv';
import { ALL, exportApkg, exportCollection, exportMarkdownZip, safeName } from './exporter';
import './io.css';

interface Done {
  title: string;
  created: number;
  updated: number;
  skipped: number;
  errors: FileIssue[];
  decks: string[];
  lines?: string[];
}

type Stage =
  | { kind: 'idle' }
  | { kind: 'busy'; message: string; done?: number; total?: number }
  | { kind: 'preview'; title: string; plan: ImportPlan; resolve: MediaResolver; after?: () => Promise<void>; folder?: FolderPlan }
  | { kind: 'csv'; file: string; rows: string[][]; roles: ColumnRole[]; header: boolean; deck: string }
  | { kind: 'anki'; file: string; pkg: AnkiPackage; preview: AnkiPreview }
  | { kind: 'done'; result: Done };

const ACCEPT = '.md,.markdown,.txt,.zip,.apkg,.colpkg,.csv,.tsv,image/*,audio/*,video/*';

export function ImportPage() {
  const toast = useToast();
  const [params] = useSearchParams();
  const [stage, setStage] = useState<Stage>(() =>
    params.get('dettagli') && lastFolderSummary
      ? { kind: 'done', result: { title: 'Import dalla cartella', ...lastFolderSummary, lines: [`File letti: ${lastFolderSummary.files.join(', ') || 'nessuno'}`] } }
      : { kind: 'idle' },
  );
  const [drag, setDrag] = useState(false);
  // "Dettagli" dal pulsante Sincronizza quando la pagina è già aperta
  useEffect(() => {
    if (params.get('dettagli') && lastFolderSummary)
      setStage({ kind: 'done', result: { title: 'Import dalla cartella', ...lastFolderSummary, lines: [`File letti: ${lastFolderSummary.files.join(', ') || 'nessuno'}`] } });
  }, [params]);
  const fileInput = useRef<HTMLInputElement>(null);
  const dirInput = useRef<HTMLInputElement>(null);
  const folder = useLiveQuery(() => getImportFolder(), []);

  const fail = (e: unknown) => {
    setStage({ kind: 'idle' });
    toast.show(e instanceof Error ? e.message : String(e), { tone: 'error', duration: 7000 });
  };
  const progress = (message: string) => (done: number, total: number) => setStage({ kind: 'busy', message, done, total });

  /* ---------- ingresso dei file ---------- */
  async function handleFiles(list: File[]) {
    if (!list.length) return;
    try {
      const anki = list.find((f) => /\.(apkg|colpkg)$/i.test(f.name));
      if (anki) {
        setStage({ kind: 'busy', message: `Lettura di ${anki.name}…` });
        const pkg = await readAnkiPackage(anki);
        setStage({ kind: 'anki', file: anki.name, pkg, preview: previewAnki(pkg, await existingAnkiIds()) });
        return;
      }
      const csv = list.find((f) => /\.(csv|tsv)$/i.test(f.name));
      if (csv) {
        const { rows } = parseCsvAuto(await csv.text());
        if (!rows.length) throw new Error('Il file è vuoto.');
        const cols = Math.max(...rows.slice(0, 50).map((r) => r.length));
        const g = guessRoles(rows[0], cols);
        setStage({ kind: 'csv', file: csv.name, rows, roles: g.roles, header: g.hasHeader, deck: deckFromFileName(csv.name.replace(/\.(csv|tsv)$/i, '.md')) });
        return;
      }
      setStage({ kind: 'busy', message: 'Lettura dei file…' });
      const bundles: Bundle[] = [bundleFromFiles(list.filter((f) => !/\.zip$/i.test(f.name)))];
      for (const z of list.filter((f) => /\.zip$/i.test(f.name))) bundles.push(await bundleFromZip(z));
      const bundle = mergeBundles(bundles);
      const parsed = await parseBundle(bundle);
      if (parsed.files === 0) throw new Error('Nessun file di carte (.md) trovato. Per Anki usa un file .apkg, per i fogli di calcolo un .csv.');
      const plan = await planImport(parsed.cards, parsed.errors);
      setStage({ kind: 'preview', title: `${parsed.files} file`, plan, resolve: bundleResolver(bundle) });
    } catch (e) {
      fail(e);
    }
  }

  /* ---------- cartella ---------- */
  async function folderPreview() {
    try {
      setStage({ kind: 'busy', message: 'Lettura della cartella…' });
      const fp = await planFolderImport();
      if (!fp) return setStage({ kind: 'idle' });
      if (!fp.changed.length) {
        setStage({ kind: 'idle' });
        toast.show(`Nessun file nuovo o modificato in «${fp.folderName}» (${fp.total} file già importati).`);
        return;
      }
      setStage({ kind: 'preview', title: `cartella «${fp.folderName}» — ${fp.changed.length} file nuovi o modificati`, plan: fp.plan, resolve: bundleResolver(fp.bundle), folder: fp });
    } catch (e) {
      fail(e);
    }
  }

  async function confirmPreview(s: Extract<Stage, { kind: 'preview' }>) {
    try {
      const on = progress('Importazione delle carte…');
      const summary = s.folder ? await applyFolderImport(s.folder, on) : await applyImport(s.plan, s.resolve, on);
      setStage({ kind: 'done', result: { title: `Import da ${s.title}`, ...summary } });
    } catch (e) {
      fail(e);
    }
  }

  async function confirmCsv(s: Extract<Stage, { kind: 'csv' }>) {
    try {
      if (!s.roles.includes('front')) throw new Error('Indica quale colonna è il fronte.');
      setStage({ kind: 'busy', message: 'Lettura delle righe…' });
      const { cards, errors } = await rowsToCards(s.rows, s.roles, { file: s.file, deck: s.deck.trim() || 'Importate', skipHeader: s.header, toMd: (h) => ankiHtmlToMarkdown(h) });
      const plan = await planImport(cards, errors);
      setStage({ kind: 'preview', title: s.file, plan, resolve: async () => null });
    } catch (e) {
      fail(e);
    }
  }

  async function confirmAnki(s: Extract<Stage, { kind: 'anki' }>) {
    try {
      const r = await importAnki(s.pkg, progress('Importazione del mazzo Anki…'));
      setStage({
        kind: 'done',
        result: {
          title: `Import di ${s.file}`,
          created: r.created,
          updated: r.updated,
          skipped: r.skipped,
          decks: r.decks,
          errors: r.errors.map((m) => ({ file: s.file, line: 0, message: m })),
          lines: [`${r.cards} carte da studiare, ${r.media} file multimediali, ${r.reviews} risposte nella cronologia.`],
        },
      });
    } catch (e) {
      fail(e);
    }
  }

  // incolla/trascina file in qualunque punto della pagina
  useEffect(() => {
    const over = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes('Files')) {
        e.preventDefault();
        setDrag(true);
      }
    };
    const leave = (e: DragEvent) => {
      if (!e.relatedTarget) setDrag(false);
    };
    const drop = (e: DragEvent) => {
      if (!e.dataTransfer?.files.length) return;
      e.preventDefault();
      setDrag(false);
      void handleFiles([...e.dataTransfer.files]);
    };
    window.addEventListener('dragover', over);
    window.addEventListener('dragleave', leave);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragover', over);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('drop', drop);
    };
  });

  const busy = stage.kind === 'busy';

  return (
    <div className="page io-page">
      <PageHeader title="Importa ed esporta" subtitle="File .md, cartelle, mazzi Anki e fogli di calcolo" />

      {stage.kind === 'busy' && (
        <section className="surface io-card io-busy" role="status">
          <RefreshCw size={20} className="spin" />
          <div>
            <strong>{stage.message}</strong>
            {stage.total ? (
              <div className="io-progress">
                <span style={{ width: `${Math.round(((stage.done ?? 0) / stage.total) * 100)}%` }} />
              </div>
            ) : null}
          </div>
        </section>
      )}

      {stage.kind === 'preview' && <Preview stage={stage} onCancel={() => setStage({ kind: 'idle' })} onConfirm={() => void confirmPreview(stage)} />}
      {stage.kind === 'csv' && <CsvMapper stage={stage} onChange={setStage} onCancel={() => setStage({ kind: 'idle' })} onConfirm={() => void confirmCsv(stage)} />}
      {stage.kind === 'anki' && <AnkiPreviewBox stage={stage} onCancel={() => setStage({ kind: 'idle' })} onConfirm={() => void confirmAnki(stage)} />}
      {stage.kind === 'done' && <Summary result={stage.result} onClose={() => setStage({ kind: 'idle' })} />}

      {(stage.kind === 'idle' || stage.kind === 'done') && (
        <>
          <section className="surface io-card">
            <h2>
              <FolderSync size={19} /> Cartella di import
            </h2>
            {folderSupported() ? (
              folder ? (
                <>
                  <p>
                    Cartella: <strong>{folder.name}</strong>. I file .md nuovi o modificati vengono importati quando premi «Importa ora» o «Sincronizza».
                  </p>
                  <div className="io-actions">
                    <button className="btn btn-primary" onClick={() => void folderPreview()} disabled={busy}>
                      <RefreshCw size={16} /> Importa ora
                    </button>
                    <button className="btn" onClick={() => void chooseImportFolder().then(() => folderPreview(), () => {})}>
                      <FolderOpen size={16} /> Cambia cartella
                    </button>
                    <button className="btn btn-ghost" onClick={() => void forgetImportFolder()}>
                      Scollega
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <p>Scegli una cartella del computer (ad esempio quella in cui Claude Code scrive le carte): l'app ricorderà quali file ha già importato e leggerà solo quelli nuovi o modificati.</p>
                  <button className="btn btn-primary" onClick={() => void chooseImportFolder().then(() => folderPreview(), () => {})}>
                    <FolderOpen size={16} /> Scegli la cartella
                  </button>
                </>
              )
            ) : (
              <>
                <p className="hint">
                  Questo browser non può ricordare una cartella (serve Chrome o Edge su computer). Puoi comunque importare tutti i file di una cartella in una volta:
                </p>
                <button className="btn" onClick={() => dirInput.current?.click()}>
                  <FolderOpen size={16} /> Importa una cartella
                </button>
              </>
            )}
          </section>

          <section
            className={`surface io-card io-drop ${drag ? 'drag' : ''}`}
            onClick={() => fileInput.current?.click()}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && fileInput.current?.click()}
          >
            <Upload size={30} strokeWidth={1.6} />
            <strong>Trascina qui i file o tocca per sceglierli</strong>
            <span className="hint">
              <b>.md</b> (con le immagini citate) · <b>.zip</b> · mazzi Anki <b>.apkg</b>/<b>.colpkg</b> · <b>.csv</b>/<b>.tsv</b>
            </span>
          </section>

          <FormatHelp />

          <ExportBox />
        </>
      )}

      <input ref={fileInput} type="file" multiple accept={ACCEPT} hidden onChange={(e) => (void handleFiles([...(e.target.files ?? [])]), (e.target.value = ''))} />
      <input
        ref={dirInput}
        type="file"
        hidden
        multiple
        {...({ webkitdirectory: '' } as object)}
        onChange={(e) => (void handleFiles([...(e.target.files ?? [])]), (e.target.value = ''))}
      />
      {drag && (
        <div className="io-drag-overlay">
          <FileUp size={40} /> Rilascia per importare
        </div>
      )}
    </div>
  );
}

/* ---------------- anteprima ---------------- */

const ACTION_LABEL = { create: 'Nuova', update: 'Aggiornata', skip: 'Saltata' } as const;

function cardTitle(c: { fields: Record<string, string> }): string {
  const f = c.fields;
  return markdownToText(f.front ?? f.question ?? f.statement ?? f.text ?? '').slice(0, 120) || '(senza testo)';
}

function Preview({ stage, onCancel, onConfirm }: { stage: Extract<Stage, { kind: 'preview' }>; onCancel: () => void; onConfirm: () => void }) {
  const { plan } = stage;
  const n = (a: string) => plan.items.filter((i) => i.action === a).length;
  const toWrite = n('create') + n('update');
  const [filter, setFilter] = useState<'all' | 'create' | 'update' | 'skip'>('all');
  const shown = plan.items.filter((i) => filter === 'all' || i.action === filter);
  return (
    <section className="surface io-card">
      <h2>Anteprima: {stage.title}</h2>
      <div className="io-stats">
        <button className={`io-stat new ${filter === 'create' ? 'on' : ''}`} onClick={() => setFilter(filter === 'create' ? 'all' : 'create')}>
          <strong>{n('create')}</strong> nuove
        </button>
        <button className={`io-stat upd ${filter === 'update' ? 'on' : ''}`} onClick={() => setFilter(filter === 'update' ? 'all' : 'update')}>
          <strong>{n('update')}</strong> da aggiornare
        </button>
        <button className={`io-stat skip ${filter === 'skip' ? 'on' : ''}`} onClick={() => setFilter(filter === 'skip' ? 'all' : 'skip')}>
          <strong>{n('skip')}</strong> saltate
        </button>
        <div className={`io-stat err ${plan.errors.length ? '' : 'zero'}`}>
          <strong>{plan.errors.length}</strong> errori
        </div>
      </div>
      {plan.newDecks.length > 0 && <p className="hint">Mazzi che verranno creati: {plan.newDecks.join(', ')}</p>}
      {plan.errors.length > 0 && <IssueList issues={plan.errors} />}
      {shown.length > 0 && (
        <div className="io-table" role="table">
          {shown.slice(0, 300).map((it, i) => (
            <div key={i} className="io-row" role="row">
              <span className={`io-pill ${it.action}`}>{ACTION_LABEL[it.action]}</span>
              <span className="io-row-title">{cardTitle(it.card)}</span>
              <span className="io-row-meta">
                {TYPE_BY_ID[it.card.type].short} · {it.card.deck}
                {it.action === 'skip' ? ` · ${it.reason}` : ''} · {it.card.file}:{it.card.line}
              </span>
            </div>
          ))}
          {shown.length > 300 && <p className="hint">…e altre {shown.length - 300}.</p>}
        </div>
      )}
      <div className="io-actions end">
        <button className="btn btn-ghost" onClick={onCancel}>
          Annulla
        </button>
        <button className="btn btn-primary" onClick={onConfirm} disabled={toWrite === 0 && !stage.folder}>
          {toWrite ? `Importa ${toWrite} cart${toWrite === 1 ? 'a' : 'e'}` : stage.folder ? 'Segna come letti' : 'Niente da importare'}
        </button>
      </div>
    </section>
  );
}

function IssueList({ issues }: { issues: FileIssue[] }) {
  return (
    <div className="io-issues">
      {issues.slice(0, 100).map((e, i) => (
        <div key={i} className="io-issue">
          <AlertTriangle size={15} />
          <span>
            {e.line > 0 && (
              <code>
                {e.file}:{e.line}
              </code>
            )}{' '}
            {e.message}
          </span>
        </div>
      ))}
      {issues.length > 100 && <p className="hint">…e altri {issues.length - 100}.</p>}
    </div>
  );
}

/* ---------------- CSV ---------------- */

function CsvMapper({
  stage,
  onChange,
  onCancel,
  onConfirm,
}: {
  stage: Extract<Stage, { kind: 'csv' }>;
  onChange: (s: Stage) => void;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const sample = stage.rows.slice(0, 6);
  return (
    <section className="surface io-card">
      <h2>Colonne di {stage.file}</h2>
      <p className="hint">{stage.rows.length} righe. Indica cosa contiene ogni colonna; le righe con un testo tipo {'{{c1::…}}'} diventano carte cloze.</p>
      <div className="io-csv-opts">
        <label className="field-inline">
          Mazzo
          <input className="input" value={stage.deck} onChange={(e) => onChange({ ...stage, deck: e.target.value })} placeholder="es. Lingue::Inglese" />
        </label>
        <label className="check-label">
          <input type="checkbox" checked={stage.header} onChange={(e) => onChange({ ...stage, header: e.target.checked })} />
          La prima riga è un'intestazione
        </label>
      </div>
      <div className="io-csv-wrap">
        <table className="io-csv">
          <thead>
            <tr>
              {stage.roles.map((r, i) => (
                <th key={i}>
                  <select className="input" value={r} onChange={(e) => onChange({ ...stage, roles: stage.roles.map((x, j) => (j === i ? (e.target.value as ColumnRole) : x)) })}>
                    {(Object.keys(ROLE_LABEL) as ColumnRole[]).map((k) => (
                      <option key={k} value={k}>
                        {ROLE_LABEL[k]}
                      </option>
                    ))}
                  </select>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sample.map((row, i) => (
              <tr key={i} className={i === 0 && stage.header ? 'is-header' : ''}>
                {stage.roles.map((_, j) => (
                  <td key={j}>{(row[j] ?? '').slice(0, 80)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="io-actions end">
        <button className="btn btn-ghost" onClick={onCancel}>
          Annulla
        </button>
        <button className="btn btn-primary" onClick={onConfirm}>
          Continua
        </button>
      </div>
    </section>
  );
}

/* ---------------- Anki ---------------- */

function AnkiPreviewBox({ stage, onCancel, onConfirm }: { stage: Extract<Stage, { kind: 'anki' }>; onCancel: () => void; onConfirm: () => void }) {
  const p = stage.preview;
  return (
    <section className="surface io-card">
      <h2>
        <Package size={19} /> {stage.file}
      </h2>
      <div className="io-stats">
        <div className="io-stat new">
          <strong>{p.notes - p.existing}</strong> note nuove
        </div>
        <div className="io-stat skip">
          <strong>{p.existing}</strong> già presenti
        </div>
        <div className="io-stat">
          <strong>{p.cards}</strong> carte
        </div>
        <div className="io-stat">
          <strong>{p.media}</strong> file
        </div>
      </div>
      <p className="hint">
        Mazzi: {p.decks.join(', ')}. Vengono mantenuti tag, immagini, audio, programmazione dei ripassi e cronologia ({p.reviews} risposte). Le note già importate in passato
        vengono aggiornate senza perdere i progressi.
      </p>
      <div className="io-actions end">
        <button className="btn btn-ghost" onClick={onCancel}>
          Annulla
        </button>
        <button className="btn btn-primary" onClick={onConfirm}>
          Importa
        </button>
      </div>
    </section>
  );
}

/* ---------------- riepilogo ---------------- */

function Summary({ result, onClose }: { result: Done; onClose: () => void }) {
  const decks = useLiveQuery(() => db.decks.toArray(), []);
  const linkFor = (path: string) => {
    if (!decks) return null;
    const d = decks.find((x) => !x.deletedAt && fullNameOf(decks, x.id).toLowerCase() === path.toLowerCase());
    return d ? `/mazzo/${d.id}` : null;
  };
  return (
    <section className="surface io-card io-summary">
      <div className="io-summary-head">
        <CheckCircle2 size={22} className={result.errors.length ? 'warn' : 'ok'} />
        <h2>{result.title}</h2>
        <button className="icon-btn" onClick={onClose} aria-label="Chiudi">
          <X size={18} />
        </button>
      </div>
      <div className="io-stats">
        <div className="io-stat new">
          <strong>{result.created}</strong> create
        </div>
        <div className="io-stat upd">
          <strong>{result.updated}</strong> aggiornate
        </div>
        <div className="io-stat skip">
          <strong>{result.skipped}</strong> saltate
        </div>
        <div className={`io-stat err ${result.errors.length ? '' : 'zero'}`}>
          <strong>{result.errors.length}</strong> errori
        </div>
      </div>
      {result.lines?.map((l, i) => (
        <p key={i} className="hint">
          {l}
        </p>
      ))}
      {result.decks.length > 0 && (
        <div className="io-deck-links">
          {result.decks.map((d) => {
            const to = linkFor(d);
            return to ? (
              <Link key={d} to={to} className="chip">
                {d}
              </Link>
            ) : (
              <span key={d} className="chip">
                {d}
              </span>
            );
          })}
        </div>
      )}
      {result.errors.length > 0 && <IssueList issues={result.errors} />}
    </section>
  );
}

/* ---------------- esempio di file ---------------- */

export const SAMPLE_FILE = `---
mazzo: Storia::Roma antica
tag: [roma, esame]
---

### Q
@id: roma-001
Chi fu il **primo re** di Roma?
### A
Romolo, secondo la tradizione.

---

### QUIZ
@id: roma-002
In che anno fu fondata Roma secondo la tradizione?
- [ ] 509 a.C.
- [x] 753 a.C.
- [ ] 1400 a.C.
### SPIEGAZIONE
La data tradizionale è il 21 aprile $753$ a.C.

---

### CLOZE
@id: roma-003
Roma fu fondata nel {{c1::753 a.C.}} da {{c2::Romolo}}.
`;

function FormatHelp() {
  const toast = useToast();
  return (
    <details className="surface io-card io-help">
      <summary>Come scrivere un file .md di carte</summary>
      <p className="hint">
        Ogni carta inizia con un titolo <code>### Q</code>, <code>### QR</code> (con inversa), <code>### QUIZ</code>, <code>### VERO</code>/<code>### FALSO</code>,{' '}
        <code>### CLOZE</code> o <code>### SCRITTA</code>; le sezioni <code>### A</code>, <code>### SPIEGAZIONE</code>, <code>### EXTRA</code>, <code>### NOTE</code> la
        completano. Con <code>@id:</code> reimportare il file aggiorna la carta invece di duplicarla. Tutti i dettagli sono in FORMATO_CARTE.md, nella cartella del progetto.
      </p>
      <pre className="io-sample">{SAMPLE_FILE}</pre>
      <button className="btn btn-sm" onClick={() => void navigator.clipboard.writeText(SAMPLE_FILE).then(() => toast.show('Esempio copiato'))}>
        Copia l'esempio
      </button>
    </details>
  );
}

/* ---------------- esportazione ---------------- */

function ExportBox() {
  const toast = useToast();
  const [params] = useSearchParams();
  const decks = useLiveQuery(() => db.decks.toArray(), []);
  const [deck, setDeck] = useState(params.get('esporta') ?? ALL);
  const [busy, setBusy] = useState<string | null>(null);
  const box = useRef<HTMLElement>(null);
  useEffect(() => {
    const id = params.get('esporta');
    if (id) {
      setDeck(id);
      box.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [params]);
  const live = (decks ?? []).filter((d) => !d.deletedAt);
  const options = live.map((d) => ({ id: d.id, name: fullNameOf(decks!, d.id) })).sort((a, b) => a.name.localeCompare(b.name));
  const baseName = deck === ALL ? 'collezione' : safeName(options.find((o) => o.id === deck)?.name ?? 'mazzo');

  const run = async (kind: 'md' | 'apkg' | 'all') => {
    setBusy(kind);
    try {
      const date = new Date().toISOString().slice(0, 10);
      if (kind === 'md') {
        const r = await exportMarkdownZip(deck);
        downloadBlob(r.blob, `${baseName}.zip`);
        toast.show(`Esportate ${r.notes} note e ${r.media} file.`);
      } else if (kind === 'apkg') {
        const r = await exportApkg(deck);
        downloadBlob(r.blob, `${baseName}.apkg`);
        toast.show(`Creato ${baseName}.apkg con ${r.notes} note: aprilo con Anki per importarlo.`);
      } else {
        const r = await exportCollection();
        downloadBlob(r.blob, `flashcard-collezione-${date}.zip`);
        toast.show(`Collezione esportata: ${r.notes} note, ${r.media} file.`);
      }
    } catch (e) {
      toast.show(e instanceof Error ? e.message : String(e), { tone: 'error' });
    } finally {
      setBusy(null);
    }
  };

  return (
    <section className="surface io-card" id="esporta" ref={box}>
      <h2>
        <Download size={19} /> Esporta
      </h2>
      <label className="field-inline">
        Cosa esportare
        <select className="input" value={deck} onChange={(e) => setDeck(e.target.value)}>
          <option value={ALL}>Tutti i mazzi</option>
          {options.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name}
            </option>
          ))}
        </select>
      </label>
      <div className="io-export-grid">
        <button className="io-export" onClick={() => void run('md')} disabled={!!busy}>
          <strong>Formato dell'app (.zip)</strong>
          <span>File .md leggibili e immagini: si reimportano senza perdite e si possono modificare con qualunque editor.</span>
        </button>
        <button className="io-export" onClick={() => void run('apkg')} disabled={!!busy}>
          <strong>Anki (.apkg)</strong>
          <span>Per tornare ad Anki/AnkiDroid con progressi e immagini. Quiz e vero/falso diventano carte fronte/retro.</span>
        </button>
        <button className="io-export" onClick={() => void run('all')} disabled={!!busy}>
          <strong>Collezione completa (.zip)</strong>
          <span>Tutti i mazzi, le carte, i progressi, la cronologia e i file in un unico archivio.</span>
        </button>
      </div>
      {busy && <p className="hint">Preparazione del file…</p>}
    </section>
  );
}

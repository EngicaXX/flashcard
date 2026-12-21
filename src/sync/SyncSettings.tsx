/**
 * Impostazioni: sincronizzazione (collegamento al repository GitHub), versioni scartate nei conflitti,
 * backup locali con ripristino da una data scelta.
 */
import { useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { CheckCircle2, Copy, Download, ExternalLink, History, RefreshCw, RotateCcw, Trash2, Unlink, Upload } from 'lucide-react';
import { db } from '../db/db';
import { hlcNow } from '../db/hlc';
import type { Backup, Conflict } from '../db/types';
import { useDialogs, useToast } from '../ui/components/overlays';
import { downloadBlob } from '../io/files';
import { unzipSync, strFromU8 } from 'fflate';
import { connect, disconnect, formatAgo, getAutoSync, getSyncConfig, linkCode, parseLinkCode, setAutoSync, syncNow, useSyncStatus } from './service';
import { parseRepo } from './github';
import { collectionFromJson, createBackup, readBackup, restoreCollection, type CollectionData } from './backup';
import './sync.css';

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function SyncSettingsSection() {
  return (
    <>
      <SyncBox />
      <ConflictsBox />
      <BackupBox />
    </>
  );
}

/* ---------------- collegamento ---------------- */

function SyncBox() {
  const toast = useToast();
  const dialogs = useDialogs();
  const st = useSyncStatus();
  const cfg = useLiveQuery(() => getSyncConfig(), []);
  const auto = useLiveQuery(() => getAutoSync(), []);
  const [repo, setRepo] = useState('');
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    if (location.hash.endsWith('#sync')) ref.current?.scrollIntoView({ block: 'start' });
  }, []);

  const doConnect = async (repoText: string, tokenText: string) => {
    const code = parseLinkCode(repoText) ?? parseLinkCode(tokenText);
    const r = code ? { owner: code.owner, repo: code.repo } : parseRepo(repoText);
    const t = code?.token ?? tokenText.trim();
    if (!r) return toast.show('Scrivi il repository come nome-utente/nome-repository, oppure incolla il codice di collegamento.', { tone: 'error' });
    if (!t) return toast.show('Incolla il token di GitHub.', { tone: 'error' });
    setBusy(true);
    try {
      const { warning } = await connect({ ...r, token: t });
      setRepo('');
      setToken('');
      if (warning) toast.show(warning, { tone: 'error', duration: 10000 });
      const res = await syncNow();
      toast.show(`Collegato a ${r.owner}/${r.repo}. ${res.sync?.received ? `Ricevute ${res.sync.received} modifiche.` : 'Dati inviati.'}`);
    } catch (e) {
      toast.show(errText(e), { tone: 'error', duration: 9000 });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="surface settings-group" id="sync" ref={ref}>
      <h2>Sincronizzazione</h2>
      {cfg === undefined ? null : cfg ? (
        <>
          <div className="setting-row">
            <div>
              <div className="setting-name">
                Repository <code>{cfg.owner}/{cfg.repo}</code>
              </div>
              <div className={`hint sync-status ${st.state}`}>
                {st.state === 'running' ? (
                  <>
                    <RefreshCw size={13} className="spin" /> {st.message ?? 'Sincronizzazione…'}
                  </>
                ) : st.state === 'error' ? (
                  <>Errore: {st.error}</>
                ) : (
                  <>
                    <CheckCircle2 size={13} /> Ultima sincronizzazione: {formatAgo(st.lastSync)}
                    {st.dirty ? ' · ci sono modifiche da inviare' : ''}
                  </>
                )}
              </div>
            </div>
            <button className="btn btn-primary btn-sm" disabled={st.state === 'running'} onClick={() => void syncNow({ folder: true }).catch((e) => toast.show(errText(e), { tone: 'error' }))}>
              <RefreshCw size={15} /> Sincronizza ora
            </button>
          </div>
          <label className="setting-row">
            <div>
              <div className="setting-name">Sincronizzazione automatica</div>
              <div className="hint">All'apertura dell'app, quando la chiudi o la metti in secondo piano, e al ritorno dopo 10 minuti.</div>
            </div>
            <input type="checkbox" className="switch" checked={!!auto} onChange={(e) => void setAutoSync(e.target.checked)} />
          </label>
          <div className="setting-row">
            <div>
              <div className="setting-name">Collega un altro dispositivo</div>
              <div className="hint">Copia il codice e incollalo sull'altro dispositivo in Impostazioni → Sincronizzazione. Contiene il token: non condividerlo.</div>
            </div>
            <button className="btn btn-sm" onClick={() => void navigator.clipboard.writeText(linkCode(cfg)).then(() => toast.show('Codice copiato'))}>
              <Copy size={15} /> Copia codice
            </button>
          </div>
          <div className="setting-row">
            <div>
              <div className="setting-name">Scollega</div>
              <div className="hint">Le carte restano su questo dispositivo e nel repository.</div>
            </div>
            <button
              className="btn btn-sm btn-ghost"
              onClick={async () => {
                if (await dialogs.confirm({ title: 'Scollegare la sincronizzazione?', message: 'Questo dispositivo smetterà di sincronizzarsi. Nessun dato viene eliminato.', confirmLabel: 'Scollega' })) await disconnect();
              }}
            >
              <Unlink size={15} /> Scollega
            </button>
          </div>
        </>
      ) : (
        <div className="sync-setup">
          <p className="hint">
            Le carte e i progressi si sincronizzano tra computer e telefono attraverso un tuo repository <b>privato</b> su GitHub (gratuito). Serve farlo una volta sola:
            i passaggi sono in <b>SETUP.md</b>, nella cartella del progetto. Sul secondo dispositivo basta incollare il codice di collegamento.
          </p>
          <label className="field-inline">
            Repository (o codice di collegamento)
            <input className="input" value={repo} onChange={(e) => setRepo(e.target.value)} placeholder="nome-utente/flashcard-dati" autoCapitalize="off" autoCorrect="off" spellCheck={false} />
          </label>
          <label className="field-inline">
            Token di GitHub
            <input className="input" type="password" value={token} onChange={(e) => setToken(e.target.value)} placeholder="github_pat_…" autoComplete="off" />
          </label>
          <div className="sync-actions">
            <button className="btn btn-primary" disabled={busy} onClick={() => void doConnect(repo, token)}>
              {busy ? <RefreshCw size={16} className="spin" /> : <CheckCircle2 size={16} />} Collega
            </button>
            <a className="btn btn-ghost" href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noreferrer">
              <ExternalLink size={15} /> Crea un token
            </a>
          </div>
        </div>
      )}
    </section>
  );
}

/* ---------------- conflitti ---------------- */

const TABLE_LABEL: Record<Conflict['table'], string> = { notes: 'Carta', decks: 'Mazzo', presets: 'Opzioni di studio', templates: 'Modello' };

function conflictTitle(c: Conflict): string {
  const r = c.record as { name?: string; fields?: Record<string, string> };
  const f = r.fields;
  const text = r.name ?? f?.front ?? f?.question ?? f?.statement ?? f?.text ?? '';
  return text.replace(/\s+/g, ' ').slice(0, 90) || '(senza testo)';
}

function ConflictsBox() {
  const toast = useToast();
  const list = useLiveQuery(() => db.conflicts.orderBy('at').reverse().limit(200).toArray(), []);
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    if (location.hash.endsWith('#conflitti')) ref.current?.scrollIntoView({ block: 'start' });
  }, [list?.length]);
  if (!list?.length) return null;
  const restore = async (c: Conflict) => {
    const tb = db[c.table] as unknown as { put: (r: unknown) => Promise<unknown> };
    await db.transaction('rw', db[c.table], db.conflicts, async () => {
      await tb.put({ ...c.record, updatedAt: hlcNow() });
      await db.conflicts.delete(c.id);
    });
    toast.show('Versione ripristinata: verrà inviata agli altri dispositivi alla prossima sincronizzazione.');
  };
  return (
    <section className="surface settings-group" id="conflitti" ref={ref}>
      <h2>Versioni scartate</h2>
      <p className="hint sync-intro">
        Quando la stessa carta è stata modificata su due dispositivi vince la modifica più recente; l'altra versione resta qui e puoi ripristinarla.
      </p>
      {list.map((c) => (
        <div key={c.id} className="setting-row">
          <div className="sync-item">
            <div className="setting-name">{conflictTitle(c)}</div>
            <div className="hint">
              {TABLE_LABEL[c.table]} · {c.winner === 'remote' ? 'versione di questo dispositivo' : "versione dell'altro dispositivo"} · scartata {formatAgo(c.at)}
            </div>
          </div>
          <div className="sync-actions">
            <button className="btn btn-sm" onClick={() => void restore(c)}>
              <RotateCcw size={15} /> Ripristina
            </button>
            <button className="icon-btn sm" aria-label="Elimina" onClick={() => void db.conflicts.delete(c.id)}>
              <Trash2 size={16} />
            </button>
          </div>
        </div>
      ))}
    </section>
  );
}

/* ---------------- backup ---------------- */

const REASON: Record<Backup['reason'], string> = { auto: 'automatico', manuale: 'manuale', 'prima del ripristino': 'prima di un ripristino' };
const kb = (n: number) => (n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const dateText = (ts: number) => new Date(ts).toLocaleString('it-IT', { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });

function BackupBox() {
  const toast = useToast();
  const dialogs = useDialogs();
  const list = useLiveQuery(() => db.backups.orderBy('at').reverse().toArray(), []);
  const [showAll, setShowAll] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const doRestore = async (label: string, load: () => Promise<CollectionData>) => {
    const ok = await dialogs.confirm({
      title: 'Ripristinare la collezione?',
      message: `Mazzi, carte e progressi torneranno come ${label}. Prima viene creato un backup dello stato attuale, così puoi tornare indietro. Con la sincronizzazione attiva il ripristino arriverà anche sugli altri dispositivi.`,
      confirmLabel: 'Ripristina',
      danger: true,
    });
    if (!ok) return;
    try {
      const r = await restoreCollection(await load());
      toast.show(`Ripristino completato: ${r.changed} elementi ripristinati, ${r.trashed} spostati nel cestino.`);
    } catch (e) {
      toast.show(errText(e), { tone: 'error' });
    }
  };

  const fromFile = async (f: File) => {
    await doRestore(`nel file «${f.name}»`, async () => {
      if (/\.zip$/i.test(f.name)) {
        const files = unzipSync(new Uint8Array(await f.arrayBuffer()));
        const json = files['collezione.json'];
        if (!json) throw new Error('Lo zip non contiene collezione.json: usa un file creato con «Collezione completa».');
        return collectionFromJson(strFromU8(json));
      }
      return collectionFromJson(await f.text());
    });
  };

  const shown = showAll ? list : list?.slice(0, 5);
  return (
    <section className="surface settings-group" id="backup">
      <h2>Backup</h2>
      <p className="hint sync-intro">
        Ogni giorno l'app salva una copia della collezione su questo dispositivo (ultimi 14 giorni e uno al mese per 6 mesi). Le immagini non vengono mai cancellate davvero.
      </p>
      {shown?.map((b) => (
        <div key={b.id} className="setting-row">
          <div className="sync-item">
            <div className="setting-name">{dateText(b.at)}</div>
            <div className="hint">
              {REASON[b.reason]} · {b.notes} note, {b.cards} carte · {kb(b.size)}
            </div>
          </div>
          <div className="sync-actions">
            <button className="btn btn-sm" onClick={() => void doRestore(`il ${dateText(b.at)}`, () => readBackup(b))}>
              <History size={15} /> Ripristina
            </button>
            <button
              className="icon-btn sm"
              aria-label="Scarica"
              title="Scarica"
              onClick={() => downloadBlob(b.data, `flashcard-backup-${new Date(b.at).toISOString().slice(0, 10)}.json.gz`)}
            >
              <Download size={16} />
            </button>
          </div>
        </div>
      ))}
      {list && list.length > 5 && !showAll && (
        <button className="btn btn-ghost btn-sm sync-more" onClick={() => setShowAll(true)}>
          Mostra tutti ({list.length})
        </button>
      )}
      {list?.length === 0 && <p className="hint sync-intro">Ancora nessun backup: il primo viene creato oggi, appena ci sono carte.</p>}
      <div className="setting-row">
        <div className="sync-actions">
          <button className="btn btn-sm" onClick={() => void createBackup('manuale').then(() => toast.show('Backup creato'))}>
            <Download size={15} /> Crea un backup ora
          </button>
          <button className="btn btn-sm btn-ghost" onClick={() => fileRef.current?.click()}>
            <Upload size={15} /> Ripristina da file…
          </button>
        </div>
      </div>
      <input
        ref={fileRef}
        type="file"
        hidden
        accept=".zip,.json,.gz"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (!f) return;
          if (/\.gz$/i.test(f.name)) {
            void doRestore(`nel file «${f.name}»`, async () => readBackup({ data: f } as unknown as Backup));
          } else void fromFile(f);
        }}
      />
    </section>
  );
}

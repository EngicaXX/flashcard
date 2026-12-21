/**
 * Sincronizzazione vista dall'app: configurazione (repository e token, solo su questo dispositivo),
 * stato mostrato dal pulsante «Sincronizza», sincronizzazione automatica all'apertura e alla chiusura.
 */
import { useSyncExternalStore } from 'react';
import { db, getKV, setKV } from '../db/db';
import { deviceId } from '../db/hlc';
import type { ImportSummary } from '../io/importer';
import { resetSyncState, syncOnce, SYNC_TABLES, type SyncResult } from './engine';
import { GitHubRemote, SyncError, type GitHubConfig } from './github';
import { maybeAutoBackup } from './backup';

/* ---------------- configurazione ---------------- */

const CONFIG_KEY = 'syncConfig';
const AUTO_KEY = 'syncAuto';

export async function getSyncConfig(): Promise<GitHubConfig | null> {
  return getKV<GitHubConfig | null>(CONFIG_KEY, null);
}

/** Controlla repository e token, poi salva. Restituisce un avviso se il repository è pubblico. */
export async function connect(cfg: GitHubConfig): Promise<{ warning: string | null }> {
  const info = await new GitHubRemote(cfg).check();
  if (!info.canWrite) throw new SyncError('Il token può leggere il repository ma non scriverci: abilita «Contents: Read and write».', true);
  const prev = await getSyncConfig();
  if (!prev || prev.owner !== cfg.owner || prev.repo !== cfg.repo) await resetSyncState(db);
  await setKV(CONFIG_KEY, { ...cfg, branch: info.branch });
  setStatus({ state: 'idle', error: null });
  return { warning: info.private ? null : 'Attenzione: il repository è pubblico, chiunque può leggere le tue carte. Rendilo privato dalle impostazioni di GitHub.' };
}

export async function disconnect(): Promise<void> {
  await db.kv.delete(CONFIG_KEY);
  setStatus({ state: 'off', error: null });
}

export async function getAutoSync(): Promise<boolean> {
  return getKV(AUTO_KEY, true);
}
export async function setAutoSync(v: boolean): Promise<void> {
  await setKV(AUTO_KEY, v);
}

/** «Codice di collegamento»: repository + token in una riga, da incollare sull'altro dispositivo. */
export function linkCode(cfg: GitHubConfig): string {
  return `FC1:${btoa(JSON.stringify({ o: cfg.owner, r: cfg.repo, t: cfg.token }))}`;
}
export function parseLinkCode(code: string): GitHubConfig | null {
  const m = /FC1:([A-Za-z0-9+/=]+)/.exec(code.trim());
  if (!m) return null;
  try {
    const j = JSON.parse(atob(m[1])) as { o: string; r: string; t: string };
    return j.o && j.r && j.t ? { owner: j.o, repo: j.r, token: j.t } : null;
  } catch {
    return null;
  }
}

/* ---------------- stato ---------------- */

export interface SyncStatus {
  state: 'off' | 'idle' | 'running' | 'ok' | 'error';
  message: string | null;
  error: string | null;
  lastSync: number | null;
  /** ci sono modifiche locali non ancora inviate */
  dirty: boolean;
}

let status: SyncStatus = { state: 'idle', message: null, error: null, lastSync: null, dirty: false };
const listeners = new Set<() => void>();

function setStatus(p: Partial<SyncStatus>) {
  status = { ...status, ...p };
  for (const l of listeners) l();
}

export function useSyncStatus(): SyncStatus {
  return useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => status,
  );
}

/* ---------------- sincronizzazione ---------------- */

export interface SyncNowResult {
  folder: (ImportSummary & { folderName: string }) | null;
  sync: SyncResult | null;
}

let running: Promise<SyncNowResult> | null = null;

/**
 * Sincronizza ora. Con `folder` importa prima i file nuovi della cartella di import (solo computer).
 * Se una sincronizzazione è già in corso restituisce quella.
 */
export function syncNow(opts: { folder?: boolean } = {}): Promise<SyncNowResult> {
  running ??= (async () => {
    const out: SyncNowResult = { folder: null, sync: null };
    setStatus({ state: 'running', message: 'Sincronizzazione…', error: null });
    try {
      if (opts.folder) {
        // l'import (Markdown, formule…) si carica solo quando serve
        const { applyFolderImport, planFolderImport } = await import('../io/folderImport');
        const fp = await planFolderImport().catch(() => null);
        if (fp?.changed.length) {
          setStatus({ message: `Import dalla cartella «${fp.folderName}»…` });
          out.folder = { ...(await applyFolderImport(fp)), folderName: fp.folderName };
        }
      }
      const cfg = await getSyncConfig();
      if (!cfg) {
        setStatus({ state: 'off', message: null });
        return out;
      }
      suppressDirty = true;
      out.sync = await syncOnce({ db, deviceId, remote: new GitHubRemote(cfg), onProgress: (m) => setStatus({ message: m }) });
      suppressDirty = false;
      setStatus({ state: 'ok', message: null, lastSync: Date.now(), dirty: false });
      void maybeAutoBackup();
      return out;
    } catch (e) {
      suppressDirty = false;
      const msg = e instanceof Error ? e.message : String(e);
      setStatus({ state: 'error', message: null, error: msg });
      throw e;
    } finally {
      running = null;
    }
  })();
  return running;
}

/* ---------------- modifiche locali e sync automatica ---------------- */

let suppressDirty = false;
let hooked = false;

function markDirty() {
  if (!suppressDirty && !status.dirty) setStatus({ dirty: true });
}

/** Da chiamare una volta all'avvio dell'app. */
export async function initSync(): Promise<void> {
  if (hooked) return;
  hooked = true;
  for (const t of SYNC_TABLES) {
    db[t].hook('creating', markDirty);
    db[t].hook('updating', markDirty);
  }
  const cfg = await getSyncConfig();
  const state = (await db.kv.get('syncState'))?.value as { lastSync?: number } | undefined;
  setStatus({ state: cfg ? 'idle' : 'off', lastSync: state?.lastSync ?? null });
  void maybeAutoBackup();
  if (!cfg || !(await getAutoSync())) return;
  // all'apertura
  setTimeout(() => void syncNow().catch(() => {}), 1500);
  // alla chiusura (o quando l'app passa in secondo piano), se c'è qualcosa da inviare
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && status.dirty && status.state !== 'running') void syncNow().catch(() => {});
    // tornando all'app dopo un po' si prendono le novità degli altri dispositivi
    if (document.visibilityState === 'visible' && status.lastSync && Date.now() - status.lastSync > 10 * 60_000) void syncNow().catch(() => {});
  });
}

/** Testo breve per «ultima sincronizzazione». */
export function formatAgo(ts: number | null, now = Date.now()): string {
  if (!ts) return 'mai';
  const s = Math.round((now - ts) / 1000);
  if (s < 60) return 'adesso';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min fa`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} ${h === 1 ? 'ora' : 'ore'} fa`;
  return new Date(ts).toLocaleDateString('it-IT', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

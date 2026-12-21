/**
 * Motore di sincronizzazione.
 *
 * Il magazzino remoto (un repository GitHub privato) contiene:
 *   log/<ms>-<dispositivo>-<caso>.json.gz   "pacchetti di modifiche": i record cambiati su un dispositivo
 *   snapshot/<ms>-<dispositivo>.json.gz      copia completa che riassume i pacchetti più vecchi (compattazione)
 *   media/<sha256>                           file multimediali, uno per contenuto
 *
 * Una sincronizzazione:
 *   1. raccoglie i record modificati su questo dispositivo dall'ultima volta (updatedAt HLC > soglia);
 *   2. scarica la copia completa (se nuova) e i pacchetti non ancora applicati, e li unisce:
 *      per ogni record vince l'updatedAt più recente; la versione scartata di un contenuto modificato
 *      qui va nella tabella `conflicts` (recuperabile);
 *   3. scarica i file multimediali mancanti;
 *   4. carica in un solo commit atomico il proprio pacchetto e i file nuovi (o, se i pacchetti sono
 *      troppi, una nuova copia completa che li sostituisce). Se nel frattempo un altro dispositivo
 *      ha scritto, il commit viene rifiutato e si ricomincia dal punto 1.
 *
 * Un'interruzione in qualunque punto non perde dati: lo stato locale avanza solo dopo che il commit
 * è riuscito, e riapplicare un pacchetto già visto non cambia nulla.
 */
import { gunzipSync, gzipSync, strFromU8, strToU8 } from 'fflate';
import type { Table } from 'dexie';
import type { FlashcardDB } from '../db/db';
import type { Conflict, MediaFile } from '../db/types';
import { hlcReceive, newId } from '../db/hlc';
import { RemoteConflictError, type Remote, type RemoteChange, type RemoteFile } from './remote';

export const SYNC_TABLES = ['decks', 'notes', 'cards', 'revlog', 'presets', 'templates', 'media'] as const;
export type SyncTable = (typeof SYNC_TABLES)[number];
type Rec = { id: string; updatedAt: string; [k: string]: unknown };
type Payload = Partial<Record<SyncTable, Rec[]>>;

/** Tabelle il cui contenuto scritto dall'utente va conservato in caso di conflitto. */
const CONFLICT_TABLES = new Set<SyncTable>(['decks', 'notes', 'presets', 'templates']);
/** Oltre questo numero di pacchetti si scrive una nuova copia completa. */
export const COMPACT_AT = 60;
const CHUNK = 2000;

export interface SyncState {
  /** dispositivo a cui si riferisce lo stato (se cambia si ricarica tutto) */
  deviceId: string;
  /** ultimo updatedAt di questo dispositivo già inviato */
  watermark: string;
  /** pacchetti già applicati */
  applied: string[];
  /** copia completa già applicata */
  snapshot: string | null;
  lastSync: number | null;
}

export interface SyncResult {
  /** record ricevuti che hanno cambiato qualcosa */
  received: number;
  /** record inviati */
  sent: number;
  mediaUp: number;
  mediaDown: number;
  conflicts: number;
  compacted: boolean;
}

export interface SyncContext {
  db: FlashcardDB;
  deviceId: string;
  remote: Remote;
  onProgress?: (message: string) => void;
  /** soglia di compattazione (i test la abbassano) */
  compactAt?: number;
}

const STATE_KEY = 'syncState';

export async function loadSyncState(db: FlashcardDB, deviceId: string): Promise<SyncState> {
  const s = (await db.kv.get(STATE_KEY))?.value as SyncState | undefined;
  if (s && s.deviceId === deviceId) return s;
  // primo avvio della sync su questo dispositivo: va inviato tutto ciò che c'è
  return { deviceId, watermark: '', applied: s?.applied ?? [], snapshot: s?.snapshot ?? null, lastSync: s?.lastSync ?? null };
}

async function saveState(db: FlashcardDB, s: SyncState): Promise<void> {
  await db.kv.put({ key: STATE_KEY, value: s });
}

/** Dimentica lo stato (es. dopo aver cambiato repository): la prossima sync rimanda e riscarica tutto. */
export async function resetSyncState(db: FlashcardDB): Promise<void> {
  await db.kv.delete(STATE_KEY);
}

const table = (db: FlashcardDB, t: SyncTable) => db[t] as unknown as Table<Rec, string>;

/* ---------------- codifica ---------------- */

export function encodePayload(p: object): Uint8Array {
  return gzipSync(strToU8(JSON.stringify(p)), { level: 6 });
}

export function decodePayload<T = { data: Payload; includes?: string[] }>(bytes: Uint8Array): T {
  return JSON.parse(strFromU8(gunzipSync(bytes))) as T;
}

/** I file multimediali viaggiano a parte: nel pacchetto solo i dati descrittivi. */
function stripBlob(r: Rec): Rec {
  const { blob: _b, ...rest } = r as Rec & { blob?: unknown };
  return rest as Rec;
}

/* ---------------- raccolta delle modifiche locali ---------------- */

interface LocalChanges {
  data: Payload;
  count: number;
  /** nuova soglia da salvare se l'invio riesce */
  watermark: string;
  /** id dei record modificati qui (per riconoscere i conflitti) */
  dirty: Map<SyncTable, Map<string, Rec>>;
}

async function collectLocal(ctx: SyncContext, state: SyncState): Promise<LocalChanges> {
  const { db, deviceId } = ctx;
  const mine = (r: Rec) => state.watermark === '' || r.updatedAt.endsWith(`:${deviceId}`);
  const data: Payload = {};
  const dirty = new Map<SyncTable, Map<string, Rec>>();
  let watermark = state.watermark;
  let count = 0;
  // una sola transazione di lettura: vista coerente, nessuna modifica "a metà"
  await db.transaction('r', SYNC_TABLES.map((t) => db[t]), async () => {
    for (const t of SYNC_TABLES) {
      const rows = (await table(db, t).where('updatedAt').above(state.watermark).toArray()).filter(mine);
      if (!rows.length) continue;
      data[t] = rows.map(stripBlob);
      dirty.set(t, new Map(rows.map((r) => [r.id, r])));
      count += rows.length;
      for (const r of rows) if (r.updatedAt > watermark) watermark = r.updatedAt;
    }
  });
  return { data, count, watermark, dirty };
}

/* ---------------- unione ---------------- */

const comparable = (r: Rec) => JSON.stringify({ ...r, updatedAt: '' });

async function merge(ctx: SyncContext, payload: Payload, dirty: LocalChanges['dirty'], res: SyncResult): Promise<void> {
  const { db } = ctx;
  let newest = '';
  for (const t of SYNC_TABLES) {
    const rows = payload[t];
    if (!rows?.length) continue;
    const tb = table(db, t);
    for (let i = 0; i < rows.length; i += CHUNK) {
      const chunk = rows.slice(i, i + CHUNK);
      const conflicts: Conflict[] = [];
      await db.transaction('rw', tb, db.conflicts, async () => {
        const locals = await tb.bulkGet(chunk.map((r) => r.id));
        const put: Rec[] = [];
        chunk.forEach((r, j) => {
          if (r.updatedAt > newest) newest = r.updatedAt;
          const l = locals[j];
          const localEdit = dirty.get(t)?.get(r.id);
          if (!l || r.updatedAt > l.updatedAt) {
            // la modifica fatta qui ha perso: non va più inviata
            if (localEdit) dirty.get(t)!.delete(r.id);
            if (l && localEdit && CONFLICT_TABLES.has(t) && comparable(stripBlob(l)) !== comparable(r))
              conflicts.push({ id: newId(), table: t as Conflict['table'], recordId: l.id, record: l, at: Date.now(), winner: 'remote' });
            if (t === 'media') {
              const lm = l as unknown as MediaFile | undefined;
              put.push({ ...r, blob: lm && lm.hash === r.hash ? lm.blob : null });
            } else put.push(r);
          } else if (r.updatedAt < l.updatedAt && localEdit && CONFLICT_TABLES.has(t) && comparable(stripBlob(l)) !== comparable(r)) {
            conflicts.push({ id: newId(), table: t as Conflict['table'], recordId: r.id, record: r, at: Date.now(), winner: 'local' });
          }
        });
        if (put.length) await tb.bulkPut(put);
        if (conflicts.length) await db.conflicts.bulkAdd(conflicts);
        res.received += put.length;
        res.conflicts += conflicts.length;
      });
    }
  }
  if (newest) hlcReceive(newest);
}

/* ---------------- file multimediali ---------------- */

async function downloadMedia(ctx: SyncContext, remoteMedia: Map<string, RemoteFile>, res: SyncResult): Promise<void> {
  const { db } = ctx;
  const missing = await db.media.filter((m) => !m.blob && !m.deletedAt).toArray();
  for (const m of missing) {
    const f = remoteMedia.get(m.hash);
    if (!f) continue;
    ctx.onProgress?.(`Scaricamento di ${m.id}…`);
    const bytes = await ctx.remote.read(f);
    const blob = new Blob([bytes as BlobPart], { type: m.mime });
    // aggiorna solo se il record non è cambiato nel frattempo
    await db.transaction('rw', db.media, async () => {
      const cur = await db.media.get(m.id);
      if (cur && cur.hash === m.hash && !cur.blob) await db.media.put({ ...cur, blob });
    });
    res.mediaDown++;
  }
}

/* ---------------- sincronizzazione ---------------- */

const pad = (n: number) => String(n).padStart(15, '0');

export async function syncOnce(ctx: SyncContext): Promise<SyncResult> {
  const { db, deviceId, remote } = ctx;
  const res: SyncResult = { received: 0, sent: 0, mediaUp: 0, mediaDown: 0, conflicts: 0, compacted: false };

  for (let attempt = 0; attempt < 5; attempt++) {
    const state = await loadSyncState(db, deviceId);
    const local = await collectLocal(ctx, state);

    ctx.onProgress?.('Lettura delle modifiche remote…');
    const head = await remote.head();
    const logs = head.files.filter((f) => f.path.startsWith('log/')).sort((a, b) => a.path.localeCompare(b.path));
    const snaps = head.files.filter((f) => f.path.startsWith('snapshot/')).sort((a, b) => a.path.localeCompare(b.path));
    const remoteMedia = new Map(head.files.filter((f) => f.path.startsWith('media/')).map((f) => [f.path.slice(6), f]));
    const applied = new Set(state.applied);

    // copia completa nuova (scritta da una compattazione su un altro dispositivo)
    const snap = snaps.at(-1);
    if (snap && snap.path !== state.snapshot) {
      ctx.onProgress?.('Scaricamento della collezione…');
      const p = decodePayload(await remote.read(snap));
      await merge(ctx, p.data, local.dirty, res);
      for (const inc of p.includes ?? []) applied.add(inc);
      state.snapshot = snap.path;
    }
    const todo = logs.filter((l) => !applied.has(l.path));
    for (const [i, l] of todo.entries()) {
      ctx.onProgress?.(`Ricezione delle modifiche (${i + 1}/${todo.length})…`);
      await merge(ctx, decodePayload(await remote.read(l)).data, local.dirty, res);
      applied.add(l.path);
    }
    // ciò che è stato applicato resta applicato anche se l'invio non riesce
    const present = new Set(logs.map((l) => l.path));
    state.applied = [...applied].filter((p) => present.has(p));
    await saveState(db, state);

    await downloadMedia(ctx, remoteMedia, res);

    // ---- invio ----
    const changes: RemoteChange[] = [];
    const queued = new Set<string>();
    for (const r of local.dirty.get('media')?.values() ?? []) {
      const m = r as unknown as MediaFile;
      if (m.deletedAt || !m.blob || remoteMedia.has(m.hash) || queued.has(m.hash)) continue;
      changes.push({ path: `media/${m.hash}`, content: new Uint8Array(await m.blob.arrayBuffer()) });
      queued.add(m.hash);
    }

    const stamp = `${pad(Date.now())}-${deviceId}`;
    let logPath: string | null = null;
    let snapPath: string | null = null;
    if (logs.length + 1 > (ctx.compactAt ?? COMPACT_AT)) {
      // troppi pacchetti: una copia completa (questo dispositivo ora ha tutto) li sostituisce
      ctx.onProgress?.('Compattazione…');
      const full: Payload = {};
      for (const t of SYNC_TABLES) full[t] = (await table(db, t).toArray()).map(stripBlob);
      snapPath = `snapshot/${stamp}.json.gz`;
      changes.push({ path: snapPath, content: encodePayload({ v: 1, device: deviceId, data: full, includes: logs.map((l) => l.path) }) });
      for (const l of logs) changes.push({ path: l.path, content: null });
      for (const s of snaps) changes.push({ path: s.path, content: null });
    } else if ([...local.dirty.values()].some((m) => m.size)) {
      // solo i record modificati qui che non hanno perso contro una modifica più recente
      local.data = {};
      local.count = 0;
      for (const [t, m] of local.dirty) {
        if (!m.size) continue;
        local.data[t] = [...m.values()].map(stripBlob);
        local.count += m.size;
      }
      logPath = `log/${stamp}-${newId().slice(0, 6)}.json.gz`;
      changes.push({ path: logPath, content: encodePayload({ v: 1, device: deviceId, data: local.data }) });
    }

    if (!changes.length) {
      state.lastSync = Date.now();
      state.watermark = local.watermark;
      await saveState(db, state);
      return res;
    }
    ctx.onProgress?.('Invio delle modifiche…');
    try {
      await remote.commit(head.commit, changes, `Sincronizzazione da ${deviceId}`);
    } catch (e) {
      if (e instanceof RemoteConflictError) continue; // un altro dispositivo ha scritto: si riparte
      throw e;
    }
    state.watermark = local.watermark;
    state.lastSync = Date.now();
    if (snapPath) {
      state.snapshot = snapPath;
      state.applied = [];
      res.compacted = true;
    }
    if (logPath) state.applied = [...state.applied, logPath];
    await saveState(db, state);
    res.sent += local.count;
    res.mediaUp += queued.size;
    return res;
  }
  throw new Error('Il repository continua a cambiare: riprova tra poco.');
}

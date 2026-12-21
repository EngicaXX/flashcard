/**
 * Backup automatici sul dispositivo e ripristino da una data scelta.
 *
 * - Una volta al giorno (all'apertura o dopo una sincronizzazione) si salva una copia compressa
 *   della collezione nel database locale. Si tengono gli ultimi 14 e uno al mese per 6 mesi.
 * - Il ripristino rende la collezione identica al backup *come nuova modifica*: i record cambiati
 *   ricevono una marca temporale nuova, quelli che nel backup non c'erano vanno nel cestino.
 *   Così la sincronizzazione porta il ripristino anche sugli altri dispositivi.
 * - Prima di ripristinare si crea un backup dello stato attuale, per poter tornare indietro.
 * - I file multimediali non sono nei backup (non vengono mai cancellati davvero).
 */
import type { Table } from 'dexie';
import { db, DEFAULT_PRESET_ID } from '../db/db';
import { hlcNow, newId } from '../db/hlc';
import type { Backup, MediaFile } from '../db/types';
import { decodePayload, encodePayload, SYNC_TABLES, type SyncTable } from './engine';

type Rec = { id: string; updatedAt: string; deletedAt?: number | null; [k: string]: unknown };
export type CollectionData = Partial<Record<SyncTable, Rec[]>>;

const KEEP_RECENT = 14;
const KEEP_MONTHS = 6;
const DAY = 86_400_000;

async function dumpCollection(): Promise<CollectionData> {
  const data: CollectionData = {};
  await db.transaction('r', SYNC_TABLES.map((t) => db[t]), async () => {
    for (const t of SYNC_TABLES) {
      const rows = (await (db[t] as unknown as Table<Rec, string>).toArray()) as Rec[];
      data[t] = t === 'media' ? rows.map(({ blob: _b, ...r }) => r as Rec) : rows;
    }
  });
  return data;
}

export async function createBackup(reason: Backup['reason']): Promise<Backup> {
  const data = await dumpCollection();
  const live = (t: SyncTable) => (data[t] ?? []).filter((r) => !r.deletedAt).length;
  const bytes = encodePayload({ v: 1, at: Date.now(), data });
  const b: Backup = {
    id: newId(),
    at: Date.now(),
    reason,
    notes: live('notes'),
    cards: live('cards'),
    size: bytes.length,
    data: new Blob([bytes as BlobPart], { type: 'application/gzip' }),
  };
  await db.backups.add(b);
  return b;
}

/** Tiene gli ultimi backup e il primo di ogni mese recente; elimina gli altri. */
export async function pruneBackups(now = Date.now()): Promise<void> {
  const all = (await db.backups.orderBy('at').reverse().toArray()).filter((b) => b.reason === 'auto');
  const keep = new Set(all.slice(0, KEEP_RECENT).map((b) => b.id));
  const months = new Map<string, Backup>();
  for (const b of all) {
    if (now - b.at > KEEP_MONTHS * 31 * DAY) continue;
    const d = new Date(b.at);
    months.set(`${d.getFullYear()}-${d.getMonth()}`, b); // ordinati dal più recente: resta il più vecchio del mese
  }
  for (const b of months.values()) keep.add(b.id);
  const drop = all.filter((b) => !keep.has(b.id)).map((b) => b.id);
  // i backup manuali e "prima del ripristino" si tengono 60 giorni
  const oldManual = (await db.backups.toArray()).filter((b) => b.reason !== 'auto' && now - b.at > 60 * DAY).map((b) => b.id);
  await db.backups.bulkDelete([...drop, ...oldManual]);
}

/** Crea il backup del giorno se manca (chiamato all'avvio e dopo la sync). */
export async function maybeAutoBackup(now = Date.now()): Promise<boolean> {
  const last = await db.backups.orderBy('at').reverse().filter((b) => b.reason === 'auto').first();
  if (last && now - last.at < 20 * 3_600_000) return false;
  if ((await db.notes.count()) === 0) return false;
  await createBackup('auto');
  await pruneBackups(now);
  return true;
}

export async function readBackup(b: Backup): Promise<CollectionData> {
  return decodePayload<{ data: CollectionData }>(new Uint8Array(await b.data.arrayBuffer())).data;
}

/** Legge un file di collezione esportato (collezione.json dentro lo zip) o un backup scaricato. */
export function collectionFromJson(text: string): CollectionData {
  const j = JSON.parse(text) as Record<string, unknown>;
  const src = (j.data ?? j) as Record<string, unknown>;
  const out: CollectionData = {};
  for (const t of SYNC_TABLES) if (Array.isArray(src[t])) out[t] = src[t] as Rec[];
  if (!out.notes && !out.decks) throw new Error('Il file non contiene una collezione dell\'app.');
  return out;
}

const same = (a: Rec, b: Rec) => JSON.stringify({ ...a, updatedAt: '', blob: null }) === JSON.stringify({ ...b, updatedAt: '', blob: null });

export interface RestoreResult {
  changed: number;
  trashed: number;
}

/** Rende la collezione uguale a `data` (vedi commento in cima). */
export async function restoreCollection(data: CollectionData): Promise<RestoreResult> {
  await createBackup('prima del ripristino');
  const res: RestoreResult = { changed: 0, trashed: 0 };
  const now = Date.now();
  for (const t of SYNC_TABLES) {
    const tb = db[t] as unknown as Table<Rec, string>;
    const wanted = new Map((data[t] ?? []).map((r) => [r.id, r]));
    await db.transaction('rw', tb, async () => {
      const current = await tb.toArray();
      const put: Rec[] = [];
      for (const cur of current) {
        const w = wanted.get(cur.id);
        if (w) {
          if (!same(cur, w)) {
            put.push(t === 'media' ? { ...w, blob: (cur as unknown as MediaFile).hash === w.hash ? cur.blob : null, updatedAt: hlcNow() } : { ...w, updatedAt: hlcNow() });
            res.changed++;
          }
          wanted.delete(cur.id);
        } else if (!cur.deletedAt && t !== 'media' && cur.id !== DEFAULT_PRESET_ID) {
          // non c'era nel backup: nel cestino (recuperabile)
          put.push({ ...cur, deletedAt: now, trashBatch: `ripristino-${now}`, updatedAt: hlcNow() });
          res.trashed++;
        }
      }
      for (const w of wanted.values()) {
        put.push(t === 'media' ? { ...w, blob: null, updatedAt: hlcNow() } : { ...w, updatedAt: hlcNow() });
        res.changed++;
      }
      if (put.length) await tb.bulkPut(put);
    });
  }
  return res;
}

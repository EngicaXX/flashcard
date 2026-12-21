import { describe, expect, it, beforeEach } from 'vitest';
import { FlashcardDB, defaultPreset } from '../src/db/db';
import type { Card, Deck, MediaFile, Note } from '../src/db/types';
import { MemoryRemote } from '../src/sync/remote';
import { syncOnce, type SyncContext } from '../src/sync/engine';

let n = 0;
let remote: MemoryRemote;
let A: SyncContext;
let B: SyncContext;

const h = (ms: number, dev: string) => `${String(ms).padStart(15, '0')}:0000:${dev}`;

function device(name: string): SyncContext {
  const db = new FlashcardDB(`sync-${name}-${n++}`);
  return { db, deviceId: name, remote };
}

function deck(id: string, name: string, at: string): Deck {
  return { id, name, parentId: null, description: '', color: '', icon: '', presetId: null, collapsed: false, createdAt: 1, updatedAt: at, deletedAt: null, trashBatch: null };
}
function note(id: string, front: string, at: string): Note {
  return { id, type: 'basic', fields: { front, back: 'b' }, tags: [], personal: '', source: '', createdAt: 1, modifiedAt: 1, updatedAt: at, deletedAt: null, trashBatch: null };
}
function card(id: string, noteId: string, deckId: string, at: string, reps = 0): Card {
  return {
    id, noteId, ord: 0, deckId, state: 0, due: 0, newPosition: 1, stability: 0, difficulty: 0, interval: 0, ease: 2.5, reps, lapses: 0, step: 0,
    lastReview: null, suspended: false, buriedUntil: null, flag: 0, leech: false, updatedAt: at, deletedAt: null, trashBatch: null,
  };
}

async function dump(ctx: SyncContext) {
  const { db } = ctx;
  return {
    decks: (await db.decks.toArray()).sort((a, b) => a.id.localeCompare(b.id)),
    notes: (await db.notes.toArray()).sort((a, b) => a.id.localeCompare(b.id)),
    cards: (await db.cards.toArray()).sort((a, b) => a.id.localeCompare(b.id)),
    revlog: (await db.revlog.toArray()).sort((a, b) => a.id.localeCompare(b.id)),
  };
}

beforeEach(async () => {
  remote = new MemoryRemote();
  A = device('pc');
  B = device('tel');
  // stessi dati iniziali creati da entrambi (come al primo avvio)
  for (const d of [A, B]) await d.db.presets.put(defaultPreset());
});

describe('sincronizzazione', () => {
  it('porta i dati da un dispositivo all\'altro e unisce modifiche fatte offline', async () => {
    await A.db.decks.put(deck('d1', 'Storia', h(100, 'pc')));
    await A.db.notes.put(note('n1', 'Chi fu il primo re?', h(100, 'pc')));
    await A.db.cards.put(card('c1', 'n1', 'd1', h(100, 'pc')));
    let r = await syncOnce(A);
    expect(r.sent).toBe(4); // mazzo, nota, carta, preset predefinito
    r = await syncOnce(B);
    expect(r.received).toBe(3);
    expect((await B.db.notes.get('n1'))?.fields.front).toBe('Chi fu il primo re?');

    // offline: il telefono studia la carta, il computer corregge il testo
    await B.db.cards.put(card('c1', 'n1', 'd1', h(200, 'tel'), 1));
    await B.db.revlog.put({ id: 'r1', cardId: 'c1', ts: 200, rating: 3, stateBefore: 0, interval: 1, duration: 3000, updatedAt: h(200, 'tel') });
    await A.db.notes.put(note('n1', 'Chi fu il primo re di Roma?', h(210, 'pc')));
    await syncOnce(B);
    await syncOnce(A);
    await syncOnce(B);
    expect(await dump(A)).toEqual(await dump(B));
    expect((await A.db.cards.get('c1'))?.reps).toBe(1);
    expect((await B.db.notes.get('n1'))?.fields.front).toBe('Chi fu il primo re di Roma?');
    expect(await A.db.revlog.count()).toBe(1);
    expect(await A.db.conflicts.count()).toBe(0);
  });

  it('nessun commit se non è cambiato nulla', async () => {
    await A.db.decks.put(deck('d1', 'X', h(100, 'pc')));
    await syncOnce(A);
    const c = remote.commits;
    const r = await syncOnce(A);
    expect(remote.commits).toBe(c);
    expect(r).toMatchObject({ sent: 0, received: 0 });
  });

  it('conflitto: vince la modifica più recente, l\'altra resta recuperabile', async () => {
    await A.db.notes.put(note('n1', 'originale', h(100, 'pc')));
    await syncOnce(A);
    await syncOnce(B);
    await A.db.notes.put(note('n1', 'versione PC', h(300, 'pc')));
    await B.db.notes.put(note('n1', 'versione telefono', h(200, 'tel')));
    await syncOnce(B); // il telefono invia per primo la sua versione (più vecchia)
    await syncOnce(A); // il PC vince: la versione del telefono finisce tra i conflitti del PC
    await syncOnce(B); // il telefono riceve la versione del PC
    expect((await A.db.notes.get('n1'))?.fields.front).toBe('versione PC');
    expect((await B.db.notes.get('n1'))?.fields.front).toBe('versione PC');
    const ca = await A.db.conflicts.toArray();
    expect(ca).toHaveLength(1);
    expect(ca[0]).toMatchObject({ table: 'notes', recordId: 'n1', winner: 'local' });
    expect((ca[0].record as unknown as Note).fields.front).toBe('versione telefono');
  });

  it('conflitto al contrario: la modifica locale che perde non viene reinviata', async () => {
    await A.db.notes.put(note('n1', 'originale', h(100, 'pc')));
    await syncOnce(A);
    await syncOnce(B);
    await B.db.notes.put(note('n1', 'nuova dal telefono', h(300, 'tel')));
    await A.db.notes.put(note('n1', 'vecchia dal PC', h(200, 'pc')));
    await syncOnce(B);
    const r = await syncOnce(A);
    expect(r.sent).toBe(0);
    const ca = await A.db.conflicts.toArray();
    expect(ca).toHaveLength(1);
    expect(ca[0].winner).toBe('remote');
    expect((ca[0].record as unknown as Note).fields.front).toBe('vecchia dal PC');
    await syncOnce(B);
    expect(await B.db.conflicts.count()).toBe(0);
    expect((await B.db.notes.get('n1'))?.fields.front).toBe('nuova dal telefono');
  });

  it('immagini: caricate una volta, scaricate sull\'altro dispositivo', async () => {
    const blob = new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'image/png' });
    const m: MediaFile = { id: 'cuore.png', updatedAt: h(100, 'pc'), mime: 'image/png', size: 4, hash: 'abc123', blob };
    await A.db.media.put(m);
    await A.db.media.put({ ...m, id: 'copia.png' }); // stesso contenuto, stesso file remoto
    const r = await syncOnce(A);
    expect(r.mediaUp).toBe(1);
    expect([...remote.files.keys()].filter((k) => k.startsWith('media/'))).toEqual(['media/abc123']);
    const rb = await syncOnce(B);
    expect(rb.mediaDown).toBe(2);
    const got = await B.db.media.get('cuore.png');
    expect(new Uint8Array(await got!.blob!.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3, 4]));
  });

  it('sincronizzazione interrotta o concorrente: nessuna perdita, nessun doppione', async () => {
    await A.db.decks.put(deck('d1', 'A', h(100, 'pc')));
    remote.beforeCommit = () => {
      throw new Error('rete assente');
    };
    await expect(syncOnce(A)).rejects.toThrow('rete assente');
    remote.beforeCommit = undefined;
    await syncOnce(A);

    // il telefono scrive proprio mentre il PC sta per inviare: il PC riparte e unisce
    await B.db.decks.put(deck('d2', 'B', h(150, 'tel')));
    await A.db.decks.put(deck('d3', 'C', h(160, 'pc')));
    let once = true;
    remote.beforeCommit = async () => {
      if (!once) return;
      once = false;
      remote.beforeCommit = undefined;
      await syncOnce(B);
    };
    await syncOnce(A);
    await syncOnce(B);
    expect((await dump(A)).decks.map((d) => d.id)).toEqual(['d1', 'd2', 'd3']);
    expect(await dump(A)).toEqual(await dump(B));
  });

  it('compattazione: i pacchetti vecchi diventano una copia completa e un nuovo dispositivo la usa', async () => {
    A.compactAt = 4;
    B.compactAt = 4;
    for (let i = 0; i < 6; i++) {
      await A.db.decks.put(deck(`a${i}`, `A${i}`, h(100 + i, 'pc')));
      await syncOnce(A);
      await B.db.decks.put(deck(`b${i}`, `B${i}`, h(100 + i, 'tel')));
      await syncOnce(B);
    }
    const paths = [...remote.files.keys()];
    expect(paths.filter((p) => p.startsWith('snapshot/')).length).toBe(1);
    expect(paths.filter((p) => p.startsWith('log/')).length).toBeLessThan(4);
    const C = device('nuovo');
    await syncOnce(C);
    await syncOnce(A);
    expect((await dump(C)).decks).toEqual((await dump(A)).decks);
    expect((await dump(C)).decks).toHaveLength(12);
  });
});

import { _resetDbForTests } from '../src/db/db';
import { deviceId as thisDevice } from '../src/db/hlc';
import { createBackup, maybeAutoBackup, pruneBackups, readBackup, restoreCollection } from '../src/sync/backup';
import { linkCode, parseLinkCode } from '../src/sync/service';

describe('backup e ripristino', () => {
  it('ripristina la collezione di una data e la sincronizzazione la porta sull\'altro dispositivo', async () => {
    const gdb = _resetDbForTests(`backup-${n++}`);
    // il ripristino marca i record con l'id di questo dispositivo, come nell'app
    const P: SyncContext = { db: gdb, deviceId: thisDevice, remote };
    const pc = thisDevice;
    await gdb.decks.put(deck('d1', 'Storia', h(100, pc)));
    await gdb.notes.put(note('n1', 'versione buona', h(100, pc)));
    await gdb.cards.put(card('c1', 'n1', 'd1', h(100, pc), 5));
    const b = await createBackup('manuale');
    expect(b).toMatchObject({ notes: 1, cards: 1 });

    // poi qualcosa va storto: testo cambiato, progressi persi, un mazzo nuovo
    await gdb.notes.put(note('n1', 'versione rovinata', h(200, pc)));
    await gdb.cards.put(card('c1', 'n1', 'd1', h(200, pc), 0));
    await gdb.decks.put(deck('d2', 'Sbagliato', h(200, pc)));
    await syncOnce(P);
    await syncOnce(B);

    const r = await restoreCollection(await readBackup(b));
    expect(r).toEqual({ changed: 2, trashed: 1 });
    expect((await gdb.notes.get('n1'))?.fields.front).toBe('versione buona');
    expect((await gdb.cards.get('c1'))?.reps).toBe(5);
    expect((await gdb.decks.get('d2'))?.deletedAt).toBeTruthy();
    expect((await gdb.backups.toArray()).filter((x) => x.reason === 'prima del ripristino')).toHaveLength(1);

    await syncOnce(P);
    await syncOnce(B);
    expect((await B.db.notes.get('n1'))?.fields.front).toBe('versione buona');
    expect((await B.db.cards.get('c1'))?.reps).toBe(5);
    expect((await B.db.decks.get('d2'))?.deletedAt).toBeTruthy();
  });

  it('backup automatico una volta al giorno, con pulizia dei vecchi', async () => {
    const gdb = _resetDbForTests(`backup-${n++}`);
    await gdb.notes.put(note('n1', 'x', h(100, 'pc')));
    const day = 86_400_000;
    const t0 = new Date(2026, 0, 1, 12).getTime();
    expect(await maybeAutoBackup(t0)).toBe(true);
    expect(await maybeAutoBackup(t0 + 3_600_000)).toBe(false);
    // simula 100 giorni di backup
    const rows = Array.from({ length: 100 }, (_, i) => ({ id: `b${i}`, at: t0 + i * day, reason: 'auto' as const, notes: 1, cards: 1, size: 1, data: new Blob(['x']) }));
    await gdb.backups.bulkPut(rows);
    await pruneBackups(t0 + 100 * day);
    const left = await gdb.backups.count();
    expect(left).toBeGreaterThanOrEqual(14);
    expect(left).toBeLessThanOrEqual(14 + 5);
  });

  it('codice di collegamento', () => {
    const cfg = { owner: 'mario', repo: 'dati', token: 'github_pat_abc' };
    expect(parseLinkCode(`  ${linkCode(cfg)} `)).toEqual(cfg);
    expect(parseLinkCode('ciao')).toBeNull();
  });
});

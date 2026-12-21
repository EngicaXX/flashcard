/**
 * Il "magazzino remoto" della sincronizzazione, visto come un insieme di file con commit atomici
 * (come un repository git). L'implementazione reale è GitHub (github.ts); quella in memoria serve ai test.
 */

export interface RemoteFile {
  path: string;
  /** impronta del contenuto (sha del blob git) */
  sha: string;
}

export interface RemoteHead {
  /** id del commit corrente (null = repository vuoto) */
  commit: string | null;
  files: RemoteFile[];
}

export interface RemoteChange {
  path: string;
  /** null = elimina il file */
  content: Uint8Array | null;
}

export class RemoteConflictError extends Error {
  constructor() {
    super('Il repository è cambiato durante la sincronizzazione.');
  }
}

export interface Remote {
  head(): Promise<RemoteHead>;
  read(file: RemoteFile): Promise<Uint8Array>;
  /**
   * Applica le modifiche in un unico commit sopra `parent`.
   * Se nel frattempo qualcun altro ha scritto, lancia RemoteConflictError (nessuna modifica fatta).
   */
  commit(parent: string | null, changes: RemoteChange[], message: string): Promise<string>;
}

/* ---------------- implementazione in memoria (test) ---------------- */

async function shaOf(bytes: Uint8Array): Promise<string> {
  const d = await crypto.subtle.digest('SHA-1', bytes as BufferSource);
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export class MemoryRemote implements Remote {
  files = new Map<string, { sha: string; data: Uint8Array }>();
  commitId: string | null = null;
  commits = 0;
  /** se impostato, viene chiamato prima di ogni commit (per simulare interruzioni o scritture concorrenti) */
  beforeCommit?: () => Promise<void> | void;

  async head(): Promise<RemoteHead> {
    return { commit: this.commitId, files: [...this.files].map(([path, f]) => ({ path, sha: f.sha })) };
  }

  async read(file: RemoteFile): Promise<Uint8Array> {
    const f = this.files.get(file.path);
    if (!f || f.sha !== file.sha) throw new Error(`File non trovato: ${file.path}`);
    return f.data;
  }

  async commit(parent: string | null, changes: RemoteChange[]): Promise<string> {
    await this.beforeCommit?.();
    if (parent !== this.commitId) throw new RemoteConflictError();
    for (const c of changes) {
      if (c.content === null) this.files.delete(c.path);
      else this.files.set(c.path, { sha: await shaOf(c.content), data: c.content });
    }
    this.commitId = `c${++this.commits}`;
    return this.commitId;
  }
}

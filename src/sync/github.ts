/**
 * Magazzino remoto su un repository GitHub privato, tramite le API REST di GitHub
 * (gratuite, accessibili dal browser con un token personale "fine-grained" limitato a quel repository).
 *
 * Si usano le API "Git Data" (blob, tree, commit, ref): ogni sincronizzazione è un solo commit,
 * e l'aggiornamento del ramo senza "force" garantisce che due dispositivi non si sovrascrivano.
 */
import { RemoteConflictError, type Remote, type RemoteChange, type RemoteFile, type RemoteHead } from './remote';

export interface GitHubConfig {
  owner: string;
  repo: string;
  token: string;
  branch?: string;
}

export class SyncError extends Error {
  /** true = problema di configurazione (token, repository), non temporaneo */
  readonly config: boolean;
  constructor(message: string, config = false) {
    super(message);
    this.config = config;
  }
}

const API = 'https://api.github.com';

function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class GitHubRemote implements Remote {
  private trees = new Map<string, string>();
  private branch: string | null;
  /** momenti delle ultime richieste che creano contenuti (GitHub ne accetta circa 80 al minuto) */
  private writes: number[] = [];
  private readonly cfg: GitHubConfig;

  constructor(cfg: GitHubConfig) {
    this.cfg = cfg;
    this.branch = cfg.branch ?? null;
  }

  private async req(path: string, init: RequestInit & { raw?: boolean } = {}, attempt = 0): Promise<Response> {
    const { raw, ...rest } = init;
    let res: Response;
    try {
      res = await fetch(`${API}/repos/${this.cfg.owner}/${this.cfg.repo}${path}`, {
        ...rest,
        cache: 'no-store',
        headers: {
          Authorization: `Bearer ${this.cfg.token}`,
          Accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
          ...(rest.body ? { 'Content-Type': 'application/json' } : {}),
        },
      });
    } catch {
      throw new SyncError('Nessuna connessione a Internet (o GitHub non raggiungibile).');
    }
    if (res.ok) return res;
    // limiti di frequenza: attende e riprova
    if ((res.status === 403 || res.status === 429) && attempt < 3) {
      const after = Number(res.headers.get('retry-after'));
      const reset = Number(res.headers.get('x-ratelimit-reset'));
      if (after || res.headers.get('x-ratelimit-remaining') === '0') {
        const wait = after ? after * 1000 : Math.max(1000, reset * 1000 - Date.now());
        if (wait < 120_000) {
          await sleep(wait);
          return this.req(path, init, attempt + 1);
        }
        throw new SyncError('Troppe richieste a GitHub: riprova tra qualche minuto.');
      }
    }
    if (res.status >= 500 && attempt < 2) {
      await sleep(1500 * (attempt + 1));
      return this.req(path, init, attempt + 1);
    }
    return res;
  }

  private async json<T>(path: string, init: RequestInit = {}): Promise<T> {
    const res = await this.req(path, init);
    if (!res.ok) await this.fail(res);
    return (await res.json()) as T;
  }

  private async fail(res: Response): Promise<never> {
    let detail = '';
    try {
      detail = ((await res.json()) as { message?: string }).message ?? '';
    } catch {
      /* risposta non JSON */
    }
    if (res.status === 401) throw new SyncError('Il token di GitHub non è valido o è scaduto: creane uno nuovo (vedi SETUP.md).', true);
    if (res.status === 404) throw new SyncError(`Repository «${this.cfg.owner}/${this.cfg.repo}» non trovato, o il token non può accedervi.`, true);
    if (res.status === 403) throw new SyncError('Il token non ha il permesso di scrivere nel repository (serve «Contents: Read and write»).', true);
    throw new SyncError(`GitHub ha risposto con un errore (${res.status}${detail ? `: ${detail}` : ''}).`);
  }

  private async throttleWrite(): Promise<void> {
    const now = Date.now();
    this.writes = this.writes.filter((t) => now - t < 60_000);
    if (this.writes.length >= 70) await sleep(60_000 - (now - this.writes[0]) + 200);
    this.writes.push(Date.now());
  }

  /** Controlla accesso e permessi; restituisce informazioni sul repository. */
  async check(): Promise<{ private: boolean; branch: string; canWrite: boolean }> {
    const r = await this.json<{ private: boolean; default_branch: string; permissions?: { push?: boolean } }>('');
    this.branch ??= r.default_branch;
    return { private: r.private, branch: r.default_branch, canWrite: r.permissions?.push !== false };
  }

  private async getBranch(): Promise<string> {
    if (!this.branch) await this.check();
    return this.branch!;
  }

  async head(): Promise<RemoteHead> {
    const branch = await this.getBranch();
    const ref = await this.req(`/git/ref/heads/${encodeURIComponent(branch)}`);
    // 409 = repository vuoto, 404 = ramo non ancora creato
    if (ref.status === 409 || ref.status === 404) return { commit: null, files: [] };
    if (!ref.ok) await this.fail(ref);
    const commit = ((await ref.json()) as { object: { sha: string } }).object.sha;
    const c = await this.json<{ tree: { sha: string } }>(`/git/commits/${commit}`);
    this.trees.set(commit, c.tree.sha);
    const t = await this.json<{ tree: { path: string; type: string; sha: string }[]; truncated: boolean }>(`/git/trees/${c.tree.sha}?recursive=1`);
    if (t.truncated) throw new SyncError('Il repository contiene troppi file per essere letto in una volta.');
    return { commit, files: t.tree.filter((e) => e.type === 'blob').map((e) => ({ path: e.path, sha: e.sha })) };
  }

  async read(file: RemoteFile): Promise<Uint8Array> {
    const res = await this.req(`/git/blobs/${file.sha}`, { raw: true });
    if (!res.ok) await this.fail(res);
    return new Uint8Array(await res.arrayBuffer());
  }

  async commit(parent: string | null, changes: RemoteChange[], message: string): Promise<string> {
    const branch = await this.getBranch();
    if (!parent) {
      // repository vuoto: le API Git Data non funzionano finché non esiste un primo commit
      await this.throttleWrite();
      const res = await this.req(`/contents/LEGGIMI.md`, {
        method: 'PUT',
        body: JSON.stringify({
          message: 'Inizializza la sincronizzazione',
          branch,
          content: toBase64(new TextEncoder().encode('# Dati di Flashcard\n\nQuesto repository contiene i dati sincronizzati dell\'app. Non modificarlo a mano.\n')),
        }),
      });
      if (!res.ok && res.status !== 422) await this.fail(res);
      throw new RemoteConflictError(); // il motore rilegge lo stato e riprova
    }
    const entries: { path: string; mode: '100644'; type: 'blob'; sha: string | null }[] = [];
    for (const c of changes) {
      if (c.content === null) {
        entries.push({ path: c.path, mode: '100644', type: 'blob', sha: null });
        continue;
      }
      await this.throttleWrite();
      const b = await this.json<{ sha: string }>('/git/blobs', { method: 'POST', body: JSON.stringify({ content: toBase64(c.content), encoding: 'base64' }) });
      entries.push({ path: c.path, mode: '100644', type: 'blob', sha: b.sha });
    }
    let baseTree = this.trees.get(parent);
    if (!baseTree) baseTree = (await this.json<{ tree: { sha: string } }>(`/git/commits/${parent}`)).tree.sha;
    await this.throttleWrite();
    const tree = await this.json<{ sha: string }>('/git/trees', { method: 'POST', body: JSON.stringify({ base_tree: baseTree, tree: entries }) });
    await this.throttleWrite();
    const commit = await this.json<{ sha: string }>('/git/commits', { method: 'POST', body: JSON.stringify({ message, tree: tree.sha, parents: [parent] }) });
    const upd = await this.req(`/git/refs/heads/${encodeURIComponent(branch)}`, { method: 'PATCH', body: JSON.stringify({ sha: commit.sha, force: false }) });
    if (upd.status === 422 || upd.status === 409) throw new RemoteConflictError();
    if (!upd.ok) await this.fail(upd);
    this.trees.set(commit.sha, tree.sha);
    return commit.sha;
  }
}

/** Accetta «utente/repo», l'indirizzo https://github.com/utente/repo o …repo.git */
export function parseRepo(input: string): { owner: string; repo: string } | null {
  const m = /^(?:https?:\/\/github\.com\/)?([A-Za-z0-9-]+)\/([A-Za-z0-9._-]+?)(?:\.git)?\/?$/.exec(input.trim());
  return m ? { owner: m[1], repo: m[2] } : null;
}

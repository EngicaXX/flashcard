/**
 * GitHubRemote contro un finto server GitHub in memoria (stesse API REST usate dall'app).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FlashcardDB } from '../src/db/db';
import { GitHubRemote, parseRepo } from '../src/sync/github';
import { syncOnce } from '../src/sync/engine';

function fakeGitHub(opts: { empty?: boolean } = {}) {
  const blobs = new Map<string, Uint8Array>();
  const trees = new Map<string, Map<string, string>>();
  const commits = new Map<string, { tree: string; parent: string | null }>();
  let ref: string | null = null;
  let n = 0;
  const id = (p: string) => `${p}${++n}`.padEnd(40, '0');
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  const b64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  const commitFiles = (files: Map<string, string>, parent: string | null) => {
    const t = id('t');
    trees.set(t, files);
    const c = id('c');
    commits.set(c, { tree: t, parent });
    return c;
  };
  if (!opts.empty) {
    const sha = id('b');
    blobs.set(sha, new TextEncoder().encode('readme'));
    ref = commitFiles(new Map([['README.md', sha]]), null);
  }
  const calls: string[] = [];
  const fetchMock = vi.fn(async (url: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET';
    const path = url.replace('https://api.github.com/repos/io/dati', '');
    calls.push(`${method} ${path}`);
    if ((init.headers as Record<string, string>).Authorization !== 'Bearer tok') return json({ message: 'Bad credentials' }, 401);
    const body = init.body ? JSON.parse(init.body as string) : null;
    if (path === '') return json({ private: true, default_branch: 'main', permissions: { push: true } });
    if (path === '/git/ref/heads/main') return ref ? json({ object: { sha: ref } }) : json({ message: 'Git Repository is empty.' }, 409);
    let m = /^\/git\/commits\/(\w+)$/.exec(path);
    if (m) return json({ tree: { sha: commits.get(m[1])!.tree } });
    m = /^\/git\/trees\/(\w+)\?recursive=1$/.exec(path);
    if (m) return json({ truncated: false, tree: [...trees.get(m[1])!].map(([p, sha]) => ({ path: p, type: 'blob', sha })) });
    m = /^\/git\/blobs\/(\w+)$/.exec(path);
    if (m) return new Response(blobs.get(m[1]) as BodyInit);
    if (path === '/contents/LEGGIMI.md' && method === 'PUT') {
      const sha = id('b');
      blobs.set(sha, b64(body.content));
      ref = commitFiles(new Map([['LEGGIMI.md', sha]]), null);
      return json({}, 201);
    }
    if (path === '/git/blobs' && method === 'POST') {
      const sha = id('b');
      blobs.set(sha, b64(body.content));
      return json({ sha }, 201);
    }
    if (path === '/git/trees' && method === 'POST') {
      const files = new Map(trees.get(body.base_tree)!);
      for (const e of body.tree) e.sha === null ? files.delete(e.path) : files.set(e.path, e.sha);
      const t = id('t');
      trees.set(t, files);
      return json({ sha: t }, 201);
    }
    if (path === '/git/commits' && method === 'POST') {
      const c = id('c');
      commits.set(c, { tree: body.tree, parent: body.parents[0] });
      return json({ sha: c }, 201);
    }
    if (path === '/git/refs/heads/main' && method === 'PATCH') {
      if (commits.get(body.sha)!.parent !== ref) return json({ message: 'Update is not a fast forward' }, 422);
      ref = body.sha;
      return json({ object: { sha: ref } });
    }
    return json({ message: 'Not Found' }, 404);
  });
  vi.stubGlobal('fetch', fetchMock);
  return { calls, files: () => [...trees.get(commits.get(ref!)!.tree)!.keys()] };
}

afterEach(() => vi.unstubAllGlobals());

const h = (ms: number, dev: string) => `${String(ms).padStart(15, '0')}:0000:${dev}`;
let k = 0;

describe('GitHub', () => {
  it('riconosce gli indirizzi dei repository', () => {
    expect(parseRepo('mario/flashcard-dati')).toEqual({ owner: 'mario', repo: 'flashcard-dati' });
    expect(parseRepo('https://github.com/mario/flashcard-dati.git')).toEqual({ owner: 'mario', repo: 'flashcard-dati' });
    expect(parseRepo('non valido')).toBeNull();
  });

  it('sincronizza due dispositivi attraverso le API, anche partendo da un repository vuoto', async () => {
    const gh = fakeGitHub({ empty: true });
    const cfg = { owner: 'io', repo: 'dati', token: 'tok' };
    const A = { db: new FlashcardDB(`gh-a-${k++}`), deviceId: 'pc', remote: new GitHubRemote(cfg) };
    const B = { db: new FlashcardDB(`gh-b-${k++}`), deviceId: 'tel', remote: new GitHubRemote(cfg) };
    await A.db.decks.put({ id: 'd1', name: 'Storia', parentId: null, description: '', color: '', icon: '', presetId: null, collapsed: false, createdAt: 1, updatedAt: h(100, 'pc') });
    const img = new Blob([new Uint8Array([9, 8, 7])], { type: 'image/png' });
    await A.db.media.put({ id: 'a.png', updatedAt: h(100, 'pc'), mime: 'image/png', size: 3, hash: 'ff00', blob: img });
    const r = await syncOnce(A);
    expect(r).toMatchObject({ sent: 2, mediaUp: 1 });
    expect(gh.files().sort()[0]).toBe('LEGGIMI.md');
    expect(gh.files()).toContain('media/ff00');
    const rb = await syncOnce(B);
    expect(rb).toMatchObject({ received: 2, mediaDown: 1 });
    expect((await B.db.decks.get('d1'))?.name).toBe('Storia');
    expect(new Uint8Array(await (await B.db.media.get('a.png'))!.blob!.arrayBuffer())).toEqual(new Uint8Array([9, 8, 7]));
  });

  it('messaggi chiari per token sbagliato o repository inesistente', async () => {
    fakeGitHub();
    await expect(new GitHubRemote({ owner: 'io', repo: 'dati', token: 'sbagliato' }).check()).rejects.toThrow('non è valido');
    await expect(new GitHubRemote({ owner: 'io', repo: 'altro', token: 'tok' }).check()).rejects.toThrow('non trovato');
  });
});

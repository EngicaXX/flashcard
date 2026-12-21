/**
 * Raccolte di file da importare: file scelti o trascinati, archivi .zip, cartella di import.
 * Tutte diventano un "pacchetto" (percorso → file) da cui si leggono i .md e le immagini citate.
 */
import { unzipSync, zipSync, strToU8, type Zippable } from 'fflate';
import { getKV, setKV } from '../db/db';
import { parseCardFile } from './mdFormat';
import type { FileIssue, MediaResolver, SourcedCard } from './importer';

/* ---------------- tipi di file ---------------- */

const MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  svg: 'image/svg+xml',
  bmp: 'image/bmp',
  mp3: 'audio/mpeg',
  ogg: 'audio/ogg',
  oga: 'audio/ogg',
  opus: 'audio/ogg',
  wav: 'audio/wav',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  flac: 'audio/flac',
  weba: 'audio/webm',
  mp4: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  m4v: 'video/mp4',
  md: 'text/markdown',
  txt: 'text/plain',
  csv: 'text/csv',
  tsv: 'text/tab-separated-values',
};

export function mimeFromName(name: string): string {
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  return MIME[ext] ?? 'application/octet-stream';
}

/** Un pacchetto di file: percorso con "/" → contenuto (letto su richiesta). */
export interface Bundle {
  paths: string[];
  get(path: string): Promise<Blob | null>;
}

export const normPath = (p: string) =>
  p
    .replace(/\\/g, '/')
    .split('/')
    .reduce<string[]>((acc, part) => {
      if (!part || part === '.') return acc;
      if (part === '..') acc.pop();
      else acc.push(part);
      return acc;
    }, [])
    .join('/');

const dirOf = (p: string) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '');

export function bundleFromMap(map: Map<string, Blob>): Bundle {
  const norm = new Map<string, Blob>();
  for (const [k, v] of map) norm.set(normPath(k), v);
  return { paths: [...norm.keys()], get: async (p) => norm.get(normPath(p)) ?? null };
}

/** File scelti o trascinati (cartelle incluse, con il loro percorso relativo). */
export function bundleFromFiles(files: File[]): Bundle {
  const m = new Map<string, Blob>();
  for (const f of files) m.set((f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name, f);
  return bundleFromMap(m);
}

/** Contenuto di un .zip (le cartelle restano nei percorsi). */
export async function bundleFromZip(blob: Blob): Promise<Bundle> {
  const data = unzipSync(new Uint8Array(await blob.arrayBuffer()));
  const m = new Map<string, Blob>();
  for (const [path, bytes] of Object.entries(data)) {
    if (path.endsWith('/') || path.startsWith('__MACOSX/')) continue;
    m.set(path, new Blob([bytes as BlobPart], { type: mimeFromName(path) }));
  }
  return bundleFromMap(m);
}

/** Più pacchetti visti come uno solo (es. file .md + .zip trascinati insieme). */
export function mergeBundles(list: Bundle[]): Bundle {
  return {
    paths: list.flatMap((b) => b.paths),
    get: async (p) => {
      for (const b of list) {
        const r = await b.get(p);
        if (r) return r;
      }
      return null;
    },
  };
}

/** Risolve un'immagine citata: relativa al file .md, poi dalla radice, poi per solo nome (senza maiuscole). */
export function bundleResolver(bundle: Bundle): MediaResolver {
  const byBase = new Map<string, string>();
  for (const p of bundle.paths) byBase.set(p.split('/').pop()!.toLowerCase(), p);
  return async (fromFile, ref) => {
    const direct = (await bundle.get(normPath(`${dirOf(fromFile)}/${ref}`))) ?? (await bundle.get(ref));
    const hit = direct ?? (byBase.has(ref.split('/').pop()!.toLowerCase()) ? await bundle.get(byBase.get(ref.split('/').pop()!.toLowerCase())!) : null);
    if (!hit) return null;
    // il tipo serve per compressione e riproduzione
    return hit.type ? hit : new Blob([hit], { type: mimeFromName(ref) });
  };
}

export const isCardFile = (p: string) => /\.(md|markdown|txt)$/i.test(p) && !/(^|\/)(readme|formato_carte)\.md$/i.test(p);

/** Nome del mazzo predefinito per un file senza "mazzo:" (il nome del file). */
export const deckFromFileName = (p: string) =>
  (p.split('/').pop() ?? 'Importate')
    .replace(/\.(md|markdown|txt)$/i, '')
    .replace(/[_]+/g, ' ')
    .split(/\s+-\s+/)
    .map((x) => x.trim())
    .filter(Boolean)
    .join('::') || 'Importate';

/** Legge tutti i file di carte del pacchetto. */
export async function parseBundle(bundle: Bundle, only?: string[]): Promise<{ cards: SourcedCard[]; errors: FileIssue[]; files: number }> {
  const cards: SourcedCard[] = [];
  const errors: FileIssue[] = [];
  const paths = (only ?? bundle.paths).filter(isCardFile).sort();
  for (const path of paths) {
    const blob = await bundle.get(path);
    if (!blob) continue;
    const r = parseCardFile(await blob.text(), { defaultDeck: deckFromFileName(path) });
    for (const c of r.cards) cards.push({ ...c, file: path });
    for (const e of r.errors) errors.push({ file: path, ...e });
  }
  return { cards, errors, files: paths.length };
}

/* ---------------- zip in uscita ---------------- */

export async function makeZip(files: Map<string, Blob | string>): Promise<Blob> {
  const z: Zippable = {};
  for (const [path, v] of files) z[path] = typeof v === 'string' ? strToU8(v) : new Uint8Array(await v.arrayBuffer());
  return new Blob([zipSync(z, { level: 6 }) as BlobPart], { type: 'application/zip' });
}

/** Scarica un file generato dall'app. */
export function downloadBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/* ---------------- cartella di import (solo computer, Chrome/Edge) ---------------- */

type DirHandle = FileSystemDirectoryHandle & {
  values(): AsyncIterable<FileSystemHandle>;
  queryPermission(o: { mode: 'read' }): Promise<PermissionState>;
  requestPermission(o: { mode: 'read' }): Promise<PermissionState>;
};

export const folderSupported = () => typeof window !== 'undefined' && 'showDirectoryPicker' in window;

const FOLDER_KEY = 'importFolder';
const STATE_KEY = 'importFolderState';

export async function getImportFolder(): Promise<DirHandle | null> {
  return getKV<DirHandle | null>(FOLDER_KEY, null);
}

export async function chooseImportFolder(): Promise<DirHandle> {
  const h = (await (window as unknown as { showDirectoryPicker(o: object): Promise<DirHandle> }).showDirectoryPicker({ id: 'flashcard-import', mode: 'read' })) as DirHandle;
  await setKV(FOLDER_KEY, h);
  await setKV(STATE_KEY, {});
  return h;
}

export async function forgetImportFolder(): Promise<void> {
  await setKV(FOLDER_KEY, null);
  await setKV(STATE_KEY, {});
}

/** Chiede di nuovo il permesso di lettura (serve un clic dell'utente dopo il riavvio del browser). */
export async function ensureFolderPermission(h: DirHandle): Promise<boolean> {
  if ((await h.queryPermission({ mode: 'read' })) === 'granted') return true;
  return (await h.requestPermission({ mode: 'read' })) === 'granted';
}

async function walk(dir: DirHandle, prefix: string, out: Map<string, FileSystemFileHandle>, depth = 0): Promise<void> {
  if (depth > 8) return;
  for await (const entry of dir.values()) {
    if (entry.name.startsWith('.')) continue;
    const path = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.kind === 'file') out.set(path, entry as FileSystemFileHandle);
    else await walk(entry as DirHandle, path, out, depth + 1);
  }
}

export interface FolderScan {
  bundle: Bundle;
  /** file .md nuovi o modificati dall'ultimo import */
  changed: string[];
  total: number;
  /** firma dei file da salvare dopo l'import riuscito */
  state: Record<string, string>;
}

/** Legge la cartella e trova i file di carte nuovi o modificati. */
export async function scanImportFolder(h: DirHandle): Promise<FolderScan> {
  const handles = new Map<string, FileSystemFileHandle>();
  await walk(h, '', handles);
  const prev = await getKV<Record<string, string>>(STATE_KEY, {});
  const state: Record<string, string> = {};
  const changed: string[] = [];
  const cardFiles = [...handles.keys()].filter(isCardFile);
  for (const p of cardFiles) {
    const f = await handles.get(p)!.getFile();
    state[p] = `${f.lastModified}:${f.size}`;
    if (prev[p] !== state[p]) changed.push(p);
  }
  const bundle: Bundle = {
    paths: [...handles.keys()],
    get: async (p) => {
      const fh = handles.get(normPath(p));
      return fh ? fh.getFile() : null;
    },
  };
  return { bundle, changed, total: cardFiles.length, state };
}

export async function saveFolderState(state: Record<string, string>): Promise<void> {
  await setKV(STATE_KEY, state);
}

/**
 * File multimediali delle carte (immagini, audio, video) salvati nel database.
 * Le carte li citano per nome ("cuore.png"); qui si trasformano in URL locali.
 * Qui anche aggiunta, compressione e nomi univoci (editor e import).
 */
import { db, hlcNow } from '../db/db';

const urlCache = new Map<string, { key: string; url: string }>();

/** URL utilizzabile in <img src> per un file del database, o null se manca. */
export async function mediaUrl(name: string): Promise<string | null> {
  const row = (await db.media.get(name)) ?? (await findCaseInsensitive(name));
  if (!row || row.deletedAt || !row.blob) return null;
  const cached = urlCache.get(row.id);
  if (cached && cached.key === row.updatedAt) return cached.url;
  if (cached) URL.revokeObjectURL(cached.url);
  const url = URL.createObjectURL(row.blob!);
  urlCache.set(row.id, { key: row.updatedAt, url });
  return url;
}

async function findCaseInsensitive(name: string) {
  const lower = name.toLowerCase();
  const base = lower.split('/').pop()!;
  // prova prima il nome esatto senza distinzione maiuscole, poi solo il nome del file (senza cartelle)
  return (
    (await db.media.filter((m) => m.id.toLowerCase() === lower).first()) ??
    (await db.media.filter((m) => m.id.toLowerCase().split('/').pop() === base).first())
  );
}

/** Impronta SHA-256 esadecimale (usata per riconoscere file identici e per la sync). */
export async function sha256(blob: Blob): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// ---------------------------------------------------------------------------
// Aggiunta di file (editor, import)
// ---------------------------------------------------------------------------

const MIME_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/svg+xml': 'svg',
  'image/avif': 'avif',
  'audio/mpeg': 'mp3',
  'audio/mp4': 'm4a',
  'audio/ogg': 'ogg',
  'audio/wav': 'wav',
  'audio/webm': 'webm',
  'video/mp4': 'mp4',
  'video/webm': 'webm',
};

/** Soglie di compressione: sopra queste le foto vengono ridotte. */
export const MAX_IMAGE_SIDE = 1920;
export const COMPRESS_OVER_BYTES = 350 * 1024;

/** Nome di file sicuro: niente percorsi né caratteri strani, estensione coerente col tipo. */
export function safeFileName(name: string, mime: string): string {
  const base = (name.split(/[\\/]/).pop() || 'file')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\w.\-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[-.]+|[-.]+$/g, '')
    .toLowerCase();
  const ext = MIME_EXT[mime];
  const dot = base.lastIndexOf('.');
  const stem = (dot > 0 ? base.slice(0, dot) : base) || 'file';
  const curExt = dot > 0 ? base.slice(dot + 1) : '';
  return `${stem.slice(0, 60)}.${ext && curExt !== ext && !(ext === 'jpg' && curExt === 'jpeg') ? ext : curExt || ext || 'bin'}`;
}

/**
 * Riduce le immagini pesanti (foto dalla fotocamera, screenshot enormi).
 * GIF (animate) e SVG restano intatti; PNG piccoli restano PNG.
 * Restituisce il file originale se la compressione non conviene.
 */
export async function compressImage(blob: Blob): Promise<Blob> {
  const t = blob.type;
  if (!/^image\/(jpeg|png|webp|avif|bmp)$/.test(t)) return blob;
  if (typeof createImageBitmap !== 'function' || typeof document === 'undefined') return blob;
  let bmp: ImageBitmap;
  try {
    bmp = await createImageBitmap(blob);
  } catch {
    return blob;
  }
  const big = Math.max(bmp.width, bmp.height) > MAX_IMAGE_SIDE;
  if (!big && blob.size <= COMPRESS_OVER_BYTES) {
    bmp.close();
    return blob;
  }
  const scale = Math.min(1, MAX_IMAGE_SIDE / Math.max(bmp.width, bmp.height));
  const w = Math.round(bmp.width * scale);
  const h = Math.round(bmp.height * scale);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return blob;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bmp, 0, 0, w, h);
  bmp.close();
  // WebP mantiene la trasparenza ed è molto più leggero; JPEG come riserva
  const out =
    (await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/webp', 0.86))) ??
    (await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.86)));
  if (!out || out.type === 'image/png' || out.size >= blob.size) return blob;
  return out;
}

/**
 * Salva un file nel database e restituisce il nome da usare nelle carte.
 * File identici (stesso contenuto) non vengono duplicati; nomi già usati da file diversi ricevono un suffisso.
 */
export async function addMedia(file: Blob, name: string, opts: { compress?: boolean } = {}): Promise<string> {
  const blob = opts.compress === false ? file : await compressImage(file);
  const mime = blob.type || file.type || 'application/octet-stream';
  const hash = await sha256(blob);
  const same = await db.media.where('hash').equals(hash).first();
  if (same && !same.deletedAt) return same.id;
  const base = safeFileName(name, mime);
  const dot = base.lastIndexOf('.');
  let finalName = base;
  for (let i = 2; ; i++) {
    const existing = await db.media.get(finalName);
    if (!existing || existing.deletedAt || existing.hash === hash) break;
    finalName = `${base.slice(0, dot)}-${i}${base.slice(dot)}`;
  }
  await db.media.put({ id: finalName, updatedAt: hlcNow(), mime, size: blob.size, hash, blob, deletedAt: null });
  return finalName;
}

/** Testo Markdown da inserire nella carta per un file appena aggiunto (immagini, audio e video usano la stessa sintassi). */
export function mediaMarkdown(name: string): string {
  return `![](${name})`;
}

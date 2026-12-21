/**
 * Orologio ibrido logico (HLC) e identificativi.
 *
 * Un timestamp HLC è una stringa ordinabile lessicograficamente:
 *   "<ms a 15 cifre>:<contatore base36 a 4 cifre>:<id dispositivo>"
 * Confrontare due stringhe = confrontare i momenti delle modifiche, anche se
 * gli orologi dei dispositivi sono leggermente sfasati. Serve alla sync
 * ("vince la modifica più recente").
 */

const DEVICE_KEY = 'fc.deviceId';

function randomId(len = 16): string {
  const alphabet = '0123456789abcdefghijklmnopqrstuvwxyz';
  const bytes = new Uint8Array(len);
  crypto.getRandomValues(bytes);
  let s = '';
  for (const b of bytes) s += alphabet[b % 36];
  return s;
}

/** Nuovo identificativo casuale per un record. */
export function newId(): string {
  return randomId(16);
}

function loadDeviceId(): string {
  try {
    const existing = globalThis.localStorage?.getItem(DEVICE_KEY);
    if (existing) return existing;
    const id = randomId(8);
    globalThis.localStorage?.setItem(DEVICE_KEY, id);
    return id;
  } catch {
    return randomId(8);
  }
}

export const deviceId = loadDeviceId();

let lastMs = 0;
let counter = 0;

function format(ms: number, c: number, dev: string): string {
  return `${ms.toString().padStart(15, '0')}:${c.toString(36).padStart(4, '0')}:${dev}`;
}

export function parseHlc(h: string): { ms: number; c: number; dev: string } {
  const [ms, c, dev] = h.split(':');
  return { ms: Number(ms), c: parseInt(c, 36), dev };
}

/** Timestamp per una modifica locale. */
export function hlcNow(): string {
  const now = Date.now();
  if (now > lastMs) {
    lastMs = now;
    counter = 0;
  } else {
    counter++;
  }
  return format(lastMs, counter, deviceId);
}

/** Da chiamare quando arriva un timestamp remoto, per non restare "indietro". */
export function hlcReceive(remote: string): void {
  const r = parseHlc(remote);
  const now = Date.now();
  const maxMs = Math.max(now, lastMs, r.ms);
  if (maxMs === lastMs && maxMs === r.ms) counter = Math.max(counter, r.c) + 1;
  else if (maxMs === lastMs) counter++;
  else if (maxMs === r.ms) counter = r.c + 1;
  else counter = 0;
  lastMs = maxMs;
}

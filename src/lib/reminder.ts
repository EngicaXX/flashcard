/**
 * Promemoria giornaliero, senza server e senza costi.
 *
 * Limiti (annotati in DECISIONI.md): una vera notifica a un orario preciso richiederebbe un server
 * di push. Si usa invece la "sincronizzazione periodica" del browser (Chrome/Edge su Android con
 * l'app installata): il sistema sveglia l'app qualche volta al giorno e, dopo l'ora scelta, se oggi
 * non hai studiato, compare la notifica. Dove non è disponibile (iPhone, Firefox) resta il
 * promemoria dentro l'app: un avviso nella schermata principale.
 */
import { getSettings } from './settings';
import { studyDay } from './counts';

const CONFIG_CACHE = 'fc-config';
const CONFIG_URL = './__fc-reminder.json';

interface PeriodicSyncManager {
  register(tag: string, opts: { minInterval: number }): Promise<void>;
  unregister(tag: string): Promise<void>;
}
type RegWithSync = ServiceWorkerRegistration & { periodicSync?: PeriodicSyncManager };

export function dayKeyOf(ts: number, startHour: number): string {
  const x = new Date(ts - startHour * 3600000);
  return `${x.getFullYear()}-${x.getMonth() + 1}-${x.getDate()}`;
}

export function reminderSupport(): { notifications: boolean; background: boolean } {
  const notifications = typeof Notification !== 'undefined';
  const background = typeof ServiceWorkerRegistration !== 'undefined' && 'periodicSync' in ServiceWorkerRegistration.prototype;
  return { notifications, background };
}

/** Aggiorna la configurazione letta dal service worker (impostazioni, carte di oggi, ultimo studio). */
export async function syncReminderConfig(extra: { due?: number; studiedNow?: boolean } = {}): Promise<void> {
  if (typeof caches === 'undefined') return;
  try {
    const s = getSettings();
    const cache = await caches.open(CONFIG_CACHE);
    const old = await cache.match(CONFIG_URL).then((r) => (r ? r.json() : {})).catch(() => ({}));
    const cfg = {
      ...old,
      enabled: s.reminder.enabled,
      hour: s.reminder.hour,
      dayStartHour: s.dayStartHour,
      ...(extra.due != null ? { due: extra.due } : {}),
      ...(extra.studiedNow ? { lastStudied: dayKeyOf(Date.now(), s.dayStartHour) } : {}),
    };
    await cache.put(CONFIG_URL, new Response(JSON.stringify(cfg), { headers: { 'content-type': 'application/json' } }));
  } catch {
    /* non essenziale */
  }
}

/** Attiva o disattiva il promemoria. Restituisce un messaggio per l'utente. */
export async function setupReminder(enabled: boolean): Promise<string> {
  await syncReminderConfig();
  const reg = (await navigator.serviceWorker?.getRegistration?.()) as RegWithSync | undefined;
  if (!enabled) {
    await reg?.periodicSync?.unregister('fc-reminder').catch(() => {});
    return 'Promemoria disattivato.';
  }
  if (typeof Notification === 'undefined') return 'Questo browser non supporta le notifiche: vedrai il promemoria quando apri l’app.';
  const perm = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
  if (perm !== 'granted') return 'Notifiche non consentite: vedrai il promemoria quando apri l’app.';
  if (!reg?.periodicSync) return 'Notifiche in background non disponibili qui (servono Chrome su Android e l’app installata): vedrai il promemoria quando apri l’app.';
  try {
    await reg.periodicSync.register('fc-reminder', { minInterval: 3 * 3600 * 1000 });
    return 'Promemoria attivo: riceverai una notifica dopo l’ora scelta se non hai ancora studiato.';
  } catch {
    return 'Il browser non ha concesso le notifiche in background (installa l’app sulla Home): vedrai il promemoria quando apri l’app.';
  }
}

/** Avviso nella schermata principale: promemoria attivo, ora passata, carte da fare, oggi niente studio. */
export function shouldShowInAppReminder(due: number, lastStudyTs: number | null, now = Date.now()): boolean {
  const s = getSettings();
  if (!s.reminder.enabled || due === 0) return false;
  if (new Date(now).getHours() < s.reminder.hour) return false;
  return lastStudyTs == null || studyDay(lastStudyTs, s.dayStartHour) < studyDay(now, s.dayStartHour);
}

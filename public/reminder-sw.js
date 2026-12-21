/*
 * Promemoria giornaliero (aggiunto al service worker generato).
 * Funziona con la "sincronizzazione periodica in background" di Chrome su Android quando l'app
 * è installata sulla Home: il browser sveglia il service worker circa una volta ogni qualche ora
 * (a sua discrezione) e, se è passata l'ora scelta e oggi non hai ancora studiato, mostra una notifica.
 * Le impostazioni arrivano dall'app tramite la Cache Storage (il service worker non vede localStorage).
 */
const CONFIG_CACHE = 'fc-config';
const CONFIG_URL = './__fc-reminder.json';

async function readConfig() {
  try {
    const cache = await caches.open(CONFIG_CACHE);
    const res = await cache.match(CONFIG_URL);
    return res ? await res.json() : null;
  } catch {
    return null;
  }
}
async function writeConfig(cfg) {
  const cache = await caches.open(CONFIG_CACHE);
  await cache.put(CONFIG_URL, new Response(JSON.stringify(cfg), { headers: { 'content-type': 'application/json' } }));
}
function dayKey(d, startHour) {
  const x = new Date(d.getTime() - startHour * 3600000);
  return `${x.getFullYear()}-${x.getMonth() + 1}-${x.getDate()}`;
}

async function maybeNotify() {
  const cfg = await readConfig();
  if (!cfg || !cfg.enabled) return;
  const now = new Date();
  if (now.getHours() < cfg.hour) return;
  const today = dayKey(now, cfg.dayStartHour ?? 4);
  if (cfg.lastStudied === today || cfg.lastNotified === today) return;
  await self.registration.showNotification('È ora di ripassare', {
    body: cfg.due ? `Hai circa ${cfg.due} carte da studiare oggi.` : 'Qualche minuto di ripasso oggi?',
    icon: 'pwa-192x192.png',
    badge: 'pwa-64x64.png',
    tag: 'fc-reminder',
  });
  await writeConfig({ ...cfg, lastNotified: today });
}

self.addEventListener('periodicsync', (event) => {
  if (event.tag === 'fc-reminder') event.waitUntil(maybeNotify());
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const c of list) if ('focus' in c) return c.focus();
      return self.clients.openWindow('./');
    }),
  );
});

// Speichert die App und bereits angesehene Kartenteile für schlechten Empfang
const NAME = 'navi-v1', MAX = 600;

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(clients.claim()));

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  const eigen = url.origin === location.origin;
  const karte = url.hostname === 'tiles.openfreemap.org';
  if (e.request.method !== 'GET' || !(eigen || karte || url.hostname === 'cdn.jsdelivr.net')) return;
  // Feste Dateien zuerst aus dem Speicher, alles andere zuerst aus dem Netz
  const fest = url.hostname === 'cdn.jsdelivr.net' || (karte && /\.(pbf|png)$/.test(url.pathname));
  e.respondWith((async () => {
    const speicher = await caches.open(NAME);
    const alt = await speicher.match(e.request);
    if (fest && alt) return alt;
    try {
      const neu = await fetch(e.request);
      if (neu.ok || neu.type === 'opaque') {
        e.waitUntil(speicher.put(e.request, neu.clone()).then(async () => {
          const alle = await speicher.keys();
          const teile = alle.filter(a => a.url.endsWith('.pbf'));
          if (teile.length > MAX) await Promise.all(teile.slice(0, teile.length - MAX).map(a => speicher.delete(a)));
        }).catch(() => {}));
      }
      return neu;
    } catch (f) {
      if (alt) return alt;
      throw f;
    }
  })());
});

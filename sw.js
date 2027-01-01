/* Avisos al celular (OneSignal): sin esto no llegan las notificaciones */
try { importScripts('https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.sw.js'); } catch (e) {}

// Paradise Pop Corn — la página abre aunque no haya internet
// 1) Con internet: siempre muestra la versión más nueva y la guarda.
// 2) Sin internet: muestra la última versión guardada (con sus fotos).
const CACHE = 'paradise-v155';
const OFFLINE = './offline.html';
const FONT_HOSTS = ['fonts.googleapis.com', 'fonts.gstatic.com'];
const CORE = [
  './', './index.html', './club.html', './pops.html', './ruleta.html', './historia-pops.html',
  OFFLINE, './manifest.json', './apple-touch-icon.png', './icon-192.png', './icon-512.png',
  './icon-maskable-192.png', './icon-maskable-512.png', './og-image.jpg', './fz-co-luces.webp',
  // App Paradise Owner (modo dueño): abre aunque no haya internet
  './dueno.html', './manifest-dueno.json', './IMG_0476.png', './IMG_0477.png',
  './gerente.html',
  // Los álbumes (pesados) se guardan la primera vez que se abren, no al instalar
  // Reporte del jefe (abre desde la notificación, también sin internet)
  './reporte.html', './pops-aviso.png', './IMG_4911.webp', './IMG_4912.webp', './IMG_0949.webp', './IMG_0950.webp', './IMG_0951.webp', './img-bce868c739.webp', './IMG_0623.png', './IMG_0624.png', './IMG_0625.png'
];
const ASSET_RE = /(?:img-[0-9a-f]+|IMG_\d+|fz-[a-z-]+|icon-[a-z0-9-]+|apple-touch-icon)\.(?:webp|png|jpe?g)/g;
const NET_TIMEOUT = 6000; // con internet lento espera más antes de mostrar la copia guardada

function put(cache, url, res) {
  if (res && res.ok && !res.redirected) return cache.put(url, res.clone()).catch(() => {});
}

// Guarda una lista de archivos uno por uno (si alguno falla, los demás sí se guardan)
function saveAll(cache, urls) {
  return Promise.all(urls.map((u) =>
    fetch(new Request(u, { cache: 'reload' })).then((r) => put(cache, u, r)).catch(() => {})
  ));
}

// Lee las páginas y guarda todas las fotos que usan
function saveAssetsOf(cache, pages) {
  return Promise.all(pages.map((p) =>
    cache.match(p).then((r) => (r ? r.text() : '')).then((html) => {
      const found = [...new Set((html.match(ASSET_RE) || []))].map((f) => './' + f);
      return saveAll(cache, found);
    }).catch(() => {})
  ));
}

// Si algún archivo no se pudo bajar, copia el de la versión anterior (así nunca se queda sin copia)
function rescata(cache) {
  return caches.keys().then((keys) => Promise.all(CORE.map((u) => cache.match(u).then((hit) => {
    if (hit) return;
    return Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.open(k).then((c) => c.match(u))))
      .then((rs) => { const r = rs.find(Boolean); if (r) return cache.put(u, r); });
  })))).catch(() => {});
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => saveAll(cache, CORE).then(() => rescata(cache)).then(() => saveAssetsOf(cache, ['./index.html', './club.html'])))
      .then(() => self.skipWaiting())
  );
});

// La página le pasa la lista de sus fotos para guardarlas todas
self.addEventListener('message', (event) => {
  const d = event.data || {};
  if (d.t !== 'save' || !Array.isArray(d.u)) return;
  const urls = [...new Set(d.u)].filter((u) => u.startsWith(self.location.origin)).slice(0, 300);
  event.waitUntil(caches.open(CACHE).then((cache) => Promise.all(urls.map((u) =>
    cache.match(u, { ignoreSearch: true }).then((hit) => hit || fetch(u).then((r) => put(cache, u, r)).catch(() => {}))
  ))));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      // Solo borra las copias viejas si la nueva ya tiene las páginas principales
      .then((keys) => caches.open(CACHE).then((c) => Promise.all(['./club.html', './index.html'].map((u) => c.match(u))))
        .then((ok) => ok.every(Boolean) ? Promise.all(keys.filter((k) => k.startsWith('paradise-') && k !== CACHE).map((k) => caches.delete(k))) : null))
      .then(() => self.clients.claim())
  );
});

function cacheKey(url) {
  const u = new URL(url);
  u.search = '';
  u.hash = '';
  if (u.pathname.endsWith('/')) u.pathname += 'index.html';
  return u.href;
}

// Página: intenta internet (versión más nueva). Si no hay o tarda mucho, usa la guardada.
function page(event) {
  const req = event.request;
  const key = cacheKey(req.url);
  // Páginas pesadas (club, dueño, gerente): abren AL INSTANTE con la copia guardada
  // y la versión nueva se baja por detrás (con internet lento ya no se queda a medias).
  if (/\/(club|dueno|gerente)\.html$/.test(key)) {
    const bajar = fetch(req, { cache: 'no-cache' }).then((res) => {
      if (res && res.ok && !res.redirected) return caches.open(CACHE).then((c) => c.put(key, res.clone()).then(() => res));
      return res;
    });
    const firma = (r) => r ? [r.headers.get('etag'), r.headers.get('last-modified'), r.headers.get('content-length')].join('|') : '';
    return caches.open(CACHE).then((c) => c.match(key))
      .then((hit) => hit || caches.match(key, { ignoreSearch: true }))
      .then((hit) => {
        if (hit) {
          const vieja = firma(hit);
          // Si la versión de internet es distinta a la guardada, avisa a la página para que se recargue sola
          event.waitUntil(bajar.then((res) => {
            if (!res || !res.ok || firma(res) === vieja) return;
            return new Promise((ok) => setTimeout(ok, 400)).then(() => self.clients.matchAll({ type: 'window' })).then((cs) => cs.forEach((cl) => {
              if (cacheKey(cl.url) === key) cl.postMessage({ t: 'pp-nueva' });
            }));
          }).catch(() => {}));
          return hit;
        }
        return bajar.catch(() => caches.match(OFFLINE).then((h) => h || sinRed()));
      });
  }
  // La copia se saca EN CUANTO llega la página (antes de que el navegador la lea),
  // si no, la copia fallaba sin avisar y sin internet se quedaba la versión vieja.
  let copia = null;
  const net = fetch(req, { cache: 'no-cache' }).catch(() => fetch(req)).then((res) => {
    if (res && res.ok && !res.redirected) copia = res.clone();
    return res;
  });
  const saved = net.then(() => {
    if (!copia) return;
    return caches.open(CACHE).then((c) => c.put(key, copia).then(() => {
      if (/\/(index|club)\.html$/.test(key)) return saveAssetsOf(c, [key]);
    }));
  }).catch(() => {});
  event.waitUntil(saved);

  // Busca la página en TODAS las copias guardadas (por si la nueva no se alcanzó a guardar)
  const fromCache = () => caches.open(CACHE).then((c) => c.match(key))
    .then((hit) => hit || caches.match(key, { ignoreSearch: true }))
    .then((hit) => hit || caches.match(OFFLINE))
    .then((hit) => hit || sinRed());
  const timeout = new Promise((resolve) => setTimeout(resolve, NET_TIMEOUT));

  return Promise.race([net.then((r) => r || Promise.reject()), timeout.then(() => Promise.reject())])
    .catch(() => fromCache().then((hit) => hit || net))
    .catch(() => caches.match(OFFLINE).then((h) => h || sinRed()));
}

// Último recurso: nunca regresar una página vacía
function sinRed() {
  return new Response('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Sin internet</title><body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#1a0203;color:#fff1e6;font-family:system-ui;text-align:center;padding:24px"><div><div style="font-size:64px">🍿</div><h2>Sin internet</h2><p>Abre la app una vez con internet para que se guarde y vuelve a intentarlo.</p><button onclick="location.reload()" style="padding:12px 20px;border:0;border-radius:99px;background:#ffc83d;font-weight:800">Reintentar</button></div>', { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
}

// Fotos y archivos: muestra la copia guardada al instante y la actualiza por detrás
function staleWhileRevalidate(event) {
  const req = event.request;
  return caches.open(CACHE).then((cache) =>
    cache.match(req, { ignoreSearch: true }).then((hit) => {
      const update = fetch(req).then((res) => { put(cache, req, res); return res; });
      if (hit) {
        event.waitUntil(update.catch(() => {}));
        return hit;
      }
      return update;
    })
  );
}

function cacheFirst(req) {
  return caches.open(CACHE).then((cache) =>
    cache.match(req).then((hit) => {
      if (hit) return hit;
      return fetch(req).then((res) => {
        if (res && (res.ok || res.type === 'opaque')) cache.put(req, res.clone());
        return res;
      });
    })
  );
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  if (req.mode === 'navigate') {
    event.respondWith(page(event));
    return;
  }

  if (url.origin === self.location.origin && /\.(webp|png|jpe?g|json|svg|ico|js|css|html)$/.test(url.pathname) && !/\/sw\.js$/.test(url.pathname)) {
    event.respondWith(staleWhileRevalidate(event).catch(() => fetch(req)));
    return;
  }

  if (FONT_HOSTS.includes(url.hostname)) {
    event.respondWith(cacheFirst(req).catch(() => caches.match(req)));
  }
});

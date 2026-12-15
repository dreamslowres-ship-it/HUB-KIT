/* Box20 Service Worker (./Worker/sw.js) */
const HUB_SHELL_CACHE = 'box20-shell-v1';
const CATALOG_CACHE = 'box20-catalog-v1';
const APPS_CACHE = 'box20-apps-v1';

const VALID_CACHES = new Set([HUB_SHELL_CACHE, CATALOG_CACHE, APPS_CACHE]);

const SHELL_FILES = [
  './',
  './index.html',
  './hub.js',
  './Worker/manifest.webmanifest',
  './Worker/pwa-icon-192.webp'
];

function getScopeInfo() {
  const scopeUrl = new URL('./', self.registration.scope);
  return {
    origin: scopeUrl.origin,
    href: scopeUrl.href,
    path: scopeUrl.pathname
  };
}

function getRelPath(urlObj, scopePath) {
  if (!urlObj.pathname.startsWith(scopePath)) return null;
  return urlObj.pathname.slice(scopePath.length);
}

async function precacheShell() {
  const cache = await caches.open(HUB_SHELL_CACHE);
  const { href } = getScopeInfo();
  await Promise.allSettled(
    SHELL_FILES.map(async (rel) => {
      const target = new URL(rel, href).href;
      const res = await fetch(target, { cache: 'no-cache' });
      if (res && res.status === 200) {
        await cache.put(target, res);
      }
    })
  );
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    precacheShell().then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys.map((k) => (VALID_CACHES.has(k) ? null : caches.delete(k)))
      );
      await self.clients.claim();
    })()
  );
});

/* ---------- Mensajes desde Box20 (hub.js) ---------- */
self.addEventListener('message', (event) => {
  const data = event.data || {};
  const port = event.ports && event.ports[0];

  if (data.type === 'SKIP_WAITING') {
    self.skipWaiting();
    return;
  }

  if (data.type === 'CLEAR_HUB_ONLY') {
    event.waitUntil(
      Promise.all([
        caches.delete(HUB_SHELL_CACHE),
        caches.delete(CATALOG_CACHE)
      ]).then(() => {
        if (port) port.postMessage({ ok: true });
      })
    );
    return;
  }

  if (data.type === 'CLEAR_CACHES') {
    event.waitUntil(
      caches.keys()
        .then((keys) => Promise.all(keys.map((k) => caches.delete(k))))
        .then(() => {
          if (port) port.postMessage({ ok: true });
        })
    );
    return;
  }

  if (data.type === 'REFRESH_HUB_SHELL') {
    event.waitUntil(
      precacheShell().then(() => {
        if (port) port.postMessage({ ok: true });
      })
    );
    return;
  }

  if (data.type === 'PURGE_APP_CACHE') {
    event.waitUntil(
      (async () => {
        const folder = String(data.folder || '').replace(/^\/+|\/+$/g, '');
        if (!folder) {
          if (port) port.postMessage({ ok: false });
          return;
        }
        const { href } = getScopeInfo();
        const folderPrefix = new URL(folder + '/', href).href.toLowerCase();
        const cache = await caches.open(APPS_CACHE);
        const reqs = await cache.keys();
        await Promise.all(
          reqs.map((req) => {
            const u = req.url.toLowerCase();
            if (u.startsWith(folderPrefix)) {
              return cache.delete(req);
            }
            return null;
          })
        );
        if (port) port.postMessage({ ok: true, folder });
      })()
    );
    return;
  }

  if (data.type === 'PURGE_ORPHAN_APPS') {
    event.waitUntil(
      (async () => {
        const list = Array.isArray(data.activeFolders) ? data.activeFolders : [];
        const { href } = getScopeInfo();
        const prefixes = list
          .map((f) => String(f || '').replace(/^\/+|\/+$/g, ''))
          .filter(Boolean)
          .map((f) => new URL(f + '/', href).href.toLowerCase());
        const hubRoot = new URL('Hub/', href).href.toLowerCase();
        const cache = await caches.open(APPS_CACHE);
        const reqs = await cache.keys();
        await Promise.all(
          reqs.map((req) => {
            const u = req.url.toLowerCase();
            if (!u.startsWith(hubRoot)) return null;
            const keep = prefixes.some((p) => u.startsWith(p));
            return keep ? null : cache.delete(req);
          })
        );
        if (port) port.postMessage({ ok: true });
      })()
    );
    return;
  }

  if (data.type === 'GET_CACHED_APPS') {
    event.waitUntil(
      (async () => {
        const { path } = getScopeInfo();
        const cache = await caches.open(APPS_CACHE);
        const reqs = await cache.keys();
        const folders = new Set();

        reqs.forEach((req) => {
          const urlObj = new URL(req.url);
          const rel = getRelPath(urlObj, path);
          if (!rel || !/^hub\//i.test(rel)) return;
          const parts = rel.split('/');
          if (parts.length < 3) return;
          parts.pop();
          while (parts.length >= 2) {
            folders.add(parts.join('/'));
            parts.pop();
          }
        });

        if (port) port.postMessage({ folders: [...folders] });
      })()
    );
  }
});

/* ---------- Estrategias de Fetch ---------- */
async function networkFirstCatalog(request, cleanUrl) {
  const cache = await caches.open(CATALOG_CACHE);
  try {
    const res = await fetch(request, { cache: 'no-cache' });
    if (res && res.status === 200) {
      await cache.put(cleanUrl, res.clone());
    }
    return res;
  } catch {
    const cached = await cache.match(cleanUrl);
    if (cached) return cached;
    return new Response(JSON.stringify({ offline: true, error: 'Sin caché previa' }), {
      status: 503,
      headers: { 'Content-Type': 'application/json' }
    });
  }
}

async function cacheFirstApp(request) {
  const cache = await caches.open(APPS_CACHE);
  const cached = await cache.match(request, { ignoreSearch: true });
  if (cached) return cached;

  try {
    const res = await fetch(request, { cache: 'no-cache' });
    if (res && res.status === 200 && res.type === 'basic') {
      await cache.put(request, res.clone());
    }
    return res;
  } catch {
    if (request.mode === 'navigate' || (request.headers.get('accept') || '').includes('text/html')) {
      return new Response(
        '<!DOCTYPE html><meta charset="utf-8"><body style="background:#0d0d0f;color:#efefef;font-family:system-ui;display:grid;place-items:center;height:100vh;margin:0;text-align:center;padding:20px;"><div><h3 style="margin:0 0 8px;">Sin conexión</h3><p style="color:#9e9ea7;font-size:13px;margin:0;">Esta app aún no está guardada para uso offline. Ábrela una vez con internet.</p></div></body>',
        { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
      );
    }
    return new Response('', { status: 504 });
  }
}

async function cacheFirstShell(request, isNav) {
  const cache = await caches.open(HUB_SHELL_CACHE);
  const { href } = getScopeInfo();
  const cached = await cache.match(request, { ignoreSearch: true });
  if (cached) return cached;

  if (isNav) {
    const indexCached = await cache.match(new URL('./index.html', href).href);
    if (indexCached) return indexCached;
  }

  try {
    const res = await fetch(request);
    if (res && res.status === 200 && res.type === 'basic') {
      await cache.put(request, res.clone());
    }
    return res;
  } catch {
    if (isNav) {
      const indexCached = await cache.match(new URL('./index.html', href).href);
      if (indexCached) return indexCached;
    }
    return new Response('', { status: 504 });
  }
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  const { origin, href, path } = getScopeInfo();
  if (url.origin !== origin) return;

  const rel = getRelPath(url, path);
  if (rel === null) return;

  if (rel === 'hub_version.json' || rel === 'hub_apps_data.json') {
    const cleanUrl = new URL('./' + rel, href).href;
    event.respondWith(networkFirstCatalog(req, cleanUrl));
    return;
  }

  if (/^hub\//i.test(rel)) {
    event.respondWith(cacheFirstApp(req));
    return;
  }

  const isNav = req.mode === 'navigate' || rel === '' || rel === 'index.html';
  event.respondWith(cacheFirstShell(req, isNav));
});
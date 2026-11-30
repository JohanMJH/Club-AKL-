const CACHE_NAME = 'club-akl-shell-v9.4';
const DATA_CACHE_NAME = 'club-akl-materials-v9.4';

const APP_SHELL_ASSETS = [
  './',
  './index.html',
  './styles.css?v=9.4',
  './config.js?v=9.4',
  './data.js?v=9.4',
  './app.js?v=9.4',
  './manifest.webmanifest?v=9.4',
  './assets/logo-akl.png',
  './assets/logo-akl.svg'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL_ASSETS))
      .catch(() => {})
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  const keepCaches = new Set([CACHE_NAME, DATA_CACHE_NAME]);
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => !keepCaches.has(k)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);

  // JANGAN PERNAH men-cache endpoint autentikasi, kuis harian anti-cheat, atau fungsi server
  if (
    url.pathname.includes('/auth/v1/') ||
    url.pathname.includes('/functions/v1/') ||
    url.pathname.startsWith('/api/quiz/') ||
    url.pathname.includes('/rpc/get_or_start_daily_quiz') ||
    url.pathname.includes('/rpc/save_quiz_draft_answers') ||
    url.pathname.includes('/rpc/submit_daily_quiz') ||
    url.pathname.includes('/rpc/admin_set_competition_team') ||
    url.pathname.includes('/rpc/get_server_time')
  ) {
    return;
  }

  // Stale-While-Revalidate untuk konten materi belajar Supabase (agar tetap terbaca saat offline)
  if (url.pathname.includes('/rest/v1/learning_modules')) {
    event.respondWith(
      caches.open(DATA_CACHE_NAME).then(async (cache) => {
        const cached = await cache.match(req);
        const networkPromise = fetch(req)
          .then((res) => {
            if (res && res.ok) {
              cache.put(req, res.clone()).catch(() => {});
            }
            return res;
          })
          .catch(() => cached);
        return cached || networkPromise;
      })
    );
    return;
  }

  // Navigasi SPA (/, /materi, /kuis, /peringkat, /profil): Network-First dengan fallback App Shell offline
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put('./index.html', clone)).catch(() => {});
          return res;
        })
        .catch(async () => {
          const cache = await caches.open(CACHE_NAME);
          return (await cache.match('./index.html', { ignoreSearch: true })) || Response.error();
        })
    );
    return;
  }

  // Aset Statis Same-Origin (CSS, JS, Gambar, Manifest): Stale-While-Revalidate
  if (url.origin === self.location.origin) {
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        const cached = await cache.match(req);
        const fetchPromise = fetch(req)
          .then((networkRes) => {
            if (networkRes && networkRes.ok) {
              cache.put(req, networkRes.clone()).catch(() => {});
            }
            return networkRes;
          })
          .catch(() => cached || cache.match(req, { ignoreSearch: true }));
        return cached || fetchPromise;
      })
    );
  }
});

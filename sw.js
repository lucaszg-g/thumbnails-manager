const CACHE = 'thumbs-studio-v23';
const SHELL = [
  '/',
  '/index.html',
  '/src/app.js',
  '/src/queue.js',
  '/src/reports.js',
  '/src/report-data.js',
  '/src/automation.js',
  '/src/alert-data.js',
  '/src/tools.js',
  '/src/ui.js',
  '/src/workspace.js',
  '/src/calendar-settings.js',
  '/src/integrations.js',
  '/src/notifications.js',
  '/src/price-editor.js',
  '/src/workspace.css',
  '/src/model.js',
  '/src/storage.js',
  '/src/sync.js',
  '/src/style.css',
  '/manifest.webmanifest',
  '/icons/icon.svg',
  '/icons/sharps.png',
  '/icons/ohero.png',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
];
self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL)));
});
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith('thumbs-studio-') && k !== CACHE)
            .map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  // Never cache private API responses, uploads or third-party requests.
  if (
    event.request.method !== 'GET' ||
    url.origin !== self.location.origin ||
    url.pathname.startsWith('/api/')
  )
    return;
  if (!SHELL.includes(url.pathname)) return;
  event.respondWith(
    fetch(event.request)
      .then((response) => {
        if (response.ok) {
          const copy = response.clone();
          event.waitUntil(caches.open(CACHE).then((cache) => cache.put(event.request, copy)));
        }
        return response;
      })
      .catch(() =>
        caches
          .match(event.request)
          .then(
            (response) =>
              response ||
              new Response('Abra o app online uma vez antes de usar offline.', { status: 503 }),
          ),
      ),
  );
});

self.addEventListener('push', (event) => {
  if (!event.data) return;
  const { id, title, body, url } = event.data.json();
  event.waitUntil(
    self.registration.showNotification(title, {
      tag: id,
      body,
      data: { url },
      icon: '/icons/icon-192.png',
      badge: '/icons/icon-192.png',
    }),
  );
});
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const allowed = ['/#thumbnails', '/#reports', '/#finance', '/#settings'];
  const url = event.notification.data?.url;
  event.waitUntil(clients.openWindow(allowed.includes(url) ? url : '/#thumbnails'));
});

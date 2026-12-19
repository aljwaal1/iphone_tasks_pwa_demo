'use strict';

const CACHE_NAME = 'iphone-tasks-pwa-v22-ios-quick-capture';
const CALENDAR_EXPORT_CACHE = 'iphone-tasks-calendar-exports-v3';
const APP_SHELL = [
  './', './index.html','./explapp-base.v1.css', './styles.css', './app.js', './app-state.js', './app-ui.js',
  './app-services.js', './core.js', './agenda.js',
  './manifest.webmanifest', './icon-192.png', './icon-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys
    .filter((key) => key.startsWith('iphone-tasks-pwa-') && key !== CACHE_NAME)
    .map((key) => caches.delete(key)))).then(() => self.clients.claim()));
});

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting();
});

async function networkFirst(request, fallback) {
  try {
    const response = await fetch(request, { cache: 'no-store' });
    if (response.ok) {
      const cache = await caches.open(CACHE_NAME);
      await cache.put(request, response.clone());
    }
    return response;
  } catch (error) {
    return (await caches.match(request)) || (fallback ? await caches.match(fallback) : Response.error());
  }
}

async function calendarExportResponse(request) {
  const cache = await caches.open(CALENDAR_EXPORT_CACHE);
  const response = await cache.match(request, { ignoreVary: true });
  if (response) return response;
  return new Response('انتهت صلاحية ملف التقويم. ارجع إلى التطبيق وأنشئه مرة أخرى.', {
    status: 404,
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }
  });
}

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.endsWith('.ics')) {
    event.respondWith(calendarExportResponse(event.request));
    return;
  }
  if (event.request.mode === 'navigate') {
    event.respondWith(networkFirst(event.request, './index.html'));
    return;
  }
  event.respondWith(networkFirst(event.request));
});

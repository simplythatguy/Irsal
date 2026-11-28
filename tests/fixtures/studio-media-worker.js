/* Local browser-test transport only. Temporarily serve from the local public
 * root, unregister after verification, and remove before any build. */
const media = new Map();
const failures = new Set();
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) =>
  event.waitUntil(self.clients.claim()),
);
self.addEventListener('message', (event) => {
  const value = event.data;
  if (!value || !/^[a-f0-9-]{36}$/i.test(value.id ?? '')) return;
  if (value.blob instanceof Blob) media.set(value.id, value.blob);
  if (value.fail === true) failures.add(value.id);
  if (value.fail === false) failures.delete(value.id);
  event.ports[0]?.postMessage({ stored: media.has(value.id) });
});
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  const id = /^\/api\/assets\/([a-f0-9-]{36})$/i.exec(url.pathname)?.[1];
  if (url.origin !== self.location.origin || !id || !media.has(id)) return;
  event.respondWith(
    Promise.resolve(
      failures.has(id)
        ? new Response('Simulated preview failure', { status: 503 })
        : new Response(media.get(id), {
            headers: {
              'Content-Type': 'image/jpeg',
              'Cache-Control': 'no-store',
            },
          }),
    ),
  );
});

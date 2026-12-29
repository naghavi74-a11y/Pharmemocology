// The newest version first; without internet the last one that was loaded.
const NAME = "pharmemo";
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(NAME), key = u.origin + u.pathname;
    const net = fetch(key, { cache: "no-cache" }).then((r) => { if (r.ok) cache.put(key, r.clone()); return r; });
    net.catch(() => {});
    // A line that is there but does not answer must not hold up the start.
    const slow = new Promise((done) => setTimeout(done, 6000)).then(() => cache.match(key));
    try { return (await Promise.race([net, slow])) || (await net); } catch { return (await cache.match(key)) || Response.error(); }
  })());
});

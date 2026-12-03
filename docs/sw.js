// Meridian service worker.
// - App files (versioned with ?v=N, plus fonts, map shapes and the OCR engine): served from the cache at once,
//   refreshed in the background. A new version gets a new cache name, so updates still arrive.
// - The page itself and data/*.json: network first, but if the network is slow (over 2.5 s) or down, the cached copy.
const C = "insider-ia-v46";
self.addEventListener("install", (e) => { self.skipWaiting(); e.waitUntil(caches.open(C).then((c) => c.addAll(["./", "index.html", "app.js?v=46", "geo/states.json", "manifest.json?v=46"]).catch(() => {}))); });
self.addEventListener("activate", (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== C).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
const put = (req, r) => { if (r && r.ok) { const copy = r.clone(); caches.open(C).then((c) => c.put(req, copy)); } return r; };
self.addEventListener("fetch", (e) => {
  const req = e.request, u = new URL(req.url);
  if (req.method !== "GET") return;
  if (u.searchParams.has("vcheck")) { e.respondWith(fetch(req, { cache: "no-store" }).catch(() => Response.error())); return; }
  const isData = u.origin === location.origin && /\/data\//.test(u.pathname);
  const fresh = req.mode === "navigate" || isData;
  if (fresh) {
    e.respondWith(new Promise((done) => {
      let settled = false;
      const key = isData ? u.origin + u.pathname : req;
      const net = fetch(req, { cache: "no-store" }).then((r) => put(key, r));
      const fallback = () => caches.match(key, { ignoreSearch: true }).then((m) => m || net);
      const t = setTimeout(() => fallback().then((m) => { if (!settled && m) { settled = true; done(m); } }), 2500);
      net.then((r) => { if (!settled) { settled = true; clearTimeout(t); done(r); } })
        .catch(() => { clearTimeout(t); fallback().then((m) => { if (!settled) { settled = true; done(m || Response.error()); } }); });
    }));
    return;
  }
  if (u.origin !== location.origin && !/fonts\.(googleapis|gstatic)\.com$/.test(u.hostname)) return;
  e.respondWith(caches.match(req).then((m) => {
    const net = fetch(req).then((r) => put(req, r)).catch(() => m);
    return m || net;
  }));
});

// Service worker: keeps the app shell available offline. Network first, so a new deploy always wins when you are online.
// It only touches this site's own files. Chat, accounts and everything else go straight to their services.
const V = "polarr-v1", SHELL = ["./", "index.html", "terms.html", "privacy.html", "legal.css", "config.js", "cluster.js", "human.js", "auth.js", "profile.js", "stats.js", "presence.js", "waitui.js", "match.js", "chat.js", "social.js", "chats.js", "board.js", "pwa.js", "manifest.webmanifest", "assets/favicon.svg", "assets/logo-mark.svg", "assets/logo-wordmark.svg", "assets/mascots.svg", "assets/icon-192.png", "assets/icon-512.png"];
self.addEventListener("install", (e) => { e.waitUntil(caches.open(V).then((c) => Promise.allSettled(SHELL.map((u) => c.add(u)))).then(() => self.skipWaiting())); });
self.addEventListener("activate", (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== V).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener("fetch", (e) => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== "GET" || u.origin !== location.origin || u.pathname.startsWith("/admin")) return;
  e.respondWith(fetch(r).then((res) => { if (res.ok) { const copy = res.clone(); caches.open(V).then((c) => c.put(r, copy)); } return res; }).catch(() => caches.match(r).then((m) => m || (r.mode === "navigate" ? caches.match("index.html") : Response.error()))));
});

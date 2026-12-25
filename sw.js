// sw.js — PEA Co-Pilot : mise à jour automatique.
// Stratégie :
//  - app.js et index.html : RESEAU D'ABORD → chaque visite télécharge la dernière version
//    poussée sur GitHub (plus besoin de bump de version ni de vider le cache).
//  - Recharts.js, icônes, manifest : "stale-while-revalidate" (rapide, se rafraîchit en arrière-plan).
//  - Librairies CDN (React, Tailwind, prop-types) : cache-first (immutables, versionnées).
//  - Hors-ligne : fallback sur le cache — l'app fonctionne quand même.
const CACHE = "pea-copilot-v20261225";
const SWR = ["Recharts.js", "icon.svg", "icon.png", "manifest.webmanifest"];

self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("activate", (e) => {
  e.waitUntil(
    clients.claim().then(() =>
      caches.keys().then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))
      )
    )
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);

  // Librairies CDN : cache-first
  if (url.origin !== self.location.origin) {
    e.respondWith(
      caches.match(req).then(
        (hit) =>
          hit ||
          fetch(req).then((r) => {
            const cp = r.clone();
            caches.open(CACHE).then((c) => c.put(req, cp));
            return r;
          })
      )
    );
    return;
  }

  const nom = url.pathname.split("/").pop().split("?")[0];

  // app.js / index.html : réseau d'abord (auto-mise à jour)
  if (nom === "app.js" || nom === "index.html" || nom === "" ) {
    e.respondWith(
      fetch(req).then((r) => {
        const cp = r.clone();
        caches.open(CACHE).then((c) => c.put(req, cp));
        return r;
      }).catch(() => caches.match(req))
    );
    return;
  }

  // Recharts.js & co : sert le cache, rafraîchit en arrière-plan
  if (SWR.includes(nom)) {
    e.respondWith(
      caches.match(req).then((hit) => {
        const maj = fetch(req).then((r) => {
          const cp = r.clone();
          caches.open(CACHE).then((c) => c.put(req, cp));
          return r;
        }).catch(() => hit);
        return hit || maj;
      })
    );
    return;
  }

  // Autres requêtes locales : réseau d'abord, cache en secours
  e.respondWith(
    fetch(req).then((r) => {
      const cp = r.clone();
      caches.open(CACHE).then((c) => c.put(req, cp));
      return r;
    }).catch(() => caches.match(req))
  );
});
/* Offline support: the app's own files, network first so a deploy shows up straight away, with the cached
 * copy when the network fails, is slow, or the proxy refuses (403 away from home). The API is never cached
 * here; store.js keeps meals in localStorage. */
"use strict";
const CACHE = "dinnertime-v1";
const FILES = ["./", "style.css", "app.js", "store.js", "planner.js", "library.js", "words.js", "cooking.js", "suggest.js", "shopping.js", "diets.js", "calendar.js", "remedies.js", "account.js", "manifest.json", "icon.svg",
  "icon-180.png", "icon-192.png", "icon-512.png"];
const SLOW = 3000;

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  const base = new URL(self.registration.scope);
  if (e.request.method !== "GET" || url.origin !== base.origin) return;
  const name = url.pathname === base.pathname || url.pathname === base.pathname + "index.html" ? "./" : url.pathname.slice(base.pathname.length);
  if (FILES.includes(name)) e.respondWith(networkFirst(e.request, name));
});

async function networkFirst(req, name) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(name);
  try {
    const res = await fetch(req, hit ? { signal: AbortSignal.timeout(SLOW) } : {});
    if (res.ok) { await cache.put(name, res.clone()); return res; }
    return hit || res;
  } catch (err) {
    if (hit) return hit;
    throw err;
  }
}

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  // to the meal it's about, in the window that's open if there is one
  const { to = "" } = e.notification.data || {};
  e.waitUntil(self.clients.matchAll({ type: "window" }).then((all) => {
    if (!all[0]) return self.clients.openWindow("./" + to);
    all[0].postMessage({ to });
    return all[0].focus();
  }));
});

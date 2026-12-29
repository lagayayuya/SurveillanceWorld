// The site without network, stopped (deploy/offline.sh stop): served at /sw.js in the place of
// sw.js, it reaches every browser that has it at its next visit, empties what it and the page kept
// (the shell, the communes) and takes itself away. Never what waits to be sent, nor a setting:
// those are in IndexedDB and localStorage, which nothing here opens. The page knows it by the line
// below, and by nothing else, before it erases anything itself (src/offline/program.ts).
self.stopped = true;
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(leave()));

async function leave() {
  for (const name of await caches.keys())
    if (/^(habillage|horsligne)-/.test(name)) await caches.delete(name);
  await self.registration.unregister();
}

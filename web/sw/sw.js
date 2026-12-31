// The site without network (docs/interface/shared.md, « Without network »): what opens it when
// nothing answers. Served at /sw.js, filled at build time (web/scripts/offline-shell.mjs) with
// the print of this build's shell and the list of its files; installed in a browser that keeps a
// commune, and there only (src/offline/program.ts).
//
// It stays installed in people's browsers, so it does as little as it can:
//   - it holds the site's shell alone (the map's page, its code, styles, fonts and icons), each
//     file checked against its print before it is kept: never an error, a cut answer, a page of
//     another build, nor one of a network that asks to sign in;
//   - it never answers for /api/*, /revue*, /registre*, the tiles, the data: those requests go
//     past it as if it were not there. What a person keeps of a commune is written and read by the
//     page (src/offline/), in caches of their own;
//   - the page is asked of the network first, every time: a new build shows at the next visit.
//     The kept one answers without network, or when the network stays mute MUTE_MS;
//   - a new shell is whole before it serves, the one before leaves when no open page needs it.
// To take it away from everyone: deploy/offline.sh stop (web/sw/off.js served in its place).
const VERSION = "dev";
/** [path, sha256 in hexadecimal] of every file of the shell. */
const SHELL = [];

const PREFIX = "habillage-";
const OWN = PREFIX + VERSION;
const PAGE = "/index.html";
/** The addresses the map's page answers beside « / » (src/go/paths.ts): a place's, a camera's, a page
 * of text's. The kept page opens the same screen at each. */
const OWN_PATHS =
  /^\/((commune|departement|camera)\/[^/]+|projet|vos-donnees|mentions-legales|conditions|sources)\/?$/;
/** How long the network may stay mute before the kept page answers. */
const MUTE_MS = 4000;
/** After a mute or absent network, the page's own small files are not waited for either. */
const QUIET_MS = 10_000;
const AT_ONCE = 6;

/** The shell's files whose names say nothing of what they hold: the network first, for them too. */
const PLAIN = new Set(SHELL.map(([path]) => path).filter((p) => p !== PAGE && !hashed(p)));
let quietUntil = 0;

function hashed(path) {
  return path.startsWith("/assets/");
}

self.addEventListener("install", (event) => event.waitUntil(fill()));
self.addEventListener("activate", (event) => event.waitUntil(settle()));
self.addEventListener("message", (event) =>
  event.waitUntil(event.data?.fill ? again(event) : take(event)),
);
self.addEventListener("fetch", (event) => {
  const q = event.request;
  if (q.method !== "GET" || q.headers.has("range")) return;
  const url = new URL(q.url);
  if (url.origin !== self.location.origin) return;
  const path = url.pathname;
  if (q.mode === "navigate") {
    if (path === "/" || path === PAGE || OWN_PATHS.test(path)) event.respondWith(page(q));
  } else if (hashed(path)) event.respondWith(asset(q, path));
  else if (PLAIN.has(path)) event.respondWith(plain(q, path));
});

// --- the shell -------------------------------------------------------------------------------

/** This build's shell, whole or not at all: the page last, whose presence says the rest is there.
 * Cut short, the browser asks again at a next visit; what was read already is not read again. */
async function fill() {
  const cache = await caches.open(OWN);
  const rest = SHELL.filter(([path]) => path !== PAGE);
  const page = SHELL.find(([path]) => path === PAGE);
  let next = 0;
  let missing = 0;
  const reader = async () => {
    while (next < rest.length) {
      const [path, print] = rest[next++];
      if (!(await keep(cache, path, print))) missing++;
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, reader));
  // One file wrong, the others are kept all the same: the next visit asks for that one.
  if (missing) throw new Error(`${missing} files of the shell are not this build's`);
  if (!(await keep(cache, PAGE, page[1]))) throw new Error("the page is not this build's");
  await trim();
}

/** The shell asked for by the page (program.ts): taken away with the last commune, then wanted again
 * while the page was still open, this program comes back without another « install ». */
async function again(event) {
  const whole = await fill().then(
    () => true,
    () => false,
  );
  event.ports[0]?.postMessage(whole);
}

/** A file read, checked and kept; false when no answer is it. */
async function keep(cache, path, print) {
  if (await cache.match(path)) return true;
  const answers = [
    // The same file in the shell before: not asked again.
    () => (hashed(path) ? keptAsset(path) : undefined),
    () => fetch(path, { cache: hashed(path) ? "default" : "no-cache" }),
    () => fetch(path, { cache: "reload" }),
  ];
  for (const ask of answers) {
    const [answer, body] = await read(ask);
    if (!body || (await printOf(body)) !== print) continue;
    await cache.put(path, held(path, answer, body));
    return true;
  }
  return false;
}

/** A plain, whole answer and its body; nothing of an error, a part, a redirect, a cut one. */
async function read(ask) {
  try {
    const answer = await ask();
    if (answer?.status !== 200 || answer.type === "opaque" || answer.redirected) return [];
    return [answer, await answer.arrayBuffer()];
  } catch {
    return [];
  }
}

/** What is kept of an answer: the file decoded, its headers (the site's policy among them). The
 * page says of itself that the device served it (`data-kept`), read by src/offline/net.ts. */
function held(path, answer, body) {
  const headers = new Headers(answer.headers);
  for (const name of ["content-encoding", "content-length", "transfer-encoding"])
    headers.delete(name);
  const what =
    path === PAGE ? new TextDecoder().decode(body).replace("<html ", '<html data-kept="" ') : body;
  return new Response(what, { status: 200, headers });
}

async function printOf(body) {
  const digest = await crypto.subtle.digest("SHA-256", body);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** The shells here, the oldest first. */
async function shells() {
  return (await caches.keys()).filter((name) => name.startsWith(PREFIX));
}

/** Many builds while a page stays open: its shell (the first), this one, and one between. */
async function trim() {
  const names = (await shells()).filter((name) => name !== OWN);
  for (const name of names.slice(1, -1)) await caches.delete(name);
}

/** No page of the build before is open any more (the browser waited for it: nothing here hurries
 * it), and this shell is whole: the older ones leave. */
async function settle() {
  const names = await shells();
  const coming = self.registration.installing || self.registration.waiting;
  const old = coming ? names.slice(0, names.indexOf(OWN)) : names.filter((name) => name !== OWN);
  for (const name of old) await caches.delete(name);
  await self.clients.claim();
}

/** A page of this very build, the only one open, asks this program to take over (program.ts): a
 * phone's browser is closed with its page open, and the program before would never leave. Refused
 * while another page is open, or for a page of another build: it needs its own shell. */
async function take(event) {
  const entry = event.data?.entry;
  if (!entry || !SHELL.some(([path]) => path === entry)) return;
  const open = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  if (open.length > 1) return;
  if (self.registration.waiting) await self.skipWaiting();
  // Safari, opened again, makes the waiting program the active one without telling it (no
  // « activate »): the older shells leave now.
  else await settle();
}

// --- the answers -----------------------------------------------------------------------------

/** A file of the newest whole shell. */
async function kept(path) {
  for (const name of (await shells()).reverse()) {
    const cache = await caches.open(name);
    if (await cache.match(PAGE)) return cache.match(path, { ignoreVary: true });
  }
  return undefined;
}

/** A file named by what it holds, of any shell: an open page of the build before finds its own. */
async function keptAsset(path) {
  for (const name of await shells()) {
    const found = await (await caches.open(name)).match(path, { ignoreVary: true });
    if (found) return found;
  }
  return undefined;
}

/** The network's answer, or null when it fails or stays mute. A plain page is read whole here: cut
 * midway, it is a failure as well. `letGo` ends a request nobody waits for any more: a mute network
 * would keep its connection, and the next visit's request behind it. Asked by its address: not every
 * browser lets a navigation be given a signal. */
function answered(q) {
  const stop = new AbortController();
  const { url, cache, redirect } = q;
  const init = { mode: "same-origin", credentials: "same-origin", cache, redirect };
  const whole = async () => {
    const answer = await fetch(url, { ...init, signal: stop.signal });
    if (answer.type !== "basic" || answer.status !== 200) return answer;
    const body = await answer.arrayBuffer();
    const headers = new Headers(answer.headers);
    headers.delete("content-encoding");
    headers.delete("content-length");
    return new Response(body, { status: 200, headers });
  };
  const asked = whole();
  const mute = new Promise((done) => setTimeout(done, MUTE_MS, null));
  return { asked, letGo: () => stop.abort(), first: Promise.race([asked.catch(() => null), mute]) };
}

/** The map's page: whatever the network says, an error too; the kept one when it says nothing. */
async function page(q) {
  const { asked, letGo, first } = answered(q);
  const answer = await first;
  if (answer) {
    quietUntil = 0;
    return answer;
  }
  quietUntil = Date.now() + QUIET_MS;
  const own = await kept(PAGE);
  if (own) letGo();
  return own ?? asked;
}

async function asset(q, path) {
  return (await keptAsset(path)) ?? fetch(q);
}

/** The small files the page names without a print: the network's, but the kept page's own with it. */
async function plain(q, path) {
  if (Date.now() < quietUntil) return (await kept(path)) ?? fetch(q);
  const { asked, letGo, first } = answered(q);
  const answer = await first;
  if (answer) return answer;
  const own = await kept(path);
  if (own) letGo();
  return own ?? asked;
}

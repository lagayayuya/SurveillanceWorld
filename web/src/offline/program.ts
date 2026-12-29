// The program that opens the site without network (web/sw/sw.js), as the page sees it: put in this
// browser when a commune is first kept, taken away with the last one (keep.ts), never otherwise. A
// visitor who keeps nothing has none.
import { erase } from "./pack.ts";

const PATH = "/sw.js";
const SHELL = "habillage-";

/** What the server gives as the program now: it, its stopping version (web/sw/off.js), or neither: no
 * such file, the page of a portal or of a site in repair. Null without an answer, or with the error
 * of a server in need. */
export async function programServed(): Promise<"program" | "stop" | "neither" | null> {
  try {
    const r = await fetch(PATH, { cache: "no-store" });
    if (!r.ok) return r.status === 404 ? "neither" : null;
    const text = await r.text();
    if (/^const VERSION = "[0-9a-f]+";$/m.test(text)) return "program";
    return /^self\.stopped = true;$/m.test(text) ? "stop" : "neither";
  } catch {
    return null;
  }
}

export const canInstall = (): boolean =>
  "serviceWorker" in navigator && "caches" in globalThis && globalThis.isSecureContext;

/** The room the shell takes, at most (held by bench/smoke-horsligne.mjs): counted with the first
 * commune kept. */
export const SHELL_BYTES = 3_500_000;

/** Past this, a shell that is not whole will not be: the network is too slow for it now. */
const SHELL_MS = 90_000;
/** Past this, a program whose shell is whole and that does not begin will not. */
const BEGIN_MS = 10_000;
/** Puts it in, and waits for the site's shell, which it reads by itself: until it is whole, what is
 * kept of a commune does not open. « refused »: by the browser; « cut »: the shell did not come;
 * « idle »: it came, and the program is not there to serve it. */
export async function installProgram(
  signal?: AbortSignal,
): Promise<"in" | "refused" | "cut" | "idle"> {
  if (!canInstall()) return "refused";
  let registration: ServiceWorkerRegistration;
  let coming: ServiceWorker | null;
  let there: ServiceWorker | null;
  try {
    // Never from the browser's cache: a new version, or the stopping one, at each visit.
    registration = await navigator.serviceWorker.register(PATH, { updateViaCache: "none" });
    coming = registration.installing;
    there = registration.active;
  } catch {
    return (await programServed()) === null ? "cut" : "refused";
  }
  let timer = 0;
  if (!(await shellKept()))
    await new Promise<void>((done) => {
      signal?.addEventListener("abort", () => done());
      timer = setTimeout(done, SHELL_MS) as unknown as number;
      if (coming) {
        const look = () => {
          if (coming.state !== "installing") done();
        };
        coming.addEventListener("statechange", look);
        look();
      } else if (there) {
        // Taken away and wanted again under the same page: it comes back without its shell.
        const { port1, port2 } = new MessageChannel();
        port1.onmessage = () => done();
        there.postMessage({ fill: true }, [port2]);
      } else done();
    });
  clearTimeout(timer);
  if (!(await shellKept())) return "cut";
  // By what was just put in: Safari may not list it before the page is opened again.
  const begun = () => registration.active ?? (coming?.state === "activated" && coming);
  for (const end = Date.now() + BEGIN_MS; !begun(); )
    if (Date.now() >= end) return "idle";
    else await new Promise((done) => setTimeout(done, 100));
  if (coming) await writtenAgain(registration);
  return "in";
}

/** It is registered in this browser, and serves: as a page just opened has it. */
export async function programThere(): Promise<boolean> {
  return Boolean((await navigator.serviceWorker.getRegistration(PATH))?.active);
}

/** Safari erases from the disk, by its place, a program taken away once no page has it any more: the
 * one put in meanwhile under the same page goes with it, and is gone when the browser is opened
 * again. Once this page is the new one's, the old one has left: a setting changed and changed back
 * has the new one written again. */
async function writtenAgain({ active, navigationPreload }: ServiceWorkerRegistration) {
  for (const end = Date.now() + 2000; Date.now() < end; ) {
    if (navigator.serviceWorker.controller === active) break;
    await new Promise((done) => setTimeout(done, 50));
  }
  try {
    await navigationPreload?.enable();
    await navigationPreload?.disable();
  } catch {
    // Taken away meanwhile (the stopping version, another tab).
  }
}

/** A shell is there, whole: the site opens without network. */
export async function shellKept(): Promise<boolean> {
  try {
    for (const name of await caches.keys())
      if (name.startsWith(SHELL) && (await (await caches.open(name)).match("/index.html")))
        return true;
  } catch {
    // Storage refused (private browsing): nothing is kept.
  }
  return false;
}

/** Takes it away, with the shell. The page open goes on: its files are the server's. */
export async function removeProgram(): Promise<void> {
  if (!canInstall()) return;
  const registration = await navigator.serviceWorker.getRegistration(PATH);
  await registration?.unregister();
  for (const name of await caches.keys()) if (name.startsWith(SHELL)) await erase(name);
}

/** This page's own code, as a program's shell names it. */
const entry = (): string | null => {
  const script = document.querySelector<HTMLScriptElement>("script[type=module][src]");
  return script ? new URL(script.src).pathname : null;
};

/** A new program is waiting for the one before to go: asked to take over, which it does when this
 * page is of its build and the only one open (sw.js take); and one that did, to let the older
 * shells go. */
export async function takeOver(): Promise<void> {
  if (!canInstall()) return;
  const registration = await navigator.serviceWorker.getRegistration(PATH);
  if (!registration) return;
  const ask = () => (registration.waiting ?? registration.active)?.postMessage({ entry: entry() });
  const follow = () => {
    const coming = registration.installing;
    coming?.addEventListener("statechange", () => {
      if (coming.state === "installed") ask();
    });
  };
  ask();
  follow();
  registration.addEventListener("updatefound", follow);
}

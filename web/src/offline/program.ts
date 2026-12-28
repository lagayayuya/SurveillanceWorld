// The program that opens the site without network (web/sw/sw.js), as the page sees it: put in this
// browser when a commune is first kept, taken away with the last one (keep.ts), never otherwise. A
// visitor who keeps nothing has none.
const PATH = "/sw.js";
const SHELL = "habillage-";

/** Whether the server gives the program now: not its stopping version (web/sw/off.js), nor nothing.
 * Null without an answer, or with the error of a server in need. */
export async function programOffered(): Promise<boolean | null> {
  try {
    const r = await fetch(PATH, { cache: "no-store" });
    if (!r.ok) return r.status === 404 ? false : null;
    return /^const VERSION = "[0-9a-f]+";$/m.test(await r.text());
  } catch {
    return null;
  }
}

export const canInstall = (): boolean =>
  "serviceWorker" in navigator && "caches" in globalThis && globalThis.isSecureContext;

/** Puts it in; it reads the site's shell by itself. False where the browser refuses. */
export async function installProgram(): Promise<boolean> {
  if (!canInstall()) return false;
  try {
    // Never from the browser's cache: a new version, or the stopping one, at each visit.
    await navigator.serviceWorker.register(PATH, { updateViaCache: "none" });
    return true;
  } catch {
    return false;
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
  for (const name of await caches.keys()) if (name.startsWith(SHELL)) await caches.delete(name);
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

// Whether the site has the network: what the page says (« hors ligne »), the light map, and who
// asks the server or the device (index.ts). Down when the browser says so, when this very page came
// from the device (sw/sw.js writes `data-kept` on it), or when a request fails and the server, asked
// again, does not answer either. An error of the server is an answer: it is there.
//
// While it is down the server is asked again, less and less often, and at once when the browser says
// that the network is back or the page is looked at again.
const PROBE = "/tiles/meta.json";
/** How long an answer is waited for: a network that says nothing for that long is none. */
export const PROBE_MS = 4000;
/** Two silences make an absence: one lost request does not. */
const SURE_MS = 1200;
const AGAIN_MS = [3000, 5000, 10_000, 20_000, 30_000];

let down = false;
const told = new Set<(offline: boolean) => void>();
export const offline = (): boolean => down;
/** For the sentence of a screen whose request failed: the network, or the site. */
export const noNet = (): boolean => down || navigator.onLine === false;
/** Told at each change, until the function given back is called. */
export function onNet(l: (offline: boolean) => void): () => void {
  told.add(l);
  return () => told.delete(l);
}

function say(next: boolean): void {
  if (next === down) return;
  down = next;
  for (const l of [...told]) l(down);
}

/** Whether the server answers, whatever it says. */
async function answers(): Promise<boolean> {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), PROBE_MS);
  try {
    await fetch(PROBE, { method: "HEAD", cache: "no-store", signal: stop.signal });
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

let probing: Promise<void> | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
let tries = 0;

/** Asks the server at once whether it is there; resolves once it is known. */
export function probe(): Promise<void> {
  probing ??= (async () => {
    clearTimeout(timer);
    let there = await answers();
    // Not down yet: a second silence is waited for, unless the browser knows there is no network.
    if (!there && !down && navigator.onLine !== false) {
      await new Promise((done) => setTimeout(done, SURE_MS));
      there = await answers();
    }
    probing = null;
    if (there) tries = 0;
    say(!there);
    if (there) return;
    timer = setTimeout(() => void probe(), AGAIN_MS[Math.min(tries++, AGAIN_MS.length - 1)]);
  })();
  return probing;
}

/** A request failed for want of an answer: is it the network? */
export function suspect(): void {
  if (!down) void probe();
}

/** From the page's first line: what the page itself and the browser say. */
export function watchNet(): void {
  const again = () => {
    tries = 0;
    if (down) void probe();
  };
  addEventListener("online", again);
  addEventListener("offline", () => {
    tries = 0;
    say(true);
    // The browser can be wrong (a network without the Internet, a virtual one): asked all the same.
    void probe();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") again();
  });
  const fromDevice = document.documentElement.hasAttribute("data-kept");
  if (!fromDevice && navigator.onLine !== false) return;
  say(true);
  void probe();
}

/** The page's « réessayer ». */
export function retryNet(): Promise<void> {
  tries = 0;
  return probe();
}

// Street latency while walking the map (the author's point 7 of 2026-10-12): the production
// build (web/dist, the region linked in web/public), punk, a fixed walk of pans at street
// zoom then a zoom in and out, under a throttled network. For each step: the time from the
// gesture's start until the streets' source (our exposure lines) and the basemap's
// (protomaps: its roads and names) have every tile of the view, the Range requests made per
// archive and their bytes, and the requests a zoom left unfinished. Chromium is throttled
// through the DevTools protocol (Network.emulateNetworkConditions: latency, bandwidth);
// Playwright cannot throttle WebKit, so WebKit gets the latency alone, added to every tile
// request by a route (no bandwidth limit: its numbers are a floor). The local server
// (vite preview) answers in about a millisecond: the network figures are the emulated ones.
//   node bench/latency.mjs [--browser chromium|webkit] [--profile desktop|phone4g|lowend]
//                          [--port 4199] [--dwell 1500] [--out file.json] [--check]
//                          [--cpu N]
// lowend (CPU ×6 and DevTools' « Slow 4G », profiles.mjs) throttles the CPU too, in Chromium.
// --check (the gate): the prefetch fetched a ring while the map rested, and the pans after
// the first needed no street tile (prefetched), and what a first rest over the streets asks of the
// communes' archive, by tile and by weight: « ok » / « FAIL » lines, exit 1 on a FAIL.
import { spawn } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { open } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium, devices, webkit } from "playwright";
import { findTile, PMTiles, zxyToTileId } from "pmtiles";
import { ring } from "../src/prefetch.ts";
import { DIST, preview, WEB } from "./dist.mjs";
import { conditions, PHONE_PROFILES } from "./profiles.mjs";

const args = process.argv.slice(2);
const arg = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
const engine = arg("--browser", "chromium");
const profile = arg("--profile", "desktop");
const PORT = Number(arg("--port", "4199"));
const out = arg("--out", null);
// The pause after each step, as someone looking at the map (the prefetch's time).
const DWELL = Number(arg("--dwell", "1500"));
const APP = `http://localhost:${PORT}/`;

/** The networks: a desktop on a home line; the phones (phone4g, lowend) in profiles.mjs. */
const PROFILES = {
  desktop: { width: 1280, height: 800, phone: false, latency: 40, down: 50e6 / 8, up: 10e6 / 8 },
  none: { width: 1280, height: 800, phone: false, latency: 0, down: -1, up: -1 },
  ...PHONE_PROFILES,
};
const P = PROFILES[profile];
const CPU = Number(arg("--cpu", String(P.cpu ?? 1)));

// Paris, a dense street (rue de Rivoli by the Hôtel de Ville): the heaviest tiles; on the
// CI extract (the gate), La Défense.
const served = JSON.parse(readFileSync(resolve(DIST, "tiles/meta.json"), "utf8")).build_id;
const START = served.startsWith("ci-")
  ? { center: [2.2377, 48.8977], zoom: 15.5 }
  : { center: [2.3522, 48.8566], zoom: 15.5 };

/** The communes' archive at a first rest over the streets, at most, in KB: 298 over Paris on a wide
 * screen (the view's tiles of z11 and their ring, the one of z8 for a zoom out), 190 before that one. */
const COMMUNES_KB = 400;

/** The bytes asked for a tile of an archive of DIST, as its requests say them. */
async function rangeOf(archive, z, x, y) {
  const file = await open(resolve(DIST, "tiles", archive));
  const read = async (at, length) => {
    const bytes = Buffer.alloc(length);
    const { bytesRead } = await file.read(bytes, 0, length, at);
    return { data: new Uint8Array(bytes.subarray(0, bytesRead)).buffer };
  };
  const reader = new PMTiles({ getKey: () => archive, getBytes: read });
  const header = await reader.getHeader();
  let [at, length] = [header.rootDirectoryOffset, header.rootDirectoryLength];
  let entry = null;
  for (let depth = 0; depth < 4 && length; depth++) {
    const directory = await reader.cache.getDirectory(reader.source, at, length, header);
    entry = findTile(directory, zxyToTileId(z, x, y));
    if (!entry || entry.runLength > 0) break;
    [at, length] = [header.leafDirectoryOffset + entry.offset, entry.length];
  }
  await file.close();
  if (!entry) return null;
  const from = header.tileDataOffset + entry.offset;
  return `bytes=${from}-${from + entry.length - 1}`;
}

const server = spawn("npx", preview(PORT), { cwd: WEB, stdio: "ignore" });
const stop = () => server.kill();
process.on("exit", stop);
for (let i = 0; ; i++) {
  try {
    await fetch(APP);
    break;
  } catch {
    if (i > 60) throw new Error("vite preview did not start");
    await new Promise((r) => setTimeout(r, 250));
  }
}

// The GPU as zoom.mjs has it: headless Chromium otherwise renders in software and the
// drawing, not the network, sets the times.
const browser = await (engine === "webkit" ? webkit : chromium).launch(
  engine === "chromium" ? { args: ["--enable-gpu", "--ignore-gpu-blocklist"] } : {},
);
const context = await browser.newContext({
  viewport: { width: P.width, height: P.height },
  deviceScaleFactor: 2,
  ...(P.phone && engine === "webkit"
    ? { isMobile: true, hasTouch: true, userAgent: devices["iPhone 14"].userAgent }
    : {}),
  locale: "fr-FR",
});
await context.addInitScript(() => {
  try {
    localStorage.setItem("lacarte.welcome", "1");
    localStorage.setItem("lacarte.fonts", "1");
    // The prefetch, off in a browser driven by tests (src/prefetch.ts wanted), measured here.
    localStorage.setItem("lacarte.prefetch", "1");
  } catch {}
});
const page = await context.newPage();

// Every Range request to an archive, with its size and timing (Resource Timing in the page
// would miss aborted ones: the responses are counted here).
const log = [];
page.on("requestfinished", async (req) => {
  const url = req.url();
  if (!url.endsWith(".pmtiles")) return;
  const sizes = await req.sizes().catch(() => null);
  log.push({
    t: Date.now(),
    start: req.timing().startTime,
    archive: url.split("/").pop(),
    bytes: sizes ? sizes.responseBodySize : 0,
    range: req.headers().range,
    ms: req.timing().responseEnd,
  });
});
let failed = 0;
page.on("requestfailed", (req) => {
  if (req.url().endsWith(".pmtiles")) failed++;
});

if (engine === "chromium") {
  const cdp = await context.newCDPSession(page);
  await cdp.send("Network.enable");
  await cdp.send("Network.emulateNetworkConditions", conditions(P));
  if (CPU > 1) await cdp.send("Emulation.setCPUThrottlingRate", { rate: CPU });
} else {
  await page.route(/\.pmtiles$/, async (route) => {
    await new Promise((r) => setTimeout(r, P.latency));
    await route.fallback();
  });
}

const t0 = Date.now();
await page.goto(`${APP}#${START.zoom}/${START.center[1]}/${START.center[0]}`, {
  waitUntil: "load",
});
// Surveillance Go's shell is the page's first mark (go/shell.ts), then the map's first idle.
await page.waitForSelector("[data-go='shell.bar']", { timeout: 60000 });
await page.waitForFunction(() => window.__map?.loaded(), null, { timeout: 120000 });
const firstLoad = Date.now() - t0;

/** Run `gesture` in the page, then wait until both sources have every tile of the view;
 * the time from the gesture's start to each source's completion. */
async function step(name, gesture) {
  const from = log.length;
  const began = Date.now();
  const failedBefore = failed;
  const r = await page.evaluate(async (g) => {
    const map = window.__map;
    const start = performance.now();
    const done = {};
    const watch = () =>
      new Promise((resolve) => {
        const tick = () => {
          for (const s of ["streets", "protomaps"])
            if (done[s] === undefined && !map.isMoving() && map.isSourceLoaded(s))
              done[s] = Math.round(performance.now() - start);
          if (done.streets !== undefined && done.protomaps !== undefined) resolve();
          else requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      });
    if (g.kind === "pan") map.panBy(g.by, { duration: 300 });
    else map.easeTo({ zoom: g.zoom, duration: g.duration });
    await watch();
    return { ...done, moving_ms: g.kind === "pan" ? 300 : g.duration };
  }, gesture);
  await page.waitForTimeout(150);
  const reqs = log.slice(from);
  const atRest = log.length;
  await page.waitForTimeout(DWELL);
  const rested = log.slice(atRest);
  const by = {};
  for (const q of reqs) {
    by[q.archive] ??= { n: 0, kb: 0 };
    by[q.archive].n++;
    by[q.archive].kb += q.bytes / 1024;
  }
  for (const v of Object.values(by)) v.kb = Math.round(v.kb);
  const last = reqs.length ? Math.max(...reqs.map((q) => q.t)) - began : 0;
  return {
    step: name,
    last_response_ms: last,
    streets_ms: r.streets,
    basemap_ms: r.protomaps,
    requests: by,
    aborted: failed - failedBefore,
    // Fetched while the map rested afterwards (the prefetched ring, in punk).
    at_rest: { n: rested.length, kb: Math.round(rested.reduce((a, q) => a + q.bytes, 0) / 1024) },
  };
}

const W = P.width;
const steps = [];
steps.push(await step("pan east 60%", { kind: "pan", by: [0.6 * W, 0] }));
steps.push(await step("pan east 60%", { kind: "pan", by: [0.6 * W, 0] }));
steps.push(await step("pan south 60%", { kind: "pan", by: [0, 0.6 * P.height] }));
steps.push(await step("pan west 60%", { kind: "pan", by: [-0.6 * W, 0] }));
steps.push(await step("pan back north (seen)", { kind: "pan", by: [0, -0.6 * P.height] }));
steps.push(await step("zoom in to 17", { kind: "zoom", zoom: 17, duration: 600 }));
steps.push(await step("zoom out to 14", { kind: "zoom", zoom: 14, duration: 600 }));
steps.push(await step("zoom in to 16 fast", { kind: "zoom", zoom: 16, duration: 250 }));

// A first rest over a region, on the streets' first zooms, in a page of its own: what the communes
// weigh there. Four sources read their one archive (layers.ts); a ring for each was the z8 tiles
// around, each three times: 3 MB where there were 0.2 (2026-12-23).
async function restOver([lng, lat]) {
  const from = log.length;
  await page.goto("about:blank");
  await page.goto(`${APP}#12.3/${lat}/${lng}`, { waitUntil: "load" });
  await page.waitForFunction(() => window.__map?.loaded(), null, { timeout: 120000 });
  // The rest (prefetch.ts REST_MS), then until nothing has come for a second.
  for (let n = -1; n !== log.length; ) {
    n = log.length;
    await page.waitForTimeout(1500);
  }
  const view = await page.evaluate(() => window.__map.getBounds().toArray().flat());
  return { asked: log.slice(from), view };
}
// On the extract, a view whose neighbour of z8 is not in it already.
const rest = await restOver(served.startsWith("ci-") ? [2.2377, 48.872] : START.center);

const result = { engine, profile, network: P, cpu: CPU, first_load_ms: firstLoad, steps };
if (out) writeFileSync(out, JSON.stringify(result, null, 1));
let checkFailed = false;
if (args.includes("--check")) {
  const pans = steps.filter((s) => s.step.startsWith("pan") && !s.step.includes("seen"));
  const rested = steps.reduce((a, s) => a + s.at_rest.n, 0);
  const streets = pans.slice(1).map((s) => s.requests["streets.pmtiles"]?.n ?? 0);
  const said = (ok, name, detail) => {
    console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok ? "" : ` — ${detail}`}`);
    checkFailed ||= !ok;
  };
  said(rested > 0, "the map at rest fetches the ring around the view", JSON.stringify(steps));
  said(
    streets.every((n) => n === 0),
    "the pans after the first ask no street tile (prefetched)",
    JSON.stringify(streets),
  );
  const times = new Map();
  for (const q of rest.asked)
    times.set(`${q.archive} ${q.range}`, (times.get(`${q.archive} ${q.range}`) ?? 0) + 1);
  const twice = [...times].filter(([, n]) => n > 1);
  said(twice.length === 0, "a rest asks the network for nothing twice", JSON.stringify(twice));
  const communes = rest.asked.filter((q) => q.archive === "admin.pmtiles");
  const around = [];
  for (const [x, y] of ring(rest.view, 8)) {
    const range = await rangeOf("admin.pmtiles", 8, x, y);
    if (range) around.push(range);
  }
  said(
    around.length > 0 && !communes.some((q) => around.includes(q.range)),
    "a first rest over the streets: the communes a zoom out will show, not those around them",
    `${around.length} around, asked: ${communes.map((q) => q.range).join(" ")}`,
  );
  // By what each request asks: the browser's cache may answer, and no byte come.
  const asked = ({ range }) => {
    const [from, to] = range.slice("bytes=".length).split("-").map(Number);
    return to - from + 1;
  };
  const kb = communes.reduce((a, q) => a + asked(q), 0) / 1024;
  said(
    kb > 0 && kb <= COMMUNES_KB,
    `the communes' archive at that rest: ${COMMUNES_KB} KB at most`,
    `${Math.round(kb)} KB`,
  );
} else console.log(JSON.stringify({ ...result, rest }, null, 1));
await browser.close();
stop();
process.exit(checkFailed ? 1 : 0);

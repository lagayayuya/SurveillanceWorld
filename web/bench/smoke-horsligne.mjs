// The site without network, on the built site served by a server that is really cut, stays mute 20 s,
// breaks a file, changes build under open pages (offline-kit.mjs), in browser profiles kept on disk
// from one visit to the next, as a phone keeps them.
//   node bench/smoke-horsligne.mjs [--browser webkit|chromium] [--port 4694]
// Exits non-zero if a check failed.
import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium, devices, webkit } from "playwright";
import { DIST, requireTiles, WEB } from "./dist.mjs";
import { buildCopy, offlineServer, rebuildMap, sheet } from "./offline-kit.mjs";
import { launchOptions, pageErrors } from "./ui.mjs";

const args = process.argv.slice(2);
const arg = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
requireTiles("ci");
const engine = arg("--browser", "webkit");
const PORT = Number(arg("--port", engine === "webkit" ? "4694" : "4695"));
const PHONE = { ...devices["iPhone 14"], viewport: { width: 390, height: 844 } };
const WIDE = { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 };
const device = engine === "chromium" ? "wide" : "phone";

const checks = [];
function check(name, ok, detail = "") {
  checks.push(ok);
  console.log(
    `${ok ? "ok  " : "FAIL"} [${engine} ${device}] ${name}${detail ? ` — ${detail}` : ""}`,
  );
}
const kb = (bytes) => `${Math.round(bytes / 1000)} KB`;
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
/** Waits until `f` answers true (its last answer otherwise). */
async function until(f, ms = 15_000) {
  const end = Date.now() + ms;
  let last;
  do {
    last = await Promise.resolve(f()).catch((e) => String(e).split("\n")[0]);
    if (last === true) return true;
    await sleep(100);
  } while (Date.now() < end);
  return last;
}

// --- the builds, the server, the profiles -----------------------------------------------------

const TMP = mkdtempSync(join(tmpdir(), "horsligne-"));
const build = (n) => buildCopy(DIST, join(TMP, `build-${n}`), n);
const [ONE, TWO] = [build(1), build(2)];
const CSP = execFileSync(
  "python3",
  ["-c", "import runpy; print(runpy.run_path('deploy/site.py')['CSP'])"],
  { cwd: resolve(WEB, ".."), encoding: "utf8" },
).trim();
const BUILD = JSON.parse(readFileSync(join(DIST, "tiles/meta.json"), "utf8")).build_id;
const CITY = "92026";
const KB = JSON.parse(readFileSync(join(DIST, "data/jeu/places/92.json"), "utf8")).communes[CITY]
  .kept_kb;
const CAM = "n1864927349";
const CAM_AT = [2.23925, 48.89724];
/** Another, that colours no street (« Standard »): its dot comes from a file of the whole country's. */
const EDGE = "n1988182441";
const EDGE_AT = [2.23675, 48.8964];
/** The API's part here: what anyone reads of the commune, and who is signed in by its cookie
 * (bench/parcours/p17-keep.mjs has the real one, for what is sent). */
const SHELL_BYTES = Number(
  /SHELL_BYTES = ([\d_]+);/
    .exec(readFileSync(join(WEB, "src/offline/program.ts"), "utf8"))[1]
    .replaceAll("_", ""),
);
const NAME = "pseudo-essai";
const api = { build: BUILD, down: new Set(), off: new Set(), named: true, busy: false };
const LINES = { position: 1, shape: 1, owner: 1, height: 0, direction: 0, tilt: 0 };
const LIST = {
  area: { insee: CITY, dep: "92", units: [CITY] },
  total: 1,
  counts: { dome: 1 },
  units: { [CITY]: 1 },
  surveyed: { n: 3, of: 6, lines: LINES },
  kind: null,
  sort: "recent",
  matched: 1,
  page: 0,
  per_page: 8,
  rows: [
    {
      camera: CAM,
      name: "Méduse Essai",
      kind: "dome",
      position: CAM_AT,
      place: null,
      surveyed: { n: 3, of: 6 },
      rarity: { step: "common", multiplier_pct: 100 },
    },
  ],
  todo: { total: 0, rows: [] },
};
const ANSWERS = {
  "/api/config": () => ({ contributions: true, signups: true, validation: "live" }),
  "/api/live": () => ({ type: "FeatureCollection", features: [] }),
  "/api/area/kept": () => ({
    build_id: api.build,
    list: LIST,
    cameras: { [CAM]: sheet(CAM, CAM_AT) },
  }),
  // The cameras shown now, of the box asked about; the team takes some off (`api.off`), each here a
  // part of its own. Their names in force: the team refuses CAM's (`api.named`).
  "/api/area/shown": (q) => {
    const [w, s, e, n] = q.get("bbox").split(",").map(Number);
    const there = [
      [CAM, CAM_AT],
      [EDGE, EDGE_AT],
    ].filter(([id, [x, y]]) => !api.off.has(id) && x >= w && x <= e && y >= s && y <= n);
    const marks = Object.fromEntries(there.map(([id]) => [id.at(-1), "0a1b2c3d"]));
    const said = (part, mark = "0a1b2c3d") => (q.get("known") ?? "").includes(`${part}:${mark}`);
    const news = there.filter(([id]) => !said(id.at(-1)));
    const named = api.named ? "00000001" : "00000002";
    const names = api.named ? { [CAM]: ["Méduse Essai", "Bulot Tiré"] } : {};
    return {
      marks,
      cameras: Object.fromEntries(news.map(([id]) => [id.at(-1), [id]])),
      named,
      ...(said("n", named) ? {} : { names }),
    };
  },
  "/api/area/cameras": () => LIST,
  "/api/area/history": () => ({ area: { insee: CITY }, history: [], next: null }),
  "/api/camera": (q) => (q.get("camera") === CAM ? sheet(CAM, CAM_AT) : null),
  "/api/search": () => {
    const none = { total: 0, rows: [] };
    const rows = [{ insee: CITY, name: "Courbevoie", dep: "92", dep_name: "Hauts-de-Seine" }];
    const communes = { total: 1, rows: [{ ...rows[0], population: 82000, cameras: 40 }] };
    return { q: "", departements: none, communes, cameras: none, places: none };
  },
};
const site = await offlineServer({
  root: ONE,
  port: PORT,
  csp: CSP,
  api: (q, r, url) => {
    if (api.down.has(url.pathname)) return false;
    if (api.busy && url.pathname === "/api/area/kept") {
      r.writeHead(503, { "Content-Type": "application/json", "Retry-After": "5" });
      r.end(JSON.stringify({ error: "busy" }));
      return true;
    }
    const signed = /essai=1/.test(q.headers.cookie ?? "");
    let body = ANSWERS[url.pathname]?.(url.searchParams);
    if (url.pathname === "/api/me" && signed)
      body = {
        author: NAME,
        pseudonym: NAME,
        reviewer: false,
        since: "2026-01",
        leaderboard: true,
        validation: "live",
      };
    const status = body ? 200 : url.pathname === "/api/me" ? 401 : 404;
    r.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
    r.end(JSON.stringify(body ?? { error: "no" }));
    return true;
  },
});

const errors = [];
/** A browser as it was left, opened again: a profile on the disk. */
async function browser(profile) {
  const context = await (engine === "webkit" ? webkit : chromium).launchPersistentContext(
    join(TMP, `profile-${profile}`),
    {
      ...launchOptions(engine),
      ...(device === "phone" ? PHONE : WIDE),
      locale: "fr-FR",
      headless: true,
    },
  );
  await context.addInitScript(() => {
    // What the device holds is compressed (src/offline/pack.ts).
    window.unpacked = (r) =>
      new Response(
        r.headers.has("x-serre") ? r.body.pipeThrough(new DecompressionStream("gzip")) : r.body,
      ).text();
    // The stretches of tiles read from the device.
    window.stretches = 0;
    const match = globalThis.Cache?.prototype.match;
    if (match)
      Cache.prototype.match = async function (q, ...rest) {
        const r = await match.call(this, q, ...rest);
        if (r && String(q.url ?? q).includes("/tuiles/")) window.stretches++;
        return r;
      };
    try {
      localStorage.setItem("lacarte.welcome", "1");
    } catch {
      // about:blank has no storage.
    }
  });
  context.on("page", (page) => pageErrors(page, (e) => errors.push(e)));
  return context;
}
async function visit(context, path = "/") {
  const page = await context.newPage();
  const t0 = Date.now();
  await page.goto(site.url + path, { waitUntil: "commit", timeout: 40_000 });
  const ms = Date.now() - t0;
  return { page, ms };
}
const buildOf = (page) =>
  page.evaluate(() => document.querySelector("meta[name=essai-build]")?.content ?? null);
const fromDevice = (page) =>
  page.evaluate(() => document.documentElement.hasAttribute("data-kept"));
/** The map's own code ran: its bar is drawn. */
const drawn = (page) =>
  page
    .waitForSelector("[data-go='shell.bar']", { timeout: 20_000 })
    .then(() => true)
    .catch(() => false);
const shells = (page) =>
  page.evaluate(async () => {
    const out = {};
    for (const name of await caches.keys())
      if (name.startsWith("habillage-")) {
        const keys = (await (await caches.open(name)).keys()).map((r) => new URL(r.url).pathname);
        out[name] = { files: keys.length, whole: keys.includes("/index.html"), keys };
      }
    return out;
  });
const versionOf = (root) =>
  readFileSync(join(root, "sw.js"), "utf8").match(/^const VERSION = "(\w+)";/m)[1];
const has = (root) => async (page) =>
  Boolean((await shells(page))[`habillage-${versionOf(root)}`]?.whole);

const hook = (name) => `[data-go='${name}']`;
const press = async (page, target) => {
  const l = page.locator(target).first();
  if (device === "phone") await l.tap({ timeout: 20_000 });
  else await l.click({ timeout: 20_000 });
};
const text = (page, target) =>
  page
    .locator(target)
    .first()
    .textContent({ timeout: 10_000 })
    .then(
      (s) => s.replace(/\s+/g, " ").trim(),
      () => null,
    );
const reads = (page, target, pattern, ms) =>
  until(async () => pattern.test((await text(page, target)) ?? ""), ms);
const BUTTON = hook("commune.keep-button");
/** What the device holds of the communes: a cache a copy, and whether it is whole. */
const packs = (page) =>
  page.evaluate(async () => {
    const out = {};
    for (const name of await caches.keys()) {
      if (!name.startsWith("horsligne-")) continue;
      const cache = await caches.open(name);
      const keys = (await cache.keys()).map((r) => new URL(r.url).pathname);
      const fini = await cache.match("/fini");
      const done = fini && JSON.parse(await window.unpacked(fini));
      out[name] = {
        whole: keys.includes("/fini"),
        tiles: keys.filter((k) => k.startsWith("/tuiles/")).length,
        keys,
        bytes: done?.bytes,
        day: done?.day,
      };
    }
    return out;
  });
const whole = async (page) => Object.values(await packs(page)).some((p) => p.whole);
/** The commune kept as a person does it, from the foot of its panel. */
async function keepCity(page) {
  await press(page, BUTTON);
  return (await until(() => whole(page), 60_000)) === true;
}
const nothing = (page) =>
  page.evaluate(
    async () =>
      (await caches.keys()).length === 0 &&
      (await navigator.serviceWorker.getRegistrations()).length === 0,
  );
const loaded = (page) =>
  page
    .waitForFunction(() => window.__map?.loaded() && window.__map.areTilesLoaded(), null, {
      timeout: 40_000,
    })
    .then(() => true)
    .catch(() => false);
/** Streets and cameras drawn in sight. */
const seen = (page) =>
  page.evaluate(() => {
    const sources = {};
    for (const f of window.__map.queryRenderedFeatures())
      sources[f.source] = (sources[f.source] ?? 0) + 1;
    return sources;
  });
const NOTICE = hook("shell.map-lost");

// --- a commune kept -----------------------------------------------------------------------------

{
  const c = await browser("keep");
  await c.addCookies([{ name: "essai", value: "1", url: site.url, httpOnly: true }]);
  const { page } = await visit(c, `/?insee=${CITY}`);
  site.asked.length = 0;
  await page.locator(BUTTON).waitFor({ timeout: 30_000 });
  const said = await text(page, BUTTON);
  const mb = Number(said.match(/([\d,]+) Mo$/)?.[1].replace(",", "."));
  check(
    "its weight said before anything is asked for",
    /^garder hors ligne · /.test(said) &&
      Math.abs(mb - KB / 1000) <= 0.5 &&
      !site.asked.some((a) => a.path === "/api/area/kept"),
    said,
  );

  // Slow enough to be seen, then stopped by the person.
  site.slow = 400;
  await press(page, BUTTON);
  check(
    "while it comes, how much is in, and « arrêter »",
    await reads(page, BUTTON, /[\d,]+ sur [\d,]+ Mo · arrêter/),
    await text(page, BUTTON),
  );
  // A mouse's button held down while the words change: Safari drops the click where the text
  // pressed is another by then.
  const box = await page.locator(BUTTON).boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  const words = await text(page, BUTTON);
  await until(async () => (await text(page, BUTTON)) !== words);
  const during = await page.locator(hook("commune.keep")).getAttribute("data-state");
  await page.mouse.up();
  check(
    "« arrêter », its words changing under the mouse, leaves nothing: no tile, no program",
    during === "keeping" && (await until(() => nothing(page))),
    JSON.stringify(await page.evaluate(() => caches.keys())),
  );

  // The network cut halfway: said, and gone on with where it was.
  await press(page, BUTTON);
  await until(async () => Object.values(await packs(page)).some((p) => p.tiles > 1));
  await site.cut();
  check(
    "cut halfway: said beside the button",
    await reads(page, hook("commune.keep"), /réseau s’est arrêté/, 40_000),
    await text(page, hook("commune.keep")),
  );
  const half = Object.values(await packs(page))[0];
  check("what had come is there, not said whole", half?.tiles > 0 && !half.whole);
  await site.back();
  await until(() => page.evaluate(() => fetch("/tiles/meta.json").then((r) => r.ok)));
  await until(async () => /^garder/.test((await text(page, BUTTON)) ?? ""), 40_000);
  site.slow = 0;
  site.asked.length = 0;
  check("asked again, it is kept", await keepCity(page));
  const now = Object.values(await packs(page))[0];
  // The directories are read again, then only the stretches that lacked.
  const again = site.asked.filter((a) => a.range).length;
  check(
    "by the stretches that lacked only",
    again < now.tiles && again >= now.tiles - half.tiles,
    `${again} asked, ${half.tiles} there of ${now.tiles}`,
  );
  check(
    "it weighs what was said",
    Math.abs(now.bytes / 1000 - KB) < KB * 0.15,
    `${KB} KB said, ${Math.round(now.bytes / 1000)} kept`,
  );
  check(
    "the panel says it is in this device, with « retirer »",
    (await text(page, BUTTON)) === "retirer" &&
      (await reads(page, hook("commune.keep"), /^dans (ce téléphone|cet appareil) · /)),
    await text(page, hook("commune.keep")),
  );
  const kept = site.asked.filter((a) => a.path === "/api/area/kept");
  check(
    "its cameras asked once, without the session the page has",
    kept.length === 1 && kept[0].cookie === null && (await c.cookies(site.url)).length === 1,
    JSON.stringify(kept),
  );
  // Everything the device holds, read as text (what is compressed, unpacked).
  const account = await page.evaluate(async (name) => {
    const found = [];
    for (const cache of await caches.keys())
      for (const q of await (await caches.open(cache)).keys()) {
        const r = await (await caches.open(cache)).match(q);
        if ((await window.unpacked(r)).includes(name)) found.push(q.url);
      }
    return { found, local: localStorage.getItem("lacarte.compte") };
  }, NAME);
  check(
    "nothing of the account in what is kept; its pseudonym alone beside it",
    account.found.length === 0 && account.local === NAME,
    JSON.stringify(account),
  );
  check(
    "no answer in error, partial or of the API's account in any cache",
    await page.evaluate(async () => {
      for (const name of await caches.keys())
        for (const q of await (await caches.open(name)).keys()) {
          const r = await (await caches.open(name)).match(q);
          if (r.status !== 200 || /\/api\/|\/revue/.test(q.url)) return `${r.status} ${q.url}`;
        }
      return true;
    }),
  );
  await c.close();
}

// --- without network ----------------------------------------------------------------------------

{
  // Another visit, the server gone before it.
  await site.cut();
  const c = await browser("keep");
  const { page } = await visit(c);
  check("the server cut, the site opens", (await fromDevice(page)) && (await drawn(page)));
  await loaded(page);
  const there = await seen(page);
  check(
    "on the commune kept: its streets, those the map does not measure too",
    there.streets > 3 && there.protomaps > 20 && there["streetless-lanes"] > 0,
    JSON.stringify(there),
  );
  // The extract's cameras that film no way are at its western edge, out of a phone's first view.
  const dots = await page.evaluate(async () => {
    const map = window.__map;
    const { features } = await map.getSource("streetless").getData();
    const dot = features.find((f) => f.geometry.type === "Point");
    if (!dot) return "none in the file";
    const was = { center: map.getCenter(), zoom: map.getZoom() };
    const rests = () => new Promise((then) => map.once("idle", then));
    map.jumpTo({ center: dot.geometry.coordinates, zoom: 14 });
    await rests();
    const n = map.queryRenderedFeatures({ layers: ["streetless-alone"] }).length;
    map.jumpTo(was);
    await rests();
    return n;
  });
  check("and its cameras that film none, a dot each", dots > 0, String(dots));
  check(
    "« hors ligne » said in a bar",
    /^hors ligne/.test((await text(page, hook("shell.offline-bar"))) ?? ""),
    await text(page, hook("shell.offline-bar")),
  );
  const covered = await page.evaluate((bar) => {
    const { bottom } = document.querySelector(bar).getBoundingClientRect();
    return [...document.querySelectorAll(`[data-go-obstacle]:not(${bar}, [data-go="shell.bar"])`)]
      .filter((el) => el.checkVisibility() && el.getBoundingClientRect().height > 0)
      .filter((el) => el.getBoundingClientRect().top < bottom)
      .map((el) => el.dataset.go);
  }, hook("shell.offline-bar"));
  check("and nothing of the map's is under it", !covered.length, covered.join());
  check(
    "light, and the setting not touched",
    await page.evaluate(() => !localStorage.getItem("lacarte.leger")),
  );
  check("nothing said missing on the commune", !(await page.locator(NOTICE).isVisible()));
  for (const zoom of [11, 13, 15, 16.5, 18]) {
    await page.evaluate(([z, at]) => window.__map.jumpTo({ zoom: z, center: at }), [zoom, CAM_AT]);
    await loaded(page);
    const on = await seen(page);
    check(
      `zoom ${zoom}: drawn, and nothing said missing`,
      on.protomaps > 0 && !(await page.locator(NOTICE).isVisible()),
      JSON.stringify(on),
    );
  }
  // Away from it: a sentence and the way back, never a blank map without a word.
  await page.evaluate(() => window.__map.jumpTo({ zoom: 14, center: [2.35, 48.86] }));
  check(
    "elsewhere, the map says that it has nothing",
    await reads(page, NOTICE, /n’est pas gardée.*voir Courbevoie/),
    await text(page, NOTICE),
  );
  await press(page, `${NOTICE} button`);
  check(
    "« voir Courbevoie » goes back to it",
    await until(() => page.evaluate(() => Math.abs(window.__map.getCenter().lng - 2.255) < 0.03)),
  );
  const sheetPage = await visit(c, `/?cam=${CAM}`);
  check(
    "the sheet of a kept camera opens",
    await reads(sheetPage.page, hook("fiche.name"), /Méduse Essai/),
    await text(sheetPage.page, hook("fiche.name")),
  );
  await sheetPage.page.close();
  const panel = await visit(c, `/?insee=${CITY}`);
  check(
    "the commune's panel too, its cameras in it",
    await reads(panel.page, "#sheet, .go-panel", /Méduse Essai/i),
    (await text(panel.page, ".go-panel"))?.slice(0, 600),
  );
  await panel.page.close();
  for (const [path, pattern] of [
    ["/?compte", /Hors ligne : votre compte|connecter/i],
    ["/?classement", /Hors ligne : le classement s’ouvrira avec le réseau/],
  ]) {
    const p = await visit(c, path);
    check(
      `${path}: one sentence, not a blank page`,
      await until(async () =>
        pattern.test(await p.page.evaluate(() => document.body.innerText.replace(/\s+/g, " "))),
      ),
      (await p.page.evaluate(() => document.body.innerText)).replace(/\s+/g, " ").slice(-200),
    );
    await p.page.close();
  }
  // The network back under the page.
  await site.back();
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  check(
    "the network back, the bar goes",
    await until(async () => !(await page.locator(hook("shell.offline-bar")).isVisible()), 40_000),
  );
  check(
    "and what was missing in sight comes, the map not moved: it is whole",
    await loaded(page),
    JSON.stringify(
      await page.evaluate(() =>
        Object.keys(window.__map.getStyle().sources).filter((s) => !window.__map.isSourceLoaded(s)),
      ),
    ),
  );
  // Cut under an open page: the light mode comes on with the map there, then another theme.
  await page.evaluate((at) => window.__map.jumpTo({ zoom: 14, center: at }), CAM_AT);
  await loaded(page);
  const ground = () =>
    page.evaluate(() => {
      const { layers } = window.__map.getStyle();
      return layers.find((l) => l.type === "background").paint["background-color"];
    });
  const theme = async () => {
    if (device === "phone") {
      await press(page, hook("shell.menu"));
      await press(page, hook("shell.menu.theme"));
      await press(page, hook("shell.menu"));
    } else await press(page, hook("shell.mode"));
  };
  await site.cut();
  await page.evaluate(() => window.dispatchEvent(new Event("offline")));
  await reads(page, hook("shell.offline-bar"), /^hors ligne/);
  await loaded(page);
  const before = await ground();
  await theme();
  check(
    "the network cut, then another theme: the map takes it",
    await until(async () => (await ground()) !== before, 8000),
    `${before} → ${await ground()}`,
  );
  await loaded(page);
  check(
    "and is drawn, the commune still there",
    ((await seen(page)).streets ?? 0) > 3,
    JSON.stringify(await seen(page)),
  );
  await theme();
  await site.back();
  await page.close();

  // Connected to a network that says nothing for 20 s.
  site.mute = 20_000;
  const mute = await visit(c);
  check(
    "a network mute for 20 s: the page within 4 s, the commune drawn, « hors ligne » said",
    mute.ms < 9000 &&
      (await drawn(mute.page)) &&
      (await loaded(mute.page)) &&
      ((await seen(mute.page)).streets ?? 0) > 3 &&
      (await reads(mute.page, hook("shell.offline-bar"), /^hors ligne/)),
    `${mute.ms} ms`,
  );
  site.mute = 0;
  await c.close();
}

// --- the mark that something is kept, lost --------------------------------------------------------

{
  // Seen in WebKit on a loaded machine: the mark that something is kept was lost, what is kept was
  // not. Lost here on purpose.
  const c = await browser("keep");
  const lose = (page) => page.evaluate(() => localStorage.removeItem("lacarte.gardees"));
  const first = await visit(c);
  await drawn(first.page);
  await lose(first.page);
  await first.page.close();
  await site.cut();
  const cut = await visit(c);
  check(
    "the mark lost, the server cut: the commune is there",
    (await drawn(cut.page)) &&
      (await loaded(cut.page)) &&
      ((await seen(cut.page)).streets ?? 0) > 3,
  );
  await lose(cut.page);
  await cut.page.close();
  await site.back();
  const again = await visit(c);
  await drawn(again.page);
  await sleep(6000);
  check(
    "the mark lost, with the network: the program and the commune stay, the mark is back",
    Object.values(await packs(again.page)).some((p) => p.whole) &&
      (await again.page.evaluate(
        async () =>
          localStorage.getItem("lacarte.gardees") !== null &&
          (await navigator.serviceWorker.getRegistration()) !== undefined &&
          (await caches.keys()).some((k) => k.startsWith("habillage-")),
      )),
  );
  await c.close();
}

// --- with a network, what each deploy makes again is the site's -----------------------------------

{
  // The panels' files, the game's tables, the coats of arms: made again under the same map's build.
  const FILE = "/data/jeu/places/92.json";
  const PANEL = ".go-panel";
  const ranked = (rank, of) => {
    const file = JSON.parse(readFileSync(join(DIST, FILE), "utf8"));
    file.communes[CITY].epci = { code: "0", name: "Essai", kind: null, rank, of };
    return file;
  };
  const c = await browser("keep");
  const ask = async () => {
    const { page } = await visit(c, `/?insee=${CITY}`);
    await page
      .locator(BUTTON)
      .waitFor({ timeout: 20_000 })
      .catch(() => {});
    return page;
  };
  site.instead[FILE] = ranked(33, 47);
  site.asked.length = 0;
  let page = await ask();
  check(
    "the panel's file made again, the map's build the same: its new figures",
    await reads(page, PANEL, /33 ?e ?\/ ?47/),
    (await text(page, PANEL))?.slice(0, 200),
  );
  await loaded(page);
  check(
    "and the map's tiles are still the device's",
    (await page.evaluate(() => window.stretches)) > 0,
  );
  // What is kept made of an older form, which a new page cannot read.
  await page.evaluate(async (path) => {
    const name = (await caches.keys()).find((k) => k.startsWith("horsligne-"));
    const cache = await caches.open(name);
    window.kept = await cache.match(path);
    await cache.put(path, new Response("{}", { headers: { "Content-Type": "application/json" } }));
  }, FILE);
  const other = await ask();
  check(
    "a kept copy of an older form keeps nobody from the new one",
    await reads(other, PANEL, /33 ?e ?\/ ?47/),
    (await text(other, PANEL))?.slice(0, 200),
  );
  await other.close();
  await page.evaluate(async (path) => {
    const name = (await caches.keys()).find((k) => k.startsWith("horsligne-"));
    await (await caches.open(name)).put(path, window.kept);
  }, FILE);
  await page.close();
  for (const how of ["mute", "cut", 502]) {
    site.broken[FILE] = how;
    const t0 = Date.now();
    page = await ask();
    check(
      `the file ${typeof how === "number" ? "in error" : how}: the kept one, within 10 s`,
      Date.now() - t0 < 10_000 && !/33 ?e/.test((await text(page, PANEL)) ?? "33e"),
      `${Date.now() - t0} ms, ${site.asked.filter((a) => a.path === FILE).length} asked`,
    );
    await page.close();
  }
  site.broken = {};
  site.instead = {};
  await c.close();
}

// --- who is signed in, once the network answers ---------------------------------------------------

{
  const cookie = { name: "essai", value: "1", url: site.url, httpOnly: true };
  const name = (page) => page.evaluate(() => localStorage.getItem("lacarte.compte"));
  const adds = (page) =>
    until(() => page.evaluate(() => document.querySelector("#fab-add")?.hidden === false), 10_000);
  // A browser that says « no network » and is wrong, where nothing is kept.
  const c = await browser("wrong");
  await c.addCookies([cookie]);
  await c.addInitScript(() =>
    Object.defineProperty(Navigator.prototype, "onLine", { get: () => false }),
  );
  site.asked.length = 0;
  const { page } = await visit(c, `/#17/${CAM_AT[1]}/${CAM_AT[0]}`);
  await drawn(page);
  check(
    "a browser wrongly « without network »: who is signed in is asked all the same, and may add",
    (await adds(page)) === true && site.asked.some((a) => a.path === "/api/me"),
  );
  await c.close();

  // The page too long to come, the kept one in its place, then a network that is well.
  const d = await browser("keep");
  await d.addCookies([cookie]);
  const first = await visit(d);
  await until(async () => (await name(first.page)) === NAME);
  await first.page.close();
  await d.clearCookies(); // Its session ended elsewhere.
  site.asked.length = 0;
  site.broken["/"] = "mute";
  const kept = await visit(d, `/#17/${CAM_AT[1]}/${CAM_AT[0]}`);
  site.broken = {};
  const over = await until(async () => (await name(kept.page)) === null, 20_000);
  check(
    "the kept page shown, then the network: the session is asked for, and one ended is said so",
    (await fromDevice(kept.page)) && over === true && site.asked.some((a) => a.path === "/api/me"),
    `${await name(kept.page)} ${site.asked.filter((a) => a.path === "/api/me").length}`,
  );
  await d.close();
}

// --- « garder » pressed as the visit tidies -------------------------------------------------------

{
  // On a slow network the visit's tidying, 3 s after the map, comes while the commune kept has a mark
  // and nothing else yet. Held there until the tidying is over, here then in another tab.
  const c = await browser("early");
  await c.addCookies([{ name: "essai", value: "1", url: site.url, httpOnly: true }]);
  const marks = (page) =>
    page.evaluate(() => ["lacarte.gardees", "lacarte.compte"].map((k) => localStorage.getItem(k)));
  const { page } = await visit(c, `/?insee=${CITY}`);
  await page.locator(BUTTON).waitFor({ timeout: 30_000 });
  let goOn = () => {};
  site.held["/tiles/meta.json"] = new Promise((done) => {
    goOn = done;
  });
  site.asked.length = 0;
  const asks = () => site.asked.filter((a) => a.path === "/sw.js").length;
  await press(page, BUTTON);
  await until(() => asks() >= 2, 20_000);
  await sleep(700);
  const here = await marks(page);
  delete site.held["/tiles/meta.json"];
  const { page: other } = await visit(c);
  const before = asks();
  await until(() => asks() > before, 20_000);
  await sleep(700);
  const there = await marks(page);
  goOn();
  const done = await until(() => whole(page), 60_000);
  check(
    "« garder » pressed as the visit tidies, or as another tab does: the marks stay",
    [here, there, await marks(page)].every((m) => m[0] === "1" && m[1] === NAME) && done === true,
    JSON.stringify([here, there, await marks(page), done]),
  );
  await other.close();
  await page.close();
  await site.cut();
  const { page: without } = await visit(c, `/#17/${CAM_AT[1]}/${CAM_AT[0]}`);
  await drawn(without);
  const adds = await until(
    () => without.evaluate(() => document.querySelector("#fab-add")?.hidden === false),
    10_000,
  );
  check("and without network one may add", adds === true, JSON.stringify(await marks(without)));
  await site.back();
  await c.close();
}

// --- taken away, then kept again on the same page --------------------------------------------------

{
  const program = (page) =>
    page.evaluate(async () => {
      const r = await navigator.serviceWorker.getRegistration("/sw.js");
      return r?.active?.state ?? "none";
    });
  /** The browser closed, then opened without network. */
  const reopened = async () => {
    await site.cut();
    const c = await browser("again");
    const opens = await visit(c).then(
      ({ page }) => fromDevice(page),
      () => false,
    );
    await c.close();
    await site.back();
    return opens;
  };
  let c;
  let page;
  for (const [where, leaves] of [
    ["from the page opened again", true],
    ["without leaving the page", false],
  ]) {
    c = await browser("again");
    ({ page } = await visit(c, `/?insee=${CITY}`));
    await page.locator(BUTTON).waitFor({ timeout: 30_000 });
    // The second time, what the first one left is there.
    if ((await text(page, BUTTON)) !== "retirer") await keepCity(page);
    await reads(page, BUTTON, /^retirer$/);
    await press(page, BUTTON);
    const left = await until(() => nothing(page));
    if (leaves) {
      await page.close();
      ({ page } = await visit(c, `/?insee=${CITY}`));
    }
    await reads(page, BUTTON, /^garder/);
    await keepCity(page);
    const said = await reads(page, BUTTON, /^retirer$/);
    await c.close();
    const opens = await reopened();
    check(
      `kept, taken away, kept again ${where}: the site opens without network`,
      left === true && said === true && opens,
      JSON.stringify([left, said, opens]),
    );
  }

  // A device whose browser lost the program, what is kept still there.
  const lose = async () => {
    c = await browser("again");
    ({ page } = await visit(c, "/sw-off.js"));
    await page.evaluate(async () =>
      (await navigator.serviceWorker.getRegistration("/sw.js"))?.unregister(),
    );
    await c.close();
  };
  /** Its next visit: the program, the communes. */
  const next = async () => {
    c = await browser("again");
    ({ page } = await visit(c));
    return [await program(page), Object.values(await packs(page)).length];
  };
  await lose();
  const lost = await next();
  const back = await until(async () => (await program(page)) === "activated");
  await c.close();
  const mended = await reopened();
  check(
    "the program lost, the commune still there: put back by one visit with network",
    lost.join() === "none,1" && back === true && mended,
    JSON.stringify([lost, back, mended]),
  );

  // Stopped by the site meanwhile: nothing comes back.
  await lose();
  site.stop = join(TMP, "stop-again");
  mkdirSync(site.stop);
  writeFileSync(join(site.stop, "sw.js"), readFileSync(join(WEB, "sw/off.js")));
  const without = await next();
  const gone = await until(() => nothing(page));
  await sleep(4000);
  check(
    "while the site has it stopped, it is not put back, and what is kept goes",
    without.join() === "none,1" && gone === true && (await nothing(page)),
    JSON.stringify([without, gone, await nothing(page)]),
  );
  site.stop = null;
  await c.close();
}

// --- a camera taken off the map since ------------------------------------------------------------

{
  // On a phone that spares its data, whose copies are not made again.
  const c = await browser("keep");
  await c.addInitScript(() =>
    Object.defineProperty(Navigator.prototype, "connection", {
      get: () => Object.assign(new EventTarget(), { saveData: true, effectiveType: "4g" }),
    }),
  );
  const ID = Number(CAM.slice(1)) * 3;
  const look = async () => {
    await site.cut();
    const { page } = await visit(c, `/#17.5/${CAM_AT[1]}/${CAM_AT[0]}`);
    await loaded(page);
    await until(() => page.evaluate(() => window.__map.queryRenderedFeatures().length > 0));
    await sleep(1500);
    const points = await page.evaluate(
      (id) =>
        window.__map.queryRenderedFeatures().filter((f) => f.id === id || f.properties.i === id)
          .length,
      ID,
    );
    await page.close();
    const panel = await visit(c, `/?insee=${CITY}`);
    await until(async () => /répertoriée/.test((await text(panel.page, ".go-panel")) ?? ""));
    await sleep(500);
    const list = (await text(panel.page, ".go-panel")) ?? "";
    await panel.page.close();
    const sheetPage = await visit(c, `/?cam=${CAM}`);
    await drawn(sheetPage.page);
    await reads(sheetPage.page, "body", /Méduse Essai|Bulot Tiré/, 6000);
    const sheet = (await text(sheetPage.page, "body")) ?? "";
    await sheetPage.page.close();
    await site.back();
    const own = [list, sheet].map((said) => /Bulot Tiré/.test(said));
    return { points, list: /Méduse Essai/.test(list), sheet: /Méduse Essai/.test(sheet), own };
  };
  const before = await look();
  check(
    "without network, a kept camera: its point and field, its row, its sheet",
    before.points > 0 && before.list && before.sheet,
    JSON.stringify(before),
  );
  api.off.add(CAM);
  site.asked.length = 0;
  let { page } = await visit(c);
  await until(() => site.asked.some((a) => a.path === "/api/area/shown"));
  await sleep(500);
  await page.close();
  const after = await look();
  check(
    "taken off the map since: after one visit with network, none of them is left",
    !after.points && !after.list && !after.sheet,
    JSON.stringify(after),
  );
  const asks = site.asked.filter((a) => a.path.startsWith("/api/area/"));
  check(
    "by one small request without the session, the copy not made again",
    asks.length > 0 && asks.every((a) => a.path === "/api/area/shown" && a.cookie === null),
    JSON.stringify(asks.map((a) => a.path + a.query)),
  );
  api.off.clear();
  ({ page } = await visit(c));
  await sleep(2500);
  await page.close();
  const back = await look();
  check(
    "put back, it returns after another visit",
    back.points === before.points && back.list && back.sheet,
    JSON.stringify(back),
  );
  api.named = false;
  ({ page } = await visit(c));
  await sleep(2500);
  await page.close();
  const renamed = await look();
  check(
    "its written name no longer said by the site: nowhere without network, its drawn one is back",
    renamed.points === before.points &&
      !renamed.list &&
      !renamed.sheet &&
      renamed.own.every(Boolean),
    JSON.stringify(renamed),
  );
  api.named = true;
  await c.close();
}

// --- a camera beside the commune, in its tiles -----------------------------------------------------

{
  // The commune's frame cut short of a camera: the tiles kept go on past it, and draw it.
  const places = JSON.parse(readFileSync(join(ONE, "data/jeu/places/92.json"), "utf8"));
  const frame = places.communes[CITY].frame;
  frame[0] = EDGE_AT[0] + 0.0016;
  site.instead["/data/jeu/places/92.json"] = places;
  const c = await browser("edge");
  const { page } = await visit(c, `/?insee=${CITY}`);
  await page.locator(BUTTON).waitFor({ timeout: 30_000 });
  await keepCity(page);
  await page.close();
  const id = Number(EDGE.slice(1)) * 3;
  /** Its point and its field; its dot, from farther. */
  const look = async () => {
    await site.cut();
    const out = [];
    for (const z of [17.5, 13.5]) {
      const { page } = await visit(c, `/#${z}/${EDGE_AT[1]}/${EDGE_AT[0]}`);
      await loaded(page);
      await until(() => page.evaluate(() => window.__map.queryRenderedFeatures().length > 0));
      await sleep(1500);
      out.push(
        await page.evaluate(
          ([n, name]) =>
            window.__map
              .queryRenderedFeatures()
              .filter((f) => f.id === n || f.properties.i === n || f.properties.id === name).length,
          [id, EDGE],
        ),
      );
      await page.close();
    }
    await site.back();
    return out;
  };
  const before = await look();
  api.off.add(EDGE);
  site.asked.length = 0;
  const { page: visited } = await visit(c);
  await until(() => site.asked.some((a) => a.path === "/api/area/shown"));
  await sleep(500);
  await visited.close();
  const after = await look();
  check(
    "a camera beside the commune, in its tiles: gone too after one visit, its point and its dot",
    EDGE_AT[0] < frame[0] && before.every((n) => n > 0) && after.every((n) => n === 0),
    JSON.stringify([before, after]),
  );
  api.off.clear();
  site.instead = {};
  await c.close();
}

// --- /sw.js that is neither the program nor its stop ------------------------------------------------

{
  // A file missing, the page of a portal or of a site in repair: no word of the site's.
  const c = await browser("keep");
  const { page: open } = await visit(c);
  await drawn(open);
  const had = Object.keys(await packs(open)).join();
  for (const how of [404, "portal"]) {
    site.broken["/sw.js"] = how;
    site.asked.length = 0;
    const { page } = await visit(c);
    await until(() => site.asked.some((a) => a.path === "/sw.js"));
    await sleep(1500);
    check(
      `/sw.js ${how === 404 ? "missing" : "another page"}: what is kept stays, the program too`,
      had !== "" &&
        Object.keys(await packs(page)).join() === had &&
        Object.values(await shells(page)).some((s) => s.whole),
      JSON.stringify(await page.evaluate(() => caches.keys())),
    );
    await page.close();
  }
  site.broken = {};
  await c.close();
}

// --- kept too long, another build of the map, no room, « retirer » ------------------------------

{
  let c = await browser("keep");
  let { page } = await visit(c);
  const [first] = Object.keys(await packs(page));
  /** The copy said made `days` ago. */
  const age = (days) =>
    page.evaluate(async (n) => {
      const name = (await caches.keys()).find((k) => k.startsWith("horsligne-"));
      const cache = await caches.open(name);
      const done = JSON.parse(await window.unpacked(await cache.match("/fini")));
      const day = new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);
      await cache.put("/fini", new Response(JSON.stringify({ ...done, day })));
    }, days);
  const near = await visit(c, `/#14/${CAM_AT[1]}/${CAM_AT[0]}`);
  await loaded(near.page);
  check(
    "with the network too, the map reads what is kept first",
    (await near.page.evaluate(() => window.stretches)) > 0,
  );
  await near.page.close();
  await age(29);
  site.asked.length = 0;
  await page.close();
  ({ page } = await visit(c));
  await drawn(page);
  await sleep(6000);
  check(
    "kept 29 days: left as it is",
    Object.keys(await packs(page)).join() === first &&
      !site.asked.some((a) => a.path === "/api/area/kept"),
  );
  await age(31);
  api.down.add("/api/area/kept");
  await page.close();
  ({ page } = await visit(c));
  await until(() => site.asked.some((a) => a.path === "/api/area/kept"));
  await sleep(500);
  check(
    "kept 31 days, the server failing: the old copy is there, whole",
    (await packs(page))[first]?.whole === true,
    JSON.stringify(Object.entries(await packs(page)).map(([k, v]) => [k, v.whole])),
  );
  api.down.clear();
  await page.close();
  ({ page } = await visit(c));
  check(
    "at the next good network it is made again, without asking, and the old one goes",
    await until(async () => {
      const all = Object.entries(await packs(page));
      return all.length === 1 && all[0][0] !== first && all[0][1].whole;
    }, 40_000),
    JSON.stringify(Object.entries(await packs(page)).map(([k, v]) => [k, v.whole])),
  );
  await page.close();

  // The map made again on the server: the old copy opens without network, then the new one is made.
  ({ page } = await visit(c));
  const [second] = Object.keys(await packs(page));
  site.root = rebuildMap(build(3), "essai-carte-2");
  api.build = "essai-carte-2";
  await page.close();
  site.asked.length = 0;
  ({ page } = await visit(c, `/#14/${CAM_AT[1]}/${CAM_AT[0]}`));
  await loaded(page);
  check(
    "another build of the map: the page reads it from the network, not the old copy",
    (await page.evaluate(() => window.stretches)) === 0,
    `${await page.evaluate(() => window.stretches)} stretches read`,
  );
  check(
    "and the copy is made again",
    await until(async () => {
      const all = Object.entries(await packs(page));
      return all.length === 1 && all[0][0] !== second && all[0][1].whole;
    }, 40_000),
  );
  site.root = ONE;
  api.build = BUILD;
  await c.close();

  // No room: nothing half written.
  c = await browser("room");
  ({ page } = await visit(c, `/?insee=${CITY}`));
  await page.locator(BUTTON).waitFor({ timeout: 30_000 });
  if (engine === "chromium") {
    const cdp = await c.newCDPSession(page);
    await cdp.send("Storage.overrideQuotaForOrigin", { origin: site.url, quotaSize: 700_000 });
  } else
    await page.evaluate(() => {
      StorageManager.prototype.estimate = async () => ({ quota: 700_000, usage: 0 });
    });
  await press(page, BUTTON);
  check(
    "no room for it: said, nothing left",
    (await reads(page, hook("commune.keep"), /Pas assez de place/)) &&
      (await until(() => nothing(page))),
    await text(page, hook("commune.keep")),
  );
  await c.close();

  // Room for the commune, not for the site itself, which comes last: the room is said, not the
  // network, and neither is left half there. The page is told there is room, to go that far; WebKit
  // has no quota to set, so there a file of the shell is missing and its writing here refused.
  c = await browser("room-shell");
  ({ page } = await visit(c, `/?insee=${CITY}`));
  await page.locator(BUTTON).waitFor({ timeout: 30_000 });
  await page.evaluate((real) => {
    StorageManager.prototype.estimate = async () => ({ quota: 1e9, usage: 0 });
    if (real) return;
    const put = Cache.prototype.put;
    Cache.prototype.put = function (path, r) {
      if (path === "/essai") throw new DOMException("full", "QuotaExceededError");
      return put.call(this, path, r);
    };
  }, engine === "chromium");
  if (engine === "chromium") {
    const cdp = await c.newCDPSession(page);
    const quotaSize = KB * 1000 + 1_500_000;
    await cdp.send("Storage.overrideQuotaForOrigin", { origin: site.url, quotaSize });
  } else site.broken["/carte-chargement.js"] = 404;
  site.asked.length = 0;
  await press(page, BUTTON);
  check(
    "room for the commune, not for the site: the room is said, nothing left of either",
    (await reads(page, hook("commune.keep"), /Pas assez de place/, 40_000)) &&
      site.asked.some((a) => a.path.startsWith("/assets/")) &&
      (await until(() => nothing(page))),
    JSON.stringify([
      await text(page, hook("commune.keep")),
      await page.evaluate(() => caches.keys()),
    ]),
  );
  site.broken = {};
  await c.close();
  const shell = JSON.parse(
    /^const SHELL = (.*);$/m.exec(readFileSync(join(ONE, "sw.js"), "utf8"))[1],
  );
  const weight = shell.reduce((n, [path]) => n + statSync(join(ONE, path)).size, 0);
  check(
    "the site itself weighs no more than the room counted for it",
    weight > 1e6 && weight < SHELL_BYTES,
    `${weight} of ${SHELL_BYTES}`,
  );

  // The server busy with other communes: asked again, then said, and gone on with at the next try.
  c = await browser("busy");
  ({ page } = await visit(c, `/?insee=${CITY}`));
  await page.locator(BUTTON).waitFor({ timeout: 30_000 });
  api.busy = true;
  site.asked.length = 0;
  await press(page, BUTTON);
  const again = await reads(page, hook("commune.keep"), /réessayez/, 30_000);
  const times = site.asked.filter((a) => a.path === "/api/area/kept").length;
  const here = Object.values(await packs(page));
  api.busy = false;
  site.asked.length = 0;
  check(
    "the server busy: asked three times, « réessayez », what came is kept for it",
    again && times === 3 && here.length === 1 && !here[0].whole && here[0].tiles > 0,
    `${times}, ${JSON.stringify(here.map((p) => [p.whole, p.tiles]))}`,
  );
  check(
    "and the next try goes on from there",
    (await keepCity(page)) && Object.keys(await packs(page)).length === 1,
  );
  await c.close();

  // The tab closed halfway: made whole at the next visit.
  c = await browser("closed");
  ({ page } = await visit(c, `/?insee=${CITY}`));
  site.slow = 400;
  await press(page, BUTTON);
  await until(async () => Object.values(await packs(page)).some((p) => p.tiles > 1));
  await page.close();
  await c.close();
  site.slow = 0;
  c = await browser("closed");
  ({ page } = await visit(c));
  check(
    "the browser closed halfway: made whole at the next visit",
    await until(() => whole(page), 40_000),
    JSON.stringify(Object.values(await packs(page)).map((p) => [p.whole, p.tiles])),
  );

  // The « hors ligne » page: found, kept, removed.
  const usage = () => page.evaluate(async () => (await navigator.storage.estimate()).usage ?? 0);
  await page.close();
  ({ page } = await visit(c, "/?horsligne"));
  check(
    "the page lists it",
    (await reads(page, hook("horsligne.kept"), /Courbevoie/)) &&
      (await reads(page, hook("horsligne.here"), /dans (ce téléphone|cet appareil) ?[\d,]+ Mo/)),
    await text(page, hook("horsligne.here")),
  );
  const safari = await page.locator(hook("horsligne.iphone")).count();
  check(
    "Safari's seven days said on an iPhone only",
    safari === (device === "phone" ? 1 : 0),
    String(safari),
  );
  const held = await usage();
  const full = disk("closed");
  await press(page, hook("horsligne.remove"));
  check(
    "« retirer » empties every cache and takes the program away",
    await until(() => nothing(page)),
  );
  // What the browser says is used, and what is on the disk (WebKit counts late).
  const gone = await until(async () => (await usage()) < held / 4 || disk("closed") < full / 4);
  check(
    "and gives the room back",
    gone === true,
    `said ${kb(held)} → ${kb(await usage())}, on the disk ${kb(full)} → ${kb(disk("closed"))}`,
  );
  check("nothing kept, no word on Safari", !(await page.locator(hook("horsligne.iphone")).count()));
  check(
    "no mark left on the device",
    await page.evaluate(
      () => !localStorage.getItem("lacarte.gardees") && !localStorage.getItem("lacarte.compte"),
    ),
  );
  api.down.add("/api/search");
  await page.locator(hook("horsligne.search")).fill("courb");
  check(
    "a search that fails says so",
    await reads(page, hook("horsligne.said"), /la recherche ne répond pas/),
    await text(page, hook("horsligne.said")),
  );
  api.down.delete("/api/search");
  await page.locator(hook("horsligne.search")).fill("courbev");
  check(
    "a commune searched, its weight beside it",
    await reads(page, hook("horsligne.found"), /Courbevoie[\d,]+ Mo/),
    await text(page, hook("horsligne.found")),
  );
  await press(page, hook("horsligne.keep"));
  check(
    "and kept from there, the site with it",
    (await until(() => whole(page), 40_000)) === true &&
      Object.values(await shells(page)).some((s) => s.whole),
    await text(page, hook("horsligne.said")),
  );
  await c.close();
}

/** What a profile's caches weigh on the disk. */
function disk(profile) {
  const files = readdirSync(join(TMP, `profile-${profile}`), { recursive: true });
  let bytes = 0;
  for (const f of files.filter((name) => /CacheStorage/.test(name)))
    try {
      const s = statSync(join(TMP, `profile-${profile}`, f));
      if (s.isFile()) bytes += s.size;
    } catch {
      // Gone while it was counted.
    }
  return bytes;
}

/** The program installed, by a commune kept. */
const install = async (page) => {
  await page.locator(BUTTON).waitFor({ timeout: 30_000 });
  if (!(await keepCity(page))) check("kept", false, await text(page, hook("commune.keep")));
};

// --- the shell --------------------------------------------------------------------------------

{
  const c = await browser("shell");
  const { page } = await visit(c, `/?insee=${CITY}`);
  check(
    "a visit installs nothing by itself",
    (await drawn(page)) &&
      (await page.evaluate(
        async () =>
          !(await navigator.serviceWorker.getRegistrations()).length &&
          !(
            await caches.keys()
          ).length,
      )),
  );
  site.asked.length = 0;
  await install(page);
  check(
    "the shell is kept whole",
    await until(() => has(ONE)(page)),
    JSON.stringify(Object.values(await shells(page)).map((s) => s.files)),
  );
  const kept = Object.values(await shells(page)).flatMap((s) => s.keys);
  const stray = kept.filter(
    (k) => /^\/(api|revue|registre|tiles|data|sw)/.test(k) || /revue|pmtiles/.test(k),
  );
  check(
    "nothing of the API, of /revue, of the tiles nor of the data in it",
    kept.length > 50 && !stray.length,
    stray.join(" "),
  );
  const listed = JSON.parse(
    readFileSync(join(ONE, "sw.js"), "utf8").match(/^const SHELL = (.*);$/m)[1],
  ).length;
  check(
    "every file of the build's shell, once",
    kept.length === listed,
    `${kept.length} / ${listed}`,
  );
  // Nothing past the shell is answered by the program: the server hears it all.
  site.asked.length = 0;
  const statuses = await page.evaluate(async () => {
    const out = {};
    for (const p of [
      "/api/me",
      "/api/camera?camera=n1",
      "/revue",
      "/tiles/meta.json",
      "/nulle-part",
    ])
      out[p] = await fetch(p, { cache: "no-store" }).then((r) => r.status, String);
    return out;
  });
  const heard = site.asked.map((a) => a.path);
  check(
    "the API, /revue and the tiles go to the server, errors as they are",
    statuses["/api/me"] === 401 &&
      statuses["/nulle-part"] === 404 &&
      statuses["/revue"] === 200 &&
      ["/api/me", "/api/camera", "/revue", "/tiles/meta.json"].every((p) => heard.includes(p)),
    JSON.stringify(statuses),
  );
  const after = Object.values(await shells(page)).flatMap((s) => s.keys);
  check("and none of it is kept", after.length === kept.length);

  // Without network: the server is gone, its port shut.
  await site.cut();
  const off = await visit(c, "/?commune=1");
  check(
    "the server cut, the site opens from the device",
    (await fromDevice(off.page)) && (await drawn(off.page)),
    `${off.ms} ms`,
  );
  const api = await off.page.evaluate(() =>
    fetch("/api/me").then(
      (r) => r.status,
      () => "failed",
    ),
  );
  check("the API is not pretended to", api === "failed", String(api));
  const policy = await off.page.evaluate(() => {
    const s = document.createElement("script");
    s.textContent = "window.written = true";
    document.head.append(s);
    return window.written ?? false;
  });
  check("the site's policy holds on the kept page", policy === false);
  await off.page.close();

  // A mute network: connected, nothing answered before 20 s.
  await site.back();
  site.mute = 20_000;
  const mute = await visit(c);
  const shown = await drawn(mute.page);
  const total = mute.ms;
  check(
    "a network mute for 20 s: the kept page after 4 s",
    (await fromDevice(mute.page)) && total > 3500 && total < 9000,
    `${total} ms`,
  );
  check("its code with it, without another wait", shown);
  site.mute = 0;
  await mute.page.close();
  const again = await visit(c);
  check(
    "the network back, the page is the server's",
    !(await fromDevice(again.page)) && (await drawn(again.page)),
    `${await fromDevice(again.page)} ${again.ms} ms`,
  );
  await c.close();
}

// --- a new build ------------------------------------------------------------------------------

{
  // Deployed under an open page: the next visit has it, the open one goes on with its own files.
  const c = await browser("shell");
  const { page: old } = await visit(c);
  await drawn(old);
  site.root = TWO;
  site.broken = { [firstAsset(TWO)]: 500 };
  const { page: now } = await visit(c);
  check(
    "deployed, the next visit is the new build at once",
    (await buildOf(now)) === "2" && (await drawn(now)),
  );
  // A file of the new one missing: the old one stays, whole, and serves without network.
  await sleep(2500);
  const s = await shells(now);
  check(
    "a file of the new shell in error: it is not said whole, the old one stays",
    s[`habillage-${versionOf(ONE)}`]?.whole === true &&
      s[`habillage-${versionOf(TWO)}`]?.whole !== true,
    JSON.stringify(Object.fromEntries(Object.entries(s).map(([k, v]) => [k, [v.files, v.whole]]))),
  );
  await site.cut();
  const half = await visit(c);
  check(
    "without network then, the old build opens",
    (await buildOf(half.page)) === "1" && (await drawn(half.page)),
  );
  await half.page.close();
  await site.back();
  // The open page of the old build asks for a screen it had not opened: its file is not on the
  // server any more.
  const status = await old.evaluate(async (path) => (await fetch(path)).status, lazyAsset(ONE));
  const gone = await fetch(site.url + lazyAsset(ONE)).then((r) => r.status);
  check(
    "a page of the old build finds its own code, gone from the server",
    status === 200 && gone === 404,
    `${status} ${gone}`,
  );
  // Repaired: the next visit completes it.
  site.broken = {};
  const { page: next } = await visit(c);
  check(
    "the file repaired, the next visit completes the new shell",
    await until(() => has(TWO)(next)),
  );
  check(
    "two pages of two builds, both alive",
    (await buildOf(old)) === "1" &&
      (await buildOf(next)) === "2" &&
      (await old.evaluate(() => document.readyState)) === "complete",
  );
  await c.close();
  // Every page closed: the new program takes over, the old shell leaves.
  const d = await browser("shell");
  const { page } = await visit(d);
  await drawn(page);
  check(
    "every page closed since, the old shell is gone",
    await until(async () => {
      const names = Object.keys(await shells(page));
      return names.length === 1 && names[0] === `habillage-${versionOf(TWO)}`;
    }),
    Object.keys(await shells(page)).join(" "),
  );
  await site.cut();
  const cut = await visit(d);
  check(
    "without network, the new build opens",
    (await buildOf(cut.page)) === "2" && (await fromDevice(cut.page)) && (await drawn(cut.page)),
  );
  await d.close();
  await site.back();
}

// --- the emergency stop -----------------------------------------------------------------------

{
  // The very command, its remote part run here by a stand-in for ssh, on a folder the server reads
  // as Caddy does (tests/test_deploy.py: a real Caddy).
  const bin = join(TMP, "bin");
  mkdirSync(bin);
  writeFileSync(join(bin, "ssh"), '#!/usr/bin/env bash\nshift\nexec bash -c "$1"\n', {
    mode: 0o755,
  });
  const offline = (what) =>
    new Promise((done) => {
      import("node:child_process").then(({ execFile }) =>
        execFile(
          resolve(WEB, "../deploy/offline.sh"),
          [what],
          {
            env: {
              PATH: `${bin}:${process.env.PATH}`,
              DEPLOY_TARGET: "deploy@vps.invalid",
              DEPLOY_PATH: TMP,
              PREVIEW_HOST: site.url,
            },
          },
          (e, out, err) => done({ code: e?.code ?? 0, out: `${out}${err}`.trim() }),
        ),
      );
    });
  const before = await browser("shell");
  const { page } = await visit(before);
  await drawn(page);
  const had = await page.evaluate(async () => {
    localStorage.setItem("lacarte.leger", "oui");
    await new Promise((done, no) => {
      const q = indexedDB.open("essai-envoi", 1);
      q.onupgradeneeded = () => q.result.createObjectStore("outbox", { keyPath: "uuid" });
      q.onsuccess = () => {
        const tx = q.result.transaction("outbox", "readwrite");
        tx.objectStore("outbox").put({ uuid: "u1" });
        tx.oncomplete = () => done(q.result.close());
      };
      q.onerror = no;
    });
    return {
      program: (await navigator.serviceWorker.getRegistrations()).length,
      caches: (await caches.keys()).length,
    };
  });
  check(
    "a browser that really has the program, a commune kept in it",
    had.program === 1 && had.caches === 2,
    JSON.stringify(had),
  );
  await before.close();
  site.stop = join(TMP, "offline-stop");
  const stop = await offline("stop");
  const status = await offline("status");
  check(
    "deploy/offline.sh stop: /sw.js is the stopping version",
    stop.code === 0 && status.out === "without network: stopped",
    `${stop.code} ${status.out}`,
  );
  const c = await browser("shell");
  const first = await visit(c);
  await drawn(first.page);
  const left = () =>
    first.page.evaluate(
      async () =>
        (await caches.keys()).length === 0 &&
        (await navigator.serviceWorker.getRegistrations()).length === 0,
    );
  check(
    "at the next visit, nothing kept is left and the program is gone",
    await until(left),
    JSON.stringify(
      await first.page.evaluate(async () => [
        await caches.keys(),
        (await navigator.serviceWorker.getRegistrations()).length,
      ]),
    ),
  );
  const spared = await first.page.evaluate(async () => {
    const n = await new Promise((done, no) => {
      const q = indexedDB.open("essai-envoi", 1);
      q.onsuccess = () => {
        const all = q.result.transaction("outbox").objectStore("outbox").getAll();
        all.onsuccess = () => done(all.result.length);
      };
      q.onerror = no;
    });
    return { waiting: n, setting: localStorage.getItem("lacarte.leger") };
  });
  await sleep(3000);
  check(
    "what waits to be sent and the settings are untouched",
    spared.waiting === 1 && spared.setting === "oui",
    JSON.stringify(spared),
  );
  await c.close();
  const d = await browser("shell");
  const second = await visit(d);
  check(
    "the visit after: the page is the server's, no program",
    (await drawn(second.page)) &&
      !(await fromDevice(second.page)) &&
      (await until(() => nothing(second.page))),
    JSON.stringify(
      await second.page.evaluate(async () => [
        await caches.keys(),
        (await navigator.serviceWorker.getRegistrations()).map((r) => r.active?.state),
      ]),
    ),
  );
  await site.cut();
  const none = await visit(d).then(
    () => "opened",
    () => "nothing",
  );
  check("without network then, nothing opens: it is really gone", none === "nothing");
  await d.close();
  await site.back();
  await offline("start");
  check(
    "deploy/offline.sh start: the release's is served again",
    (await offline("status")).out === "without network: running",
  );
}

/** An asset of a build's list that the first page does not ask for. */
function lazyAsset(root) {
  const page = readFileSync(join(root, "index.html"), "utf8");
  return assetsOf(root).find((p) => /\/projet-/.test(p) && p.endsWith(".js") && !page.includes(p));
}
function firstAsset(root) {
  // One no page asks for by itself.
  return assetsOf(root).find((p) => /\/classement-.*\.js$/.test(p));
}
function assetsOf(root) {
  return JSON.parse(readFileSync(join(root, "sw.js"), "utf8").match(/^const SHELL = (.*);$/m)[1])
    .map(([p]) => p)
    .filter((p) => p.startsWith("/assets/"));
}

check("no page error", errors.length === 0, errors.slice(0, 3).join(" | "));
await site.cut();
rmSync(TMP, { recursive: true, force: true });
const failed = checks.filter((ok) => !ok).length;
console.log(`${checks.length - failed} ok, ${failed} FAIL`);
process.exit(failed ? 1 : 0);

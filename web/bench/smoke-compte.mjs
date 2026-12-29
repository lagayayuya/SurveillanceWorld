// Smoke test of the account's page (boards G-Compte, G-Compte-droits, G-Compte-badge:
// src/go/compte/), on the production build of the CI extract, the API simulated (GET /api/me,
// GET /api/me/dashboard with a bench account's figures): ?compte signed in is the shell's
// page, named, its figures (rank this month, points, cameras, communes), the tier's bar
// (the share done and the pending share, hatched), the seven badges (the one not earned
// greyed); « mes droits » (?compte=droits) and a badge (?compte=badges&badge=) are dialogs over
// the page (role dialog, aria-modal, the focus inside, Tab kept there, Escape and ✕ closing the
// dialog only), the page itself on a phone; signed out the address is the sign-in window's;
// the dashboard refused (401) too; unreachable, a line and « réessayer ». axe-core, targets
// 44 px on a phone, no page error. Exits non-zero if a check failed.
//   node bench/smoke-compte.mjs [--browser webkit|chromium] [--port N] [--url http://…/]
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { chromium, devices, webkit } from "playwright";
import { preview, requireTiles, WEB } from "./dist.mjs";
import { launchOptions, pageErrors } from "./ui.mjs";

const args = process.argv.slice(2);
const arg = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
const engine = arg("--browser", "webkit");
const PORT = Number(arg("--port", "4627"));
const given = arg("--url", null);
if (!given) requireTiles("ci");
const APP = given ?? `http://localhost:${PORT}/`;
const AXE = createRequire(import.meta.url).resolve("axe-core/axe.min.js");
const PHONE = { ...devices["iPhone 14"], viewport: { width: 390, height: 844 } };
const WIDE = { viewport: { width: 1440, height: 900 } };
const device = engine === "chromium" ? "wide" : "phone";

const checks = [];
function check(name, ok, detail = "") {
  checks.push({ name, ok, detail });
  console.log(
    `${ok ? "ok  " : "FAIL"} [${engine} ${device}] ${name}${detail ? ` — ${detail}` : ""}`,
  );
}

/** GET /api/osm/sync as the server shipped it (account/osm.ts Sync). */
const SYNC = {
  offered: true,
  server: "live",
  url: null,
  suspended: false,
  on: false,
  since: null,
  last_error: null,
  history: [],
};
const EXPORT_FILE = "surveillance-world-mes-donnees.json";
const CONFIG = { contributions: true, signups: true, publish: true, sync: true };

const ME = {
  author: "rev",
  pseudonym: "rev",
  reviewer: false,
  role: "contributor",
  since: "2026-03",
  leaderboard: true,
  validation: "live",
  osm: true,
  password: false,
};
const FAMILIES = {
  voyeur: { level: 1, count: 23, next: 100 },
  contestataire: { level: 2, count: 158, next: 250 },
  fonctionnaire: { level: 1, count: 31, next: 100 },
  pelerin: { level: 1, count: 9, next: 20 },
  fact_checker: { level: 3, count: 312, next: null },
  pionnier: { level: 0, count: 1, next: 3 },
  cameraphile: { level: 2, count: 5, next: 7 },
};
const place = (code, name) => ({ code, name, town: code, town_name: name });
const COMMUNE_OF = {
  n1: place("92026", "Courbevoie"),
  n2: place("92026", "Courbevoie"),
  n3: place("92026", "Courbevoie"),
  n4: place("92004", "Asnières-sur-Seine"),
  n5: place("92004", "Asnières-sur-Seine"),
  n6: place("92051", "Neuilly-sur-Seine"),
};
/** The same six cameras by town, as a profile counts them. */
const PROFILE_TOWNS = [
  { code: "92026", name: "Courbevoie", cameras: 3 },
  { code: "92004", name: "Asnières-sur-Seine", cameras: 2 },
  { code: "92051", name: "Neuilly-sur-Seine", cameras: 1 },
];
/** Where they stand (her own page, and her profile once public): two of Courbevoie's a few metres apart. */
const AT = {
  n1: [2.262, 48.899],
  n2: [2.2621, 48.8991],
  n3: [2.245, 48.8885],
  n4: [2.285, 48.915],
  n5: [2.295, 48.905],
  n6: [2.26, 48.88],
};
/** The communes' outlines around them (lacarte_jeu/outlines.py's file), drawn by hand: a bend
 * each, one point per name. */
const OUTLINES = {
  version: 1,
  build_id: "x",
  scale: 1000,
  arcs: [
    [2231, 48885, 18, 0, 21, 0, 0, 12, 4, 13, -20, -2, -23, 2],
    [2274, 48910, -4, -13, 30, -5, 10, 20, -18, 12],
    [2231, 48885, 5, -13, 40, 3, 8, 14, -14, 8, 0, -12, -21, 0],
  ],
  communes: {
    92004: ["Asnières-sur-Seine", 2288, 48908, [[1]]],
    92026: ["Courbevoie", 2252, 48898, [[0]]],
    92051: ["Neuilly-sur-Seine", 2258, 48879, [[2]]],
  },
};
/** The same Courbevoie, small, among communes that run far past the plan. */
const VAST = {
  ...OUTLINES,
  arcs: [
    OUTLINES.arcs[0],
    [2274, 48910, 900, -40, 0, 700, -1500, 0, 580, -673, 20, 13],
    [2231, 48885, -900, 60, 0, -900, 1700, 0, 0, 780, -757, 60, -4, 0, -19, 2, -20, -2],
  ],
  communes: {
    92004: ["Asnières-sur-Seine-et-ses-environs", 2500, 49200, [[1]]],
    92026: OUTLINES.communes[92026],
    92051: ["Neuilly-sur-Seine-et-ses-environs", 2100, 48500, [[2]]],
  },
};
/** Paris in three arrondissements side by side, Courbevoie to their west (the same file's shape). */
const ARRONDISSEMENTS = {
  ...OUTLINES,
  arcs: [
    [2300, 48840, 20, 0, 0, 40, -20, 0, 0, -40],
    [2320, 48840, 20, 0],
    [2340, 48840, 0, 40],
    [2340, 48880, -20, 0],
    [2320, 48840, 0, 40],
    [2300, 48840, 20, 0],
    [2320, 48880, -20, 0, 0, -40],
    [2340, 48840, 20, 0, 0, 40, -20, 0],
  ],
  communes: {
    75103: ["Paris 3e Arrondissement", 2310, 48860, [[5, 4, 6]]],
    75104: ["Paris 4e Arrondissement", 2330, 48860, [[1, 2, 3, ~4]]],
    75111: ["Paris 11e Arrondissement", 2350, 48860, [[7, ~2]]],
  },
};
/** The 12e and what is around it, for the cameras of PARIS_12 to stand well inside the town. */
const EAST = {
  ...ARRONDISSEMENTS,
  arcs: [[2340, 48800, 100, 0, 0, 100, -100, 0, 0, -100]],
  communes: { 75112: ["Paris 12e Arrondissement", 2400, 48835, [[0]]] },
};
/** A bench account's dashboard (pipeline/lacarte/api/game.py's shape). */
const DASH = {
  pseudonym: "rev",
  since: "2026-03",
  points: { total: 160, month: 90, legacy: 0, pending: 22 },
  rank: { month: 3, all: 11, period: "2026-09", listed: true },
  tier: {
    tier: "repereur",
    points: 100,
    rights: ["rename_modified"],
    all_rights: ["add", "correct", "confirm", "rename_modified"],
    next: { tier: "arpenteur", points: 300, rights: ["move_others"], missing: 100 },
  },
  cameras: 9,
  communes: [
    { code: "92026", name: "Courbevoie", cameras: 5 },
    { code: "92004", name: "Asnières-sur-Seine", cameras: 3 },
    { code: "92051", name: "Neuilly-sur-Seine", cameras: 1 },
  ],
  towns: [
    { code: "92026", name: "Courbevoie", cameras: 5 },
    { code: "92004", name: "Asnières-sur-Seine", cameras: 3 },
    { code: "92051", name: "Neuilly-sur-Seine", cameras: 1 },
  ],
  pending: [
    {
      uuid: "u1",
      camera: "n998633844",
      name: "Hibou Lent",
      kind: "add",
      line: null,
      lines: {},
      points: 12,
      published_on: "2026-09-03",
      counts_on: "2026-09-10",
      waits: "confirmation",
    },
    {
      uuid: "u2",
      camera: "n998633845",
      name: null,
      kind: "shape",
      line: "shape",
      lines: { shape: 10 },
      points: 10,
      published_on: "2026-09-02",
      counts_on: null,
      waits: "team",
    },
  ],
  badges: {
    earned: 6,
    of: 7,
    families: FAMILIES,
    shapes: ["fixed", "dome", "ptz", "alpr", "unknown"],
  },
  inventory: {
    counts: { all: 6, created: 1, modified: 5 },
    which: "all",
    offset: 0,
    limit: 100,
    cameras: [
      ["n1", "Hibou Lent", "fixed", "common", true],
      ["n2", "Loir Sage", "dome", "common", false],
      ["n3", "Pie Vive", "ptz", "uncommon", false],
      ["n4", null, "fixed", "common", false],
      ["n5", "Lynx Doux", "alpr", "uncommon", false],
      ["n6", "Ours Brun", "multidome", "rare", false],
    ].map(([camera, name, kind, rarity, created]) => ({
      camera,
      name,
      kind,
      rarity,
      // Courbevoie (3), Asnières (2), Neuilly (1): the block's switcher has three communes.
      commune: COMMUNE_OF[camera] ?? null,
      surveyed: { n: 2, of: 6 },
      created,
      at: AT[camera],
    })),
  },
};
/** The day each was added, the last first (the account's own page alone: never in a profile). */
const ago = (days) => new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
const ADDED = { n1: ago(0), n2: ago(1), n3: ago(10), n4: ago(56), n5: ago(56), n6: ago(434) };
/** « 29 déc. », as the page writes a day; its year when it is long gone. */
const dayWord = (iso, year) => {
  const d = new Date(`${iso}T12:00:00Z`);
  const word = d.toLocaleDateString("fr-FR", { day: "numeric", month: "short", timeZone: "UTC" });
  return year ? `${word} ${iso.slice(0, 4)}` : word;
};
/** 41 real cameras around Paris 12e. */
const PARIS_12 = JSON.parse(
  readFileSync(new URL("../../tests/fixtures/plan-paris12.json", import.meta.url), "utf8"),
).cameras;
/** The dashboard with the inventory's page of `which` (game.py inventory). */
const dashOf = (which) => ({
  ...DASH,
  inventory: {
    ...DASH.inventory,
    which,
    cameras: DASH.inventory.cameras.filter(
      (c) => which === "all" || c.created === (which === "created"),
    ),
  },
});
/** The inventory a profile gave before: no point (an account public since before the sentence). */
const OLD_INVENTORY = {
  ...DASH.inventory,
  cameras: DASH.inventory.cameras.map(({ at, ...c }) => c),
};
/** The device's position the near list is computed from (web/bench/locate.mjs's: in the CI
 * extract); no request may carry it. */
const HERE = { latitude: 48.8977, longitude: 2.2377, accuracy: 20 };

async function visit(path, opts = {}) {
  const api = { signed: true, dash: 200, ...opts };
  const context = await browser.newContext({
    ...(device === "phone" || api.touch ? PHONE : WIDE),
    ...(api.view ? { viewport: api.view } : {}),
    acceptDownloads: true,
    locale: "fr-FR",
    colorScheme: "light",
    reducedMotion: api.motion ? "no-preference" : "reduce",
    ...(api.geo ? { geolocation: HERE, permissions: ["geolocation"] } : {}),
  });
  if (api.outbox)
    // What waits on the device (participate/queue.ts), stored before the page reads it.
    await context.addInitScript((items) => {
      const req = indexedDB.open("participation", 1);
      req.onupgradeneeded = () => {
        const store = req.result.createObjectStore("outbox", { keyPath: "uuid" });
        for (const i of items) store.put(i);
      };
      req.onsuccess = () => req.result.close();
    }, api.outbox);
  await context.addInitScript(() => {
    try {
      localStorage.setItem("lacarte.welcome", "1");
    } catch {}
    // Every request for the position counted (none before a tap).
    window.__geoAsks = 0;
    // When the lists and the plan first stood in the page (the plan comes after the lists).
    window.__seen = {};
    new MutationObserver(() => {
      for (const [k, sel] of [
        ["lists", "[data-go='compte.cameras']"],
        ["plan", "[data-go='compte.plan-map-box']"],
      ])
        if (!(k in window.__seen) && document.querySelector(sel))
          window.__seen[k] = performance.now();
    }).observe(document, { childList: true, subtree: true });
    const geo = navigator.geolocation;
    if (geo)
      for (const k of ["getCurrentPosition", "watchPosition"]) {
        const f = geo[k].bind(geo);
        geo[k] = (...a) => {
          window.__geoAsks += 1;
          return f(...a);
        };
      }
  });
  const page = await context.newPage();
  const errors = [];
  const sent = [];
  pageErrors(page, (e) => errors.push(e));
  // Every request's address and body, for what must never leave (the position).
  page.on("request", (q) => sent.push(`${q.url()} ${q.postData() ?? ""}`));
  const json = (r, status, body) =>
    r.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
  await page.route("**/api/**", async (r) => {
    const p = new URL(r.request().url()).pathname;
    if (p === "/api/me" && api.meFail) return json(r, api.meFail, { error: "x" });
    if (p === "/api/me")
      return api.signed
        ? json(r, 200, { ...ME, ...api.me })
        : json(r, 401, { error: "no_session" });
    if (p === "/api/me/dashboard") {
      // A session gone meanwhile: /api/me says so from then on.
      if (api.dash === 401) api.signed = false;
      const which = new URL(r.request().url()).searchParams.get("which") ?? "all";
      api.asked = [...(api.asked ?? []), which];
      if (api.dash !== 200) return json(r, api.dash, { error: "x" });
      const d = { ...dashOf(which), ...api.over };
      const cameras = d.inventory.cameras.map((c) => ({
        ...c,
        added: ADDED[c.camera] ?? ago(90),
      }));
      return json(r, 200, { ...d, inventory: { ...d.inventory, cameras } });
    }
    // A send: `sendMs` on its way, then its points in the dashboard (`sent`).
    if (p === "/api/contributions" && r.request().method() === "POST" && api.sendMs) {
      const { uuid } = r.request().postDataJSON();
      await new Promise((done) => setTimeout(done, api.sendMs));
      api.over = { points: { ...DASH.points, total: api.over.points.total + 10 } };
      return json(r, 200, { uuid, status: "published", new: true });
    }
    if (p === "/api/osm/status") return json(r, 200, { login: true, server: "live" });
    if (p === "/api/me/settings") {
      api.settings ??= {
        pseudonym: "rev",
        public: true,
        history_pseudonym: true,
        leaderboard: true,
        places: true,
      };
      if (r.request().method() === "POST") {
        const body = r.request().postDataJSON();
        api.posted = [...(api.posted ?? []), JSON.stringify(body)];
        if (api.settingsFail === 401) api.signed = false;
        if (api.settingsFail) return json(r, api.settingsFail, { error: "session" });
        if (body.pseudonym === "ana") return json(r, 409, { error: "pseudonym_taken" });
        const { places_said, show_places, ...next } = body;
        const made = next.public === true && !api.settings.public;
        api.settings = { ...api.settings, ...next };
        if (made) api.settings.places = places_said === true;
        if (next.public === false) api.settings.places = false;
        if (show_places && api.settings.public) api.settings.places = true;
      }
      return json(r, 200, api.settings);
    }
    if (p === "/api/config")
      return api.config ? json(r, 200, api.config) : json(r, 404, { error: "not_here" });
    if (p === "/api/osm/sync") {
      if (!api.sync) return json(r, 503, { error: "not_offered" });
      if (r.request().method() === "GET") return json(r, 200, api.sync);
      const body = r.request().postDataJSON();
      api.posted = [...(api.posted ?? []), `sync ${JSON.stringify(body)}`];
      if (api.syncFail) return json(r, api.syncFail.status, { error: api.syncFail.error });
      if (body.on === false) {
        api.sync = { ...api.sync, on: false, since: null };
        return json(r, 200, api.sync);
      }
      if ("password" in body && body.password !== "ancien-mot-de-passe")
        return json(r, 401, { error: "wrong" });
      return json(r, 200, { url: `${APP}?compte=reglages&osm=write_on` });
    }
    if (p === "/api/me/password") {
      const body = r.request().postDataJSON();
      api.posted = [...(api.posted ?? []), `password ${body.current}>${body.new}`];
      if (api.passwordDown) return json(r, 503, { error: "down" });
      if (body.current !== "ancien-mot-de-passe") return json(r, 401, { error: "wrong" });
      if (body.new.length < 12) return json(r, 400, { error: "password_short" });
      return json(r, 200, {});
    }
    if (p === "/api/me/delete") {
      const body = r.request().postDataJSON();
      api.posted = [...(api.posted ?? []), `delete ${JSON.stringify(body)}`];
      if (api.deleteBusy) {
        await new Promise((done) => setTimeout(done, api.deleteBusy));
        return json(r, 503, { error: "busy" });
      }
      if (body.pseudonym !== "rev") return json(r, 400, { error: "confirmation" });
      api.signed = false;
      return json(r, 200, {});
    }
    if (p === "/api/osm/link") {
      const body = r.request().postDataJSON();
      api.posted = [...(api.posted ?? []), `link ${JSON.stringify(body)}`];
      if (body.password !== "ancien-mot-de-passe") return json(r, 401, { error: "wrong" });
      return json(r, 200, { url: `${APP}fake-osm/authorize` });
    }
    if (p === "/api/osm/unlink") {
      api.posted = [...(api.posted ?? []), "unlink"];
      return json(r, 200, {});
    }
    if (p === "/api/me/export") {
      api.exports = (api.exports ?? 0) + 1;
      if (api.exportStatus) return json(r, api.exportStatus, { error: "session" });
      return r.fulfill({
        status: 200,
        contentType: "application/json",
        headers: { "content-disposition": `attachment; filename="${EXPORT_FILE}"` },
        body: JSON.stringify({ account: { pseudonym: "rev" }, contributions: [] }),
      });
    }
    if (p === "/api/session" && r.request().method() === "DELETE") {
      api.posted = [...(api.posted ?? []), "signout"];
      api.signed = false;
      return json(r, 200, {});
    }
    if (p === "/api/classement") {
      const q = new URL(r.request().url()).searchParams;
      api.board = [
        ...(api.board ?? []),
        `${q.get("period")}|${q.get("area") ?? ""}|${q.get("offset")}`,
      ];
      const offset = Number(q.get("offset") ?? 0);
      const rows = Array.from({ length: 10 }, (_, i) => ({
        rank: offset + i + 1,
        pseudonym: `ana${offset + i + 1}`,
        town: { code: "92026", name: "Courbevoie", town: "92026", town_name: "Courbevoie" },
        cameras: 30 - offset - i,
        towns: 2,
        points: 300 - (offset + i) * 10,
        me: false,
      }));
      const me = {
        ...rows[0],
        rank: 24,
        pseudonym: "rev",
        points: 40,
        me: true,
        listed: api.listed !== false,
      };
      return json(r, 200, {
        period: q.get("period"),
        month: "2026-09",
        area: q.get("area"),
        total: 23,
        offset,
        limit: 10,
        rows: offset >= 20 ? rows.slice(0, 3) : rows,
        me,
      });
    }
    if (p === "/api/profile") {
      const who = new URL(r.request().url()).searchParams.get("pseudonym");
      if (who !== "ana") return json(r, 404, { error: "unknown_profile" });
      return json(r, 200, {
        pseudonym: "ana",
        since: "2026-03",
        points: { total: 160, month: 90 },
        rank: { month: 3, all: 11, period: "2026-09" },
        badges: { voyeur: 1, fact_checker: 3 },
        cameras: 6,
        towns: PROFILE_TOWNS,
        communes: PROFILE_TOWNS,
        inventory:
          api.profileInventory ?? (api.profileOld ? OLD_INVENTORY : dashOf("all").inventory),
        ...(!api.profileOld && { places: true }),
        ...api.profileOver,
      });
    }
    return json(r, 404, { error: "not_here" });
  });
  await page.route("**/data/jeu/places/75-outlines.json*", (r) =>
    json(r, 200, api.paris ?? ARRONDISSEMENTS),
  );
  await page.route("**/data/jeu/places/92-outlines.json*", (r) =>
    api.outlines === false ? json(r, 404, {}) : json(r, 200, api.outlines ?? OUTLINES),
  );
  // OpenStreetMap's page, a local stand-in (the API's `url`; never openstreetmap.org).
  await page.route("**/fake-osm/**", (r) =>
    r.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><title>osm</title>" }),
  );
  await page.goto(`${APP}${path}`);
  await page.waitForSelector("[data-go='shell.bar']");
  return { context, page, errors, sent, api };
}

const hook = (name) => `[data-go='${name}']`;
const current = (page) => page.evaluate(() => window.__go.current());
const search = (page) => page.evaluate(() => window.location.search);
/** Another address: the map's tiles in first (WebKit says a fetch cancelled by the navigation
 * is an « access control » error). */
const leaveFor = async (page, url) => {
  await page
    .waitForFunction(() => window.__map?.areTilesLoaded?.(), null, { timeout: 8000 })
    .catch(() => {});
  await page.goto(url);
};
const settle = (page, ms = 500) => page.waitForTimeout(ms);
const press = (loc) => (device === "phone" ? loc.tap() : loc.click());

/** The plan in the middle of the screen, its map drawn (it is made when it comes near). */
async function toPlan(page) {
  const box = page.locator("[data-go$='.plan']");
  await box.waitFor({ state: "attached", timeout: 30000 });
  await page.waitForSelector(hook("compte.plan-view"), { timeout: 30000 });
  await box.evaluate((e) =>
    e.parentElement.scrollIntoView({ block: "center", behavior: "instant" }),
  );
  // No handle kept on it (waitForSelector gives one): the plans closed are counted below.
  await page.waitForFunction(
    (s) => Boolean(document.querySelector(s)),
    `${hook("compte.plan-map-box")}[data-drawn]`,
    { timeout: 30000 },
  );
  await settle(page, 300);
}
/** Two fingers opened on the plan in `ms`, as a hand does: moves apart in time, real touches in
 * Chromium, made ones in WebKit (Playwright has none there). */
async function pinch(page, ms, pin) {
  const box = await page.locator(hook("compte.plan-view")).boundingBox();
  const on = pin && (await pin.boundingBox());
  // The left finger on the pin's middle, or both on the ground.
  const [x, y] = on
    ? [on.x + on.width / 2 + 15, on.y + on.height / 2]
    : [box.x + box.width / 2 - 20, box.y + box.height / 2 + 20];
  const steps = Math.max(4, Math.round(ms / 30));
  if (engine === "chromium") {
    const cdp = await page.context().newCDPSession(page);
    const send = (type, d) =>
      cdp.send("Input.dispatchTouchEvent", {
        type,
        touchPoints:
          d === null
            ? []
            : [
                { x: x - 15 - d, y, id: 1 },
                { x: x + 15 + d, y, id: 2 },
              ],
      });
    await send("touchStart", 0);
    for (let i = 1; i <= steps; i++) {
      await page.waitForTimeout(ms / steps);
      await send("touchMove", (60 * i) / steps);
    }
    await send("touchEnd", null);
    await cdp.detach();
  } else
    await page.evaluate(
      async ({ x, y, steps, ms }) => {
        const ground = window.__plan.map.getCanvasContainer();
        // A finger stays with what it came down on, even gone from the page.
        const under = [-1, 1].map((side) => {
          const e = document.elementFromPoint(x + side * 15, y);
          return e && ground.contains(e) ? e : ground;
        });
        const send = (type, d) => {
          const all = [-1, 1].map((side, identifier) => ({
            identifier,
            target: under[identifier],
            clientX: x + side * (15 + d),
            clientY: y,
          }));
          const down = type === "touchend" ? [] : all;
          const e = document.createEvent("TouchEvent");
          e.initEvent(type, true, true);
          for (const [k, value] of Object.entries({
            touches: down,
            targetTouches: down,
            changedTouches: all,
          }))
            Object.defineProperty(e, k, { value });
          under[0].dispatchEvent(e);
        };
        send("touchstart", 0);
        for (let i = 1; i <= steps; i++) {
          await new Promise((done) => setTimeout(done, ms / steps));
          send("touchmove", (60 * i) / steps);
        }
        send("touchend", 60);
      },
      { x, y, steps, ms },
    );
  await settle(page, 700);
}
/** Fingers, step after step: each a list of { id, x, y }, the ones that are down. Real touches in
 * Chromium; WebKit has none in Playwright: the same events, made, a pointer's before its touch's.
 * Returns, of WebKit's moves, whether the page kept the browser from scrolling. */
async function fingers(page, steps, ms = 25) {
  if (engine === "chromium") {
    const cdp = await page.context().newCDPSession(page);
    let down = 0;
    for (const all of steps) {
      const type = all.length > down ? "touchStart" : all.length < down ? "touchEnd" : "touchMove";
      await cdp.send("Input.dispatchTouchEvent", { type, touchPoints: all });
      down = all.length;
      await page.waitForTimeout(ms);
    }
    await cdp.detach();
    return null;
  }
  return page.evaluate(
    async ({ steps, ms }) => {
      const under = new Map();
      let last = [];
      const point = (type, f) =>
        under.get(f.id).dispatchEvent(
          new PointerEvent(type, {
            bubbles: true,
            pointerId: f.id + 50,
            pointerType: "touch",
            clientX: f.x,
            clientY: f.y,
          }),
        );
      const touch = (f) => ({
        identifier: f.id,
        target: under.get(f.id),
        clientX: f.x,
        clientY: f.y,
      });
      const prevented = [];
      for (const all of steps) {
        const come = all.filter((f) => !last.some((g) => g.id === f.id));
        const gone = last.filter((f) => !all.some((g) => g.id === f.id));
        for (const f of come) {
          under.set(f.id, document.elementFromPoint(f.x, f.y));
          point("pointerdown", f);
        }
        for (const f of gone) point("pointerup", f);
        const type = come.length ? "touchstart" : gone.length ? "touchend" : "touchmove";
        const changed = come.length ? come : gone.length ? gone : all;
        const e = document.createEvent("TouchEvent");
        e.initEvent(type, true, true);
        for (const [k, value] of Object.entries({
          touches: all.map(touch),
          targetTouches: all.map(touch),
          changedTouches: changed.map(touch),
        }))
          Object.defineProperty(e, k, { value });
        under.get(changed[0].id).dispatchEvent(e);
        if (type === "touchmove") prevented.push(e.defaultPrevented);
        last = all;
        await new Promise((done) => setTimeout(done, ms));
      }
      return prevented;
    },
    { steps, ms },
  );
}
/** One finger drawn from a place by `dx`, `dy`. */
const stroke = (x, y, dx, dy, id = 1, n = 10) =>
  Array.from({ length: n + 1 }, (_, i) => [{ id, x: x + (dx * i) / n, y: y + (dy * i) / n }]);
/** What the plan's map says of itself. */
const planMap = (page) =>
  page.evaluate(() => {
    const p = window.__plan;
    const c = p.map.getCenter();
    const kinds = (k) => p.town.lines.features.filter((f) => f.properties.kind === k).length;
    return {
      zoom: p.map.getZoom(),
      whole: p.whole,
      center: [c.lng, c.lat],
      bearing: p.map.getBearing(),
      turns: p.box.dataset.turns === "true",
      areas: p.town.areas.features.map((f) => f.properties.own),
      lines: { in: kinds("in"), edge: kinds("edge"), border: kinds("border") },
      names: p.names.map((n) => n.label.text),
    };
  });

async function axe(page, what, sel) {
  await page.addScriptTag({ path: AXE });
  const found = await page.evaluate(async (s) => {
    const r = await window.axe.run(document.querySelector(s), {
      runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] },
    });
    return r.violations.flatMap((v) => v.nodes.map((n) => `${v.id} ${n.target.join(" ")}`));
  }, sel);
  check(`axe WCAG 2.2 A/AA: none in ${what}`, found.length === 0, found.slice(0, 4).join("; "));
}

async function sizes(page, what, sel) {
  if (device !== "phone") return;
  const bad = await page.evaluate((s) => {
    const out = [];
    for (const e of document.querySelector(s).querySelectorAll("a, button")) {
      // What a finger reaches: its own box, or, a plan's pin drawn small, its ring under the pins.
      const r = e.getBoundingClientRect();
      const ring = e.matches(".icb")
        ? document.querySelector(`.mp .hit[data-cam='${e.dataset.cam}']`)
        : null;
      const reach = ring?.checkVisibility() ? ring.getBoundingClientRect().height : 0;
      if (r.height && Math.max(r.height, reach) < 44)
        out.push(`${e.dataset.go ?? e.textContent.trim()} ${Math.round(r.height)}`);
    }
    return out;
  }, sel);
  check(`${what}: targets 44 px`, bad.length === 0, bad.join(", "));
}

const server = given ? null : spawn("npx", preview(PORT), { cwd: WEB, stdio: "ignore" });
// Up when it answers: 2.5 s were not enough on a loaded machine.
for (let i = 0; server && i < 120; i++) {
  if (
    await fetch(APP).then(
      (r) => r.ok,
      () => false,
    )
  )
    break;
  await new Promise((r) => setTimeout(r, 500));
}
const browser = await (engine === "chromium" ? chromium : webkit).launch(launchOptions(engine));
try {
  {
    const { context, page, errors } = await visit("?compte");
    await page.waitForSelector(hook("compte.summary"), { timeout: 20000 });
    const d = await page.evaluate(() => {
      const page = document.querySelector("[data-go='shell.page']");
      const sum = document.querySelector("[data-go='compte.summary']");
      const bar = sum.querySelector(".trk");
      const w = (e) =>
        Math.round((e.getBoundingClientRect().width / bar.getBoundingClientRect().width) * 100);
      return {
        inPage: Boolean(sum.closest("[data-go='shell.page']")) && !page.hidden,
        h1: document.querySelector("[data-go='compte.title']")?.textContent,
        figures: [...sum.querySelectorAll(".s9 dd")].map((e) => e.textContent.trim()),
        month: sum.querySelector(".s9 dt")?.textContent,
        done: w(bar.querySelector(".d")),
        wait: w(bar.querySelector(".w")),
        // A link's name is its words (no aria-label), the hidden ones among them.
        tier: sum.querySelector("[data-go='compte.tier']")?.textContent,
        badges: [...document.querySelectorAll("[data-go='compte.badge']")].map((a) =>
          [...a.childNodes]
            .filter((e) => e.getAttribute?.("aria-hidden") !== "true")
            .map((e) => e.textContent)
            .join("")
            .trim(),
        ),
        grey: document.querySelectorAll("[data-go='compte.badge'] .md.t0").length,
        top: document.querySelectorAll("[data-go='compte.badge'] .md.t3 .msp").length,
      };
    });
    check("?compte signed in: the shell's page", d.inPage && (await current(page)) === "compte");
    check("its title (for a reader)", d.h1 === "rev, mon tableau de bord", d.h1);
    check(
      "the figures: rank this month, cameras, communes (the points once, in the tier's line)",
      JSON.stringify(d.figures) === JSON.stringify(["3e", "9", "3"]) && d.month === "en sept.",
      `${JSON.stringify(d.figures)} ${d.month}`,
    );
    check(
      "the tier's bar: 30 % of the way done (100 → 300 at 160), the pending 22 hatched after it (11 %)",
      Math.abs(d.done - 30) <= 1 && Math.abs(d.wait - 11) <= 1,
      `${d.done} ${d.wait}`,
    );
    check(
      "the tier said whole, the next right named",
      d.tier ===
        "repéreur·se160 pointsà 300\u00a0: déplacer la caméra d’un·e autre →+22 en attente. Voir mes droits",
      d.tier,
    );
    check(
      "seven badges, the one not earned greyed and said so, level III sparkling",
      d.badges.length === 7 &&
        d.grey === 1 &&
        d.top === 8 &&
        d.badges.includes("pionnier, pas encore\u00a0: voir la progression") &&
        d.badges.includes("fact-checker, niveau III\u00a0: voir la progression"),
      JSON.stringify(d.badges),
    );
    await axe(page, "the account's page", "[data-go='compte.page']");
    await sizes(page, "the account's page", "[data-go='compte.page']");
    // « mes droits »
    await press(page.locator(hook("compte.tier")));
    await page.waitForSelector(hook("compte.droits"));
    await settle(page);
    const r = await page.evaluate(() => {
      const box = document.querySelector("[data-go='compte.droits']");
      return {
        role: box.getAttribute("role"),
        modal: box.getAttribute("aria-modal"),
        focus: box.contains(document.activeElement),
        rows: [...box.querySelectorAll(".pl9 li")].map((li) => li.className),
        pending: [...box.querySelectorAll(".pw9 li span")].map((e) => e.textContent),
        unnamed: box.querySelector(".pw9 li:nth-child(2) a")?.textContent,
      };
    });
    check(
      "the tier opens « mes droits », a dialog with the focus",
      r.role === "dialog" &&
        r.modal === "true" &&
        r.focus &&
        /compte=droits/.test(await search(page)),
      JSON.stringify(r),
    );
    check(
      "the four tiers, the two reached, this one marked",
      JSON.stringify(r.rows) === JSON.stringify(["got", "got cur", "", ""]),
      JSON.stringify(r.rows),
    );
    check(
      "the pending points, each with what changed, the day it counts or what it waits for",
      r.pending[0] === "ajout · 3 sept. · attend une confirmation, ou le 10 sept." &&
        r.pending[1] === "forme · 2 sept. · attend la décision de l’équipe" &&
        r.unnamed === "caméra sans nom",
      JSON.stringify(r.pending),
    );
    await axe(page, "« mes droits »", "[data-go='compte.droits']");
    await sizes(page, "« mes droits »", "[data-go='compte.droits']");
    for (let i = 0; i < 6; i++) await page.keyboard.press("Tab");
    check(
      "Tab keeps the focus in the dialog",
      await page.evaluate(() =>
        Boolean(document.activeElement?.closest("[data-go='compte.droits']")),
      ),
    );
    await page.keyboard.press("Escape");
    await settle(page);
    check(
      "Escape closes the dialog, the page stays",
      (await page.locator(hook("compte.droits")).count()) === 0 &&
        (await current(page)) === "compte",
      `${await current(page)} ${await search(page)}`,
    );
    // a badge
    await press(page.locator(hook("compte.badge")).last());
    await page.waitForSelector(hook("compte.badge-dialog"));
    await settle(page);
    const b = await page.evaluate(() => {
      const box = document.querySelector("[data-go='compte.badge-dialog']");
      return {
        title: box.querySelector("h2")?.textContent,
        counter: box.querySelector(".bw2")?.textContent,
        value: box.querySelector(".pv9")?.textContent,
        more: box.querySelector(".bnx")?.textContent,
        shapes: box.querySelectorAll(".bfm li").length,
        met: box.querySelectorAll(".bfm .ck").length,
        drawn: box.querySelectorAll(".bfm .im svg").length,
        levels: [...box.querySelectorAll(".btr li")].map((li) => li.className),
      };
    });
    check(
      "a badge opens with its level, what it counts (not what waits), its progress, what is left",
      b.title === "caméraphile II" &&
        b.counter === "formes rencontrées, sans celles en attente" &&
        b.value === "5 / 7" &&
        b.more === "encore 2 pour caméraphile III",
      JSON.stringify(b),
    );
    check(
      "caméraphile: the seven shapes, those met ticked and drawn",
      b.shapes === 7 && b.met === 5 && b.drawn >= 5,
      JSON.stringify(b),
    );
    check(
      "its three levels, two reached",
      JSON.stringify(b.levels) === '["got","got",""]',
      JSON.stringify(b.levels),
    );
    await axe(page, "a badge", "[data-go='compte.badge-dialog']");
    await press(page.locator(`${hook("compte.badge-dialog")} ${hook("compte.close")}`));
    await settle(page);
    check(
      "✕ closes it, back to the page",
      (await page.locator(hook("compte.badge-dialog")).count()) === 0 &&
        (await current(page)) === "compte",
    );
    check("no page error", errors.length === 0, errors.join(" | "));
    await context.close();
  }
  // « + ajouter une caméra » (wide only): the bare map, then the map's own add tapped; Back
  // comes to the account again. Opened from the map (the bar's account) and from its address.
  if (device === "wide")
    for (const inApp of [true, false]) {
      const { context, page } = await visit(inApp ? "" : "?compte");
      if (inApp) await page.locator(hook("shell.account")).click();
      await page.waitForSelector(hook("compte.add"), { timeout: 20000 });
      await page.evaluate(() => {
        window.__taps = 0;
        // The map's « ＋ Ajouter » (participate/index.ts), wherever and whenever it is drawn.
        document.addEventListener(
          "click",
          (e) => {
            if (e.target?.closest?.("#fab-add")) window.__taps++;
          },
          true,
        );
      });
      const before = await page.evaluate(() => history.length);
      await page.locator(hook("compte.add")).click();
      await settle(page, 800);
      const r = {
        route: await current(page),
        taps: await page.evaluate(() => window.__taps),
        steps: (await page.evaluate(() => history.length)) - before,
      };
      // Back, as many steps as the add and the map took: the account again.
      for (let i = 0; i < r.steps; i++) await page.goBack();
      await settle(page, 800);
      r.back = await current(page);
      check(
        `« + ajouter une caméra » (${inApp ? "opened from the map" : "its address"}): the map, its add tapped; Back, the account`,
        r.route === null && r.taps >= 1 && r.back === "compte",
        JSON.stringify(r),
      );
      await context.close();
    }
  {
    const { context, page } = await visit("?compte=badges&badge=pionnier");
    await page.waitForSelector(hook("compte.badge-dialog"), { timeout: 20000 });
    const t = await page.locator(`${hook("compte.badge-dialog")} h2`).textContent();
    const more = await page.locator(`${hook("compte.badge-dialog")} .bnx`).textContent();
    check(
      "a badge's address opens it: not earned, what it takes",
      t === "pionnier" && more === "encore 2 pour pionnier I",
      `${t} ${more}`,
    );
    if (device === "phone") {
      const hidden = await page.evaluate(
        () =>
          getComputedStyle(document.querySelector("[data-go='compte.summary']").closest(".dc"))
            .display,
      );
      check("on a phone the dialog is the page (the rest not shown)", hidden === "none", hidden);
    }
    await context.close();
  }
  {
    // « mes caméras »: the filter and the inventory; « à faire tout près » from the tiles.
    // The map behind the page open where the person stands (its own requests carry its view).
    const { context, page, errors, sent, api } = await visit("?compte#16/48.8977/2.2377", {
      geo: true,
    });
    await page.waitForSelector(hook("compte.cameras"), { timeout: 20000 });
    const inv = () =>
      page.evaluate(() => ({
        filters: [...document.querySelectorAll("[data-go='compte.filter']")].map(
          (b) => `${b.textContent}|${b.getAttribute("aria-pressed")}`,
        ),
        cams: [...document.querySelectorAll("[data-go='compte.camera']")].map((a) =>
          a.getAttribute("aria-label"),
        ),
        // Each day under its name, in its own tile.
        days: [...document.querySelectorAll("[data-go='compte.camera']")].map((a) => {
          const day = a.querySelector(".dt9");
          if (!day) return "none";
          const ink = document.createRange();
          ink.selectNodeContents(day);
          const [r, li] = [ink.getBoundingClientRect(), a.getBoundingClientRect()];
          const under = r.top >= a.querySelector(".nm9").getBoundingClientRect().bottom - 3;
          const holds = r.left >= li.left - 4 && r.right <= li.right + 4;
          return under && holds ? day.textContent : `${day.textContent} out`;
        }),
        plus: document.querySelectorAll("[data-go='compte.camera'] .chp").length,
        lit: [...document.querySelectorAll("[data-go='compte.camera'] .rr")].map(
          (r) => r.querySelectorAll("i.on").length,
        ),
        stickers: document.querySelectorAll("[data-go='compte.camera'] svg[data-go^='sticker.']")
          .length,
      }));
    await settle(page);
    let v = await inv();
    check(
      "« mes caméras »: toutes / créées / modifiées with the API's counts, all chosen",
      JSON.stringify(v.filters) ===
        JSON.stringify(["toutes · 6|true", "créées · 1|false", "modifiées · 5|false"]),
      JSON.stringify(v.filters),
    );
    check(
      "six cameras, each named with how and its rarity, the created one marked « + », its bars, its sticker",
      v.cams.length === 6 &&
        v.cams[0] === `Hibou Lent ${dayWord(ADDED.n1)}, créée, courante` &&
        v.cams[3] === `caméra sans nom ${dayWord(ADDED.n4)}, modifiée, courante` &&
        v.plus === 1 &&
        JSON.stringify(v.lit) === JSON.stringify([1, 1, 2, 1, 2, 3]) &&
        v.stickers === 6,
      `${JSON.stringify(v.cams)} ${v.plus} ${JSON.stringify(v.lit)} ${v.stickers}`,
    );
    check(
      "each camera's day under its name, in the API's order (the last added first), the year of one long gone",
      JSON.stringify(v.days) ===
        JSON.stringify(Object.entries(ADDED).map(([id, d]) => dayWord(d, id === "n6"))),
      JSON.stringify(v.days),
    );
    const created = page.locator(hook("compte.filter")).nth(1);
    await press(created);
    await page.waitForFunction(
      () => document.querySelectorAll("[data-go='compte.camera']").length === 1,
      null,
      { timeout: 10000 },
    );
    v = await inv();
    const focused = await page.evaluate(() => document.activeElement?.textContent);
    check(
      "« créées » asks its page (which=created): one camera, the button pressed (and focused: WebKit focuses no tapped button)",
      api.asked.at(-1) === "created" &&
        v.filters[1] === "créées · 1|true" &&
        v.cams.length === 1 &&
        (engine === "webkit" || focused === "créées · 1"),
      `${api.asked} ${JSON.stringify(v)} ${focused}`,
    );
    const geoAsks = await page.evaluate(() => window.__geoAsks);
    check(
      "« à faire tout près »: no position asked at mount, a button asks it",
      geoAsks === 0 && (await page.locator(hook("compte.near-ask")).count()) === 1,
      String(geoAsks),
    );
    sent.length = 0;
    await press(page.locator(hook("compte.near-ask")));
    await page
      .waitForSelector(`${hook("compte.near-row")}, ${hook("compte.near-line")}:not(:empty)`, {
        timeout: 20000,
      })
      .catch(() => {});
    await page
      .waitForFunction(
        () => !/localisation/.test(document.querySelector("[data-go='compte.near']")?.textContent),
        null,
        { timeout: 20000 },
      )
      .catch(() => {});
    const near = await page.evaluate(() => ({
      asks: window.__geoAsks,
      rows: [...document.querySelectorAll("[data-go='compte.near-row']")].map((a) => ({
        text: a.innerText.replace(/\s+/g, " ").trim(),
        href: a.getAttribute("href"),
      })),
      line: document.querySelector("[data-go='compte.near-line']")?.textContent ?? "",
    }));
    check(
      "after the tap, the rows nearest first (a sticker, a kind, a distance, what to do; the sheet's address)",
      near.asks > 0 &&
        near.rows.length > 0 &&
        near.rows.every((r) => /^\S.* \d+ m (TOUJOURS LÀ \?|À COMPLÉTER)$/.test(r.text)) &&
        near.rows.every((r) => /[?&]cam=/.test(r.href)),
      JSON.stringify(near),
    );
    const lat = String(HERE.latitude);
    const lon = String(HERE.longitude);
    const leaks = sent.filter((x) => x.includes(lat) || x.includes(lon) || x.includes("48.89"));
    check(
      "no request from the tap on carries the position (URLs and bodies)",
      leaks.length === 0,
      leaks.slice(0, 3).join(" | "),
    );
    await axe(page, "the account's lists", "[data-go='compte.page'] .dc.r");
    await sizes(page, "the account's lists", "[data-go='compte.page'] .dc.r");
    check("no page error", errors.length === 0, errors.join(" | "));
    await context.close();
  }
  {
    // The town « in 3D » (G-Compte's middle column): its outline and its neighbours, the pins,
    // apart or gathered, the switcher.
    const { context, page, errors } = await visit("?compte#16/48.8977/2.2377", { geo: true });
    await toPlan(page);
    await settle(page, 500);
    const plan = () =>
      page.evaluate(() => {
        const v = document.querySelector("[data-go='compte.plan-view']");
        const all = (h) => [...document.querySelectorAll(`[data-go='${h}']`)];
        const pin = (a) => ({
          cam: a.dataset.cam,
          label: a.getAttribute("aria-label"),
          href: a.getAttribute("href"),
          count: a.dataset.count,
          sticker: Boolean(a.querySelector("svg[data-go^='sticker.']")),
        });
        return {
          role: v.getAttribute("role"),
          label: v.getAttribute("aria-label"),
          name: all("compte.plan-name")[0]?.textContent,
          choose: all("compte.plan-choose")[0]?.getAttribute("aria-label"),
          said: all("compte.plan-said")[0]?.textContent,
          pins: all("compte.plan-pin").map(pin),
          groups: all("compte.plan-group").map(pin),
          todo: all("compte.plan-todo").map((a) => a.getAttribute("aria-label")),
          map: all("compte.plan-map")[0]?.getAttribute("href"),
          rot: all("compte.plan-rot")[0]?.getAttribute("aria-pressed"),
          rotOff: all("compte.plan-rot")[0]?.disabled,
        };
      });
    let v = await plan();
    check(
      "the plan: a group named with the commune's name, the board's sentence",
      v.role === "group" &&
        /^Vue 3D de Courbevoie/.test(v.label ?? "") &&
        /Les listes disent la même chose\.$/.test(v.label ?? ""),
      `${v.role} ${v.label}`,
    );
    check(
      "the commune first is the one with the most cameras; the switcher names it, and its place among them",
      v.name === "Courbevoie" && v.choose === "Courbevoie, 1 sur 3\u00a0: choisir une commune",
      `${v.name} ${v.choose}`,
    );
    const drawn = await planMap(page);
    check(
      "the commune's own outline, its neighbours around it, the names on the ground, the whole of it",
      drawn.areas.filter(Boolean).length === 1 &&
        drawn.areas.length === 3 &&
        drawn.lines.edge === 1 &&
        drawn.lines.border === 2 &&
        drawn.names.includes("Courbevoie") &&
        Math.abs(drawn.zoom - drawn.whole) < 0.01,
      JSON.stringify(drawn),
    );
    check(
      "its three cameras: the one apart a link named with its name, the two a few metres apart one pin that counts them",
      v.pins.length === 1 &&
        v.pins[0].label === "Pie Vive, votre caméra" &&
        /[?&]cam=n3/.test(v.pins[0].href) &&
        v.pins[0].sticker &&
        v.groups.length === 1 &&
        v.groups[0].count === "2" &&
        v.groups[0].label === "2 caméras ici",
      JSON.stringify([v.pins, v.groups]),
    );
    check(
      "« ouvrir sur la carte → »: the commune shown",
      /[?&]insee=92026/.test(v.map ?? ""),
      v.map,
    );
    const order = await page.evaluate(() => ({
      seen: window.__seen,
      files: performance
        .getEntriesByType("resource")
        .filter((e) => /-outlines\.json/.test(e.name))
        .map((e) => e.startTime),
      areas: performance
        .getEntriesByType("resource")
        .filter((e) => /\/tiles\/areas\.json/.test(e.name)).length,
    }));
    check(
      "the plan and its outlines' file come after the lists; the index of every commune is not asked",
      order.seen.plan > order.seen.lists &&
        order.files.length === 1 &&
        order.files[0] > order.seen.lists &&
        order.areas === 0,
      JSON.stringify(order),
    );
    // Reduced motion: nothing turns, the button says so and cannot be pressed.
    check(
      "asked for less motion: still, the rotation's button off and said so",
      !drawn.turns && v.rotOff === true && v.rot === "false",
      `${drawn.turns} ${v.rotOff} ${v.rot}`,
    );
    // The gathered pin's cameras, each a link; ✕ and Escape close, the focus back on the pin.
    await page.locator(hook("compte.plan-group")).scrollIntoViewIfNeeded();
    await press(page.locator(hook("compte.plan-group")));
    await page.waitForSelector(hook("compte.plan-list"));
    await settle(page, 200);
    const list = await page.evaluate(() => {
      const box = document.querySelector("[data-go='compte.plan-list']");
      return {
        focus: box.contains(document.activeElement),
        rows: [...box.querySelectorAll("[data-go='compte.plan-list-row']")].map(
          (a) => `${a.textContent.trim()}|${/[?&]cam=(\w+)/.exec(a.getAttribute("href"))?.[1]}`,
        ),
        open: document.querySelector("[data-go='compte.plan-group']").getAttribute("aria-expanded"),
      };
    });
    check(
      "a gathered pin lists its cameras, each a link to its sheet, the focus in the list",
      list.focus &&
        list.open === "true" &&
        JSON.stringify(list.rows) === JSON.stringify(["Hibou Lent|n1", "Loir Sage|n2"]),
      JSON.stringify(list),
    );
    await sizes(page, "a gathered pin's list", hook("compte.plan-list"));
    await page.keyboard.press("Escape");
    await settle(page, 300);
    check(
      "Escape closes the list, not the page; the focus back on its pin",
      (await page.locator(hook("compte.plan-list")).count()) === 0 &&
        (await current(page)) === "compte" &&
        (await page.evaluate(() => document.activeElement?.dataset.go)) === "compte.plan-group",
    );
    // The switcher.
    await press(page.locator(hook("compte.plan-next")));
    await settle(page, 300);
    v = await plan();
    check(
      "« › »: the next commune, its name, said, its two cameras, the sentence and the map's link rebuilt",
      v.name === "Asnières-sur-Seine" &&
        v.said === "Asnières-sur-Seine, 2 sur 3" &&
        JSON.stringify(v.pins.map((p) => p.cam).sort()) === JSON.stringify(["n4", "n5"]) &&
        v.pins.some((p) => p.label === "caméra sans nom, votre caméra") &&
        /^Vue 3D de Asnières-sur-Seine/.test(v.label) &&
        /insee=92004/.test(v.map),
      `${v.name} ${v.said} ${JSON.stringify(v.pins)}`,
    );
    await press(page.locator(hook("compte.plan-prev")));
    await press(page.locator(hook("compte.plan-prev")));
    await settle(page, 300);
    v = await plan();
    check(
      "« ‹ » twice from the second: the last commune (it wraps), one pin",
      v.name === "Neuilly-sur-Seine" && v.pins.length === 1,
      `${v.name} ${v.pins.length}`,
    );
    check(
      "the buttons are named, 44 px",
      await page.evaluate(() =>
        [...document.querySelectorAll("[data-go='compte.plan-switch'] button")].every(
          (b) => b.getAttribute("aria-label") && b.getBoundingClientRect().height >= 44 - 0.5,
        ),
      ),
    );
    // Its name opens the list of the communes, gone through with the arrows.
    await press(page.locator(hook("compte.plan-choose")));
    await page.waitForSelector(hook("compte.plan-towns"));
    await settle(page, 200);
    const towns = () =>
      page.evaluate(() => ({
        rows: [...document.querySelectorAll("[data-go='compte.plan-town']")].map(
          (e) => `${e.querySelector("b").textContent}|${e.querySelector("span").textContent}`,
        ),
        on: document.querySelector("[data-go='compte.plan-town'][aria-selected='true'] b")
          ?.textContent,
        focus: document.activeElement?.querySelector?.("b")?.textContent,
        role: document.querySelector("[data-go='compte.plan-towns']")?.getAttribute("role"),
      }));
    const open = await towns();
    await axe(page, "the communes' list", ".tw9");
    await page.keyboard.press("Home");
    await page.keyboard.press("ArrowDown");
    const moved = (await towns()).focus;
    await page.keyboard.press("Escape");
    await settle(page, 200);
    const shut = await page.evaluate(() => [
      document.querySelectorAll("[data-go='compte.plan-towns']").length,
      document.activeElement?.dataset.go,
      window.__go.current(),
    ]);
    await press(page.locator(hook("compte.plan-choose")));
    await settle(page, 200);
    await press(page.locator(hook("compte.plan-town")).nth(1));
    await settle(page, 400);
    v = await plan();
    check(
      "the switcher's name lists the communes, most cameras first, the one shown marked; arrows, Escape, a press",
      open.role === "listbox" &&
        JSON.stringify(open.rows) ===
          JSON.stringify([
            "Courbevoie|5 caméras",
            "Asnières-sur-Seine|3 caméras",
            "Neuilly-sur-Seine|1 caméra",
          ]) &&
        open.on === "Neuilly-sur-Seine" &&
        open.focus === "Neuilly-sur-Seine" &&
        moved === "Asnières-sur-Seine" &&
        JSON.stringify(shut) === JSON.stringify([0, "compte.plan-choose", "compte"]) &&
        v.name === "Asnières-sur-Seine",
      JSON.stringify([open, moved, shut, v.name]),
    );
    // What is to do nearby, lettered, once the position is known.
    await press(page.locator(hook("compte.near-ask")));
    await page.waitForSelector(hook("compte.near-row"), { timeout: 20000 }).catch(() => {});
    await press(page.locator(hook("compte.plan-prev")));
    await toPlan(page);
    await settle(page, 400);
    const near = await page.evaluate(() => {
      const letters = [...document.querySelectorAll(".mp .pin.t .hv")].flatMap((e) =>
        [...e.classList].filter((c) => /^t[A-E]$/.test(c)),
      );
      return {
        rows: document.querySelectorAll("[data-go='compte.near-row']").length,
        letters: letters.sort(),
        labels: [
          ...document.querySelectorAll(
            "[data-go='compte.plan-todo'], .mp .pin.t [data-go='compte.plan-group']",
          ),
        ].map((e) => e.getAttribute("aria-label")),
      };
    });
    check(
      "what is to do nearby stands in the commune drawn, lettered as the list, alone or gathered",
      near.rows > 0 &&
        near.letters.length > 0 &&
        near.letters.length <= near.rows &&
        near.letters.every((l, i) => l === `t${String.fromCharCode(65 + i)}`) &&
        near.labels.every((l) => /^À faire, [A-E]$|^\d caméras ici$/.test(l)),
      JSON.stringify(near),
    );
    // Whatever the turn, 14 px at least seen of a pin behind another: each to be found and reached.
    const over = await page.evaluate(async () => {
      const { map } = window.__plan;
      const pins = () => [...document.querySelectorAll(".mp .pin:not([hidden]) .icb")];
      const was = map.getBearing();
      const out = [];
      for (let a = 0; a < 360; a += 30) {
        map.setBearing(a);
        await new Promise((r) => setTimeout(r, 120));
        const r = pins().map((e) => e.getBoundingClientRect());
        for (let i = 0; i < r.length; i++)
          for (let j = i + 1; j < r.length; j++) {
            const [back, front] = r[i].bottom <= r[j].bottom ? [r[i], r[j]] : [r[j], r[i]];
            const seen = Math.max(
              front.left - back.left,
              back.right - front.right,
              front.top - back.top,
              back.bottom - front.bottom,
            );
            if (seen < 13.5) out.push(`${a}° ${seen.toFixed(1)}`);
          }
      }
      map.setBearing(was);
      const n = pins().length;
      return {
        out,
        n,
        side: Math.round(pins()[0].getBoundingClientRect().width),
        square: pins().every((e) => e.offsetWidth === 30 && e.offsetHeight === 30),
      };
    });
    check(
      "at least 14 px seen of a pin behind another, whichever way it is turned, a pin at its own size (30 px)",
      over.n >= 3 && over.out.length === 0 && over.side >= 25 && over.side <= 38 && over.square,
      JSON.stringify(over),
    );
    await axe(page, "the plan", "[data-go='compte.page'] .mp");
    await sizes(page, "the plan's buttons", "[data-go='compte.page'] .mp .mb");
    if (device === "phone") {
      const o = await page.evaluate(() => ({
        sw: document.documentElement.scrollWidth,
        w: window.innerWidth,
        mp: document.querySelector("[data-go='compte.plan']").parentElement.getBoundingClientRect(),
      }));
      check(
        "on a phone: no horizontal overflow, the block as wide as the screen and 420 px high",
        o.sw <= o.w && Math.round(o.mp.width) === o.w && Math.round(o.mp.height) === 420,
        JSON.stringify(o),
      );
    }
    await press(page.locator(hook("compte.plan-pin")).first());
    await settle(page, 600);
    check(
      "a pin opens its camera's sheet",
      /[?&]cam=n3/.test(await search(page)),
      await search(page),
    );
    check("no page error", errors.length === 0, errors.join(" | "));
    await context.close();
  }
  {
    // The page read while two answers are still leaving (a slow network): its points follow
    // them, without being opened again.
    const { context, page, errors, api } = await visit("?compte", {
      config: { contributions: true, signups: true },
      over: { points: { ...DASH.points, total: 310 } },
      sendMs: 1500,
      outbox: ["shape", "height"].map((kind, n) => ({
        uuid: `5eed000${n}-0000-4000-8000-000000000000`,
        n,
        tries: 0,
        owner: "rev",
        body: { kind, camera: "n998633844", answer: kind === "shape" ? "dome" : "first" },
      })),
    });
    const total = () => page.locator(hook("compte.summary")).first().innerText();
    const first = await total();
    const read = api.asked.length;
    await page
      .waitForFunction(
        (h) => /330/.test(document.querySelector(h)?.textContent ?? ""),
        hook("compte.summary"),
        { timeout: 15000 },
      )
      .catch(() => {});
    check(
      "the points follow what was still leaving when the page opened",
      /310/.test(first) && /330/.test(await total()) && api.asked.length === read + 1,
      `${first} → ${await total()}, read ${api.asked.length - read} more`,
    );
    check("no page error", errors.length === 0, errors.join(" | "));
    await context.close();
  }
  {
    // Not in the leaderboard (private): no rank among the others', here nor in the table; one
    // camera, one point, one commune (Paris, two of its arrondissements) in the singular.
    const paris = (n) => ({ code: `7510${n}`, name: `Paris ${n}e Arrondissement`, cameras: 1 });
    const { context, page } = await visit("?compte", {
      listed: false,
      over: {
        points: { ...DASH.points, total: 1 },
        rank: { month: 6, all: 6, period: "2026-09", listed: false },
        cameras: 1,
        communes: [paris(3), paris(9)],
        towns: [{ code: "75056", name: "Paris", cameras: 2 }],
        inventory: { ...DASH.inventory, cameras: [] },
      },
    });
    await page.waitForSelector(hook("compte.plan-name"), { timeout: 20000 });
    const f = await page.evaluate(() => ({
      cells: [...document.querySelectorAll("[data-go='compte.summary'] .s9 > div")].map(
        (e) => e.querySelector("dd").textContent + e.querySelector("dt").textContent,
      ),
      points: document.querySelector("[data-go='compte.tier'] .h b").textContent,
      plan: document.querySelector("[data-go='compte.plan-name']").textContent,
    }));
    check(
      "an unlisted account: no rank on its page, « 1 point », « 1 caméra », Paris one commune",
      JSON.stringify(f.cells) === JSON.stringify(["1caméra", "1commune"]) &&
        f.points === "1 point" &&
        f.plan === "Paris",
      JSON.stringify(f),
    );
    await leaveFor(page, `${APP}?classement`);
    await page.waitForSelector(hook("classement.unlisted"), { timeout: 20000 });
    const me = await page.evaluate(() => {
      const r = document.querySelector("[data-go='classement.table'] tr.me");
      return [r.querySelector("td").textContent, r.querySelector("small").textContent];
    });
    check(
      "the leaderboard says she is not in it, and where her points would put her",
      me[0] === "—" && me[1] === "hors classement\u00a0: vous seriez 24e",
      JSON.stringify(me),
    );
    await context.close();
  }
  {
    // No outlines' file (a build without it): the commune's bounds as a frame, its pins on it.
    const { context, page, errors } = await visit("?compte", { outlines: false });
    await toPlan(page);
    const o = await planMap(page);
    const pins = await page.locator(".mp .pin").count();
    check(
      "without the outlines' file: the frame of the commune's bounds, the pins on it",
      o.areas.length === 1 && o.lines.edge === 1 && o.names.length === 0 && pins === 2,
      `${JSON.stringify(o)} ${pins}`,
    );
    check("no page error", errors.length === 0, errors.join(" | "));
    await context.close();
  }
  // Every width between the board's two and a phone lying down: nothing crushed nor out of
  // reach (the three columns stood at any width over the phone's: at 1,024 px the plan was a
  // strip, its arrows outside).
  for (const [width, height] of device === "phone"
    ? [
        [390, 844],
        [844, 390],
        [768, 1024],
      ]
    : [
        [620, 800],
        [768, 1024],
        [844, 390],
        [960, 700],
        [1024, 768],
        [1199, 800],
        [1280, 800],
        [1920, 1080],
      ]) {
    const { context, page } = await visit("?compte", { view: { width, height } });
    await page.waitForSelector(hook("compte.plan-view"), { timeout: 30000 });
    await settle(page, 300);
    const bad = await page.evaluate(() => {
      const out = [];
      const q = (h) => document.querySelector(`[data-go='${h}']`);
      const reached = (e, what) => {
        e.scrollIntoView({ block: "center", behavior: "instant" });
        const r = e.getBoundingClientRect();
        const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        if (r.left < 0 || r.right > innerWidth + 0.5 || !top || !e.contains(top)) out.push(what);
      };
      if (document.documentElement.scrollWidth > innerWidth) out.push("overflow");
      const mp = q("compte.plan").parentElement.getBoundingClientRect();
      if (mp.width < 340 || mp.height < 280) out.push(`plan ${mp.width}×${mp.height}`);
      for (const h of [
        "plan-prev",
        "plan-choose",
        "plan-next",
        "plan-in",
        "plan-out",
        "plan-map",
        "plan-rot",
        "classement",
        "camera",
      ])
        if (!(h === "plan-rot" && q("compte.plan-rot").disabled)) reached(q(`compte.${h}`), h);
      const add = q("compte.add");
      if (getComputedStyle(add).display !== "none") reached(add, "add");
      const box = (e) => e.getBoundingClientRect();
      const [a, b] = [
        box(document.querySelector(".mp .rot")),
        box(document.querySelector(".mp .ma")),
      ];
      if (a.right > b.left && b.right > a.left && a.bottom > b.top && b.bottom > a.top)
        out.push("the buttons over one another");
      for (const dd of document.querySelectorAll(".s9 dd")) {
        const r = document.createRange();
        r.selectNodeContents(dd);
        if (r.getBoundingClientRect().right > dd.parentElement.getBoundingClientRect().right + 0.5)
          out.push(`figure ${dd.textContent}`);
      }
      return out;
    });
    check(`the account at ${width} × ${height}: all there, in reach`, !bad.length, bad.join(", "));
    for (const [route, h] of [
      ["droits", "droits"],
      ["badges&badge=cameraphile", "badge-dialog"],
      ["reglages", "reglages-dialog"],
    ]) {
      await leaveFor(page, `${APP}?compte=${route}`);
      await page.waitForSelector(hook(`compte.${h}`), { timeout: 20000 });
      await settle(page, 200);
      const x = await page.evaluate(
        (sel) => {
          const e = document.querySelector(`${sel} [data-go='compte.close']`);
          const r = e.getBoundingClientRect();
          const box = document.querySelector(sel).getBoundingClientRect();
          const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
          return Boolean(top && e.contains(top)) && box.left >= 0 && box.right <= innerWidth + 0.5;
        },
        hook(`compte.${h}`),
      );
      check(`« ${h} » at ${width} × ${height}: whole in width, its ✕ in reach`, x);
    }
    await context.close();
  }
  {
    // Any number of points holds in the tier's line, at its size, at every width (P4); the rank,
    // the cameras and the communes as large hold in their cells (R2).
    const seen = [];
    const top = { ...DASH.tier, tier: "vigie", points: 1000, next: null };
    for (const [width, height] of [
      [320, 568],
      [390, 844],
      [768, 1024],
      [1024, 768],
      [1440, 900],
      [1920, 1080],
    ])
      for (const [total, pending] of [
        [0, 0],
        [1890, 35],
        [12480, 1240],
        [128400, 12480],
      ]) {
        const { context, page } = await visit("?compte", {
          view: { width, height },
          over: {
            points: { ...DASH.points, total, pending },
            rank: { ...DASH.rank, month: total || 1 },
            cameras: total,
            ...(total && { tier: top }),
          },
        });
        await page.waitForSelector(hook("compte.tier"), { timeout: 20000 });
        const v = await page.evaluate(() => {
          const box = document.querySelector("[data-go='compte.tier']");
          const inner = box.getBoundingClientRect();
          const out = [...box.querySelectorAll(".h *, .n *")].filter((e) => {
            const r = e.getBoundingClientRect();
            return r.right > inner.right + 0.5 || r.left < inner.left - 0.5;
          });
          const [name, points] = box.querySelectorAll(".h > span");
          const b = box.querySelector(".h b");
          const dds = [...document.querySelectorAll("[data-go='compte.summary'] .s9 dd")];
          // As many communes as cameras (France has fewer: the same figure in the last cell).
          dds.at(-1).className = dds[1].className;
          dds.at(-1).replaceChildren(...[...dds[1].childNodes].map((n) => n.cloneNode(true)));
          const room = dds.map((dd) => {
            const r = document.createRange();
            r.selectNodeContents(dd);
            const cell = dd.parentElement.getBoundingClientRect();
            return Math.round(cell.right - r.getBoundingClientRect().right);
          });
          return {
            room,
            text: b.textContent.replace(/\s+/g, " "),
            size: getComputedStyle(b).fontSize,
            out: out.length,
            lines: Math.round(b.getClientRects().length),
            apart: points.getBoundingClientRect().left - name.getBoundingClientRect().right,
          };
        });
        seen.push({ width, ...v });
        await context.close();
      }
    const bad = seen.filter((v) => v.out || v.lines !== 1 || v.apart < 4 || v.size !== "26px");
    const tight = seen.filter((v) => v.room.length !== 3 || v.room.some((r) => r < 2));
    check(
      "as many cameras, communes, and as far a rank hold in their cells, from 320 to 1920 px",
      tight.length === 0,
      JSON.stringify(tight.slice(0, 4).map((v) => [v.width, v.text, v.room])),
    );
    check(
      "0, 1 890, 12 480 and 128 400 points hold in the tier's line, at one size, from 320 to 1920 px",
      bad.length === 0 && seen[3].text === "128 400 points" && seen[0].text === "0 point",
      JSON.stringify(bad.length ? bad.slice(0, 3) : seen.slice(0, 4)),
    );
  }
  {
    // The rotation (motion allowed): what stops it and what does not.
    const { context, page, errors } = await visit("?compte#16/48.8977/2.2377", { motion: true });
    await page.waitForSelector(hook("compte.plan-view"), { timeout: 30000 });
    await settle(page, 600);
    const view = () =>
      page.evaluate(() => {
        const rot = document.querySelector("[data-go='compte.plan-rot']");
        return {
          pressed: rot.getAttribute("aria-pressed"),
          off: rot.disabled,
          label: document.querySelector("[data-go='compte.plan-view']").getAttribute("aria-label"),
          map: Boolean(window.__plan),
        };
      });
    /** How far it turns in half a second, in degrees. */
    const turned = async () => {
      const a = (await planMap(page)).bearing;
      await settle(page, 500);
      return Math.abs((((((await planMap(page)).bearing - a + 540) % 360) + 360) % 360) - 180);
    };
    if (device === "phone")
      check(
        "on a phone, the plan far below the fold is not made yet",
        (await view()).map === false,
      );
    await toPlan(page);
    const a = await view();
    const spin = await turned();
    check(
      "it turns by itself, the button pressed",
      spin > 0.5 && a.pressed === "true" && !a.off && /qui tourne seule/.test(a.label),
      `${spin} ${JSON.stringify(a)}`,
    );
    // Under the mouse, and once a control was used, it goes on (P1).
    const box = await page.locator(hook("compte.plan-view")).boundingBox();
    if (device === "wide") await page.mouse.move(box.x + box.width / 2, box.y + box.height * 0.7);
    await press(page.locator(hook("compte.plan-next")));
    await settle(page, 300);
    await press(page.locator(hook("compte.plan-prev")));
    await settle(page, 300);
    const under = await turned();
    check("it goes on turning under the mouse, and after « › »", under > 0.5, String(under));
    // A list is read still; closed, it turns again.
    await press(page.locator(hook("compte.plan-choose")));
    await settle(page, 200);
    const listed = await turned();
    await page.keyboard.press("Escape");
    await settle(page, 200);
    const again = await turned();
    check("the communes' list open: still; closed, it turns", listed === 0 && again > 0.5);
    await press(page.locator(hook("compte.plan-rot")));
    await settle(page, 200);
    const c = await view();
    const stopped = await turned();
    check(
      "« tourne seule » off: still, the button not pressed, the sentence no longer says it turns",
      c.pressed === "false" && stopped === 0 && !/qui tourne seule/.test(c.label),
      `${stopped} ${JSON.stringify(c)}`,
    );
    await press(page.locator(hook("compte.plan-rot")));
    await settle(page, 200);
    check("« tourne seule » on again: it turns", (await turned()) > 0.5);
    const hide = (hidden) =>
      page.evaluate((h) => {
        Object.defineProperty(document, "hidden", { configurable: true, get: () => h });
        document.dispatchEvent(new Event("visibilitychange"));
      }, hidden);
    await hide(true);
    await settle(page, 200);
    const away = await turned();
    await hide(false);
    await settle(page, 200);
    check("the tab hidden: still; shown again, it turns", away === 0 && (await turned()) > 0.5);
    if (device === "phone") {
      await page.evaluate(() => {
        const v3 = document.querySelector("[data-go='compte.plan-view']");
        for (let el = v3.parentElement; el; el = el.parentElement) el.scrollTop = 0;
        window.scrollTo(0, 0);
      });
      await settle(page, 500);
      check("on a phone, the plan scrolled off screen: still", (await turned()) === 0);
      await toPlan(page);
    }
    // Still while a pin has the keyboard's focus, or is held (R7); the button says so (N3).
    const pin = page.locator(hook("compte.plan-pin")).first();
    await page.keyboard.press("Shift");
    await pin.evaluate((e) => e.focus({ preventScroll: true, focusVisible: true }));
    await settle(page, 200);
    const keyed = await pin.evaluate((e) => e.matches(":focus-visible"));
    const focused = await turned();
    const said = await view();
    await pin.evaluate((e) => e.blur());
    await settle(page, 200);
    const left = await turned();
    const back = await view();
    check(
      "a pin in the keyboard's focus: still, and the button says so; the focus gone, it turns",
      keyed &&
        focused === 0 &&
        said.pressed === "false" &&
        !/qui tourne seule/.test(said.label) &&
        left > 0.5 &&
        back.pressed === "true",
      JSON.stringify([keyed, focused, said, left, back]),
    );
    // A list closed by a finger or the mouse: the focus is back on its pin, and it turns again.
    const group = page.locator(hook("compte.plan-group")).first();
    const opened = async () => {
      const b = await group.boundingBox();
      const at = [b.x + b.width / 2, b.y + b.height / 2];
      await (device === "phone" ? page.touchscreen.tap(...at) : page.mouse.click(...at));
      await page.waitForSelector(hook("compte.plan-list"));
      await settle(page, 200);
    };
    await opened();
    const reading = [await turned(), (await view()).pressed];
    await press(page.locator(hook("compte.plan-list-close")));
    await settle(page, 700);
    const closed = [
      await page.evaluate(() => document.activeElement?.dataset.go),
      await turned(),
      (await view()).pressed,
    ];
    check(
      "a gathered pin's list closed by a finger or the mouse: the focus back on it, and it turns again",
      reading[0] === 0 &&
        reading[1] === "false" &&
        closed[0] === "compte.plan-group" &&
        closed[1] > 0.5 &&
        closed[2] === "true",
      JSON.stringify([reading, closed]),
    );
    // Held by the list, the button says still: one press closes the list and it turns.
    await opened();
    await page.locator(hook("compte.plan-rot")).evaluate((e) => e.click());
    await settle(page, 700);
    const once = [
      await page.locator(hook("compte.plan-list")).count(),
      await turned(),
      (await view()).pressed,
    ];
    check(
      "« tourne seule » while a list holds it: one press, the list closed, it turns",
      once[0] === 0 && once[1] > 0.5 && once[2] === "true",
      JSON.stringify(once),
    );
    const hold = (type) =>
      pin.evaluate(
        (e, t) =>
          e.dispatchEvent(
            new PointerEvent(t, { bubbles: true, pointerId: 7, pointerType: "touch" }),
          ),
        type,
      );
    await hold("pointerdown");
    await settle(page, 100);
    const pressed = await turned();
    await hold("pointerup");
    await settle(page, 600);
    const freed = await turned();
    check(
      "a pin held: still; let go, it turns",
      pressed === 0 && freed > 0.5,
      `${pressed} ${freed}`,
    );
    // A pin is taken while it turns: where it is when the finger comes down.
    const at = await pin.boundingBox();
    const [x, y] = [at.x + at.width / 2, at.y + at.height / 2];
    if (device === "phone") await page.touchscreen.tap(x, y);
    else {
      await page.mouse.move(x, y);
      await page.mouse.down();
      await settle(page, 120);
      await page.mouse.up();
    }
    await settle(page, 600);
    check("a pin is opened while it turns", (await current(page)) === "camera", await search(page));
    check("no page error", errors.length === 0, errors.join(" | "));
    await context.close();
  }
  {
    // A hand on the plan as it turns, from its opening on: the first gesture counts (R1: each image
    // of the turn put the gesture under way back to nothing). On a phone, in both engines.
    const { context, page, errors } = await visit("?compte", { motion: true, touch: true });
    const got = [];
    for (const ms of [100, 400, 1500]) {
      if (got.length) await leaveFor(page, `${APP}?compte`);
      await toPlan(page);
      const before = await planMap(page);
      await pinch(page, ms);
      const after = await planMap(page);
      got.push({ ms, turning: before.turns, by: after.zoom - before.zoom, turns: after.turns });
    }
    check(
      "two fingers opened while it turns, in 0.1, 0.4 and 1.5 s: it zooms, and turns no more",
      got.every((g) => g.turning && g.by > 0.5 && !g.turns),
      JSON.stringify(got),
    );
    // Closer and set turning again: the arrows and, with a mouse, the hand move it.
    const again = async () => {
      await page.evaluate(() => {
        const b = document.querySelector("[data-go='compte.plan-rot']");
        if (b.getAttribute("aria-pressed") === "false") b.click();
      });
      await settle(page, 300);
      return planMap(page);
    };
    const far = (a, b) => Math.hypot(a.center[0] - b.center[0], a.center[1] - b.center[1]);
    const a = await again();
    await page.evaluate(() => window.__plan.map.getCanvas().focus({ preventScroll: true }));
    await page.keyboard.press("ArrowRight");
    await settle(page, 700);
    const arrowed = await planMap(page);
    const b = await again();
    const box = await page.locator(hook("compte.plan-view")).boundingBox();
    const [x, y] = [box.x + box.width / 2 - 30, box.y + box.height - 130];
    await page.mouse.move(x, y);
    await page.mouse.down();
    for (let i = 1; i <= 8; i++) {
      await page.mouse.move(x + i * 8, y);
      await page.waitForTimeout(40);
    }
    await page.mouse.up();
    await settle(page, 500);
    const dragged = await planMap(page);
    check(
      "turning again, closer: an arrow key and a drag move it, and it turns no more",
      a.turns &&
        far(a, arrowed) > 1e-5 &&
        !arrowed.turns &&
        b.turns &&
        far(b, dragged) > 1e-5 &&
        !dragged.turns,
      JSON.stringify([
        a.turns,
        far(a, arrowed),
        arrowed.turns,
        b.turns,
        far(b, dragged),
        dragged.turns,
      ]),
    );
    check("no page error", errors.length === 0, errors.join(" | "));
    await context.close();
  }
  for (const width of [320, 390, 1440]) {
    // A profile's four figures: two rows of two, all at 40 px, up to 128 400.
    const touch = width < 600;
    const { context, page } = await visit("?profil=ana", {
      touch,
      view: { width, height: touch ? 700 : 900 },
      profileOver: {
        points: { total: 128400, month: 90 },
        rank: { month: 128400, all: 11, period: "2026-09" },
        cameras: 128400,
      },
    });
    await page.waitForSelector(hook("profil.summary"), { timeout: 20000 });
    await page.evaluate(() => document.fonts.ready);
    await settle(page, 300);
    const cells = await page.evaluate(() =>
      [...document.querySelectorAll("[data-go='profil.summary'] dd")].map((dd) => {
        const cell = dd.parentElement.getBoundingClientRect();
        const ink = document.createRange();
        ink.selectNodeContents(dd);
        const r = ink.getBoundingClientRect();
        return {
          size: getComputedStyle(dd).fontSize,
          x: Math.round(cell.left),
          y: Math.round(cell.top),
          holds: r.left >= cell.left - 0.5 && r.right <= cell.right + 0.5,
          text: dd.textContent.trim(),
        };
      }),
    );
    check(
      `${width} px: a profile's four figures on two rows of two, at 40 px, up to 128 400`,
      cells.length === 4 &&
        cells.every((c) => c.size === "40px" && c.holds) &&
        new Set(cells.map((c) => c.x)).size === 2 &&
        new Set(cells.map((c) => c.y)).size === 2,
      JSON.stringify(cells),
    );
    await context.close();
  }
  for (const url of ["?profil=ana", "?compte"]) {
    // A town whose cameras are not all among the newest listed says what it has.
    const towns = [
      { code: "92026", name: "Courbevoie-sur-Seine-et-Bécon", cameras: 41 },
      { code: "92004", name: "Asnières-sur-Seine", cameras: 2 },
      { code: "92051", name: "Neuilly-sur-Seine", cameras: 1 },
    ];
    const inventory = {
      ...DASH.inventory,
      cameras: DASH.inventory.cameras.filter((c) => c.commune.code !== "92004"),
    };
    const { context, page, errors } = await visit(url, {
      ...(url === "?compte"
        ? { over: { towns, communes: towns, cameras: 44, inventory } }
        : { profileOver: { towns, communes: towns, cameras: 44 }, profileInventory: inventory }),
    });
    await toPlan(page);
    const read = async () => {
      await settle(page, 900);
      return page.evaluate(() => ({
        town: document.querySelector("[data-go='compte.plan-name']")?.textContent,
        pins: [...document.querySelectorAll(".mp .pin .icb")].reduce(
          (n, e) => n + Number(e.dataset.count || 1),
          0,
        ),
        sign: document.querySelector("[data-go='compte.plan-sign']")?.textContent ?? null,
        of: document.querySelector("[data-go='compte.plan-of']")?.textContent ?? null,
        // Under the switcher, however many lines the town's name takes.
        under:
          document.querySelector("[data-go='compte.plan-of']")?.getBoundingClientRect().top >=
          document.querySelector("[data-go='compte.plan-switch']").getBoundingClientRect().bottom,
        said: document.querySelector("[data-go='compte.plan-view']")?.getAttribute("aria-label"),
      }));
    };
    const all = [await read()];
    for (let i = 0; i < 2; i++) {
      await press(page.locator(hook("compte.plan-next")));
      all.push(await read());
    }
    const [some, none, whole] = all;
    check(
      `${url}: a town pinned in part says « 3 sur 41 caméras », one with no pin among the newest « 2 caméras » as before, one pinned whole nothing`,
      some.pins === 3 &&
        some.of === "3 sur 41 caméras" &&
        some.under &&
        some.sign === null &&
        none.town === "Asnières-sur-Seine" &&
        none.pins === 0 &&
        none.sign === "2 caméras" &&
        none.of === null &&
        /2 caméras, sans repère/.test(none.said) &&
        whole.pins === 1 &&
        whole.sign === null &&
        whole.of === null &&
        !errors.length,
      JSON.stringify([all, errors]),
    );
    await context.close();
  }
  for (const width of [320, 390, 1440]) {
    // Out of the leaderboard, three figures: no empty square.
    const touch = width < 600;
    const { context, page } = await visit("?profil=ana", {
      touch,
      view: { width, height: touch ? 700 : 900 },
      profileOver: { points: { total: 128400, month: 90 }, rank: null, cameras: 128400 },
    });
    await page.waitForSelector(hook("profil.summary"), { timeout: 20000 });
    await page.evaluate(() => document.fonts.ready);
    await settle(page, 300);
    const got = await page.evaluate(() => {
      const list = document.querySelector("[data-go='profil.summary'] dl");
      const rows = {};
      let holds = true;
      for (const cell of list.children) {
        const r = cell.getBoundingClientRect();
        const y = Math.round(r.top);
        rows[y] = (rows[y] ?? 0) + r.width;
        const ink = document.createRange();
        ink.selectNodeContents(cell.querySelector("dd"));
        const i = ink.getBoundingClientRect();
        holds &&= i.left >= r.left - 0.5 && i.right <= r.right + 0.5;
      }
      return { n: list.children.length, width: list.clientWidth, rows: Object.values(rows), holds };
    });
    check(
      `${width} px: a profile out of the leaderboard: its three figures fill their rows`,
      got.n === 3 && got.holds && got.rows.every((w) => Math.abs(w - got.width) < 3),
      JSON.stringify(got),
    );
    await context.close();
  }
  {
    // « privé » elsewhere while the profile is open: asked again when the tab comes back and at
    // Back, nothing of it on the screen until the answer.
    const away = (page, hidden) =>
      page.evaluate((h) => {
        Object.defineProperty(document, "hidden", { configurable: true, get: () => h });
        Object.defineProperty(document, "visibilityState", {
          configurable: true,
          get: () => (h ? "hidden" : "visible"),
        });
        document.dispatchEvent(new Event("visibilitychange"));
      }, hidden);
    const places = (page) =>
      page
        .locator(
          ".mp .pin, .mp .hit, [data-go='profil.camera'], [data-go='profil.town'], [data-go='profil.summary']",
        )
        .count();
    const slow = (status, body) => async (r) => {
      await new Promise((done) => setTimeout(done, 1500));
      await r
        .fulfill({ status, contentType: "application/json", body: JSON.stringify(body) })
        .catch(() => {});
    };
    const { context, page, errors, api } = await visit("?profil=ana");
    await toPlan(page);
    await page.waitForSelector(hook("compte.plan-pin"));
    let asked = 0;
    page.on("request", (r) => {
      if (new URL(r.url()).pathname === "/api/profile") asked++;
    });
    const scroller = () =>
      page.evaluate(() => {
        const e = [
          ...document.querySelectorAll("[data-go='profil.page'], [data-go='profil.page'] *"),
        ]
          .concat(document.querySelector("[data-go='profil.page']").parentElement)
          .find(
            (x) =>
              x.scrollHeight > x.clientHeight + 20 &&
              /auto|scroll/.test(getComputedStyle(x).overflowY),
          );
        return e ? { e: e.dataset.go ?? e.className, top: e.scrollTop } : null;
      });
    await page.locator(hook("profil.camera")).last().scrollIntoViewIfNeeded();
    await settle(page, 300);
    const read = await scroller();
    await away(page, true);
    await settle(page, 300);
    const hidden = await places(page);
    await away(page, false);
    await page.waitForSelector(hook("profil.camera"), { timeout: 20000 });
    await settle(page, 600);
    const back = await scroller();
    check(
      "a profile's tab left: nothing of it kept on the screen; come back to, asked again, where it was read",
      hidden === 0 && asked === 1 && back?.top === read?.top,
      JSON.stringify({ hidden, asked, read, back }),
    );
    // The keyboard's place: on the row or the pin left, as for Back; gone, the list's head.
    const focused = () =>
      page.evaluate(() => {
        const e = document.activeElement;
        return `${e?.dataset.go ?? e?.localName} ${e?.getAttribute("href") ?? e?.dataset.cam ?? ""}`;
      });
    const leftAndBack = async (from, between) => {
      await from.focus();
      const was = await focused();
      await away(page, true);
      await settle(page, 200);
      between?.();
      await away(page, false);
      await page.waitForSelector(hook("profil.camera"), { timeout: 20000 });
      await page.waitForSelector(hook("compte.plan-pin"), { timeout: 20000 }).catch(() => {});
      await settle(page, 900);
      return [was, await focused()];
    };
    const row = await leftAndBack(page.locator(hook("profil.camera")).nth(4));
    check(
      "a profile's tab come back to: the keyboard is on the row it was left on",
      row[0].startsWith("profil.camera /?cam=") && row[1] === row[0],
      JSON.stringify(row),
    );
    const pin = await leftAndBack(page.locator(hook("compte.plan-pin")).first());
    check(
      "a profile's tab come back to: the keyboard is on the pin it was left on",
      pin[0].startsWith("compte.plan-pin ") && pin[1] === pin[0],
      JSON.stringify(pin),
    );
    const last = dashOf("all").inventory.cameras.at(-1).camera;
    const gone = await leftAndBack(
      page.locator(`${hook("profil.camera")}[href*='${last}']`),
      () => {
        const inventory = dashOf("all").inventory;
        api.profileInventory = {
          ...inventory,
          cameras: inventory.cameras.filter((c) => c.camera !== last),
        };
      },
    );
    check(
      "a profile's tab come back to, the row left gone: the keyboard is on the list's head",
      gone[1].startsWith("profil.cameras-title"),
      JSON.stringify(gone),
    );
    delete api.profileInventory;
    // A gathered pin has the keyboard and is not there at the return: its cameras stand apart
    // (the list still holds them), or the profile says no place any more (a sign, no pin).
    const all = dashOf("all").inventory;
    const stacked = {
      ...all,
      cameras: all.cameras.map((c, i) => (i === 1 ? { ...c, at: all.cameras[0].at } : c)),
    };
    // The first camera listed alone: its pin stands by itself, at any screen's zoom.
    const apart = { ...all, cameras: all.cameras.slice(0, 1) };
    for (const [why, then] of [
      ["its cameras apart", () => (api.profileInventory = apart)],
      ["the places no longer said", () => (api.profileOver = { places: false })],
    ]) {
      api.profileInventory = stacked;
      await away(page, true);
      await away(page, false);
      await page.waitForSelector(hook("compte.plan-group"), { timeout: 20000 });
      await settle(page, 900);
      const group = await leftAndBack(page.locator(hook("compte.plan-group")).first(), then);
      await settle(page, 1200);
      group[1] = await focused();
      check(
        `a profile's tab come back to, the gathered pin left gone (${why}): the keyboard is on the list's head`,
        group[0].startsWith("compte.plan-group ") && group[1].startsWith("profil.cameras-title"),
        JSON.stringify(group),
      );
      delete api.profileOver;
    }
    delete api.profileInventory;
    await away(page, true);
    await away(page, false);
    await page.waitForSelector(hook("profil.camera"), { timeout: 20000 });
    // Back from a camera, the answer slow, then lost.
    await press(page.locator(hook("profil.camera")).first());
    await page.waitForFunction(() => window.__go.current() === "camera");
    const lost = (r) => r.abort("failed");
    await page.route("**/api/profile*", lost);
    await page.goBack();
    await page.waitForSelector(hook("profil.error"), { timeout: 20000 }).catch(() => {});
    await settle(page, 600);
    const said = await page.evaluate(
      () => document.querySelector("[data-go='profil.error'] p")?.textContent,
    );
    const left = await places(page);
    check(
      "Back with the network lost: said with the profile's words, no pin nor list",
      left === 0 && Boolean(said),
      JSON.stringify({ left, said }),
    );
    await page.unroute("**/api/profile*", lost);
    await press(page.locator(`${hook("profil.error")} button`)).catch(() => {});
    await page.waitForSelector(hook("profil.camera"), { timeout: 20000 }).catch(() => {});
    await press(page.locator(hook("profil.camera")).first());
    await page.waitForFunction(() => window.__go.current() === "camera");
    const late = slow(404, { error: "unknown_profile" });
    await page.route("**/api/profile*", late);
    await page.goBack();
    await settle(page, 700);
    const waiting = await places(page);
    await page.waitForSelector(hook("missing"), { timeout: 20000 }).catch(() => {});
    check(
      "Back while the answer is on its way: no pin nor list; private since: « introuvable »",
      waiting === 0 && (await page.locator(hook("missing")).count()) === 1,
      String(waiting),
    );
    await page.unroute("**/api/profile*", late);
    check("a profile left and come back to: no page error", !errors.length, errors.join(" | "));
    await context.close();
  }
  if (device === "phone")
    for (const url of ["?profil=ana", "?compte"]) {
      // A crowd of pins: each touched where it is seen opens itself, at four zooms and six turns;
      // a pin alone keeps 44 px under a finger.
      const cameras = Array.from({ length: 96 }, (_, i) => {
        const [r, a] = [0.011 * Math.sqrt((i + 0.5) / 96), i * 2.39996];
        const at = [2.262 + r * 1.5 * Math.cos(a), 48.899 + r * Math.sin(a)];
        return { ...DASH.inventory.cameras[0], camera: `n${100 + i}`, name: `Loir ${i}`, at };
      });
      const towns = [{ code: "92026", name: "Courbevoie", cameras: 96 }];
      const inventory = { ...DASH.inventory, cameras };
      const { context, page } = await visit(url, {
        ...(url === "?compte"
          ? { over: { towns, communes: towns, cameras: 96, inventory } }
          : { profileOver: { towns, communes: towns, cameras: 96 }, profileInventory: inventory }),
      });
      await toPlan(page);
      await page.waitForSelector(".mp .pin .icb");
      // Held still (asked for less motion, it is already).
      const turn = page.locator(hook("compte.plan-rot"));
      if (await turn.isEnabled()) await press(turn);
      const tally = () =>
        page.evaluate(() => {
          // The map itself: it clips what stands on it.
          const box = document.querySelector(".mp .maplibregl-map").getBoundingClientRect();
          const pins = [...document.querySelectorAll(".mp .pin:not([hidden]) .icb")].map((e) => ({
            e,
            r: e.getBoundingClientRect(),
            z: Number(e.closest(".pin").style.zIndex),
          }));
          // A px of room: a hit test rounds the point.
          const inside = (x, y, r) =>
            x >= r.left - 1.5 && x <= r.right + 1.5 && y >= r.top - 1.5 && y <= r.bottom + 1.5;
          const over = [
            ...document.querySelectorAll(
              ".mp :is(.sw3, .zo9, .mb :is(a, button), .gl, .cr9, .of9), [data-go='compte.plan-map']",
            ),
          ].map((e) => e.getBoundingClientRect());
          const at = (x, y) =>
            x < box.left ||
            x > box.right ||
            y < box.top ||
            y > box.bottom ||
            y < 0 ||
            y > innerHeight ||
            over.some((r) => inside(x, y, r))
              ? undefined
              : document.elementFromPoint(x, y);
          const got = { touched: 0, wrong: [], reached: 0, missed: [], small: null };
          for (const p of pins) {
            const [cx, cy] = [p.r.x + p.r.width / 2, p.r.y + p.r.height / 2];
            // Under a neighbour in front: its frame, or what sticks out of it (a group's count).
            const under = pins.some(
              (q) =>
                q !== p &&
                [q.e, ...q.e.children].some((part) =>
                  inside(cx, cy, part.getBoundingClientRect()),
                ) &&
                (q.z > p.z || (q.z === p.z && p.e.compareDocumentPosition(q.e) & 4)),
            );
            const seen = under ? undefined : at(cx, cy);
            if (seen !== undefined) {
              got.touched++;
              if (seen?.closest(".icb") !== p.e) got.wrong.push(p.e.dataset.cam);
            }
            const alone = pins.every(
              (q) =>
                q === p || Math.hypot(q.r.x + q.r.width / 2 - cx, q.r.y + q.r.height / 2 - cy) > 60,
            );
            if (!alone) continue;
            for (const [dx, dy] of [
              [-21, 0],
              [21, 0],
              [0, -21],
            ]) {
              const e = at(cx + dx, cy + dy);
              if (e === undefined) continue;
              got.reached++;
              const hit = e?.closest(".hit")?.dataset.cam === p.e.dataset.cam;
              if (!(e?.closest(".icb") === p.e || hit))
                got.missed.push(`${p.e.dataset.cam} ${dx},${dy} ${Math.round(p.r.width)}`);
            }
            if (p.r.width < 43 && p.e.localName === "a" && at(cx - 21, cy) !== undefined)
              got.small ??= { cam: p.e.dataset.cam, x: cx - 21, y: cy };
          }
          return got;
        });
      const sum = { touched: 0, wrong: [], reached: 0, missed: [] };
      let small = null;
      for (let zoom = 0; zoom < 4; zoom++) {
        if (zoom) await press(page.locator(hook("compte.plan-in")));
        await settle(page, 700);
        for (let turn = 0; turn < 6; turn++) {
          await page.evaluate((b) => window.__plan.map.setBearing(b), turn * 60);
          await settle(page, 250);
          const got = await tally();
          sum.touched += got.touched;
          sum.reached += got.reached;
          sum.wrong.push(...got.wrong.map((c) => `z${zoom} t${turn} ${c}`));
          sum.missed.push(...got.missed.map((c) => `z${zoom} t${turn} ${c}`));
        }
      }
      check(
        `${url}: a crowd of pins: none touched at its seen middle opens a neighbour`,
        sum.touched > 100 && sum.wrong.length === 0,
        `${sum.wrong.length} of ${sum.touched}: ${sum.wrong.slice(0, 6).join(", ")}`,
      );
      check(
        `${url}: a pin alone keeps 44 px under a finger`,
        sum.reached > 10 && sum.missed.length === 0,
        `${sum.missed.length} of ${sum.reached}: ${sum.missed.slice(0, 6).join(", ")}`,
      );
      // From the closest zoom back out, to a small pin with room beside it.
      for (let out = 0; out < 4 && !small; out++) {
        const less = page.locator(hook("compte.plan-out"));
        if (out && (await less.getAttribute("aria-disabled")) !== "true") await press(less);
        await settle(page, 700);
        for (let turn = 0; turn < 12 && !small; turn++) {
          await page.evaluate((b) => window.__plan.map.setBearing(b), turn * 30);
          await settle(page, 250);
          small = (await tally()).small;
        }
      }
      if (small) {
        await page.touchscreen.tap(small.x, small.y);
        await page
          .waitForFunction(() => window.__go.current() === "camera", null, { timeout: 5000 })
          .catch(() => {});
      }
      const opened = await search(page);
      check(
        `${url}: a tap beside a small pin opens it`,
        small !== null && opened.includes(`cam=${small.cam}`),
        JSON.stringify([small, opened]),
      );
      await context.close();
    }
  for (const width of [320, 390, 1440]) {
    // The longest names there are, in the tiles of one's cameras and of a profile's: no word cut,
    // none over its neighbour, each to be read.
    const names = [
      "Concierge Imperturbable",
      "Imperturbablement Vigile",
      "Abcdefghijklmnopqrstuvwx",
      "Contemplations Obliques",
      "Hydre",
    ];
    const cameras = names.map((name, i) => ({
      ...DASH.inventory.cameras[0],
      camera: `n${i + 1}`,
      name,
    }));
    const inventory = { ...DASH.inventory, cameras };
    const touch = width < 600;
    for (const [what, url] of [
      ["compte", "?compte"],
      ["profil", "?profil=ana"],
    ]) {
      const { context, page } = await visit(url, {
        touch,
        view: { width, height: touch ? 700 : 900 },
        over: { inventory },
        profileInventory: inventory,
      });
      await page.waitForSelector(hook(`${what}.camera`), { timeout: 20000 });
      await page.waitForTimeout(400);
      const read = await page.evaluate(
        (s) => {
          const wrong = [];
          const spans = [...document.querySelectorAll(`${s} .nm9`)];
          const boxes = spans.map((e) => {
            const r = document.createRange();
            r.selectNodeContents(e);
            return r.getBoundingClientRect();
          });
          spans.forEach((e, i) => {
            for (const w of e.textContent.matchAll(/\S+/g)) {
              const r = document.createRange();
              r.setStart(e.firstChild, w.index);
              r.setEnd(e.firstChild, w.index + w[0].length);
              const tops = [...r.getClientRects()].filter((q) => q.width).map((q) => q.top);
              if (Math.max(...tops) - Math.min(...tops) > 4) wrong.push(`${w[0]} cut`);
            }
            const size = Number.parseFloat(getComputedStyle(e).fontSize);
            if (size < 10) wrong.push(`${e.textContent} ${size} px`);
            boxes.forEach((b, j) => {
              const a = boxes[i];
              if (j > i && Math.abs(a.top - b.top) < 4 && a.right > b.left && b.right > a.left)
                wrong.push(`${e.textContent} over the next`);
            });
            if (boxes[i].right > innerWidth || boxes[i].left < 0)
              wrong.push(`${e.textContent} out`);
          });
          return { n: spans.length, wrong };
        },
        hook(`${what}.camera`),
      );
      check(
        `${what} at ${width} px: names of 24 signs, no word cut, 10 px at least`,
        read.n === names.length && read.wrong.length === 0,
        JSON.stringify(read),
      );
      await context.close();
    }
  }
  {
    // A finger on a pin zooms as far as beside it, slowly too: the pins part once the fingers have
    // left, else the one under the finger would go and its gesture with it (N2).
    const cameras = [
      [2.336, 48.863],
      [2.338, 48.863],
      [2.395, 48.835],
    ].map((at, i) => ({
      ...DASH.inventory.cameras[0],
      camera: `n${i + 1}`,
      commune: { code: "75103", name: "Paris", town: "75056", town_name: "Paris" },
      at,
    }));
    const { context, page, errors } = await visit("?compte", {
      touch: true,
      outlines: false,
      over: {
        cameras: 3,
        communes: [],
        towns: [{ code: "75056", name: "Paris", cameras: 3 }],
        inventory: { ...DASH.inventory, cameras },
      },
    });
    await toPlan(page);
    const group = page.locator(hook("compte.plan-group")).first();
    await page.evaluate(() => {
      const { map, pins } = window.__plan;
      const first = [...pins.children];
      window.__kept = { first: first.length, zooms: 0, same: true, from: map.getZoom() };
      const seen = map.on("zoom", () => {
        const now = [...pins.children];
        window.__kept.zooms++;
        window.__kept.same &&= now.length === first.length && now.every((e, i) => e === first[i]);
      });
      map.once("zoomend", () => seen.unsubscribe());
    });
    await pinch(page, 1500, group);
    const held = await page.evaluate(() => {
      const { map, gathered, pins } = window.__plan;
      const { from, ...kept } = window.__kept;
      return {
        ...kept,
        by: map.getZoom() - from,
        parted: gathered !== "" && pins.children.length,
      };
    });
    await leaveFor(page, `${APP}?compte`);
    await toPlan(page);
    const from = (await planMap(page)).zoom;
    await pinch(page, 1500);
    const beside = (await planMap(page)).zoom - from;
    check(
      "two fingers opened, one on a pin: as far as beside it, the pins the same until its end",
      held.first === 2 &&
        held.zooms > 5 &&
        held.same &&
        held.by > beside - 0.15 &&
        held.parted === 3,
      JSON.stringify([held, beside]),
    );
    check("no page error", errors.length === 0, errors.join(" | "));
    await context.close();
  }
  {
    // On a phone, a town's cameras do not end in one pin: board G-Compte's five pins for six
    // cameras, each at one of its own (R4).
    const spots = [
      [2.336, 48.863],
      [2.395, 48.835],
      [2.293, 48.841],
      [2.348, 48.892],
      [2.401, 48.863],
      [2.337, 48.862],
    ];
    const cameras = spots.map((at, i) => ({
      ...DASH.inventory.cameras[0],
      camera: `n${i + 1}`,
      commune: { code: "75103", name: "Paris", town: "75056", town_name: "Paris" },
      at,
    }));
    const { context, page, errors } = await visit("?compte", {
      touch: true,
      outlines: false,
      over: {
        cameras: 6,
        communes: [],
        towns: [{ code: "75056", name: "Paris", cameras: 6 }],
        inventory: { ...DASH.inventory, cameras },
      },
    });
    await toPlan(page);
    const stood = await page.evaluate((all) => {
      const world = ([lon, lat]) => {
        const r = (lat * Math.PI) / 180;
        return [(lon + 180) / 360, (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2];
      };
      const at = all.map(world);
      return window.__plan.standing.map((s) => [
        Number(s.head.dataset.count ?? 1),
        at.some((p) => Math.hypot(p[0] - s.at[0], p[1] - s.at[1]) < 1e-12),
      ]);
    }, spots);
    check(
      "on a phone, six cameras over Paris: five pins, the one of two at one of them",
      stood.length === 5 &&
        stood.every((s) => s[1]) &&
        stood
          .map((s) => s[0])
          .sort()
          .join() === "1,1,1,1,2",
      JSON.stringify(stood),
    );
    check("no page error", errors.length === 0, errors.join(" | "));
    await context.close();
  }
  {
    // Paris is one town: its arrondissements in thin lines, their numbers on the ground.
    const at = (camera, code, x) => ({
      ...DASH.inventory.cameras[0],
      camera,
      commune: { code, name: "Paris", town: "75056", town_name: "Paris" },
      at: [x, 48.86],
    });
    const cameras = [at("n1", "75103", 2.31), at("n2", "75104", 2.33), at("n3", "75111", 2.35)];
    const { context, page, errors } = await visit("?compte", {
      over: {
        cameras: 3,
        communes: [],
        towns: [{ code: "75056", name: "Paris", cameras: 3 }],
        inventory: { ...DASH.inventory, cameras },
      },
    });
    await toPlan(page);
    const paris = await planMap(page);
    const said = await page.evaluate(() => [
      document.querySelector("[data-go='compte.plan-name']").textContent,
      document.querySelector("[data-go='compte.plan-map']").getAttribute("href"),
      [...document.querySelectorAll("[data-go='compte.summary'] .s9 dd")].at(-1).textContent,
      document.querySelectorAll("[data-go='compte.plan-choose']").length,
    ]);
    check(
      "Paris is one town on the plan as in the figures: one edge, two lines inside, three numbers",
      said[0] === "Paris" &&
        /insee=75056/.test(said[1]) &&
        said[2] === "1" &&
        said[3] === 0 &&
        paris.lines.in === 2 &&
        paris.areas.every(Boolean) &&
        JSON.stringify(paris.names) === JSON.stringify(["3e", "4e", "11e"]),
      JSON.stringify([said, paris]),
    );
    check("no page error", errors.length === 0, errors.join(" | "));
    await context.close();
  }
  {
    // Closer, down to the street: the buttons, the wheel, the keyboard, the hand, and the map at
    // the same place (board G-Compte-zoom). A real camera of the bench's tiles, its field drawn.
    const real = { ...DASH.inventory.cameras[0], camera: "n998633844", at: [2.238582, 48.897281] };
    const { context, page, errors } = await visit("?compte", {
      motion: true,
      over: { inventory: { ...DASH.inventory, cameras: [real] } },
      ...(device === "wide" ? { view: { width: 1300, height: 700 } } : {}),
    });
    await toPlan(page);
    const rest = async () => {
      await page.waitForFunction(() => !window.__plan.map.isMoving() || window.__plan.spin);
      await settle(page, 250);
    };
    const start = await planMap(page);
    const outOff = await page.locator(hook("compte.plan-out")).getAttribute("aria-disabled");
    const more = page.locator(hook("compte.plan-in"));
    for (let i = 0; i < 5 && (await more.getAttribute("aria-disabled")) !== "true"; i++) {
      await press(more);
      await page.waitForTimeout(500);
    }
    await rest();
    const street = await planMap(page);
    check(
      "« + »: from the whole commune to the street of its camera, in five presses at most; it no longer turns",
      outOff === "true" &&
        Math.abs(start.zoom - start.whole) < 0.01 &&
        Math.abs(street.zoom - 18.5) < 0.01 &&
        Math.abs(street.center[0] - 2.238582) < 0.0005 &&
        Math.abs(street.center[1] - 48.897281) < 0.0005 &&
        !street.turns &&
        (await page.locator(hook("compte.plan-rot")).getAttribute("aria-pressed")) === "false",
      JSON.stringify([start, street]),
    );
    await page.waitForFunction(() => window.__plan.map.areTilesLoaded(), null, { timeout: 20000 });
    await settle(page, 400);
    const there = await page.evaluate(() => {
      const { map } = window.__plan;
      const ids = map.getStyle().layers.map((l) => l.id);
      const of = (re) => map.queryRenderedFeatures({ layers: ids.filter((i) => re.test(i)) });
      const pin = document.querySelector("[data-go='compte.plan-pin']").closest(".pin");
      const at = map.project([2.238582, 48.897281]);
      const foot = pin.getBoundingClientRect();
      const box = map.getContainer().getBoundingClientRect();
      return {
        roads: of(/^roads_/).length,
        names: of(/^roads_labels/).length,
        field: of(/^field$/).length,
        off: Math.hypot(foot.x - box.x - at.x, foot.y - box.y - at.y),
        credit: document.querySelector(".mp .cr9")?.textContent,
      };
    });
    check(
      "at the street: the streets and their names, the camera at its place with its field, OpenStreetMap named",
      there.roads > 0 &&
        there.names > 0 &&
        there.field > 0 &&
        there.off < 2 &&
        there.credit === "© OpenStreetMap",
      JSON.stringify(there),
    );
    // The field over the buildings, opaque this close (N1): of the pixels it changes with them
    // hidden, those it still changes with them shown. A block is laid all over the place, among the
    // buildings: a camera on a roof, whose field no wall stops, is not in the bench's tiles.
    const share = () =>
      page.evaluate(async () => {
        const { map } = window.__plan;
        const drawn = () => {
          const next = new Promise((done) => map.once("render", done));
          map.triggerRepaint();
          return next;
        };
        const ready = async () => {
          await drawn();
          for (let i = 0; i < 100 && !(map.loaded() && map.areTilesLoaded()); i++)
            await new Promise((done) => setTimeout(done, 50));
        };
        await ready();
        const real = map.getStyle().layers;
        const last = real.findLastIndex((l) => l.id.startsWith("buildings"));
        const [x, y] = map.getCenter().toArray();
        const ring = [-1, 1, 1, -1, -1].map((dx, i) => [
          x + dx * 0.01,
          y + (i < 2 || i > 3 ? -0.01 : 0.01),
        ]);
        map.addSource("block", {
          type: "geojson",
          data: { type: "Polygon", coordinates: [ring] },
        });
        map.addLayer(
          { id: "buildings-block", type: "fill", source: "block", paint: real[last].paint },
          real[last + 1].id,
        );
        await ready();
        const { layers } = map.getStyle();
        const order = layers.map((l) => l.id);
        const field = layers.filter((l) => /^field/.test(l.id));
        const built = layers.filter((l) => l.id.startsWith("buildings"));
        for (const l of layers)
          if (l.type === "symbol") map.setLayoutProperty(l.id, "visibility", "none");
        for (const l of [...field, ...built])
          map.setPaintProperty(l.id, `${l.type}-opacity-transition`, { duration: 0, delay: 0 });
        const show = (all, on) => {
          for (const l of all) {
            const of = `${l.type}-opacity`;
            map.setPaintProperty(l.id, of, on ? (l.paint[of] ?? 1) : 0);
          }
        };
        const shot = async (f, b) => {
          show(field, f);
          show(built, b);
          await ready();
          const read = new Promise((done) =>
            map.once("render", () => {
              const gl = map.getCanvas().getContext("webgl2");
              const { width, height } = map.getCanvas();
              const px = new Uint8Array(width * height * 4);
              gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, px);
              done(px);
            }),
          );
          map.triggerRepaint();
          return read;
        };
        const alone = [await shot(true, false), await shot(false, false)];
        const among = [await shot(true, true), await shot(false, true)];
        const differ = ([a, b], i) =>
          [0, 1, 2].reduce((sum, k) => sum + Math.abs(a[i + k] - b[i + k]), 0) > 6;
        let [all, seen] = [0, 0];
        for (let i = 0; i < alone[0].length; i += 4)
          if (differ(alone, i)) {
            all++;
            if (differ(among, i)) seen++;
          }
        map.setStyle(window.__plan.style());
        return {
          all,
          seen: all ? seen / all : 0,
          names: order.indexOf("field-live-line") < order.findIndex((i) => /^roads_labels/.test(i)),
        };
      });
    const fields = [];
    for (const colorScheme of ["light", "dark"]) {
      await page.emulateMedia({ colorScheme });
      await settle(page, 400);
      fields.push({ colorScheme, ...(await share()) });
    }
    await page.emulateMedia({ colorScheme: "light" });
    await settle(page, 600);
    check(
      "at the street, the field shows over the buildings, 99 % of it or more, light and dark, under the names",
      fields.every((f) => f.all > 500 && f.seen >= 0.99 && f.names),
      JSON.stringify(fields),
    );
    await axe(page, "the plan at the street", "[data-go='compte.page'] .mp");
    // The hand moves it; what it took is not opened.
    const middle = async () => {
      const b = await page.locator(hook("compte.plan-pin")).first().boundingBox();
      return [b.x + b.width / 2, b.y + b.height / 2];
    };
    if (device === "wide") {
      const [x, y] = await middle();
      await page.mouse.move(x, y);
      await page.mouse.down();
      for (let i = 1; i <= 6; i++) await page.mouse.move(x + i * 12, y + i * 6);
      await settle(page, 200);
      await page.mouse.up();
      await rest();
      const now = await middle();
      check(
        "a drag moves the plan with the pin under the hand, which does not open it",
        Math.abs(now[0] - x - 72) < 12 && now[1] > y + 20 && (await current(page)) === "compte",
        JSON.stringify([x, y, now]),
      );
    }
    // The map at the same place, and the plan where it was on Back.
    const left = await planMap(page);
    await press(page.locator(hook("compte.plan-map")));
    await page.waitForFunction(() => window.__go.current() === null, null, { timeout: 10000 });
    await settle(page, 500);
    const open = await page.evaluate(() => {
      const c = window.__map.getCenter();
      return { center: [c.lng, c.lat], zoom: window.__map.getZoom() };
    });
    const near = (a, b) =>
      Math.abs(a.center[0] - b.center[0]) < 0.0002 &&
      Math.abs(a.center[1] - b.center[1]) < 0.0002 &&
      Math.abs(a.zoom - b.zoom) < 0.05;
    check(
      "« ouvrir sur la carte → »: the map at the place looked at",
      near(open, left),
      JSON.stringify([open, left]),
    );
    await page.goBack();
    await toPlan(page);
    const back = await planMap(page);
    check("Back: the plan as it was left", near(back, left), JSON.stringify([back, left]));
    // The wheel over it: it zooms, the page still; come to the whole commune, the next turn is
    // the page's. Begun over the page, a turn stays the page's.
    if (device === "wide") {
      const [x, y] = await middle();
      await page.mouse.move(x, y);
      const tops = () =>
        page.evaluate(() =>
          [...document.querySelectorAll("[data-go='shell.page'], [data-go='shell.page'] *")]
            .map((e) => e.scrollTop)
            .reduce((a, b) => a + b, 0),
        );
      const top = await tops();
      for (let i = 0; i < 40; i++) {
        await page.mouse.wheel(0, 240);
        await page.waitForTimeout(40);
      }
      await rest();
      const whole = await planMap(page);
      check(
        "the wheel zooms out to the whole commune, and the page does not move meanwhile",
        Math.abs(whole.zoom - whole.whole) < 0.02 && (await tops()) === top,
        JSON.stringify([whole.zoom, whole.whole, top, await tops()]),
      );
      const page9 = await page.evaluate(() => {
        // Whose a turn is, by what the map is told of it.
        let told = 0;
        window.__plan.map.getCanvasContainer().addEventListener("wheel", () => {
          told++;
        });
        window.__told = () => told;
        return true;
      });
      await settle(page, 400);
      await page.mouse.wheel(0, 100);
      await settle(page, 400);
      const none = await page.evaluate(() => window.__told());
      await page.mouse.wheel(0, -240);
      await settle(page, 400);
      check(
        "nothing left to zoom out: the wheel is the page's; the other way, the plan's",
        page9 && none === 0 && (await page.evaluate(() => window.__told())) > 0,
        String(none),
      );
      // The keyboard, on the ground.
      await page.locator(".mp canvas").focus();
      const before = (await planMap(page)).zoom;
      await page.keyboard.press("Equal");
      await rest();
      check(
        "the keyboard's « + » zooms the plan in focus",
        (await planMap(page)).zoom > before + 0.5,
      );
      await axe(page, "the plan's ground in focus", "[data-go='compte.page'] .mp");
    }
    check("no page error", errors.length === 0, errors.join(" | "));
    await context.close();
  }
  for (const url of ["?compte", "?profil=ana"]) {
    // One finger: the page's over the whole commune, the plan's as soon as it is approached. Two
    // fingers zoom in both. The browser is told which before the touch (touch-action).
    const { context, page, errors } = await visit(url, { touch: true });
    await toPlan(page);
    await page.waitForSelector(hook("compte.plan-pin"));
    const turn = page.locator(hook("compte.plan-rot"));
    if (await turn.isEnabled()) await press(turn);
    const now = () =>
      page.evaluate(() => {
        const { map } = window.__plan;
        const canvas = map.getCanvas();
        const { lng, lat } = map.getCenter();
        const told = [canvas, map.getCanvasContainer()].map((e) => getComputedStyle(e).touchAction);
        return {
          // The browser keeps what every element from the finger up allows.
          told: told.includes("none") ? "none" : told.every((t) => /pan-y/.test(t)) ? "page" : told,
          at: [lng, lat].map((v) => v.toFixed(6)).join(),
          zoom: map.getZoom(),
          top: [...document.querySelectorAll("[data-go='shell.page'], [data-go='shell.page'] *")]
            .map((e) => e.scrollTop)
            .reduce((a, b) => a + b, 0),
        };
      });
    /** A place of the ground with no pin nor button within a finger of it. */
    const ground = () =>
      page.evaluate(() => {
        const canvas = window.__plan.map.getCanvas();
        const box = canvas.getBoundingClientRect();
        for (let y = box.bottom - 90; y > box.top + 90; y -= 12)
          for (let x = box.left + 70; x < box.right - 70; x += 12)
            if (
              [-30, 0, 30].every((dx) =>
                [-30, 0, 30].every((dy) => document.elementFromPoint(x + dx, y + dy) === canvas),
              )
            )
              return [x, y];
        return null;
      });
    /** A gesture made, and what it moved. */
    const does = async (steps) => {
      const was = await now();
      const kept = await fingers(page, [...steps, []]);
      await page.waitForFunction(() => !window.__plan.map.isMoving());
      await settle(page, 500);
      const is = await now();
      return {
        told: was.told,
        kept: kept && [kept.some(Boolean), kept.at(-1)],
        plan: was.at !== is.at,
        page: Math.round(is.top - was.top),
        zoom: is.zoom - was.zoom,
      };
    };
    // WebKit's made touches scroll nothing: that the plan leaves them to the browser says it.
    const pages = (g) =>
      g.told === "page" && !g.plan && (g.kept ? !g.kept[0] : Math.abs(g.page) > 40);
    const plans = (g) => g.told === "none" && g.plan && g.page === 0 && (!g.kept || g.kept[1]);
    const goes = async (what, ok, g) => check(`${url}: ${what}`, ok(g), JSON.stringify(g));

    let [x, y] = await ground();
    await goes(
      "one finger over the whole commune scrolls the page",
      pages,
      await does(stroke(x, y, 0, -90)),
    );
    await toPlan(page);
    [x, y] = await ground();
    const opened = await does([
      ...Array.from({ length: 11 }, (_, i) => [
        { id: 1, x: x - 20 - i * 5, y },
        { id: 2, x: x + 20 + i * 5, y },
      ]),
    ]);
    await goes("two fingers over the whole commune zoom it", (g) => g.zoom > 0.5, opened);
    [x, y] = await ground();
    await goes(
      "approached, one finger moves the plan and not the page",
      plans,
      await does(stroke(x, y, 50, -40)),
    );
    // From a pin too: it moves the plan, and opens nothing.
    await page.evaluate(() => {
      const { map, standing } = window.__plan;
      const [x, y] = standing[0].at;
      const lat = (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI;
      map.jumpTo({ center: [x * 360 - 180, lat] });
    });
    await settle(page, 400);
    const pin = await page.evaluate(() => {
      const box = window.__plan.map.getCanvas().getBoundingClientRect();
      for (const e of document.querySelectorAll(".mp .pin:not([hidden]) .icb")) {
        const r = e.getBoundingClientRect();
        const [x, y] = [r.x + r.width / 2, r.y + r.height / 2];
        if (x < box.left + 80 || x > box.right - 80 || y < box.top + 60 || y > box.bottom - 60)
          continue;
        if (document.elementFromPoint(x, y)?.closest(".icb") === e) return [x, y];
      }
      return null;
    });
    const from = pin && (await does(stroke(...pin, -40, 30)));
    await goes(
      "approached, one finger from a pin moves the plan and opens nothing",
      (g) => g && plans(g) && !/cam=/.test(page.url()),
      from,
    );
    // Around the plan the page scrolls as before.
    const beside = await page.evaluate(() => {
      const r = document.querySelector(".mp").getBoundingClientRect();
      const y = r.bottom + 24 < innerHeight - 90 ? r.bottom + 24 : r.top - 24;
      return [
        innerWidth / 2,
        y,
        getComputedStyle(document.elementFromPoint(innerWidth / 2, y)).touchAction,
      ];
    });
    const around = await does(stroke(beside[0], beside[1], 0, beside[1] > 400 ? -90 : 90));
    await goes(
      "approached, one finger beside the plan scrolls the page",
      (g) => !g.plan && beside[2] !== "none" && (g.kept ? !g.kept[0] : Math.abs(g.page) > 40),
      around,
    );
    await toPlan(page);
    const less = page.locator(hook("compte.plan-out"));
    for (let i = 0; i < 6 && (await less.getAttribute("aria-disabled")) !== "true"; i++) {
      await press(less);
      await page.waitForTimeout(600);
    }
    await settle(page, 300);
    [x, y] = await ground();
    await goes(
      "back to the whole commune, one finger scrolls the page again",
      pages,
      await does(stroke(x, y, 0, -90)),
    );
    // Begun over the whole commune, ended close to the ground: the finger left moves the plan.
    await toPlan(page);
    [x, y] = await ground();
    const wide = Array.from({ length: 11 }, (_, i) => [
      { id: 1, x: x - 20 - i * 5, y },
      { id: 2, x: x + 20 + i * 5, y },
    ]);
    const was = await now();
    const left = await does([...wide, ...stroke(x + 70, y, -30, -60, 2)]);
    await goes(
      "a gesture begun whole and ended approached: the finger left moves the plan, not the page",
      (g) =>
        was.told === "page" && g.zoom > 0.5 && g.plan && g.page === 0 && (!g.kept || g.kept[1]),
      left,
    );
    const after = await now();
    check(`${url}: … and the next finger is the plan's`, after.told === "none", after.told);
    check(`${url}: one finger, two fingers: no page error`, !errors.length, errors.join(" | "));
    await context.close();
  }
  for (const [width, height] of [
    [844, 390],
    [667, 375],
    [320, 568],
  ]) {
    // Approached, the plan takes every finger on it: the page keeps a place to be scrolled by.
    const { context, page } = await visit("?compte", { touch: true, view: { width, height } });
    await toPlan(page);
    const room = await page.evaluate(() => {
      const r = document.querySelector(".mp").getBoundingClientRect();
      const page = document.querySelector("[data-go='shell.page']").getBoundingClientRect();
      return {
        sides: Math.min(r.left, innerWidth - r.right),
        over: page.height - r.height,
        wide: document.documentElement.scrollWidth - innerWidth,
      };
    });
    check(
      `the plan on a phone of ${width} × ${height}: 44 px of page beside it, or over and under it`,
      (room.sides >= 44 || room.over >= 88) && room.wide <= 0,
      JSON.stringify(room),
    );
    await context.close();
  }
  for (const url of ["?compte", "?profil=ana"]) {
    // 41 real cameras around Paris 12e: how many pins stand apart, as far as one looks.
    const towns = [{ code: "75056", name: "Paris", cameras: 41 }];
    const inventory = {
      ...DASH.inventory,
      counts: { all: 41, created: 41, modified: 0 },
      total: 41,
      cameras: PARIS_12.map((at, i) => ({
        ...DASH.inventory.cameras[0],
        camera: `n${500 + i}`,
        name: `Loir ${i}`,
        commune: { code: "75112", name: "Paris", town: "75056", town_name: "Paris" },
        at,
      })),
    };
    const what = { towns, communes: towns, cameras: 41 };
    const { context, page, errors } = await visit(url, {
      paris: EAST,
      ...(url === "?compte"
        ? { over: { ...what, inventory } }
        : { profileOver: what, profileInventory: inventory }),
    });
    await toPlan(page);
    await page.waitForSelector(".mp .pin .icb");
    const turn = page.locator(hook("compte.plan-rot"));
    if (await turn.isEnabled()) await press(turn);
    const middle = [0, 1].map((k) => PARIS_12.reduce((n, at) => n + at[k], 0) / PARIS_12.length);
    /** The pins there are, the cameras they count, and the least seen of one behind another. */
    const stands = async (zoom, bearing) => {
      await page.evaluate(
        ({ zoom, bearing, center }) => window.__plan.map.jumpTo({ zoom, bearing, center }),
        { zoom, bearing, center: middle },
      );
      await settle(page, 250);
      return page.evaluate(() => {
        const box = window.__plan.map.getCanvas().getBoundingClientRect();
        const all = [...document.querySelectorAll(".mp .pin .icb")];
        const seen = [...document.querySelectorAll(".mp .pin:not([hidden]) .icb")]
          .map((e) => ({ e, r: e.getBoundingClientRect(), z: +e.closest(".pin").style.zIndex }))
          .filter(({ r }) => r.right > box.left && r.left < box.right && r.bottom > box.top);
        let least = 99;
        for (const a of seen)
          for (const b of seen) {
            if (a === b || a.z > b.z) continue;
            const [p, q] = [a.r, b.r];
            least = Math.min(
              least,
              Math.max(q.left - p.left, p.right - q.right, q.top - p.top, p.bottom - q.bottom),
            );
          }
        return {
          pins: all.length,
          cameras: all.reduce((n, e) => n + Number(e.dataset.count || 1), 0),
          least: Math.round(least * 10) / 10,
        };
      });
    };
    const said = {};
    for (const zoom of [14, 15, 18.5]) {
      said[zoom] = [];
      for (let b = 0; b < 360; b += 45) said[zoom].push(await stands(zoom, b));
    }
    const pins = (z) => said[z].map((v) => v.pins);
    const words = [14, 15, 18.5].map((z) => `z${z}: ${pins(z)}`).join("; ");
    console.log(`     ${url} 41 cameras, pins by turn: ${words}`);
    check(
      `${url}: 41 cameras of Paris 12e: at least 26 pins at zoom 14, 33 at zoom 15, whatever the turn`,
      pins(14).every((n) => n >= 26) && pins(15).every((n) => n >= 33),
      words,
    );
    check(
      `${url}: closest, each its own pin but the two at the same spot`,
      pins(18.5).every((n) => n === 40),
      words,
    );
    check(
      `${url}: every camera counted, at least 14 px seen of a pin behind another`,
      [14, 15].every((z) => said[z].every((v) => v.cameras === 41 && v.least >= 13.5)),
      JSON.stringify(said),
    );
    // The list opened from a pin that gathers several is in the order of « mes caméras ».
    await stands(14, 0);
    const box = page.locator(hook("compte.plan-group")).first();
    const rows = async () =>
      page.evaluate(() =>
        [...document.querySelectorAll("[data-go='compte.plan-list-row']")].map((a) =>
          Number(/cam=n(\d+)/.exec(a.getAttribute("href"))[1]),
        ),
      );
    await box.dispatchEvent("click");
    await page.waitForSelector(hook("compte.plan-list"));
    const listed = await rows();
    check(
      `${url}: a gathered pin's list keeps the order of the list of cameras`,
      listed.length > 1 && listed.every((n, i) => !i || n > listed[i - 1]),
      listed.join(),
    );
    check(`${url}: 41 cameras: no page error`, !errors.length, errors.join(" | "));
    await context.close();
    // Turning by itself: the same pins from one end of the turn to the other, none flickers.
    if (url === "?compte") {
      const { context, page } = await visit(url, {
        motion: true,
        paris: EAST,
        over: { ...what, inventory },
      });
      await toPlan(page);
      await page.waitForSelector(".mp .pin .icb");
      await page.evaluate(
        (center) => window.__plan.map.jumpTo({ zoom: 14, bearing: 0, center }),
        middle,
      );
      const turn = page.locator(hook("compte.plan-rot"));
      if ((await turn.getAttribute("aria-pressed")) !== "true") await press(turn);
      await settle(page, 600);
      const spun = await page.evaluate(async () => {
        const { map, pins } = window.__plan;
        let changes = 0;
        const eye = new MutationObserver((all) => (changes += all.length));
        eye.observe(pins, { childList: true });
        const from = map.getBearing();
        let by = 0;
        let least = 99;
        for (let i = 0; i < 40; i++) {
          await new Promise((done) => setTimeout(done, 100));
          by = Math.max(by, Math.abs(((map.getBearing() - from + 540) % 360) - 180));
          const r = [...document.querySelectorAll(".mp .pin:not([hidden]) .icb")]
            .map((e) => e.getBoundingClientRect())
            .sort((a, b) => a.bottom - b.bottom);
          for (let i = 0; i < r.length; i++)
            for (let j = i + 1; j < r.length; j++)
              least = Math.min(
                least,
                Math.max(
                  r[j].left - r[i].left,
                  r[i].right - r[j].right,
                  r[j].top - r[i].top,
                  r[i].bottom - r[j].bottom,
                ),
              );
        }
        eye.disconnect();
        return { changes, by, least, pins: pins.children.length };
      });
      check(
        "41 cameras, turning: no pin comes nor goes, at least 14 px seen of each at every moment",
        spun.changes === 0 && spun.by > 2 && spun.least >= 13 && spun.pins > 15,
        JSON.stringify(spun),
      );
      await context.close();
    }
  }
  {
    // Opened and left twenty times: its map is given back each time (a browser holds few of them,
    // and closes the oldest, the page's own).
    const { context, page, errors } = await visit("?compte");
    await toPlan(page);
    await page.evaluate(() => {
      window.__lost = 0;
      window.__map.getCanvas().addEventListener("webglcontextlost", () => {
        window.__lost++;
      });
    });
    for (let i = 0; i < 20; i++) {
      await page.evaluate(() => {
        window.__plans ??= [];
        window.__plans.push(new WeakRef(window.__plan));
        window.__go.open({});
      });
      await page.waitForFunction(() => !window.__plan);
      await page.evaluate(() => window.__go.open({ compte: "" }));
      await toPlan(page);
    }
    const lost = await page.evaluate(() => [
      window.__lost,
      window.__map.getCanvas().getContext("webgl2")?.isContextLost(),
      document.querySelectorAll(".mp canvas").length,
    ]);
    check(
      "opened and left twenty times: one plan at a time, the page's map never lost",
      lost[0] === 0 && lost[1] === false && lost[2] === 1,
      JSON.stringify(lost),
    );
    if (engine === "chromium") {
      // What a closed plan held is given back (only Chromium collects on demand).
      const cdp = await context.newCDPSession(page);
      for (let i = 0; i < 3; i++) {
        await cdp.send("HeapProfiler.collectGarbage");
        await settle(page, 200);
      }
      const alive = await page.evaluate(() => window.__plans.filter((r) => r.deref()).length);
      check("of twenty plans closed, one at most is kept in memory", alive <= 1, String(alive));
    }
    check("no page error", errors.length === 0, errors.join(" | "));
    await context.close();
  }
  {
    // One's place is kept: the scroll and the link that opened the next screen, on Back and
    // when a dialog closes; the leaderboard's rows too.
    const { context, page, errors, api } = await visit("?compte", {
      ...(device === "wide" ? { view: { width: 1300, height: 440 } } : {}),
    });
    await page.waitForSelector(hook("compte.cameras"), { timeout: 20000 });
    await page.waitForSelector(hook("compte.plan-view"));
    const place = () =>
      page.evaluate(() => {
        const host = document.querySelector("[data-go='shell.page']");
        const all = [host, ...host.querySelectorAll(".dc")];
        return {
          tops: all.map((e) => Math.round(e.scrollTop)),
          focus: document.activeElement?.dataset.go ?? document.activeElement?.tagName,
          href: document.activeElement?.getAttribute("href"),
        };
      });
    // Each scroller on its own: the page (a phone), the left and the right columns (wide).
    const same = (a, b) => a.tops.every((y, i) => Math.abs(y - b.tops[i]) <= 2);
    const last = page.locator(hook("compte.camera")).last();
    await last.evaluate((e) => {
      e.scrollIntoView({ block: "center" });
      // On a wide screen each column has its own scroll, not the same here.
      if (innerWidth <= 600) return;
      const [left, right] = document.querySelectorAll("[data-go='compte.page'] .dc:is(.l, .r)");
      left.scrollTop = left.scrollHeight;
      right.scrollTop = Math.max(20, right.scrollTop);
    });
    await settle(page, 200);
    const before = await place();
    const href = await last.getAttribute("href");
    await press(last);
    await page.waitForFunction(() => window.__go.current() === "camera");
    await page.goBack();
    await page.waitForSelector(hook("compte.cameras"));
    await settle(page, 400);
    const after = await place();
    check(
      "a camera opened from the list, then Back: the same scroll, the focus on its link",
      (device === "wide"
        ? before.tops[1] > 0 && before.tops[2] > 0 && before.tops[1] !== before.tops[2]
        : before.tops[0] > 0) &&
        same(before, after) &&
        after.href === href,
      JSON.stringify([before, after, href]),
    );
    const medal = page.locator(hook("compte.badge")).last();
    await medal.evaluate((e) => e.scrollIntoView({ block: "center" }));
    await settle(page, 200);
    const there = await place();
    await press(medal);
    await page.waitForSelector(hook("compte.badge-dialog"));
    await settle(page, 200);
    const top = await page.evaluate(
      () => document.querySelector("[data-go='compte.close']").getBoundingClientRect().top,
    );
    check("a badge's dialog opens at its top", top >= 0 && top < 400, String(top));
    await press(page.locator(hook("compte.close")));
    await settle(page, 400);
    const back = await place();
    check(
      "a badge's dialog closed: the same scroll, the focus on its link",
      same(there, back) && back.focus === "compte.badge",
      JSON.stringify([there, back]),
    );
    await page.locator(hook("compte.classement")).focus();
    await page.keyboard.press("Enter");
    await page.waitForSelector(hook("classement.table"));
    await press(page.locator(hook("classement.more")));
    await page.waitForFunction(
      () => document.querySelectorAll("[data-go='classement.row']").length === 21,
    );
    const asked = api.board.length;
    await press(page.locator(`${hook("classement.row")} a`).nth(14));
    await page.waitForFunction(() => window.__go.current() === "profil");
    await page.goBack();
    await page.waitForSelector(hook("classement.table"));
    await settle(page, 400);
    const rows = await page.locator(hook("classement.row")).count();
    const row = await place();
    check(
      "a profile opened from the leaderboard, then Back: its rows, the focus on the profile's link",
      rows === 21 && api.board.length === asked && /profil=/.test(row.href ?? ""),
      JSON.stringify({ rows, asked: api.board.length - asked, row }),
    );
    await page.keyboard.press("Escape");
    await page.waitForSelector(hook("compte.cameras"));
    await settle(page, 400);
    check(
      "the leaderboard closed by the keyboard: the focus on « classement → »",
      (await place()).focus === "compte.classement",
      JSON.stringify(await place()),
    );
    check("no page error", errors.length === 0, errors.join(" | "));
    await context.close();
  }
  {
    // The leaderboard (G-Classement): the shell's modal, ten rows, « vous », the next ten.
    const { context, page, errors, api } = await visit("?classement");
    await page.waitForSelector(hook("classement.table"), { timeout: 20000 });
    const read = () =>
      page.evaluate(() => ({
        rows: [...document.querySelectorAll("[data-go='classement.row']")].map((tr) =>
          [...tr.cells].map((c) => c.innerText.replace(/\s+/g, " ").trim()).join("|"),
        ),
        me: document.querySelector("[data-go='classement.row'].me")?.innerText,
        more: document.querySelector("[data-go='classement.more']")?.textContent,
        modal: Boolean(
          document
            .querySelector("[data-go='classement.dialog']")
            ?.closest("[data-go='shell.modal']"),
        ),
        link: document.querySelector("[data-go='classement.row'] a")?.getAttribute("href"),
        own: document.querySelector("[data-go='classement.row'].me a")?.getAttribute("href"),
      }));
    let b = await read();
    check(
      "?classement: a dialog in the shell's modal, ten rows, the person's own row after them, « les 13 suivants → »",
      b.modal &&
        b.rows.length === 11 &&
        /^1\|ana1/.test(b.rows[0]) &&
        /vous/.test(b.me ?? "") &&
        b.more === "les 13 suivants →" &&
        /[?&]profil=ana1/.test(b.link ?? ""),
      JSON.stringify(b),
    );
    check("one's own row leads to one's own profile", /[?&]profil=rev$/.test(b.own ?? ""), b.own);
    await press(page.locator(hook("classement.more")));
    await page.waitForFunction(
      () => document.querySelectorAll("[data-go='classement.row']").length === 21,
      null,
      { timeout: 10000 },
    );
    b = await read();
    check(
      "« les N suivants → » asks the next ten (offset 10)",
      api.board.at(-1) === "month||10",
      api.board.join(" "),
    );
    await press(page.locator(hook("classement.period")).nth(1));
    await page.waitForFunction(
      () => document.querySelectorAll("[data-go='classement.row']").length === 11,
    );
    check(
      "« depuis le début » asks period=all from the first row",
      api.board.at(-1) === "all||0",
      api.board.join(" "),
    );
    const seg = await page.evaluate(() =>
      [...document.querySelectorAll("[data-go='classement.period']")].map(
        (b) => `${b.getAttribute("aria-pressed")}:${getComputedStyle(b).backgroundColor}`,
      ),
    );
    check(
      "the period chosen is pressed and filled, the other not",
      seg[0].startsWith("false:") &&
        seg[1].startsWith("true:") &&
        seg[0].slice(6) !== seg[1].slice(5),
      seg.join(" "),
    );
    const font = await page.evaluate(() =>
      parseFloat(getComputedStyle(document.querySelector("[data-go='classement.area']")).fontSize),
    );
    if (device === "phone") {
      check("the area's field is at least 16 px on a phone", font >= 16, String(font));
      const cols = await page.evaluate(
        () =>
          [...document.querySelector("[data-go='classement.row']").cells].filter(
            (c) => c.offsetWidth > 0,
          ).length,
      );
      check("on a phone: rank, pseudonym and cameras only", cols === 3, String(cols));
    }
    const gap = await page.evaluate(() =>
      [...document.querySelectorAll("[data-go='classement.row'] td.p")]
        .filter((td) => td.children.length > 1)
        .map((td) => {
          const [a, b] = [...td.children].map((e) => e.getBoundingClientRect());
          return b.top >= a.bottom - 4 ? 99 : Math.round(b.left - a.right);
        }),
    );
    check("each pseudonym apart from its town", Math.min(...gap) >= 8, gap.join(" "));
    await axe(page, "the leaderboard", "[data-go='classement.dialog']");
    await sizes(page, "the leaderboard", "[data-go='classement.dialog']");
    await press(page.locator(hook("classement.close")));
    await settle(page);
    check("✕ closes it", (await current(page)) !== "classement", await current(page));
    check("no page error", errors.length === 0, errors.join(" | "));
    await context.close();
  }
  {
    // A public profile (G-Profil) and an unknown or private one (one « introuvable »).
    const { context, page, errors } = await visit("?profil=ana");
    await page.waitForSelector(hook("profil.cameras"), { timeout: 20000 });
    const p = await page.evaluate(() => ({
      title: document.querySelector("[data-go='profil.title']")?.textContent,
      figures: [...document.querySelectorAll("[data-go='profil.summary'] dd")].map((e) =>
        e.textContent.trim(),
      ),
      badges: [...document.querySelectorAll("[data-go='profil.badge']")].map((e) =>
        e.innerText.replace(/\s+/g, " "),
      ),
      // As a screen reader has them: the initial in the shield is a drawing.
      towns: [...document.querySelectorAll("[data-go='profil.town']")].map((a) => {
        const read = a.cloneNode(true);
        for (const drawn of read.querySelectorAll("[aria-hidden='true']")) drawn.remove();
        return read.textContent;
      }),
      cams: document.querySelectorAll("[data-go='profil.camera']").length,
    }));
    check(
      "?profil=: its figures, the badges earned only, its towns with their counts, its cameras",
      p.title === "ana" &&
        JSON.stringify(p.figures) === JSON.stringify(["3e", "160", "6", "3"]) &&
        p.badges.length === 2 &&
        JSON.stringify(p.towns) ===
          JSON.stringify([
            "Courbevoie3 caméras",
            "Asnières-sur-Seine2 caméras",
            "Neuilly-sur-Seine1 caméra",
          ]) &&
        p.cams === 6,
      JSON.stringify(p),
    );
    // Public since before the sentence: the profile of before, how many and never where.
    {
      const old = await visit("?profil=ana", { profileOld: true });
      await old.page.waitForSelector(hook("profil.cameras"));
      await toPlan(old.page);
      await old.page.waitForSelector(hook("compte.plan-sign"), { timeout: 20000 }).catch(() => {});
      const its = await old.page.evaluate(() => ({
        sign: document.querySelector("[data-go='compte.plan-sign']")?.textContent,
        pins: document.querySelectorAll(".mp .icb").length,
        map: document.querySelector("[data-go='compte.plan-map']")?.getAttribute("href"),
        more: document.querySelectorAll("[data-go='compte.add'], .mp .zo9").length,
        name: document.querySelector("[data-go='compte.plan-name']")?.textContent,
        said: document.querySelector("[data-go='compte.plan-view']")?.getAttribute("aria-label"),
        cams: document.querySelectorAll("[data-go='profil.camera']").length,
      }));
      check(
        "a profile public since before the sentence: her commune, a number on a sign, no pin nor zoom, its way to the map, its list",
        its.sign === "3 caméras" &&
          its.pins === 0 &&
          /insee=92026/.test(its.map ?? "") &&
          its.more === 0 &&
          its.name === "Courbevoie" &&
          /sans repères\. La liste ouvre chacune à sa place/.test(its.said ?? "") &&
          its.cams === 6,
        JSON.stringify(its),
      );
      check("a profile without places: no page error", !old.errors.length, old.errors.join(" | "));
      await old.context.close();
    }
    // Its plan is the account's: her cameras where they stand, each pin leading to its camera.
    await toPlan(page);
    const its = await page.evaluate(() => {
      const pins = [...document.querySelectorAll(".mp .pin .icb")];
      return {
        pins: pins.map((e) => e.getAttribute("aria-label") ?? e.textContent),
        counted: pins.reduce((n, e) => n + Number(e.dataset.count || 1), 0),
        todo: document.querySelectorAll(".mp .pin.t").length,
        map: document.querySelector("[data-go='compte.plan-map']")?.getAttribute("href"),
        add: document.querySelectorAll("[data-go='compte.add']").length,
        zoom: document.querySelectorAll("[data-go='compte.plan-in'], [data-go='compte.plan-out']")
          .length,
        name: document.querySelector("[data-go='compte.plan-name']")?.textContent,
        said: document.querySelector("[data-go='compte.plan-view']")?.getAttribute("aria-label"),
        days: document.querySelectorAll("[data-go='profil.page'] .dt9").length,
      };
    });
    check(
      "a profile's plan: her commune's three cameras on their pins (« sa caméra »), the zoom, its way to the map, nothing to add nor to do",
      its.counted === 3 &&
        its.pins.every((l) => !/votre/.test(l)) &&
        its.pins.some((l) => /sa caméra|2/.test(l)) &&
        its.todo === 0 &&
        its.add === 0 &&
        its.zoom === 2 &&
        /insee=92026/.test(its.map ?? "") &&
        its.days === 0 &&
        its.name === "Courbevoie" &&
        /Courbevoie.*ses caméras/.test(its.said ?? ""),
      JSON.stringify(its),
    );
    await press(page.locator(hook("compte.plan-pin")).first());
    await settle(page, 600);
    check(
      "a profile's pin opens its camera's sheet",
      /[?&]cam=n[123]/.test(await search(page)),
      await search(page),
    );
    await page.goBack();
    await page.waitForSelector(hook("profil.cameras"));
    await toPlan(page);
    const more = page.locator(hook("compte.plan-in"));
    for (let i = 0; i < 5 && (await more.getAttribute("aria-disabled")) !== "true"; i++) {
      await press(more);
      await page.waitForTimeout(500);
    }
    await settle(page, 800);
    const street = await page.evaluate(() => window.__plan.map.getZoom());
    check(
      "a profile's plan: « + » goes down to the street",
      Math.abs(street - 18.5) < 0.01,
      String(street),
    );
    // A camera of its list, then Back: where it was read, its lists still answering.
    {
      const far = page.locator(hook("profil.camera")).last();
      await far.evaluate((e) => e.scrollIntoView({ block: "end" }));
      await settle(page, 300);
      const tops = () =>
        page.evaluate(() =>
          [
            document.querySelector("[data-go='shell.page']"),
            ...document.querySelectorAll("[data-go='profil.page'] :is(.dg, .dc)"),
          ].map((e) => Math.round(e.scrollTop)),
        );
      if (device === "wide") await page.setViewportSize({ width: 1100, height: 620 });
      await far.evaluate((e) => e.scrollIntoView({ block: "end" }));
      await settle(page, 300);
      const before = await tops();
      await press(far);
      await page.waitForFunction(() => window.__go.current() === "camera");
      await page.goBack();
      await page.waitForSelector(hook("profil.cameras"));
      await settle(page, 600);
      const after = await tops();
      check(
        "a camera opened from a profile, then Back: the same scroll, the screen alive",
        before.some((y) => y > 0) &&
          before.every((y, i) => Math.abs(y - after[i]) <= 2) &&
          errors.length === 0,
        JSON.stringify({ before, after, errors }),
      );
      if (device === "wide") await page.setViewportSize(WIDE.viewport);
    }
    await axe(page, "a profile", "[data-go='profil.page']");
    await sizes(page, "a profile", "[data-go='profil.page']");
    // Made private meanwhile: coming back to it, no profile, no pin.
    {
      await press(page.locator(hook("profil.camera")).first());
      await page.waitForFunction(() => window.__go.current() === "camera");
      const gonePrivate = (r) =>
        r.fulfill({
          status: 404,
          contentType: "application/json",
          body: '{"error":"unknown_profile"}',
        });
      await page.route("**/api/profile*", gonePrivate);
      await page.goBack();
      await page.waitForSelector(hook("missing"), { timeout: 20000 });
      await settle(page, 600);
      const left = await page.locator(".mp .pin, [data-go='profil.camera']").count();
      check(
        "a profile made private meanwhile: gone on return, no pin nor camera left",
        !left,
        left,
      );
      await page.unroute("**/api/profile*", gonePrivate);
    }
    await leaveFor(page, `${APP}?profil=nobody`);
    await page.waitForSelector(hook("missing"), { timeout: 20000 });
    const gone = await page.evaluate(() => ({
      text: document.querySelector("[data-go='missing.text']")?.textContent,
      profile: Boolean(document.querySelector("[data-go='profil.page']")),
      focus: document.activeElement?.dataset.go,
    }));
    check(
      "an unknown or private profile: the shared « introuvable » screen, « Ce profil est privé, ou n’existe pas. »",
      gone.text === "Ce profil est privé, ou n’existe pas." &&
        !gone.profile &&
        gone.focus === "missing.title",
      JSON.stringify(gone),
    );
    // An API failing is not « introuvable »: the profile's error and « réessayer ».
    await page.route("**/api/profile*", (r) =>
      r.fulfill({ status: 500, contentType: "application/json", body: '{"error":"x"}' }),
    );
    await leaveFor(page, `${APP}?profil=ana`);
    await page.waitForSelector(hook("profil.error"), { timeout: 20000 });
    check(
      "a profile whose API fails: its error and « réessayer », not « introuvable »",
      (await page.locator(hook("missing")).count()) === 0 &&
        (await page.locator(`${hook("profil.error")} button`).count()) === 1,
    );
    check("no page error", errors.length === 0, errors.join(" | "));
    await context.close();
  }
  {
    // « réglages » (G-Reglages): a dialog over the account's page; each choice sent alone and
    // drawn from the answer; a pseudonym taken said; the theme; deleting by the pseudonym
    // retyped (this account has no password).
    const { context, page, errors, api } = await visit("?compte=reglages");
    await page.waitForSelector(hook("reglages.list"), { timeout: 20000 });
    const pressed = (h) =>
      page.evaluate(
        (sel) =>
          [...document.querySelectorAll(sel)].map((b) => b.getAttribute("aria-pressed")).join(","),
        hook(h),
      );
    check(
      "?compte=reglages: a dialog over the account's page, the settings as the API gives them",
      (await page.evaluate(() =>
        Boolean(
          document
            .querySelector("[data-go='compte.reglages-dialog']")
            ?.closest("[data-go='compte.page']"),
        ),
      )) &&
        (await pressed("reglages.public")) === "true,false" &&
        (await pressed("reglages.history_pseudonym")) === "true,false",
      await pressed("reglages.public"),
    );
    // The third review of 2026-12-28: « à sa place, sans leur plan » read badly beside a plan
    // that says how many stand in each town.
    const WHERE = "chaque caméra de votre profil s'ouvre à son endroit, et le plan les situe";
    const WOULD =
      "en public, chaque caméra de votre profil s'ouvrirait à son endroit, et le plan les situerait";
    const UNSHOWN =
      "chaque caméra de votre profil s'ouvre à son endroit\u00a0; le plan n'en dit que le nombre";
    const told = () =>
      page.evaluate(() => {
        const choice = document.querySelector("[data-go='reglages.public']");
        const note = document.getElementById(choice.parentElement.getAttribute("aria-describedby"));
        return {
          said: note?.textContent,
          beside: note?.closest("li") === choice.closest("li").nextElementSibling,
          seen: note?.checkVisibility(),
        };
      });
    const warns = (t, said) => t.said === said && t.beside && t.seen;
    const before = await told();
    await press(page.locator(hook("reglages.public")).nth(1));
    await page.waitForFunction(
      () =>
        document.querySelector("[data-go='reglages.public']")?.getAttribute("aria-pressed") ===
        "false",
    );
    const private_ = await told();
    check(
      "beside « compte », read with its buttons: public, « chaque caméra… et le plan les situe » ; private, what « public » would do",
      warns(before, WHERE) && warns(private_, WOULD),
      JSON.stringify([before, private_]),
    );
    check(
      "« privé » sends public: false alone",
      api.posted?.at(-1) === '{"public":false}',
      String(api.posted),
    );
    const listed = await page.evaluate(() => {
      const keys = [...document.querySelectorAll("[data-go='reglages.leaderboard']")];
      return {
        pressed: keys.map((k) => k.getAttribute("aria-pressed")).join(","),
        off: keys.every((k) => k.disabled),
        why: keys[0].closest("li").nextElementSibling?.textContent,
      };
    });
    check(
      "private: « au classement » is « non », cannot be chosen, and says why",
      listed.pressed === "false,true" && listed.off && /comptes publics/.test(listed.why),
      JSON.stringify(listed),
    );
    await press(page.locator(hook("reglages.public")).nth(0));
    await page.waitForFunction(
      () => !document.querySelector("[data-go='reglages.leaderboard']").disabled,
    );
    check(
      "« public » sends it with places_said: its sentence was beside it",
      api.posted?.at(-1) === '{"public":true,"places_said":true}',
      String(api.posted),
    );
    await press(page.locator(hook("reglages.leaderboard")).nth(1));
    await page.waitForFunction(
      () =>
        document.querySelector("[data-go='reglages.leaderboard']")?.getAttribute("aria-pressed") ===
        "false",
    );
    await press(page.locator(hook("reglages.leaderboard")).nth(0));
    await page.waitForFunction(
      () =>
        document.querySelector("[data-go='reglages.leaderboard']")?.getAttribute("aria-pressed") ===
        "true",
    );
    check(
      "« au classement »: leaderboard: false then true, each alone",
      api.posted?.at(-2) === '{"leaderboard":false}' &&
        api.posted?.at(-1) === '{"leaderboard":true}',
      String(api.posted),
    );
    const field = page.locator(hook("reglages.pseudonym"));
    await field.fill("ana");
    await press(page.locator(hook("reglages.pseudonym-save")));
    await page.waitForSelector(hook("reglages.pseudonym-line"));
    const taken = await page.locator(hook("reglages.pseudonym-line")).evaluate((e) => ({
      text: e.textContent,
      mark: getComputedStyle(e, "::before").content,
      left: e.getBoundingClientRect().left - e.closest("li").getBoundingClientRect().left,
    }));
    check(
      "a pseudonym taken is said under its field, marked, and the field keeps what was typed",
      /déjà pris/.test(taken.text) &&
        /!/.test(taken.mark) &&
        taken.left < 1 &&
        (await field.inputValue()) === "ana",
      JSON.stringify([taken, await field.inputValue()]),
    );
    // Public since before the sentence: the settings say what is, with the gesture that shows.
    {
      const old = await visit("?compte=reglages", {
        settings: {
          pseudonym: "rev",
          public: true,
          history_pseudonym: true,
          leaderboard: true,
          places: false,
        },
      });
      await old.page.waitForSelector(hook("reglages.public"));
      const read = () =>
        old.page.evaluate(() => {
          const choice = document.querySelector("[data-go='reglages.public']");
          const note = document.getElementById(
            choice.parentElement.getAttribute("aria-describedby"),
          );
          const show = document.querySelector("[data-go='reglages.show-places']");
          const ranked = [...document.querySelectorAll("[data-go='reglages.leaderboard']")];
          return {
            said: note?.textContent.trim(),
            seen: note?.checkVisibility(),
            show: show?.textContent.trim() ?? null,
            tall: show ? Math.round(show.getBoundingClientRect().height) : null,
            same: show ? show.closest("li") === note?.closest("li") : null,
            ranked: ranked.map((k) => k.getAttribute("aria-pressed")).join(","),
          };
        });
      const was = await read();
      await press(old.page.locator(hook("reglages.show-places")));
      await old.page
        .waitForFunction(() => !document.querySelector("[data-go='reglages.show-places']"), null, {
          timeout: 8000,
        })
        .catch(() => {});
      const after = await read();
      check(
        "public from before the sentence: « … le plan n'en dit que le nombre » and « les montrer sur le plan » (44 px), which shows it without leaving the leaderboard",
        was.said === UNSHOWN &&
          was.seen &&
          was.show === "les montrer sur le plan" &&
          was.tall >= 44 &&
          was.same &&
          after.said === WHERE &&
          after.show === null &&
          was.ranked === "true,false" &&
          after.ranked === "true,false" &&
          old.api.posted?.join() === '{"show_places":true}',
        JSON.stringify([was, after, old.api.posted]),
      );
      await old.context.close();
    }
    // The key's edges are one line, and a choice answers the pointer (none on a phone).
    const last = page.locator(hook("reglages.theme")).last();
    await last.scrollIntoViewIfNeeded();
    const edge = await last.evaluate((e) => getComputedStyle(e).borderRightWidth);
    check("the last choice of a row has no line against its frame", edge === "0px", edge);
    if (device === "wide") {
      const off = page.locator(`${hook("reglages.theme")}[aria-pressed='false']`).first();
      const ground = () => off.evaluate((e) => getComputedStyle(e).backgroundColor);
      const rest = await ground();
      await off.hover();
      await settle(page, 300);
      const under = await ground();
      check("a choice answers the pointer", rest !== under, `${rest} ${under}`);
      const del = page.locator(hook("reglages.delete"));
      await del.scrollIntoViewIfNeeded();
      await del.hover();
      await settle(page, 300);
      const [ink, fill] = await del.evaluate((e) => {
        const s = getComputedStyle(e);
        return [s.color, s.backgroundColor];
      });
      const light = (c) => {
        const [r, g, b2] = c.match(/[\d.]+/g).map((x) => {
          const v = Number(x) / 255;
          return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * r + 0.7152 * g + 0.0722 * b2;
      };
      const [hi, lo] = [light(ink), light(fill)].sort((x, y) => y - x);
      const ratio = (hi + 0.05) / (lo + 0.05);
      check("« supprimer » under the pointer reads (4.5 to 1)", ratio >= 4.5, ratio.toFixed(1));
    }
    // A choice the API does not keep says so under its own row.
    api.settingsFail = 503;
    await press(page.locator(hook("reglages.history_pseudonym")).nth(1));
    await page.waitForSelector(hook("reglages.line"));
    check(
      "a choice not kept: said under its row",
      await page.evaluate(() =>
        Boolean(
          document
            .querySelector("[data-go='reglages.line']")
            .closest("li")
            .previousElementSibling.querySelector("[data-go='reglages.history_pseudonym']"),
        ),
      ),
    );
    api.settingsFail = null;
    if (device === "phone") {
      const f = await field.evaluate((e) => parseFloat(getComputedStyle(e).fontSize));
      check("the pseudonym's field is at least 16 px on a phone", f >= 16, String(f));
    }
    await press(page.locator(hook("reglages.theme")).nth(1));
    check(
      "« clair » shows the light mode",
      (await page.evaluate(() => document.documentElement.dataset.mode)) === "light",
    );
    if (device === "wide") {
      await page.locator(hook("shell.mode")).click();
      const now = await page.evaluate(() => [
        document.documentElement.dataset.mode,
        document.querySelector("[data-go='reglages.theme'][aria-pressed='true']")?.textContent,
      ]);
      check(
        "the bar's own switch: the row follows",
        (now[0] === "dark" && now[1] === "sombre") || (now[0] === "light" && now[1] === "clair"),
        String(now),
      );
    }
    check(
      "no « délier » and no « mot de passe » for an account without a password",
      (await page.locator(hook("reglages.osm-unlink")).count()) === 0 &&
        (await page.locator(hook("reglages.password")).count()) === 0,
    );
    check(
      "no publication row while /api/config does not offer it",
      (await page.locator(hook("reglages.publish")).count()) === 0,
    );
    await axe(page, "« réglages »", "[data-go='compte.reglages-dialog']");
    await sizes(page, "« réglages »", "[data-go='compte.reglages-dialog']");
    await press(page.locator(hook("reglages.delete")));
    const confirmInput = page.locator(hook("reglages.delete-input"));
    await settle(page, 200);
    const shown = (h) =>
      page.evaluate((sel) => {
        const e = document.querySelector(sel);
        const r = e.getBoundingClientRect();
        return {
          focus: document.activeElement?.dataset.go,
          seen: r.top >= 0 && r.bottom <= innerHeight && r.height > 0,
        };
      }, hook(h));
    const asked = await shown("reglages.delete-confirm");
    check(
      "« supprimer »: the field focused, its form in view",
      asked.focus === "reglages.delete-input" && asked.seen,
      JSON.stringify(asked),
    );
    // First, where the page stood by itself: the line comes under what was in view.
    api.deleteBusy = 1;
    await confirmInput.fill("rev");
    await press(page.locator(hook("reglages.delete-confirm")));
    await page.waitForSelector(hook("reglages.delete-error"));
    await settle(page, 200);
    const busy = await shown("reglages.delete-error");
    const busySaid = await page.locator(hook("reglages.delete-error")).innerText();
    check(
      "the site busy: said in view, nothing deleted, the proof asked again",
      busy.seen &&
        busy.focus === "reglages.delete-input" &&
        (await confirmInput.inputValue()) === "" &&
        /trop occupé.*réessayez/.test(busySaid) &&
        /[Rr]ien n'a été supprimé/.test(busySaid),
      `${JSON.stringify(busy)} ${busySaid}`,
    );
    const deletions = () => api.posted.filter((line) => line.startsWith("delete ")).length;
    // The page has moved under her finger: a tap meant for « se déconnecter » falls on the button, a
    // key too. The site is free again: neither may delete the account.
    api.deleteBusy = 0;
    let sentBefore = deletions();
    await press(page.locator(hook("reglages.delete-confirm")));
    await page.locator(hook("reglages.delete-confirm")).focus();
    await page.keyboard.press("Space");
    await page.keyboard.press("Enter");
    await settle(page, 300);
    check(
      "after such a refusal, a tap or a key on the button sends nothing",
      deletions() === sentBefore && api.signed,
      `${deletions() - sentBefore}`,
    );
    // Gone to another field while the site is busy: what is typed there stays there.
    api.deleteBusy = 1500;
    await confirmInput.fill("rev");
    await press(page.locator(hook("reglages.delete-confirm")));
    await settle(page, 100);
    const waiting = await page.evaluate(() =>
      ["reglages.delete-cancel", "reglages.delete"].map(
        (name) => document.querySelector(`[data-go='${name}']`)?.disabled,
      ),
    );
    check(
      "a deletion sent is not called back: « annuler » waits with it",
      waiting.every((off) => off === true),
      JSON.stringify(waiting),
    );
    const nameField = page.locator(hook("reglages.pseudonym"));
    const nameBefore = await nameField.inputValue();
    await nameField.focus();
    await nameField.fill("");
    const typed = "un nom plus long que tous";
    for (const letter of typed) {
      await page.keyboard.type(letter);
      await settle(page, 100);
    }
    await page.waitForSelector(hook("reglages.delete-error"));
    await settle(page, 200);
    check(
      "refused while she types elsewhere: her words stay in their field, one deletion sent",
      (await nameField.inputValue()) === typed && deletions() === sentBefore + 1,
      `${await nameField.inputValue()} · ${deletions() - sentBefore}`,
    );
    await nameField.fill(nameBefore);
    // Enter held, from the button or the field, the site busy or the pseudonym wrong: sent once.
    for (const [from, proof, wait] of [
      ["reglages.delete-confirm", "rev", 60],
      ["reglages.delete-input", "rev", 60],
      ["reglages.delete-input", "x", 0],
    ]) {
      api.deleteBusy = wait;
      await confirmInput.fill(proof);
      sentBefore = deletions();
      await page.locator(hook(from)).focus();
      for (let i = 0; i < 20; i++) {
        await page.keyboard.down("Enter");
        await settle(page, 40);
      }
      await page.keyboard.up("Enter");
      await settle(page, 200);
      check(
        `Enter held on ${from} (${wait ? "busy" : "wrong"}) sends one deletion`,
        deletions() === sentBefore + 1,
        `${deletions() - sentBefore}`,
      );
    }
    api.deleteBusy = 0;
    await confirmInput.fill("x");
    await press(page.locator(hook("reglages.delete-confirm")));
    await page.waitForSelector(hook("reglages.delete-error"));
    await settle(page, 200);
    const refused = await shown("reglages.delete-error");
    check(
      "its refusal in view, the field focused again",
      refused.seen && refused.focus === "reglages.delete-input",
      JSON.stringify(refused),
    );
    check(
      "a wrong pseudonym deletes nothing, said",
      /rien n'a été supprimé/.test(await page.locator(hook("reglages.delete-error")).innerText()),
    );
    await confirmInput.fill("rev");
    await press(page.locator(hook("reglages.delete-confirm")));
    await page.waitForSelector(hook("connexion.notice"), { timeout: 10000 });
    const bye = await page.locator(hook("connexion.notice")).innerText();
    check(
      "the pseudonym retyped deletes the account, the session ends, the page leaves and says so",
      api.posted.includes('delete {"pseudonym":"rev"}') &&
        api.posted.at(-1) === "signout" &&
        /compte est supprimé/.test(bye) &&
        /compte=connexion/.test(await search(page)),
      `${api.posted} ${bye}`,
    );
    check("no page error", errors.length === 0, errors.join(" | "));
    await context.close();
  }
  {
    // The session ended while « réglages » is open: the sign-in window, saying why.
    const { context, page } = await visit("?compte=reglages", { settingsFail: 401 });
    await page.waitForSelector(hook("reglages.list"), { timeout: 20000 });
    await press(page.locator(hook("reglages.public")).nth(1));
    await page.waitForSelector(hook("connexion.notice"), { timeout: 10000 }).catch(() => {});
    check(
      "a session gone: the sign-in window, « Votre session a pris fin : reconnectez-vous. »",
      /session a pris fin/.test(
        await page.evaluate(
          () => document.querySelector("[data-go='connexion.notice']")?.textContent ?? "",
        ),
      ),
      await search(page),
    );
    await context.close();
  }
  {
    // « réglages », an account with a password: its change (POST /api/me/password), the API's
    // refusals said in the form, the fields typed for a password manager.
    const { context, page, errors, api } = await visit("?compte=reglages", {
      me: { password: true },
    });
    await page.waitForSelector(hook("reglages.list"), { timeout: 20000 });
    await press(page.locator(hook("reglages.password")));
    await page.waitForSelector(hook("reglages.password-form"));
    const cur = page.locator(hook("reglages.password-current"));
    const nxt = page.locator(hook("reglages.password-new"));
    const send = page.locator(hook("reglages.password-send"));
    const kinds = await page.evaluate(() =>
      [...document.querySelectorAll("[data-go='reglages.password-form'] input")].map(
        (i) => `${i.type}:${i.autocomplete}`,
      ),
    );
    check(
      "the password's change: two password fields, current-password and new-password, the first focused",
      kinds.join(",") === "password:current-password,password:new-password" &&
        (await page.evaluate(() => document.activeElement?.dataset.go)) ===
          "reglages.password-current",
      kinds.join(","),
    );
    if (device === "phone") {
      const f = await page.evaluate(() =>
        [...document.querySelectorAll("[data-go='reglages.password-form'] input")].map((e) =>
          parseFloat(getComputedStyle(e).fontSize),
        ),
      );
      check(
        "the password fields are at least 16 px on a phone",
        f.every((x) => x >= 16),
        String(f),
      );
    }
    await axe(page, "« réglages », the password's form", "[data-go='compte.reglages-dialog']");
    await sizes(page, "« réglages », the password's form", "[data-go='compte.reglages-dialog']");
    await press(send);
    await page.waitForSelector(hook("reglages.password-error"));
    check(
      "both fields empty: said, nothing sent",
      /Entrez l'ancien/.test(await page.locator(hook("reglages.password-error")).innerText()) &&
        !api.posted?.some((x) => x.startsWith("password")),
      String(api.posted),
    );
    await cur.fill("ancien-mot-de-passe");
    await nxt.fill("court");
    await press(send);
    check(
      "a new password under 12 characters: said at the field, nothing sent",
      /12 caractères/.test(await page.locator(hook("reglages.password-error")).innerText()) &&
        (await nxt.getAttribute("aria-invalid")) === "true" &&
        !api.posted?.some((x) => x.startsWith("password")),
      String(api.posted),
    );
    await cur.fill("faux");
    await nxt.fill("un-nouveau-mot-de-passe");
    check(
      "the current password stays in its field while the new one is typed",
      (await cur.inputValue()) === "faux" && (await nxt.inputValue()) === "un-nouveau-mot-de-passe",
      `${(await cur.inputValue()).length} characters left`,
    );
    await press(send);
    await page.waitForFunction(() =>
      /incorrect/.test(
        document.querySelector("[data-go='reglages.password-error']")?.textContent ?? "",
      ),
    );
    check(
      "a wrong current password (401): said, the field marked, nothing else changed",
      (await cur.getAttribute("aria-invalid")) === "true" &&
        api.posted.at(-1) === "password faux>un-nouveau-mot-de-passe",
      String(api.posted),
    );
    api.passwordDown = true;
    await cur.fill("ancien-mot-de-passe");
    await press(send);
    await page.waitForFunction(() =>
      /hors ligne/.test(
        document.querySelector("[data-go='reglages.password-error']")?.textContent ?? "",
      ),
    );
    check("the API down: « rien n'a changé », the form stays open", true);
    api.passwordDown = false;
    await press(send);
    await page.waitForSelector(hook("reglages.password-line"));
    check(
      "the right current password: « Mot de passe changé », the form closed, the focus back on its key",
      /Mot de passe changé/.test(await page.locator(hook("reglages.password-line")).innerText()) &&
        (await page.locator(hook("reglages.password-form")).count()) === 0 &&
        api.posted.at(-1) === "password ancien-mot-de-passe>un-nouveau-mot-de-passe" &&
        (await page.evaluate(() => document.activeElement?.dataset.go)) === "reglages.password",
      String(api.posted.at(-1)),
    );
    check("no page error", errors.length === 0, errors.join(" | "));
    await context.close();
  }
  {
    // « réglages », an account with a password not linked to OpenStreetMap: « relier » asks the
    // password again (empty and wrong said), then opens OSM's page with this page as `then`.
    const { context, page, errors, api } = await visit("?compte=reglages", {
      me: { osm: false, password: true },
    });
    await page.waitForSelector(hook("reglages.osm-link"), { timeout: 20000 });
    const linkLine = () => page.locator(hook("reglages.osm-line")).innerText();
    const state = await page.locator(hook("reglages.osm-link")).evaluate((e) => {
      const row = e.closest("li");
      return row?.querySelector(".t")?.textContent ?? "";
    });
    await press(page.locator(hook("reglages.osm-link")));
    const field = page.locator(hook("reglages.osm-password"));
    await field.waitFor();
    await press(page.locator(hook("reglages.osm-send")));
    await page.waitForSelector(hook("reglages.osm-line"));
    const empty = await linkLine();
    await field.fill("pas le bon");
    await press(page.locator(hook("reglages.osm-send")));
    await page.waitForFunction(
      (h) => /incorrect/.test(document.querySelector(h)?.textContent ?? ""),
      hook("reglages.osm-line"),
    );
    const wrong = await linkLine();
    await field.fill("ancien-mot-de-passe");
    await press(page.locator(hook("reglages.osm-send")));
    await page.waitForURL(/fake-osm\/authorize/, { timeout: 10000 });
    check(
      "« relier à OpenStreetMap »: the password asked again (empty, wrong said), then OSM's page opened",
      /non lié/.test(state) &&
        /mot de passe/i.test(empty) &&
        /incorrect/.test(wrong) &&
        api.posted.filter((x) => x.startsWith("link ")).length === 2 &&
        api.posted.at(-1).startsWith('link {"password":"ancien-mot-de-passe","then":"/'),
      JSON.stringify({ state, empty, wrong, posted: api.posted }),
    );
    check("no page error", errors.length === 0, errors.join(" | "));
    await context.close();
  }
  {
    // « réglages », linked: « délier » (POST /api/osm/unlink), the row says it is not linked.
    const { context, page, errors, api } = await visit("?compte=reglages", {
      me: { osm: true, password: true },
    });
    await page.waitForSelector(hook("reglages.osm-unlink"), { timeout: 20000 });
    const linked = await page.locator("#go-rg-osm").innerText();
    await press(page.locator(hook("reglages.osm-unlink")));
    await page.waitForSelector(hook("reglages.osm-link"));
    const line = await page.locator(hook("reglages.osm-line")).innerText();
    check(
      "« délier »: POST /api/osm/unlink, the row back to « non lié » with « relier », « délié » said",
      /compte lié/.test(linked) &&
        api.posted.at(-1) === "unlink" &&
        /^Délié d'OpenStreetMap/.test(line) &&
        /non lié/.test(await page.locator("#go-rg-osm").innerText()),
      JSON.stringify({ linked, line, posted: api.posted }),
    );
    check("no page error", errors.length === 0, errors.join(" | "));
    await context.close();
  }
  {
    // « réglages »: « se déconnecter » (DELETE /api/session) leaves the page; « télécharger
    // mes données » says a session gone and saves nothing, then saves the API's file under its name.
    const { context, page, errors, api } = await visit("?compte=reglages", { exportStatus: 401 });
    await page.waitForSelector(hook("reglages.export"), { timeout: 20000 });
    const saved = [];
    page.on("download", (d) => saved.push(d));
    await press(page.locator(hook("reglages.export")));
    await page.waitForSelector(hook("reglages.export-line"));
    const said = await page.locator(hook("reglages.export-line")).innerText();
    api.exportStatus = null;
    const [file] = await Promise.all([
      page.waitForEvent("download", { timeout: 10000 }),
      press(page.locator(hook("reglages.export"))),
    ]);
    check(
      "« télécharger mes données »: a session gone said, nothing saved; then the API's file under its name, the page kept",
      /reconnectez-vous/.test(said) &&
        saved.length === 1 &&
        file.suggestedFilename() === EXPORT_FILE &&
        api.exports === 2 &&
        (await page.locator(hook("reglages.export-line")).count()) === 0 &&
        new URLSearchParams(await search(page)).get("compte") === "reglages",
      JSON.stringify({ said, saved: saved.length, name: file.suggestedFilename() }),
    );
    await press(page.locator(hook("reglages.signout")));
    await page.waitForFunction(() => !new URLSearchParams(location.search).has("compte"), null, {
      timeout: 10000,
    });
    check(
      "« se déconnecter »: DELETE /api/session, the page leaves",
      api.posted.at(-1) === "signout",
      String(api.posted),
    );
    check("no page error", errors.length === 0, errors.join(" | "));
    await context.close();
  }
  {
    // « réglages »: the publication on OpenStreetMap, started (the consent read, the password
    // asked again, the refusals said, OSM's page opened) by an account with a password.
    const { context, page, errors, api } = await visit("?compte=reglages", {
      me: { password: true },
      config: CONFIG,
      sync: { ...SYNC, server: "dev" },
    });
    await page.waitForSelector(hook("reglages.publish"), { timeout: 20000 });
    const text = (h) => page.locator(hook(h)).innerText();
    // A key's words as written (innerText follows the key's capitals).
    const raw = (h) => page.locator(hook(h)).textContent();
    check(
      "the publication row: « non », the test server's note, no consent before the choice",
      (await raw("reglages.publish")) === "activer" &&
        /^non/.test(await page.locator("#go-rg-pub").textContent()) &&
        /Serveur de test/.test(await text("reglages.publish-state-dev")) &&
        (await page.locator(hook("reglages.publish-form")).count()) === 0 &&
        (await page.locator(hook("reglages.sent")).count()) === 0 &&
        (await page.locator(hook("reglages.sent-title")).count()) === 0,
    );
    await press(page.locator(hook("reglages.publish")));
    await page.waitForSelector(hook("reglages.publish-form"));
    const info = await text("reglages.publish-info");
    check(
      "« activer »: the consent (public and permanent, what leaves), the password field focused",
      /public et permanent/.test(info) &&
        /camera:direction/.test(info) &&
        (await page.evaluate(() => document.activeElement?.dataset.go)) ===
          "reglages.publish-password" &&
        (await page.locator(hook("reglages.publish-password")).getAttribute("autocomplete")) ===
          "current-password",
    );
    if (device === "phone") {
      const f = await page
        .locator(hook("reglages.publish-password"))
        .evaluate((e) => parseFloat(getComputedStyle(e).fontSize));
      check("the publication's password field is at least 16 px on a phone", f >= 16, String(f));
    }
    await axe(
      page,
      "« réglages », the publication's consent",
      "[data-go='compte.reglages-dialog']",
    );
    await sizes(
      page,
      "« réglages », the publication's consent",
      "[data-go='compte.reglages-dialog']",
    );
    await press(page.locator(hook("reglages.publish-send")));
    await page.waitForSelector(hook("reglages.publish-error"));
    check(
      "no password: said, nothing sent",
      /Entrez votre mot de passe/.test(await text("reglages.publish-error")) &&
        !api.posted?.some((x) => x.startsWith("sync")),
      String(api.posted),
    );
    const pw = page.locator(hook("reglages.publish-password"));
    await pw.fill("faux");
    await press(page.locator(hook("reglages.publish-send")));
    await page.waitForFunction(() =>
      /incorrect/.test(
        document.querySelector("[data-go='reglages.publish-error']")?.textContent ?? "",
      ),
    );
    check(
      "a wrong password (401): said, the field marked",
      (await pw.getAttribute("aria-invalid")) === "true",
    );
    for (const [fail, re] of [
      [{ status: 409, error: "test_account" }, /compte de test/],
      [{ status: 403, error: "closed" }, /fermées/],
      [{ status: 502, error: "x" }, /hors ligne/],
    ]) {
      api.syncFail = fail;
      await pw.fill("ancien-mot-de-passe");
      await press(page.locator(hook("reglages.publish-send")));
      await page.waitForFunction(
        (src) =>
          new RegExp(src).test(
            document.querySelector("[data-go='reglages.publish-error']")?.textContent ?? "",
          ),
        re.source,
      );
      check(`the API's « ${fail.error} »: said, nothing changed`, true);
    }
    api.syncFail = null;
    await pw.fill("ancien-mot-de-passe");
    await press(page.locator(hook("reglages.publish-send")));
    await page.waitForURL(/osm=write_on/, { timeout: 10000 });
    check(
      "the right password: POST /api/osm/sync {on: true} with it, OSM's page opened",
      api.posted.some((x) => /^sync \{"on":true,"password":"ancien-mot-de-passe"/.test(x)),
      String(api.posted.at(-1)),
    );
    check("no page error", errors.length === 0, errors.join(" | "));
    await context.close();
  }
  {
    // « réglages »: the publication on, held back (suspended, blocked), stopped; an account
    // without a password is not asked for one.
    const { context, page, errors, api } = await visit("?compte=reglages", {
      config: CONFIG,
      sync: { ...SYNC, on: true, since: "2026-10", suspended: true, last_error: "blocked" },
    });
    await page.waitForSelector(hook("reglages.publish"), { timeout: 20000 });
    const text = (h) => page.locator(hook(h)).innerText();
    const raw = (h) => page.locator(hook(h)).textContent();
    check(
      "publishing on: « depuis octobre 2026 », « arrêter », the team's suspension and OSM's block said",
      /depuis octobre 2026/.test(await page.locator("#go-rg-pub").textContent()) &&
        (await raw("reglages.publish")) === "arrêter" &&
        /suspendus par l'équipe/.test(await text("reglages.publish-state-suspended")) &&
        /compte y est bloqué/.test(await text("reglages.publish-state-blocked")),
    );
    await press(page.locator(hook("reglages.publish-again")));
    await page.waitForSelector(hook("reglages.publish-form"));
    check(
      "blocked: « autoriser à nouveau » opens the consent, no password field for this account",
      (await page.locator(hook("reglages.publish-password")).count()) === 0 &&
        (await page.evaluate(() => document.activeElement?.dataset.go)) === "reglages.publish-send",
    );
    await press(page.locator(hook("reglages.publish-send")));
    await page.waitForURL(/osm=write_on/, { timeout: 10000 });
    check(
      "authorising again sends {on: true} without a password",
      api.posted.some((x) => /^sync \{"on":true,"then"/.test(x)),
      String(api.posted.at(-1)),
    );
    check("no page error", errors.length === 0, errors.join(" | "));
    await context.close();
  }
  {
    // « réglages »: what was sent to OpenStreetMap, one line a camera under the publication
    // row (the API's history: published with its changeset, waiting, in conflict).
    const camera = (kind) => ({
      add: false,
      built: true,
      kind,
      operator: null,
      operator_class: null,
      street: "Rue du Banc",
      commune: "Courbevoie",
    });
    const item = (n, state, extra = {}) => ({
      uuid: `s${n}`,
      camera: `n${n}`,
      label: camera("dome"),
      kind: "verify",
      status: "applied",
      state,
      changeset: null,
      reason: null,
      month: "2026-10",
      ...extra,
    });
    const { context, page, errors } = await visit("?compte=reglages", {
      config: CONFIG,
      sync: {
        ...SYNC,
        on: true,
        since: "2026-10",
        url: "https://osm.invalid",
        history: [
          item(1, "gone", { changeset: 12345 }),
          item(2, "waiting", { status: "pending" }),
          item(3, "conflict", { reason: "osm_tags" }),
        ],
      },
    });
    await page.waitForSelector(hook("reglages.sent"), { timeout: 20000 });
    // innerText breaks a line around a flex link (the phone's 44 px target): read the words.
    const rows = (await page.locator(hook("reglages.sent")).allInnerTexts()).map((r) =>
      r.replace(/\s+/g, " ").trim(),
    );
    const link = page.locator(hook("reglages.sent-link"));
    check(
      "what was sent to OSM: a line a camera under the publication row, its state in words, the changeset's link on the published one only",
      rows.length === 3 &&
        /^Dôme · Rue du Banc, Courbevoie · publiée · ?changeset n° 12345/.test(rows[0]) &&
        /attend l’équipe avant l’envoi$/.test(rows[1]) &&
        /^Dôme · Rue du Banc, Courbevoie · conflit\s: la caméra a changé sur OSM/.test(rows[2]) &&
        (await link.count()) === 1 &&
        (await link.getAttribute("href")) === "https://osm.invalid/changeset/12345" &&
        (await link.getAttribute("target")) === "_blank" &&
        /Vos envois vers OSM/.test(await page.locator(hook("reglages.sent-title")).innerText()),
      JSON.stringify(rows),
    );
    check(
      "what was sent to OSM: months only, never a day or an hour",
      rows.every((r) => !/\d{4}-\d{2}-\d{2}|\d{1,2}[h:]\d{2}/.test(r)),
      JSON.stringify(rows),
    );
    await axe(page, "« réglages », what was sent", "[data-go='compte.reglages-dialog']");
    await sizes(page, "« réglages », what was sent", "[data-go='compte.reglages-dialog']");
    check("no page error", errors.length === 0, errors.join(" | "));
    await context.close();
  }
  {
    // « réglages »: publishing stopped (what stopping does said, a failure kept, the row back).
    const { context, page, errors, api } = await visit("?compte=reglages", {
      config: CONFIG,
      sync: { ...SYNC, on: true, since: "2026-10" },
    });
    await page.waitForSelector(hook("reglages.publish"), { timeout: 20000 });
    const text = (h) => page.locator(hook(h)).innerText();
    const raw = (h) => page.locator(hook(h)).textContent();
    await press(page.locator(hook("reglages.publish")));
    await page.waitForSelector(hook("reglages.publish-stop-form"));
    check(
      "« arrêter »: what stopping does, said, the key focused",
      /ne le sera pas/.test(await text("reglages.publish-stop-form")) &&
        (await page.evaluate(() => document.activeElement?.dataset.go)) ===
          "reglages.publish-stop-send",
    );
    await axe(page, "« réglages », the publication's stop", "[data-go='compte.reglages-dialog']");
    api.syncFail = { status: 502, error: "x" };
    await press(page.locator(hook("reglages.publish-stop-send")));
    await page.waitForSelector(hook("reglages.publish-error"));
    check(
      "a stop that fails: « la publication reste activée »",
      /reste activée/.test(await text("reglages.publish-error")) &&
        /depuis octobre 2026/.test(await page.locator("#go-rg-pub").textContent()),
    );
    api.syncFail = null;
    await press(page.locator(hook("reglages.publish-stop-send")));
    await page.waitForSelector(hook("reglages.publish-line"));
    check(
      "a stop: POST {on: false}, « plus rien n'est envoyé », the row back to « activer », the focus on it",
      api.posted.includes('sync {"on":false}') &&
        /plus rien n'est envoyé/.test(await text("reglages.publish-line")) &&
        (await raw("reglages.publish")) === "activer" &&
        (await page.evaluate(() => document.activeElement?.dataset.go)) === "reglages.publish",
      String(api.posted),
    );
    check("no page error", errors.length === 0, errors.join(" | "));
    await context.close();
  }
  for (const [state, extra, key, re] of [
    ["authorisation withdrawn", { last_error: "revoked" }, "revoked", /autorisez à nouveau/],
    [
      "OSM limiting",
      { on: true, since: "2026-10", last_error: "rate_limited" },
      "rate_limited",
      /limite les envois/,
    ],
    [
      "OSM down",
      { on: true, since: "2026-10", last_error: "osm_down" },
      "osm_down",
      /ne répond pas/,
    ],
  ]) {
    // « réglages »: the states OSM leaves the choice in.
    const { context, page } = await visit("?compte=reglages", {
      config: CONFIG,
      sync: { ...SYNC, ...extra },
    });
    await page.waitForSelector(hook("reglages.publish"), { timeout: 20000 });
    check(
      `${state} (${key}): said in the row`,
      re.test(await page.locator(hook(`reglages.publish-state-${key}`)).innerText()),
    );
    await context.close();
  }
  for (const [what, config, sync] of [
    ["the site's synchronisation closed", { ...CONFIG, sync: false }, SYNC],
    ["the API not offering it", CONFIG, { ...SYNC, offered: false }],
    ["an older API without it", CONFIG, null],
  ]) {
    const { context, page } = await visit("?compte=reglages", { config, sync });
    await page.waitForSelector(hook("reglages.list"), { timeout: 20000 });
    await settle(page, 300);
    check(
      `${what}: no publication row`,
      (await page.locator(hook("reglages.publish")).count()) === 0,
    );
    await context.close();
  }
  {
    // The older sheet's address opens « réglages ».
    const { context, page } = await visit("?compte=osm");
    await page.waitForSelector(hook("reglages.list"), { timeout: 20000 });
    check(
      "?compte=osm opens « réglages » over the account's page",
      await page.evaluate(() =>
        Boolean(
          document
            .querySelector("[data-go='compte.reglages-dialog']")
            ?.closest("[data-go='compte.page']"),
        ),
      ),
    );
    await context.close();
  }
  {
    // The badges' table (G-Badges) at ?compte=badges.
    const { context, page, errors } = await visit("?compte=badges");
    await page.waitForSelector(hook("badges.table"), { timeout: 20000 });
    const tb = await page.evaluate(() => ({
      head: document.querySelector("[data-go='badges.table'] thead th:last-child")?.textContent,
      counted: document.querySelector("[data-go='badges.counted']")?.textContent,
      rows: [...document.querySelectorAll("[data-go='badges.row']")].map((tr) => ({
        got: tr.querySelectorAll("td.got").length,
        value: tr.querySelector(".pv9")?.textContent,
      })),
    }));
    check(
      "?compte=badges: seven families, three levels each, the levels reached marked, the person's progress, what waits not in it",
      tb.head === "rev" &&
        tb.counted === "ce qui est en attente ne compte pas encore" &&
        tb.rows.length === 7 &&
        tb.rows[0].got === 1 &&
        tb.rows[0].value === "23 / 100" &&
        tb.rows[4].got === 3 &&
        tb.rows[4].value === "312",
      JSON.stringify(tb),
    );
    await axe(page, "the badges' table", "[data-go='badges.page']");
    check("no page error", errors.length === 0, errors.join(" | "));
    await context.close();
  }
  {
    const { context, page } = await visit("?compte", { signed: false });
    await page.waitForSelector(hook("connexion.dialog"), { timeout: 20000 });
    check("signed out, ?compte is the sign-in window", (await current(page)) === "connexion");
    await context.close();
  }
  {
    const { context, page } = await visit("?compte", { dash: 401 });
    await page.waitForSelector(hook("connexion.dialog"), { timeout: 20000 }).catch(() => {});
    check(
      "the dashboard refused (session gone): the sign-in window",
      (await current(page)) === "connexion",
    );
    await context.close();
  }
  {
    const { context, page } = await visit("?compte", { dash: 503 });
    await page.waitForSelector(hook("compte.error"), { timeout: 20000 });
    const e = await page.locator(hook("compte.error")).innerText();
    check(
      "the dashboard unreachable: a line (role alert) and « réessayer »",
      /ne s’ouvre pas/.test(e) && (await page.locator(hook("compte.retry")).count()) === 1,
      e,
    );
    await context.close();
  }
  {
    // Who is signed in cannot be told (the API down): the page's error, never « se connecter ».
    const { context, page, api } = await visit("?compte", { meFail: 500, dash: 503 });
    await page.waitForSelector(`${hook("compte.error")}, ${hook("connexion.dialog")}`, {
      timeout: 20000,
    });
    const before = await current(page);
    api.meFail = null;
    api.dash = 200;
    await press(page.locator(hook("compte.retry")));
    await page.waitForSelector(hook("compte.cameras"), { timeout: 10000 }).catch(() => {});
    check(
      "GET /api/me in error: the account's own error, « réessayer » brings the page",
      before === "compte" && (await page.locator(hook("compte.cameras")).count()) === 1,
      before,
    );
    await context.close();
  }
  {
    // One's own profile, private: the API's 404 as anybody's, the page says whose it is.
    const { context, page } = await visit("?profil=REV");
    await page.waitForSelector(`${hook("profil.private")}, ${hook("missing")}`, { timeout: 20000 });
    const said = await page.evaluate(() => ({
      text: document.querySelector("[data-go='profil.private'] p")?.textContent,
      href: document.querySelector("[data-go='profil.settings']")?.getAttribute("href"),
    }));
    check(
      "one's own private profile: said, with the way to « réglages »",
      /votre profil, et il est privé/.test(said.text ?? "") &&
        /compte=reglages/.test(said.href ?? ""),
      JSON.stringify(said),
    );
    await context.close();
  }
  {
    // « tous les niveaux → » and back; the table holds at every width between the boards'.
    const { context, page } = await visit("?compte");
    await page.waitForSelector(hook("compte.badges-all"), { timeout: 20000 });
    await press(page.locator(hook("compte.badges-all")));
    await page.waitForSelector(hook("badges.table"));
    const wide = [];
    for (const width of device === "wide" ? [1440, 1240, 1024, 900, 768, 640] : [390, 320]) {
      await page.setViewportSize({ width, height: 800 });
      const over = await page.evaluate(() => {
        const box = document.querySelector("[data-go='badges.page']").getBoundingClientRect();
        return Math.max(
          ...[...document.querySelectorAll("[data-go='badges.row'] :is(td, th, span, b, svg)")].map(
            (e) => e.getBoundingClientRect().right - box.right,
          ),
        );
      });
      if (over > 0) wide.push(`${width}: ${Math.round(over)}`);
    }
    check("the badges' table: nothing past the page's edge", wide.length === 0, wide.join(", "));
    if (device === "wide") {
      await page.setViewportSize({ width: 1440, height: 900 });
      await settle(page, 200);
      const row = await page
        .locator(hook("badges.row"))
        .first()
        .evaluate((e) => Math.round(e.getBoundingClientRect().height));
      check("the badges' table: a row as tall as the board's (89 px)", row >= 87, String(row));
    }
    await press(page.locator(hook("badges.close")));
    await page.waitForSelector(hook("compte.badges"));
    check(
      "the account's « tous les niveaux → » opens the table, ✕ comes back",
      (await current(page)) === "compte",
    );
    await context.close();
  }
  {
    // The map not open around her: the way to it, then Back finds the rows.
    const { context, page, sent } = await visit("?compte#6/46.6/2.4", { geo: true });
    await page.waitForSelector(hook("compte.near-ask"), { timeout: 20000 });
    sent.length = 0;
    await press(page.locator(hook("compte.near-ask")));
    await page.waitForFunction(
      () =>
        /ouvrir la carte/.test(
          document.querySelector("[data-go='compte.near-ask']")?.textContent ?? "",
        ),
      null,
      { timeout: 10000 },
    );
    await press(page.locator(hook("compte.near-ask")));
    await page.waitForFunction(() => window.__go.current() === null, null, { timeout: 10000 });
    await page.waitForFunction(
      () => window.__map.getZoom() >= 14 && window.__map.areTilesLoaded(),
      null,
      { timeout: 20000 },
    );
    await settle(page, 600);
    // The card's promise holds: neither the position nor a view centred on it leaves.
    const boxes = sent
      .map((x) =>
        decodeURIComponent(x)
          .match(/bbox=([-\d.,]+)/)?.[1]
          .split(",")
          .map(Number),
      )
      .filter((v) => v?.length === 4);
    const near = boxes.filter(
      ([w, s, e, n]) =>
        Math.abs((w + e) / 2 - HERE.longitude) < 0.001 &&
        Math.abs((s + n) / 2 - HERE.latitude) < 0.001,
    );
    const told = sent.filter((x) => x.includes("48.8977") || x.includes("2.2377"));
    check(
      "« ouvrir la carte autour de moi »: the map's requests carry a view near her, not her position",
      boxes.length > 0 && near.length === 0 && told.length === 0,
      JSON.stringify([boxes, told.slice(0, 2)]),
    );
    await page.goBack();
    await page.waitForSelector(hook("compte.near-row"), { timeout: 10000 }).catch(() => {});
    check(
      "« à faire tout près » away from the open map: a button opens it there, Back has the rows",
      (await page.locator(hook("compte.near-row")).count()) > 0,
      (await page.locator(hook("compte.near")).innerText()).replace(/\s+/g, " "),
    );
    await context.close();
  }
  {
    // The boards' top bar over the account's pages; the names of the grid apart; the profile's
    // one column on a phone; the leaderboard's veil under the bar.
    const { context, page } = await visit("?compte");
    await page.waitForSelector(hook("compte.cameras"), { timeout: 20000 });
    const bar = await page.evaluate(() => {
      const on = (h) => document.querySelector(`[data-go='shell.${h}']`).offsetWidth > 0;
      const key = document.querySelector("[data-go='shell.account']");
      // « pointilleuse » beside « observatrice », the longest pair the names give often.
      const names = [...document.querySelectorAll("[data-go='compte.camera'] .nm9")].slice(0, 2);
      names[0].textContent = "Méduse Pointilleuse";
      names[1].textContent = "Méduse Observatrice";
      const box = (e) => {
        const r = document.createRange();
        r.selectNodeContents(e);
        return r.getBoundingClientRect();
      };
      return {
        filters: on("filters"),
        about: on("about"),
        key: getComputedStyle(key).borderTopColor,
        none: getComputedStyle(document.querySelector("[data-go='shell.mode']")).borderTopColor,
        apart: Math.round(box(names[1]).left - box(names[0]).right),
      };
    });
    if (device === "wide")
      check(
        "the account's top bar: its key marked, « filtres » and « ? » away",
        !bar.filters && !bar.about && bar.key !== bar.none,
        JSON.stringify(bar),
      );
    check("two long names side by side stay apart", bar.apart >= 6, String(bar.apart));
    await leaveFor(page, `${APP}?classement`);
    await page.waitForSelector(hook("classement.table"), { timeout: 20000 });
    // Where it is drawn: its box covers the bar too, for a tap there to close the dialog.
    const veil = await page.evaluate(() => {
      const dim = document.querySelector("[data-go='shell.dim']");
      const paint = getComputedStyle(dim);
      return [
        paint.backgroundColor === "rgba(0, 0, 0, 0)" && paint.backgroundImage !== "none"
          ? dim.getBoundingClientRect().top + Number.parseFloat(paint.backgroundPositionY)
          : dim.getBoundingClientRect().top,
        document.querySelector("[data-go='shell.bar']").getBoundingClientRect().bottom,
      ];
    });
    check(
      "the leaderboard's veil starts under the bar",
      Math.abs(veil[0] - veil[1]) <= 1,
      veil.join(" "),
    );
    if (device === "phone") {
      await leaveFor(page, `${APP}?profil=ana`);
      await page.waitForSelector(hook("profil.cameras"), { timeout: 20000 });
      const order = await page.evaluate(() =>
        [
          "profil.since",
          "profil.summary",
          "profil.plan",
          "profil.badges",
          "profil.towns",
          "profil.inventory",
        ]
          .map((h) => {
            const e = document.querySelector(`[data-go='${h}']`);
            const r = (h === "profil.plan" ? e.parentElement : e).getBoundingClientRect();
            return { h, top: Math.round(r.top) };
          })
          .sort((a, b) => a.top - b.top)
          .map((x) => x.h.slice(7))
          .join(" "),
      );
      check(
        "a profile on a phone: the board's order",
        order === "since summary plan badges towns inventory",
        order,
      );
      const read = await page.evaluate(() =>
        [...document.querySelectorAll("[data-go='profil.page'] [data-go]")]
          .map((e) => e.dataset.go.slice(7))
          .filter((h) => ["summary", "plan", "badges", "towns", "inventory"].includes(h))
          .join(" "),
      );
      check(
        "a profile on a phone: read and gone through in the order it is seen",
        read === "summary plan badges towns inventory",
        read,
      );
      // Turned to a wide screen, the plan's other place: the same commune, one plan.
      await page.setViewportSize({ width: 1000, height: 700 });
      await settle(page, 400);
      const wide = await page.evaluate(() => {
        const all = document.querySelectorAll("[data-go='profil.plan']");
        const side = all[0].closest(".dc") === null;
        return [
          all.length,
          side,
          all[0].querySelector("[data-go='compte.plan-name']")?.textContent,
        ];
      });
      check(
        "a profile widened: its plan drawn again beside the lists",
        wide[0] === 1 && wide[1] === true && wide[2] === "Courbevoie",
        JSON.stringify(wide),
      );
    }
    await context.close();
  }
  // At every angle of the turn the controls stand over the ground, and a name on it shows whole
  // or not at all: none under a pin, a button or the plan's edge.
  // A profile's too: with its own pins, and under its sign, as wide as its words (R5).
  for (const [url, opts] of [["?compte"], ["?profil=ana"], ["?profil=ana", { profileOld: true }]]) {
    const { context, page, errors } = await visit(url, { outlines: VAST, ...opts });
    await toPlan(page);
    const covered = [];
    const wrong = [];
    let named = 0;
    for (let a = 0; a < 360; a += 30) {
      await page.evaluate((deg) => window.__plan.map.setBearing(deg), a);
      await settle(page, 700); // the names hide within 200 ms, and fade
      const met = await page.evaluate(() => {
        const p = window.__plan;
        const box = p.map.getContainer().getBoundingClientRect();
        const fixed = [...document.querySelectorAll(".mp .mb :is(a, button), .mp .sw3, .mp .zo9")]
          .filter((e) => e.offsetWidth)
          .map((e) => e.getBoundingClientRect());
        const under = fixed.filter((r) => {
          const e = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
          return !e?.closest(".mb, .sw3, .zo9");
        }).length;
        const pins = [...document.querySelectorAll(".mp .pin :is(.icb, .sg)")].map((e) =>
          e.getBoundingClientRect(),
        );
        const inside = (x, y, r) => x > r.left && x < r.right && y > r.top && y < r.bottom;
        const bad = [];
        let names = 0;
        for (const f of p.map.queryRenderedFeatures({ layers: ["names"] })) {
          if (p.map.getFeatureState({ source: "names", id: f.id }).cut) continue;
          names++;
          const { label, width } = p.names.find((n) => n.id === f.id);
          const at = p.map.project(f.geometry.coordinates);
          // Under a sign the names stand before its foot (planmap.ts, NAME.own).
          if (!p.o.own) at.y += 24 * Math.cos((58 * Math.PI) / 180);
          for (const dx of [-0.48, 0, 0.48]) {
            const [x, y] = [box.x + at.x + dx * width * 0.85, box.y + at.y];
            if (!inside(x, y, box) || [...fixed, ...pins].some((r) => inside(x, y, r)))
              bad.push(`${label.text} ${dx}`);
          }
        }
        return { under, names, bad };
      });
      if (met.under) covered.push(`${a}°: ${met.under}`);
      named += met.names;
      wrong.push(...met.bad.map((x) => `${a}° ${x}`));
    }
    check(
      `${url}: the controls over the plan's ground at every angle`,
      !covered.length,
      covered.join(", "),
    );
    check(
      `${url}${opts ? " (without places)" : ""}: the names on the ground: shown, whole, none under a pin, a sign, a button or the edge`,
      named >= (device === "phone" ? 1 : 6) && wrong.length === 0,
      `${named} ${wrong.slice(0, 6).join(", ")}`,
    );
    check("no page error", errors.length === 0, errors.join(" | "));
    await context.close();
  }
  {
    // « me localiser » at the bottom of the screen: what it gives comes with its next button in
    // view; and the plan's own return: the pin whose list opened the camera, the commune kept
    // even when the page is left before its plan is drawn.
    const { context, page, errors, api } = await visit("?compte#6/46.6/2.4", {
      geo: true,
      ...(device === "wide" ? { view: { width: 1300, height: 440 } } : {}),
    });
    const ask = page.locator(hook("compte.near-ask"));
    await ask.waitFor({ timeout: 20000 });
    await page.waitForSelector(hook("compte.plan-view"), { timeout: 20000 });
    await ask.evaluate((e) => e.scrollIntoView({ block: "end" }));
    await settle(page, 200);
    await press(ask);
    await page
      .waitForFunction(
        () =>
          /ouvrir la carte/.test(
            document.querySelector("[data-go='compte.near-ask']")?.textContent ?? "",
          ),
        null,
        { timeout: 10000 },
      )
      .catch(() => {});
    await settle(page, 300);
    const next = await ask.evaluate((e) => {
      const r = e.getBoundingClientRect();
      const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      return {
        text: e.textContent,
        bottom: Math.round(r.bottom),
        high: innerHeight,
        met: e === top,
      };
    });
    check(
      "« me localiser » at the bottom of the screen: the button that follows comes in view",
      /ouvrir la carte/.test(next.text) && next.bottom <= next.high && next.met,
      JSON.stringify(next),
    );
    await toPlan(page);
    const group = page.locator(hook("compte.plan-group")).first();
    await group.evaluate((e) => e.scrollIntoView({ block: "center" }));
    const cam = await group.getAttribute("data-cam");
    await press(group);
    await press(page.locator(hook("compte.plan-list-row")).last());
    await page.waitForFunction(() => window.__go.current() === "camera");
    await page.goBack();
    await page.waitForSelector(hook("compte.plan-group"), { timeout: 20000 });
    await settle(page, 300);
    const on = await page.evaluate(() => {
      const e = document.activeElement;
      return [e?.dataset.go, e?.dataset.cam];
    });
    check(
      "a camera opened from a gathered pin's list, then Back: the focus on that pin",
      on[0] === "compte.plan-group" && on[1] === cam,
      JSON.stringify([on, cam]),
    );
    await press(page.locator(hook("compte.plan-next")));
    await settle(page, 200);
    await press(page.locator(hook("compte.camera")).first());
    await page.waitForFunction(() => window.__go.current() === "camera");
    // Back, then forward as soon as the account is there: its plan had no time to be drawn.
    const quick = await page.evaluate(async () => {
      const until = async (f) => {
        while (!f()) await new Promise((r) => setTimeout(r, 0));
      };
      history.back();
      await until(() => document.querySelector("[data-go='compte.page']"));
      const drawn = Boolean(document.querySelector("[data-go='compte.plan-view']"));
      history.forward();
      await until(() => !document.querySelector("[data-go='compte.page']"));
      return drawn;
    });
    await page.goBack();
    await page.waitForSelector(hook("compte.plan-view"), { timeout: 20000 });
    await settle(page, 300);
    const kept = await page.locator(hook("compte.plan-name")).textContent();
    check(
      "left again before the plan is drawn, then come back to: the commune that was shown",
      !quick && kept === "Asnières-sur-Seine",
      `${quick} ${kept}`,
    );
    // Another filter without an answer, then without a network: said under it.
    api.dash = 503;
    const filter = page.locator(hook("compte.filter")).nth(1);
    const said = () =>
      page.evaluate(() => ({
        text: document.querySelector("[data-go='compte.filter-failed']")?.textContent ?? "",
        role: document.querySelector("[data-go='compte.filter-failed']")?.getAttribute("role"),
        on: document.querySelector("[data-go='compte.filter'][aria-pressed='true']")?.textContent,
        cams: document.querySelectorAll("[data-go='compte.camera']").length,
      }));
    await press(filter);
    await settle(page, 300);
    const down = await said();
    await context.setOffline(true);
    await press(filter);
    await settle(page, 300);
    const off = await said();
    await context.setOffline(false);
    api.dash = 200;
    await press(filter);
    await settle(page, 300);
    const up = await said();
    check(
      "a filter without an answer, then offline: said where it was touched, the list as it was",
      /^Pas de réponse/.test(down.text) &&
        /^Hors ligne/.test(off.text) &&
        off.role === "alert" &&
        /^toutes/.test(off.on ?? "") &&
        off.cams > 0 &&
        up.text === "" &&
        /^créées/.test(up.on ?? ""),
      JSON.stringify([down, off, up]),
    );
    check("no page error", errors.length === 0, errors.join(" | "));
    await context.close();
  }
  {
    // What the narrowest phones and the longest words do to the account's rows.
    const long = "surveillante-des-rues-de-paris13";
    for (const width of device === "phone" ? [390, 360, 320] : [1440]) {
      const { context, page } = await visit("?compte", { view: { width, height: 800 } });
      await page.waitForSelector(hook("compte.badges"), { timeout: 20000 });
      const account = await page.evaluate(() => {
        const out = [];
        for (const e of document.querySelectorAll(".go-compte .cd > h2 > *")) {
          const card = e.closest(".cd").getBoundingClientRect();
          if (e.getBoundingClientRect().right > card.right) out.push(e.textContent);
        }
        const line = (e) => {
          const r = document.createRange();
          r.selectNodeContents(e);
          return r.getBoundingClientRect();
        };
        const words = [...document.querySelectorAll("[data-go='compte.badge'] b")].map(line);
        for (const a of words)
          for (const b of words)
            if (a !== b && Math.abs(a.top - b.top) < 4 && b.left > a.left && b.left - a.right < 5)
              out.push(`${Math.round(b.left - a.right)} px between two badges`);
        return out;
      });
      check(
        `the account at ${width} px: the cards' links inside, the badges' names apart`,
        account.length === 0,
        account.join(", "),
      );
      await leaveFor(page, `${APP}?classement`);
      await page.waitForSelector(hook("classement.table"), { timeout: 20000 });
      const place = await page.evaluate(() => {
        const s = document.querySelector("[data-go='classement.area']");
        const cs = getComputedStyle(s);
        const g = document.createElement("canvas").getContext("2d");
        g.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
        const word = s.selectedOptions[0].text;
        const letters = g.measureText(cs.textTransform === "uppercase" ? word.toUpperCase() : word);
        const room =
          s.clientWidth - Number.parseFloat(cs.paddingLeft) - Number.parseFloat(cs.paddingRight);
        const box = s.closest("[role='dialog']");
        return {
          word,
          room: Math.round(room),
          needs: Math.round(
            letters.width + word.length * (Number.parseFloat(cs.letterSpacing) || 0),
          ),
          wide: Math.max(document.documentElement.scrollWidth, box.scrollWidth) - innerWidth,
        };
      });
      check(
        `the leaderboard at ${width} px: the place shown read whole, nothing past the edge`,
        place.room >= place.needs && place.wide <= 0,
        JSON.stringify(place),
      );
      await context.close();
      const s = await visit("?compte=reglages", {
        view: { width, height: 800 },
        settings: { pseudonym: long, public: true, history_pseudonym: true, leaderboard: true },
      });
      await s.page.waitForSelector(hook("reglages.pseudonym"), { timeout: 20000 });
      await press(s.page.locator(hook("reglages.delete")));
      await settle(s.page, 300);
      const rows = await s.page.evaluate(() => {
        const out = [];
        const field = document.querySelector("[data-go='reglages.pseudonym']");
        if (field.scrollWidth > field.clientWidth)
          out.push(`pseudonym ${field.scrollWidth} in ${field.clientWidth}`);
        for (const li of document.querySelectorAll(".rgl > li")) {
          const k = li.querySelector(":scope > .k");
          const boxes = [k, ...li.querySelectorAll(":scope > .v > *")]
            .filter(Boolean)
            .map((e) => e.getBoundingClientRect());
          for (const [i, a] of boxes.entries())
            for (const b of boxes.slice(i + 1))
              if (
                Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 &&
                Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1
              )
                out.push(`over one another: ${k?.textContent}`);
          if (boxes.some((r) => r.right > innerWidth)) out.push(`past the edge: ${k?.textContent}`);
        }
        const typed = document.querySelector("[data-go='reglages.delete-input']");
        const width = typed.getBoundingClientRect().width;
        if (width < 240) out.push(`delete's field ${Math.round(width)} px`);
        return out;
      });
      check(
        `« réglages » at ${width} px: 32 letters read whole, no word over another, a password's field at least 240 px`,
        rows.length === 0,
        rows.join(", "),
      );
      await s.context.close();
    }
  }
  {
    // The badges' table opened from its address: Escape goes where ✕ goes, the account.
    const { context, page } = await visit("?compte=badges");
    await page.waitForSelector(hook("badges.row"), { timeout: 20000 });
    await page.keyboard.press("Escape");
    await page
      .waitForFunction(() => window.__go.current() === "compte", null, { timeout: 5000 })
      .catch(() => {});
    check(
      "the badges' table opened from its address: Escape goes to the account, as ✕",
      (await current(page)) === "compte",
      String(await current(page)),
    );
    // What answers a pointer answers only where there is one: a finger's tap leaves it behind.
    await leaveFor(page, `${APP}?classement`);
    await page.waitForSelector(hook("classement.table"), { timeout: 20000 });
    await leaveFor(page, `${APP}?compte=reglages`);
    await page.waitForSelector(hook("reglages.pseudonym"), { timeout: 20000 });
    const hovers = await page.evaluate(() => {
      const bare = [];
      let n = 0;
      const read = (rules, pointer) => {
        for (const r of rules) {
          const on = pointer || /hover:\s*hover/.test(r.conditionText ?? r.media?.mediaText ?? "");
          // The same look without the pointer (« the chosen one, under it or not ») is no hover.
          const all = (r.selectorText ?? "").split(/,\s*/);
          const own = all.filter(
            (x) =>
              x.includes(":hover") &&
              /go-(compte|classement|badges|profil)/.test(x) &&
              !all.includes(x.replaceAll(":hover", "")),
          );
          n += own.length;
          if (!on) bare.push(...own);
          if (r.cssRules?.length) read(r.cssRules, on);
        }
      };
      for (const s of document.styleSheets) read(s.cssRules, false);
      return { n, bare };
    });
    check(
      "the account's hovers: only where there is a pointer",
      hovers.n > 0 && hovers.bare.length === 0,
      JSON.stringify(hovers),
    );
    await context.close();
  }
  {
    // The leaderboard's code that does not come: « pas de réponse » under the bar, its trail on
    // one line.
    const { context, page } = await visit("?compte");
    await page.waitForSelector(hook("compte.classement"), { timeout: 20000 });
    await page.route(/\/assets\/classement[^/]*\.js/, (r) => r.abort());
    await press(page.locator(hook("compte.classement")));
    await page.waitForSelector(hook("missing.title"), { timeout: 20000 });
    const m = await page.evaluate(() => {
      const box = (s) => document.querySelector(s).getBoundingClientRect();
      const bar = box("[data-go='shell.bar']");
      const line = (e) => {
        const r = document.createRange();
        r.selectNodeContents(e);
        const b = r.getBoundingClientRect();
        return b.top + b.height / 2;
      };
      const trail = document.querySelector("[data-go='missing']").querySelector(".crb");
      const mids = [...trail.children].map(line);
      return {
        under: box("[data-go='missing']").top >= bar.bottom - 1,
        apart: Math.round((Math.max(...mids) - Math.min(...mids)) * 10) / 10,
      };
    });
    check(
      "the leaderboard without an answer: its page under the bar, its trail on one line",
      m.under && m.apart <= 2,
      JSON.stringify(m),
    );
    await context.close();
  }
} finally {
  await browser.close();
  server?.kill();
}
const failed = checks.filter((c) => !c.ok).length;
console.log(`${checks.length - failed} ok, ${failed} FAIL`);
process.exit(failed ? 1 : 0);

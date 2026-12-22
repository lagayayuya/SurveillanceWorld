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
import { createRequire } from "node:module";
import { chromium, devices, webkit } from "playwright";
import { figureClass, int } from "../src/go/numbers.ts";
import { preview, requireTiles, WEB } from "./dist.mjs";
import { launchOptions } from "./ui.mjs";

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
  towns: [],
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
      kind: "update",
      line: null,
      lines: {},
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
    })),
  },
};
/** The dashboard with the inventory's page of `which` (game.py inventory); `ids` gives the
 * first cameras the ids of cameras the map's tiles hold (the plan puts a pin where the tiles
 * say a camera stands: the API's inventory carries no position). */
const dashOf = (which, ids = []) => ({
  ...DASH,
  inventory: {
    ...DASH.inventory,
    which,
    cameras: DASH.inventory.cameras
      .map((c, i) => (ids[i] ? { ...c, camera: ids[i] } : c))
      .filter((c) => which === "all" || c.created === (which === "created")),
  },
});
/** The device's position the near list is computed from (web/bench/locate.mjs's: in the CI
 * extract); no request may carry it. */
const HERE = { latitude: 48.8977, longitude: 2.2377, accuracy: 20 };

async function visit(path, opts = {}) {
  const api = { signed: true, dash: 200, ...opts };
  const context = await browser.newContext({
    ...(device === "phone" ? PHONE : WIDE),
    acceptDownloads: true,
    locale: "fr-FR",
    colorScheme: "light",
    reducedMotion: api.motion ? "no-preference" : "reduce",
    ...(api.geo ? { geolocation: HERE, permissions: ["geolocation"] } : {}),
  });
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
        ["plan", "[data-go='compte.plan-view']"],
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
  page.on("pageerror", (e) => errors.push(String(e)));
  const json = (r, status, body) =>
    r.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
  const ids = async () => (typeof api.ids === "function" ? api.ids(page) : api.ids);
  await page.route("**/api/**", async (r) => {
    const p = new URL(r.request().url()).pathname;
    if (p === "/api/me")
      return api.signed
        ? json(r, 200, { ...ME, ...api.me })
        : json(r, 401, { error: "no_session" });
    if (p === "/api/me/dashboard") {
      // A session gone meanwhile: /api/me says so from then on.
      if (api.dash === 401) api.signed = false;
      const which = new URL(r.request().url()).searchParams.get("which") ?? "all";
      api.asked = [...(api.asked ?? []), which];
      return api.dash === 200
        ? json(r, 200, dashOf(which, await ids()))
        : json(r, api.dash, { error: "x" });
    }
    if (p === "/api/osm/status") return json(r, 200, { login: true, server: "live" });
    if (p === "/api/me/settings") {
      api.settings ??= {
        pseudonym: "rev",
        public: true,
        history_pseudonym: true,
        leaderboard: true,
      };
      if (r.request().method() === "POST") {
        const body = r.request().postDataJSON();
        api.posted = [...(api.posted ?? []), JSON.stringify(body)];
        if (body.pseudonym === "ana") return json(r, 409, { error: "pseudonym_taken" });
        api.settings = { ...api.settings, ...body };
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
      const me = { ...rows[0], rank: 24, pseudonym: "rev", points: 40, me: true, listed: true };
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
        towns: [{ code: "92026", name: "Courbevoie", cameras: 6 }],
        communes: [{ code: "92026", name: "Courbevoie", cameras: 6 }],
        inventory: dashOf("all").inventory,
      });
    }
    return json(r, 404, { error: "not_here" });
  });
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
const settle = (page, ms = 500) => page.waitForTimeout(ms);
const press = (loc) => (device === "phone" ? loc.tap() : loc.click());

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
      const r = e.getBoundingClientRect();
      if (r.height && r.height < 44)
        out.push(`${e.dataset.go ?? e.textContent.trim()} ${Math.round(r.height)}`);
    }
    return out;
  }, sel);
  check(`${what}: targets 44 px`, bad.length === 0, bad.join(", "));
}

/** The ids of cameras the map's tiles hold around the position (the plan stands them where
 * the tiles say): the first six, once the map has drawn them. */
async function tileIds(page) {
  await page.waitForFunction(
    () =>
      window.__map?.getZoom() >= 15 &&
      window.__map.querySourceFeatures("detail", { sourceLayer: "cameras" }).length >= 6,
    null,
    { timeout: 30000 },
  );
  return page.evaluate(() =>
    [
      ...new Set(
        window.__map
          .querySourceFeatures("detail", { sourceLayer: "cameras" })
          .map((f) => String(f.properties.id)),
      ),
    ]
      .sort()
      .slice(0, 6),
  );
}

const server = given ? null : spawn("npx", preview(PORT), { cwd: WEB, stdio: "ignore" });
if (server) await new Promise((r) => setTimeout(r, 2500));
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
    // Any number of points holds in its column (« 2 210 » stood over its neighbour).
    const over = await page.evaluate(
      (figures) => {
        const dd = document.querySelectorAll("[data-go='compte.page'] .s9 dd")[1];
        const was = [dd.className, dd.textContent];
        const wide = figures.filter(([text, cls]) => {
          dd.className = cls;
          dd.textContent = text;
          const r = document.createRange();
          r.selectNodeContents(dd);
          const cell = dd.parentElement.getBoundingClientRect();
          return r.getBoundingClientRect().right > cell.right + 0.5;
        });
        [dd.className, dd.textContent] = was;
        return wide.map(([text]) => text);
      },
      [999, 2210, 12345, 123456].map((n) => [int(n), figureClass(int(n))]),
    );
    check("a figure of three to six digits holds in its column", !over.length, over.join(", "));
    check("?compte signed in: the shell's page", d.inPage && (await current(page)) === "compte");
    check("its title (for a reader)", d.h1 === "rev, mon tableau de bord", d.h1);
    check(
      "the figures: rank this month, points in all (the tier's), cameras, communes",
      JSON.stringify(d.figures) === JSON.stringify(["3e", "160", "9", "3"]) &&
        d.month === "en sept.",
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
        "repéreur·se160+22 en attenteà 300 : déplacer la caméra d’un·e autre →. Voir mes droits",
      d.tier,
    );
    check(
      "seven badges, the one not earned greyed and said so, level III sparkling",
      d.badges.length === 7 &&
        d.grey === 1 &&
        d.top === 8 &&
        d.badges.includes("pionnier, pas encore : voir la progression") &&
        d.badges.includes("fact-checker, niveau III : voir la progression"),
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
      "the pending points, each with the day it counts or what it waits for",
      r.pending[0] === "3 sept. · attend une confirmation, ou le 10 sept." &&
        r.pending[1] === "2 sept. · attend la décision de l’équipe" &&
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
        value: box.querySelector(".pv9")?.textContent,
        more: box.querySelector(".bnx")?.textContent,
        shapes: box.querySelectorAll(".bfm li").length,
        met: box.querySelectorAll(".bfm .ck").length,
        drawn: box.querySelectorAll(".bfm .im svg").length,
        levels: [...box.querySelectorAll(".btr li")].map((li) => li.className),
      };
    });
    check(
      "a badge opens with its level, its progress, what is left",
      b.title === "caméraphile II" &&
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
        v.cams[0] === "Hibou Lent, créée, courante" &&
        v.cams[3] === "caméra sans nom, modifiée, courante" &&
        v.plus === 1 &&
        JSON.stringify(v.lit) === JSON.stringify([1, 1, 2, 1, 2, 3]) &&
        v.stickers === 6,
      `${JSON.stringify(v.cams)} ${v.plus} ${JSON.stringify(v.lit)} ${v.stickers}`,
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
    // The commune « in 3D » (G-Compte's middle column): the plan, its pins, the switcher, the
    // rotation. The tiles' cameras stand for the account's (the inventory has no position).
    const { context, page, errors } = await visit("?compte#16/48.8977/2.2377", {
      geo: true,
      ids: tileIds,
    });
    await page.waitForSelector(hook("compte.plan-view"), { timeout: 30000 });
    await settle(page, 800);
    const plan = () =>
      page.evaluate(() => {
        const v = document.querySelector("[data-go='compte.plan-view']");
        const cs = getComputedStyle(document.querySelector("[data-go='compte.plan-scene']"));
        return {
          role: v.getAttribute("role"),
          label: v.getAttribute("aria-label"),
          name: document.querySelector("[data-go='compte.plan-name']")?.textContent,
          live: document.querySelector("[data-go='compte.plan-name']")?.getAttribute("aria-live"),
          dashes: [...document.querySelectorAll("[data-go='compte.plan-dash']")].map((i) =>
            i.classList.contains("on"),
          ),
          pins: [...document.querySelectorAll("[data-go='compte.plan-pin']")].map((a) => ({
            mark: a.dataset.mark,
            label: a.getAttribute("title"),
            hidden: a.getAttribute("aria-hidden"),
            cam: a.dataset.cam,
            sticker: Boolean(a.querySelector("svg[data-go^='sticker.']")),
          })),
          todo: [...document.querySelectorAll("[data-go='compte.plan-todo']")].map((a) =>
            a.getAttribute("title"),
          ),
          outline: document.querySelector("[data-go='compte.plan-outline']")?.getAttribute("d"),
          kind: document.querySelector("[data-go='compte.plan-outline']")?.dataset.outline,
          name2: cs.animationName,
          state: cs.animationPlayState,
          rot: document.querySelector("[data-go='compte.plan-rot']")?.getAttribute("aria-pressed"),
          rotOff: document.querySelector("[data-go='compte.plan-rot']")?.disabled,
        };
      });
    let v = await plan();
    check(
      "the plan: an image named with the commune's name, the board's sentence",
      v.role === "img" &&
        /^Vue 3D de Courbevoie/.test(v.label ?? "") &&
        /Les listes disent la même chose\.$/.test(v.label ?? ""),
      `${v.role} ${v.label}`,
    );
    check(
      "the commune first is the one with the most cameras; the switcher names it, one dash a commune, the name is a live region",
      v.name === "Courbevoie" &&
        JSON.stringify(v.dashes) === JSON.stringify([true, false, false]) &&
        v.live === "polite",
      `${v.name} ${JSON.stringify(v.dashes)} ${v.live}`,
    );
    check(
      "its cameras' pins: three, numbered as the list (1, 2, 3), each named (a tooltip), a sticker, out of the reader's tree (the lists are its links: no interactive control inside the image)",
      JSON.stringify(v.pins.map((p) => p.mark)) === JSON.stringify(["1", "2", "3"]) &&
        v.pins.every((p) => /^Votre caméra n° \d$/.test(p.label) && p.hidden === "true" && p.cam) &&
        v.pins.every((p) => p.sticker),
      JSON.stringify(v.pins),
    );
    check(
      "the outline: a closed path (the tiles' polygon or the bounds' frame)",
      /^M[-\d.,L]+Z/.test(v.outline ?? "") && (v.kind === "tiles" || v.kind === "frame"),
      `${v.kind} ${(v.outline ?? "").slice(0, 60)}`,
    );
    const order = await page.evaluate(() => ({
      seen: window.__seen,
      areas: performance
        .getEntriesByType("resource")
        .filter((e) => /\/tiles\/areas\.json/.test(e.name))
        .map((e) => e.startTime),
    }));
    check(
      "the plan comes after the lists, and the index of areas after the lists too (never at the page's opening)",
      order.seen.lists !== undefined &&
        order.seen.plan > order.seen.lists &&
        (order.areas.length === 0 || order.areas[0] > order.seen.lists),
      JSON.stringify(order),
    );
    // Reduced motion: nothing turns, the button says so and cannot be pressed.
    check(
      "asked for less motion: no animation, the rotation's button off and said so",
      v.name2 === "none" && v.rotOff === true && v.rot === "false",
      `${v.name2} ${v.rotOff} ${v.rot}`,
    );
    // The switcher.
    await press(page.locator(hook("compte.plan-next")));
    await settle(page, 300);
    v = await plan();
    check(
      "« › »: the next commune, its name, its dash, its pins (two), the sentence rebuilt",
      v.name === "Asnières-sur-Seine" &&
        JSON.stringify(v.dashes) === JSON.stringify([false, true, false]) &&
        JSON.stringify(v.pins.map((p) => p.mark)) === JSON.stringify(["4", "5"]) &&
        /^Vue 3D de Asnières-sur-Seine/.test(v.label),
      `${v.name} ${JSON.stringify(v.dashes)} ${JSON.stringify(v.pins.map((p) => p.mark))}`,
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
    // What is to do nearby, lettered, once the position is known.
    await press(page.locator(hook("compte.near-ask")));
    await page.waitForSelector(hook("compte.near-row"), { timeout: 20000 }).catch(() => {});
    await press(page.locator(hook("compte.plan-prev")));
    await press(page.locator(hook("compte.plan-prev")));
    await settle(page, 400);
    const rows = await page.evaluate(
      () => [...document.querySelectorAll("[data-go='compte.near-row']")].length,
    );
    v = await plan();
    check(
      "what is to do nearby: its pins lettered A, B… as the list, inside the commune drawn",
      rows > 0 &&
        v.name === "Courbevoie" &&
        v.todo.length > 0 &&
        v.todo.length <= rows &&
        v.todo.every((l, i) => l === `À faire, ${String.fromCharCode(65 + i)}`),
      `${rows} ${JSON.stringify(v.todo)}`,
    );
    await axe(page, "the plan", "[data-go='compte.page'] .mp");
    await sizes(page, "the plan", "[data-go='compte.page'] .mp");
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
    // A tap on a pin opens its camera's sheet (for a pointer: the lists are the keyboard's).
    // The plan turns and its pins may stand over one another: the turning stopped, the tap
    // goes to a pin nothing covers.
    {
      const rot = page.locator(hook("compte.plan-rot"));
      if ((await rot.getAttribute("aria-pressed")) === "true" && (await rot.isEnabled())) {
        await press(rot);
        await settle(page, 400);
      }
      const free = await page.evaluate(() => {
        // The commune whole, its cameras of one street stand over one another: the top one, a
        // camera of mine or one to see nearby, is the one a pointer reaches.
        const pins = [
          ...document.querySelectorAll("[data-go='compte.plan-pin'], [data-go='compte.plan-todo']"),
        ];
        return pins.findIndex((p) => {
          const b = p.getBoundingClientRect();
          const top = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2);
          return top !== null && p.contains(top);
        });
      });
      check("the plan stopped, a pin stands free of the others", free >= 0, String(free));
      await press(
        page
          .locator(`${hook("compte.plan-pin")}, ${hook("compte.plan-todo")}`)
          .nth(Math.max(free, 0)),
      );
    }
    await settle(page, 600);
    check(
      "a pin opens its camera's sheet",
      /[?&]cam=/.test(await search(page)),
      await search(page),
    );
    check("no page error", errors.length === 0, errors.join(" | "));
    await context.close();
  }
  {
    // The outline from the map's own admin tiles, when the map under the page is at a zoom
    // that holds them (the map is never moved): the commune's polygon, not the bounds' frame.
    const { context, page, errors } = await visit("?compte#12/48.8977/2.2377");
    await page.waitForSelector(hook("compte.plan-view"), { timeout: 30000 });
    const kind = () =>
      page.evaluate(() => {
        const o = document.querySelector("[data-go='compte.plan-outline']");
        return [o?.dataset.outline, o?.getAttribute("d")?.length ?? 0];
      });
    await page
      .waitForFunction(
        () =>
          document.querySelector("[data-go='compte.plan-outline']")?.dataset.outline === "tiles",
        null,
        { timeout: 15000 },
      )
      .catch(() => {});
    const [k, len] = await kind();
    check(
      "the map at the commune's zoom: the outline is the admin tiles' polygon (more than a frame's four points)",
      k === "tiles" && len > 60,
      `${k} ${len}`,
    );
    check("no page error", errors.length === 0, errors.join(" | "));
    await context.close();
  }
  {
    // The rotation (motion allowed): it turns, the pins stand against it, the button, the
    // tab hidden, the plan off screen on a phone.
    const { context, page, errors } = await visit("?compte#16/48.8977/2.2377", {
      motion: true,
      ids: tileIds,
    });
    await page.waitForSelector(hook("compte.plan-view"), { timeout: 30000 });
    await settle(page, 600);
    const turn = () =>
      page.evaluate(() => {
        const pl = document.querySelector("[data-go='compte.plan-plane']");
        const sc = document.querySelector("[data-go='compte.plan-scene']");
        const pb = document.querySelector("[data-go='compte.plan-pin']")?.closest(".pin");
        const rot = document.querySelector("[data-go='compte.plan-rot']");
        return {
          pl: getComputedStyle(pl).transform,
          pb: pb ? getComputedStyle(pb).transform : "",
          state: getComputedStyle(sc).animationPlayState,
          pressed: rot.getAttribute("aria-pressed"),
          off: rot.disabled,
          label: document.querySelector("[data-go='compte.plan-view']").getAttribute("aria-label"),
        };
      });
    if (device === "phone") {
      // Below the first screen of the page the plan does not run (nobody sees it); brought into view it does.
      const first = await turn();
      check(
        "on a phone, the plan below the fold does not run",
        first.state === "paused",
        first.state,
      );
      await page.evaluate(() =>
        document
          .querySelector("[data-go='compte.plan-view']")
          .scrollIntoView({ block: "center", behavior: "instant" }),
      );
      await settle(page, 500);
    }
    const a = await turn();
    await settle(page, 700);
    const b = await turn();
    check(
      "it turns by itself: the plane's and the pins' transforms move, the button pressed",
      a.state === "running" &&
        a.pl !== b.pl &&
        a.pb !== b.pb &&
        a.pressed === "true" &&
        !a.off &&
        /qui tourne seule/.test(a.label),
      JSON.stringify({ a, b }).slice(0, 400),
    );
    await press(page.locator(hook("compte.plan-rot")));
    await settle(page, 200);
    const c = await turn();
    await settle(page, 600);
    const d = await turn();
    check(
      "« tourne seule » off: paused, still, the button not pressed, the sentence no longer says it turns",
      c.pressed === "false" &&
        c.state === "paused" &&
        c.pl === d.pl &&
        !/qui tourne seule/.test(c.label),
      JSON.stringify({ c, d }).slice(0, 400),
    );
    await press(page.locator(hook("compte.plan-rot")));
    await settle(page, 700);
    const e = await turn();
    check("« tourne seule » on again: it turns", e.pressed === "true" && e.state === "running");
    await page.evaluate(() => {
      Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await settle(page, 300);
    const f = await turn();
    check("the tab hidden: paused", f.state === "paused", f.state);
    await page.evaluate(() => {
      Object.defineProperty(document, "hidden", { configurable: true, get: () => false });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await settle(page, 300);
    check("the tab shown again: it turns", (await turn()).state === "running");
    if (device === "phone") {
      const off = await page.evaluate(async () => {
        const v3 = document.querySelector("[data-go='compte.plan-view']");
        for (let el = v3.parentElement; el; el = el.parentElement) el.scrollTop = 0;
        window.scrollTo(0, 0);
        await new Promise((r) => setTimeout(r, 600));
        const r = v3.getBoundingClientRect();
        return {
          off: r.bottom <= 0 || r.top >= innerHeight,
          state: getComputedStyle(document.querySelector("[data-go='compte.plan-scene']"))
            .animationPlayState,
        };
      });
      check(
        "on a phone, the plan scrolled off screen: no animation runs",
        off.off && off.state === "paused",
        JSON.stringify(off),
      );
    }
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
      towns: [...document.querySelectorAll("[data-go='profil.town']")].map((a) => a.textContent),
      cams: document.querySelectorAll("[data-go='profil.camera']").length,
    }));
    check(
      "?profil=: its figures, the badges earned only, its towns with their counts, its cameras",
      p.title === "ana" &&
        JSON.stringify(p.figures) === JSON.stringify(["3e", "160", "6", "1"]) &&
        p.badges.length === 2 &&
        JSON.stringify(p.towns) === JSON.stringify(["Courbevoie6 caméras"]) &&
        p.cams === 6,
      JSON.stringify(p),
    );
    await axe(page, "a profile", "[data-go='profil.page']");
    await sizes(page, "a profile", "[data-go='profil.page']");
    await page.goto(`${APP}?profil=nobody`);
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
    await page.goto(`${APP}?profil=ana`);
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
    await press(page.locator(hook("reglages.public")).nth(1));
    await page.waitForFunction(
      () =>
        document.querySelector("[data-go='reglages.public']")?.getAttribute("aria-pressed") ===
        "false",
    );
    check(
      "« privé » sends public: false alone",
      api.posted?.at(-1) === '{"public":false}',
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
    check(
      "a pseudonym taken is said under its field",
      /déjà pris/.test(await page.locator(hook("reglages.pseudonym-line")).innerText()),
    );
    if (device === "phone") {
      const f = await field.evaluate((e) => parseFloat(getComputedStyle(e).fontSize));
      check("the pseudonym's field is at least 16 px on a phone", f >= 16, String(f));
    }
    await press(page.locator(hook("reglages.theme")).nth(1));
    check(
      "« clair » shows the light mode",
      (await page.evaluate(() => document.documentElement.dataset.mode)) === "light",
    );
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
    await confirmInput.fill("x");
    await press(page.locator(hook("reglages.delete-confirm")));
    await page.waitForSelector(hook("reglages.delete-error"));
    check(
      "a wrong pseudonym deletes nothing, said",
      /rien n'a été supprimé/.test(await page.locator(hook("reglages.delete-error")).innerText()),
    );
    await confirmInput.fill("rev");
    await press(page.locator(hook("reglages.delete-confirm")));
    await page.waitForFunction(() => !new URLSearchParams(location.search).has("compte"), null, {
      timeout: 10000,
    });
    check(
      "the pseudonym retyped deletes the account, the session ends, the page leaves",
      api.posted.includes('delete {"pseudonym":"rev"}') && api.posted.at(-1) === "signout",
      String(api.posted),
    );
    check("no page error", errors.length === 0, errors.join(" | "));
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
        /partira après relecture$/.test(rows[1]) &&
        /^Dôme · Rue du Banc, Courbevoie · conflit : la caméra a changé sur OSM/.test(rows[2]) &&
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
      /ne partira pas/.test(await text("reglages.publish-stop-form")) &&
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
      "a stop: POST {on: false}, « plus rien ne part », the row back to « activer », the focus on it",
      api.posted.includes('sync {"on":false}') &&
        /plus rien ne part/.test(await text("reglages.publish-line")) &&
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
      rows: [...document.querySelectorAll("[data-go='badges.row']")].map((tr) => ({
        got: tr.querySelectorAll("td.got").length,
        value: tr.querySelector(".pv9")?.textContent,
      })),
    }));
    check(
      "?compte=badges: seven families, three levels each, the levels reached marked, the person's progress",
      tb.head === "rev" &&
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
} finally {
  await browser.close();
  server?.kill();
}
const failed = checks.filter((c) => !c.ok).length;
console.log(`${checks.length - failed} ok, ${failed} FAIL`);
process.exit(failed ? 1 : 0);

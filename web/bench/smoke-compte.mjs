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
    limit: 60,
    cameras: [],
  },
};

async function visit(path, opts = {}) {
  const api = { signed: true, dash: 200, ...opts };
  const context = await browser.newContext({
    ...(device === "phone" ? PHONE : WIDE),
    locale: "fr-FR",
    colorScheme: "light",
    reducedMotion: "reduce",
  });
  await context.addInitScript(() => {
    try {
      localStorage.setItem("lacarte.welcome", "1");
    } catch {}
  });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  const json = (r, status, body) =>
    r.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
  await page.route("**/api/**", async (r) => {
    const p = new URL(r.request().url()).pathname;
    if (p === "/api/me")
      return api.signed ? json(r, 200, ME) : json(r, 401, { error: "no_session" });
    if (p === "/api/me/dashboard") {
      // A session gone meanwhile: /api/me says so from then on.
      if (api.dash === 401) api.signed = false;
      return api.dash === 200 ? json(r, 200, DASH) : json(r, api.dash, { error: "x" });
    }
    if (p === "/api/osm/status") return json(r, 200, { login: true, server: "live" });
    return json(r, 404, { error: "not_here" });
  });
  await page.goto(`${APP}${path}`);
  await page.waitForSelector("[data-go='shell.bar']");
  return { context, page, errors };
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
    check("?compte signed in: the shell's page", d.inPage && (await current(page)) === "compte");
    check("its title (for a reader)", d.h1 === "rev, mon tableau de bord", d.h1);
    check(
      "the figures: rank this month, points this month, cameras, communes",
      JSON.stringify(d.figures) === JSON.stringify(["3e", "90", "9", "3"]) &&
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

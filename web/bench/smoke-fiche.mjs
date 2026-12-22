// The camera's sheet (go/fiche: boards G-Fiche, G-Fiche-histo, G-Fiche-rare, G-Ajoutee) on the
// built site, the API mocked: a link opens it in the shell's panel, the gauge, the rarity, the
// fixed row and the six lines in the board's order with their points and pencil; the history
// tab and its address; « toujours là ? » posts a verify and can be taken back; the pending box
// and its undo; a removed camera says so; the legend box; ✕ closes; touch targets and axe-core
// WCAG 2.2 A/AA in the panel. Selects by data-go hooks only. WebKit on a phone, Chromium wide.
//   node bench/smoke-fiche.mjs [--browser webkit|chromium] [--port 4619]
// Exits non-zero if a check failed.
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { chromium, devices, webkit } from "playwright";
import { preview, requireTiles, WEB } from "./dist.mjs";
import { launchOptions } from "./ui.mjs";

const args = process.argv.slice(2);
const arg = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
requireTiles("ci");
const engine = arg("--browser", "webkit");
const PORT = Number(arg("--port", "4619"));
const APP = `http://localhost:${PORT}/`;
const CAM = "n998633844";
const AT = "#18/48.897281/2.238582";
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

/** GET /api/camera's answer (fictitious: the bench accounts, no real street). */
const answer = (extra = {}) => ({
  camera: CAM,
  kind: "dome",
  name: "Méduse Essai",
  lines: {
    position: { value: [2.238582, 48.897281], status: "surveyed", changed: false },
    shape: { value: "dome", status: "surveyed", changed: false },
    owner: { value: "public", status: "surveyed", changed: false, name: null },
    height: { value: 4.0, status: "assumed", changed: false },
    direction: { value: null, status: "empty", changed: false },
    tilt: { value: null, status: "empty", changed: false },
  },
  surveyed: { n: 3, of: 6 },
  added: false,
  moved: false,
  reshaped: false,
  removed: false,
  osm: true,
  bands: null,
  rarity: { step: "very_rare", multiplier_pct: 175 },
  commune: { code: "92026", name: "Courbevoie", town: "92026", town_name: "Courbevoie" },
  points: { position: 9, shape: 9, owner: 9, height: 35, direction: 35, tilt: 35, still_there: 9 },
  rights: null,
  pending_points: null,
  history: [
    { what: "seen", day: "2026-03-04", on_site: true, by: "ivo", status: "published" },
    {
      what: "named",
      line: "name",
      prior: "Méduse Ancienne",
      value: "Méduse Essai",
      day: "2026-03-02",
      on_site: true,
      by: "rev",
      status: "published",
    },
    { what: "osm", month: "2021-06" },
  ],
  participants: { signed: ["ivo", "rev"], anonymous: 1, osm: true },
  ...extra,
});

/** Who is signed in (fictitious): a contribution asks for an account first. */
const ME = {
  author: "a1",
  pseudonym: "ivo",
  reviewer: false,
  since: "2026-01",
  leaderboard: true,
  validation: "live",
};

let browser;
async function visit(
  url,
  { camera = answer(), reduced = false, signed = true, stuck = false } = {},
) {
  const context = await browser.newContext({
    ...(device === "phone" ? PHONE : WIDE),
    locale: "fr-FR",
    colorScheme: "light",
    reducedMotion: reduced ? "reduce" : "no-preference",
  });
  await context.addInitScript(() => {
    try {
      localStorage.setItem("lacarte.welcome", "1");
    } catch {}
  });
  const page = await context.newPage();
  const errors = [];
  const posts = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.route("**/api/**", (r) => {
    const u = new URL(r.request().url());
    if (u.pathname === "/api/camera") {
      if (u.searchParams.get("camera") !== CAM)
        return r.fulfill({
          status: 410,
          contentType: "application/json",
          body: '{"error":"removed"}',
        });
      return r.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(camera),
      });
    }
    if (u.pathname === "/api/me" && signed)
      return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(ME) });
    if (r.request().method() === "POST") {
      const body = r.request().postDataJSON();
      posts.push({ path: u.pathname, body });
      // As the server: what was published is undone, what waits for the team (a deletion asked
      // for) is withdrawn; the other route refuses it (409).
      const waits = posts.some((p) => p.body.uuid === body.uuid && p.body.answer === "not_found");
      const route = u.pathname.split("/").pop();
      if (stuck && (route === "withdraw" || route === "undo"))
        return r.fulfill({ status: 503, contentType: "application/json", body: "{}" });
      if ((route === "withdraw" && !waits) || (route === "undo" && waits))
        return r.fulfill({
          status: 409,
          contentType: "application/json",
          body: `{"error":"${waits ? "not_published" : "not_pending"}"}`,
        });
      const out =
        route === "undo" || route === "withdraw"
          ? { uuid: body.uuid, undone: [body.uuid], withdrawn: [], status: `${route}n` }
          : {
              uuid: body.uuid,
              status: waits ? "pending" : "published",
              game: { points: 9, lines: { still_there: 9 } },
            };
      return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(out) });
    }
    return r.fulfill({
      status: 401,
      contentType: "application/json",
      body: '{"error":"no_session"}',
    });
  });
  await page.goto(url);
  await page.waitForSelector("[data-go='shell.bar']");
  return { context, page, errors, posts };
}

const hook = (name) => `[data-go='${name}']`;
const tap = async (page, selector) => {
  // On a phone the sheet opens at half: a row below its fold is scrolled to first, as a finger does.
  const target = page.locator(selector).first();
  await target.scrollIntoViewIfNeeded({ timeout: 5000 }).catch(() => {});
  const box = await target.boundingBox();
  if (!box) throw new Error(`nothing to tap: ${selector}`);
  if (device === "phone") await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  else await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
};
const settle = (page, ms = 400) => page.waitForTimeout(ms);

async function axe(page) {
  await page.addScriptTag({ path: AXE });
  const found = await page.evaluate(async () => {
    const r = await window.axe.run(document.querySelector("[data-go='shell.panel']"), {
      runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] },
    });
    return {
      violations: r.violations.flatMap((v) => v.nodes.map((n) => `${v.id} ${n.target.join(" ")}`)),
      passes: r.passes.flatMap((v) => v.nodes).length,
    };
  });
  check(
    `axe WCAG 2.2 A/AA: none in the sheet (${found.passes} passes)`,
    found.violations.length === 0,
    found.violations.slice(0, 4).join("; "),
  );
}

const server = spawn("npx", preview(PORT), { cwd: WEB, stdio: "ignore" });
await new Promise((r) => setTimeout(r, 2500));
browser = await (engine === "chromium" ? chromium : webkit).launch(launchOptions(engine));
try {
  {
    // 2.1: a link opens the sheet in the panel; the API completes it.
    const { context, page, errors, posts } = await visit(`${APP}?cam=${CAM}${AT}`);
    await page.waitForSelector(hook("fiche.name"), { timeout: 20000 });
    await page.waitForFunction(
      () => document.querySelector("[data-go='fiche.name']")?.textContent === "Méduse Essai",
      null,
      { timeout: 15000 },
    );
    check("2.1: the panel shows the sheet", (await page.locator(hook("fiche")).count()) === 1);
    check(
      "2.1: the gauge, six segments, three lit",
      (await page.locator(`${hook("fiche.gauge")} path`).count()) === 6 &&
        (await page.locator(`${hook("fiche.gauge")} path.on`).count()) === 3,
    );
    check("2.1: « 3 / 6 relevés »", (await page.textContent(hook("fiche.count")))?.startsWith("3"));
    const lines = await page
      .locator(hook("fiche.line"))
      .evaluateAll((ls) => ls.map((l) => l.dataset.line));
    check(
      "2.1: the six lines in the board's order",
      lines.join() === "position,shape,owner,height,direction,tilt",
      lines.join(),
    );
    const labels = await page
      .locator(hook("fiche.edit"))
      .evaluateAll((ls) => ls.map((l) => l.getAttribute("aria-label")));
    check(
      "2.1: each line's name says its value, its verb and the API's points",
      labels[3] === "hauteur : 4 m, supposée, +35 points. relever" &&
        labels[0].startsWith("position : ") &&
        labels[0].endsWith("+9 points. déplacer"),
      labels.slice(0, 4).join(" | "),
    );
    check(
      "2.3: the rarity's look, ×1,75",
      (await page.getAttribute(hook("fiche.rarity"), "aria-label")) ===
        "Rareté : très rare, points ×1,75",
    );
    check(
      "the fixed row: modified on the newest day, origin OSM",
      (await page.textContent(hook("fiche.modified"))) === "4 mars 2026" &&
        (await page.textContent(hook("fiche.origin"))) === "OSM",
    );
    check(
      "G-Noms c: renamed by another, on site",
      (await page.textContent(hook("fiche.renamed")))?.includes(
        "renommée par rev, qui l’a vérifiée sur place",
      ),
    );
    const legend = await page.textContent(hook("fiche.legend"));
    check("the legend box: the three reaches", /identifie.*reconnaît.*détecte/s.test(legend ?? ""));
    // Touch targets: the rows, the ✕ (the shell's, the phone's « Fermer »).
    // The breadcrumb's row holds the ✕, on a phone too (2026-12-22).
    const closeSel = hook("shell.close");
    const box = await page.locator(closeSel).boundingBox();
    // 44 px where it is touched (a phone), WCAG 2.5.8's 24 px with a mouse (the board's 40).
    const least = device === "phone" ? 44 : 24;
    check(
      `✕ is ${least} px at least`,
      box && box.width >= least && box.height >= least,
      JSON.stringify(box),
    );
    const row = await page.locator(hook("fiche.edit")).first().boundingBox();
    check("a line is 44 px high at least", row && row.height >= 44, JSON.stringify(row));
    await axe(page);

    // 2.2: the history tab, its address. On a phone's half sheet the tabs may stand behind the
    // fixed foot: scrolled to the middle of the paper first, as a thumb would.
    await page
      .locator(hook("fiche.tab-history"))
      .evaluate((e) => e.scrollIntoView({ block: "center" }));
    await tap(page, hook("fiche.tab-history"));
    await settle(page);
    check(
      "2.2: the tab in the address",
      (await page.evaluate(() => location.search)).includes("onglet=historique"),
    );
    check("2.2: one row per entry", (await page.locator(hook("fiche.history-row")).count()) === 3);
    check(
      "2.2: the participants",
      (await page.textContent(hook("fiche.participants")))?.includes("1 anonyme"),
    );
    await tap(page, hook("fiche.tab-main"));

    // « toujours là ? »: a verify, then taken back.
    await page.waitForSelector(hook("fiche.still-yes"), { timeout: 10000 });
    await tap(page, hook("fiche.still-yes"));
    await page.waitForSelector(hook("fiche.still-said"), { timeout: 10000 });
    await page.waitForFunction(() => true, null, { timeout: 1000 });
    await settle(page, 1500);
    const verify = posts.find((p) => p.path === "/api/contributions");
    check(
      "toujours là ? posts a verify, present",
      verify?.body.kind === "verify" &&
        verify.body.answer === "present" &&
        verify.body.camera === CAM,
      JSON.stringify(verify?.body ?? null),
    );
    await tap(page, hook("fiche.still-undo"));
    await settle(page, 1000);
    check(
      "toujours là ? taken back: undone on the server",
      posts.some((p) => p.path === "/api/contributions/undo"),
    );
    // ✕ closes the route.
    await tap(page, closeSel);
    await settle(page, 800);
    check(
      "✕ closes the sheet",
      (await page.locator(hook("fiche")).count()) === 0 &&
        !(await page.evaluate(() => location.search)).includes("cam="),
    );
    check("no page error", errors.length === 0, errors.slice(0, 2).join("; "));
    await context.close();
  }
  for (const stuck of [false, true]) {
    // « non » asks the team for a deletion, which waits: taking it back withdraws it, and says so
    // when it could not be.
    const { context, page, posts } = await visit(`${APP}?cam=${CAM}${AT}`, { stuck });
    await page.waitForSelector(hook("fiche.still-yes"), { timeout: 10000 });
    await tap(page, hook("fiche.still-no"));
    await page.waitForSelector(hook("fiche.still-undo"), { timeout: 10000 });
    await settle(page, 800);
    await tap(page, hook("fiche.still-undo"));
    await settle(page, 1000);
    const said = await page
      .textContent(hook("fiche.still-said"), { timeout: 500 })
      .catch(() => null);
    check(
      stuck
        ? "« non », « annuler » while the server fails: said not taken back, « annuler » still there"
        : "« non », « annuler »: the deletion asked for is withdrawn on the server, the question back",
      posts.some((p) => p.path === "/api/contributions/withdraw") &&
        (stuck
          ? /pas annulé/.test(said ?? "") && (await page.isVisible(hook("fiche.still-undo")))
          : said === null && (await page.isVisible(hook("fiche.still-yes")))),
      JSON.stringify([said, posts.map((p) => p.path)]),
    );
    await context.close();
  }
  // Signed out: the account first, nothing said to be noted, nothing kept.
  for (const what of ["fiche.still-yes", "fiche.edit"]) {
    const { context, page, posts } = await visit(`${APP}?cam=${CAM}${AT}`, { signed: false });
    // A pencil is lit once the camera's place is known (the tiles in).
    const lit = what === "fiche.edit" ? `${hook(what)}[href='#']` : hook(what);
    await page.waitForSelector(lit, { timeout: 20000 });
    await settle(page, 800);
    await tap(page, hook(what));
    const login = await page
      .waitForSelector(hook("connexion.title"), { timeout: 5000 })
      .then(() => true)
      .catch(() => false);
    check(
      `signed out, ${what === "fiche.edit" ? "a line's pencil" : "« oui »"} opens « se connecter »`,
      login && posts.length === 0,
      page.url(),
    );
    await context.close();
  }
  {
    // 2.12: the pending box and its undo (GET /api/camera pending_points).
    const pending = { points: 60, counts_on: null, waits: ["confirm"], uuids: ["u-1"], undo: true };
    const { context, page, posts } = await visit(`${APP}?cam=${CAM}${AT}`, {
      camera: answer({ pending_points: pending }),
    });
    await page.waitForSelector(hook("fiche.pending"), { timeout: 20000 });
    check("2.12: the pending box", true);
    await tap(page, hook("fiche.pending-undo"));
    await settle(page, 1000);
    check(
      "2.12: « annuler » undoes the pending send",
      posts.some((p) => p.path === "/api/contributions/undo" && p.body.uuid === "u-1"),
    );
    await context.close();
  }
  {
    // An add taken back: the camera is no longer there, and the sheet says so.
    const pending = { points: 60, counts_on: null, waits: ["confirm"], uuids: ["u-2"], undo: true };
    const { context, page } = await visit(`${APP}?cam=${CAM}${AT}`, {
      camera: answer({ pending_points: pending, added: true }),
    });
    await page.waitForSelector(hook("fiche.pending"), { timeout: 20000 });
    await page.waitForFunction(() => document.body.classList.contains("focus"), null, {
      timeout: 20000,
    });
    await page.route("**/api/camera*", (r) =>
      r.fulfill({ status: 404, contentType: "application/json", body: '{"error":"unknown"}' }),
    );
    await tap(page, hook("fiche.pending-undo"));
    await settle(page, 1200);
    check(
      "an add taken back: « ajout annulé », no line, no pencil, no « toujours là ? », no field",
      /annulé/.test((await page.textContent(hook("fiche.gone")).catch(() => "")) ?? "") &&
        (await page.locator(hook("fiche.line")).count()) === 0 &&
        !(await page.isVisible(hook("fiche.still-yes"))) &&
        !(await page.evaluate(() => document.body.classList.contains("focus"))),
      JSON.stringify([
        await page.textContent(hook("fiche.gone")).catch(() => null),
        await page.locator(hook("fiche.line")).count(),
        await page.isVisible(hook("fiche.still-yes")),
        await page.evaluate(() => document.body.className),
      ]),
    );
    await context.close();
  }
  {
    // A link without a place (« mes caméras » gives none): the map goes to the camera.
    const { context, page } = await visit(`${APP}?cam=${CAM}#18/48.8800/2.1900`);
    const here = async () =>
      page.evaluate(([lon, lat]) => {
        const m = window.__map;
        return m.getBounds().contains([lon, lat]) && document.body.classList.contains("focus");
      }, answer().lines.position.value);
    let there = false;
    for (let i = 0; i < 40 && !there; i++) {
      await settle(page, 250);
      there = await here();
    }
    check("a camera out of the view: the map goes to it, its field drawn", there);
    await context.close();
  }
  {
    // A removed camera (410), not on the map: said.
    const { context, page } = await visit(`${APP}?cam=n1${AT}`);
    await page.waitForSelector(hook("fiche.gone"), { timeout: 30000 }).catch(() => {});
    check(
      "a removed camera says so",
      (await page.textContent(hook("fiche.gone")).catch(() => ""))?.includes("disparu"),
    );
    await context.close();
  }
  for (const status of [404, 500]) {
    // A camera the API does not know (404, not on the map) is the « introuvable » screen; an API
    // failing (500) is not: no such screen.
    const { context, page } = await visit(`${APP}${AT}`);
    await page.route("**/api/camera*", (r) =>
      r.fulfill({ status, contentType: "application/json", body: '{"error":"x"}' }),
    );
    await page.goto(`${APP}?cam=n404${AT}`);
    await page.waitForSelector(hook("shell.bar"));
    await settle(page, 2500);
    const said = await page.textContent(hook("missing.text")).catch(() => null);
    check(
      status === 404
        ? "an unknown camera (404): the « introuvable » screen in the panel, « Cette caméra n’est pas sur la carte. »"
        : "an API failing (500): not the « introuvable » screen",
      status === 404
        ? said === "Cette caméra n’est pas sur la carte." &&
            (await page.locator(`${hook("shell.panel")} ${hook("missing")}`).count()) === 1
        : said === null,
      String(said),
    );
    await context.close();
  }
} catch (e) {
  check("ran to the end", false, String(e).split("\n")[0]);
} finally {
  await browser.close();
  server.kill();
}
const failed = checks.filter((c) => !c.ok);
console.log(`${checks.length - failed.length}/${checks.length} ok`);
process.exit(failed.length ? 1 : 0);

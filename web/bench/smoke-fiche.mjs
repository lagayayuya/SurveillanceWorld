// The camera's sheet (go/fiche: boards G-Fiche, G-Fiche-histo, G-Fiche-rare, G-Ajoutee) on the
// built site, the API mocked: a link opens it in the shell's panel, the gauge, the rarity, the
// fixed row and the six lines in the board's order with their points and pencil; the history
// tab and its address; « toujours là ? » posts a verify and can be taken back; the pending box
// and its undo; a removed camera says so; the legend box; ✕ closes; the sheet read late (a press
// is not lost, the lines stay where they are), what waits on the device, what was refused, the
// day's limit, a draft kept; touch targets and axe-core WCAG 2.2 A/AA in the panel. Selects by data-go hooks only. WebKit on a phone, Chromium wide.
//   node bench/smoke-fiche.mjs [--browser webkit|chromium] [--port 4619]
// Exits non-zero if a check failed.
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { chromium, devices, webkit } from "playwright";
import { preview, requireTiles, served, WEB } from "./dist.mjs";
import { launchOptions, outWithTextDoubled, pageErrors } from "./ui.mjs";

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
  asked: [],
  history: [
    {
      what: "seen",
      day: "2026-03-04",
      on_site: true,
      by: "ivo",
      profile: true,
      status: "published",
    },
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
  participants: { signed: ["ivo", "rev"], profiles: ["ivo"], anonymous: 1, osm: true },
  ...extra,
});

const LINE_KINDS = ["shape", "operator", "direction", "height", "tilt"];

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
  {
    camera = answer(),
    reduced = false,
    signed = true,
    stuck = false,
    hold = null,
    reply = null,
    size = null,
  } = {},
) {
  const context = await browser.newContext({
    ...(device === "phone" ? PHONE : WIDE),
    ...(size ? { viewport: size } : {}),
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
  pageErrors(page, (e) => errors.push(e));
  const reads = [];
  await page.route("**/api/**", async (r) => {
    const u = new URL(r.request().url());
    if (u.pathname === "/api/camera") {
      if (u.searchParams.get("camera") !== CAM)
        return r.fulfill({
          status: 410,
          contentType: "application/json",
          body: '{"error":"removed"}',
        });
      reads.push(Date.now());
      await hold;
      // A deletion asked for waits, until it is withdrawn: the API says so to its author.
      const asks = posts.filter((p) => p.body.kind === "remove");
      const taken = posts.filter((p) => p.path.endsWith("/withdraw")).map((p) => p.body.uuid);
      const asked = asks
        .filter((p) => !taken.includes(p.body.uuid))
        .map((p) => ({ what: "removal", request: true, uuid: p.body.uuid, day: p.body.day }));
      return r.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(reply ? camera : { ...camera, asked: [...camera.asked, ...asked] }),
      });
    }
    if (u.pathname === "/api/me" && signed)
      return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(ME) });
    if (r.request().method() === "POST") {
      const body = r.request().postDataJSON();
      posts.push({ path: u.pathname, body });
      // What this visit's server says to an answer: a refusal, or nothing (no network).
      const said = u.pathname === "/api/contributions" && reply ? reply(body) : null;
      if (said === "offline") return r.abort();
      if (said)
        return r.fulfill({
          status: said.status,
          contentType: "application/json",
          body: JSON.stringify({ error: said.error }),
        });
      // As the server: what was published is undone, what waits for the team (a deletion asked
      // for) is withdrawn; the other route refuses it (409).
      const waits = posts.some(
        (p) =>
          p.body.uuid === body.uuid && (p.body.answer === "not_found" || p.body.kind === "remove"),
      );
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
              // One of the six lines answered, or « toujours là ? ».
              game: LINE_KINDS.includes(body.kind)
                ? { points: 35, lines: { [body.kind]: 35 } }
                : { points: 9, lines: { still_there: 9 } },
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
  return { context, page, errors, posts, reads };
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

/** The height said from the sheet and sent: « +35 · annuler » once the API has answered. */
async function earn(page) {
  await page.waitForSelector(`[data-line='height'] ${hook("fiche.edit")}[href='#']`, {
    timeout: 20000,
  });
  await tap(page, `[data-line='height'] ${hook("fiche.edit")}`);
  await tap(page, `${hook("modifier.choice")}[data-field='mount'][data-answer='ground']`);
  await tap(page, hook("modifier.send"));
  await page.waitForSelector(hook("fiche.pending"), { timeout: 20000 });
  // The points played over the map, then gone.
  await page.waitForFunction((h) => !document.querySelector(h), hook("fiche.sent"), {
    timeout: 20000,
  });
}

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
await served(APP);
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
      labels[3] === "hauteur\u00a0: 4 m, supposée, +35 points. relever" &&
        labels[0].startsWith("position\u00a0: ") &&
        labels[0].endsWith("+9 points. déplacer"),
      labels.slice(0, 4).join(" | "),
    );
    check(
      "2.3: the rarity's look, ×1,75",
      (await page.getAttribute(hook("fiche.rarity"), "aria-label")) ===
        "Rareté\u00a0: très rare, points ×1,75",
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
    if (device === "wide") {
      const legend = await page.textContent(hook("fiche.legend"));
      check(
        "the legend box: the three reaches",
        /identifie.*reconnaît.*détecte/s.test(legend ?? ""),
      );
      // Its field framed clear of the legend box: the camera is never under it.
      const under = await page.evaluate(([lon, lat]) => {
        const at = window.__map.project([lon, lat]);
        const b = document.querySelector("[data-go='shell.legend']").getBoundingClientRect();
        return at.x < b.right + 10 && at.y > b.top - 10;
      }, answer().lines.position.value);
      check("the camera is clear of the legend box", !under);
    }
    await page.waitForSelector(hook("fiche.still-no"), { timeout: 10000 });
    // The foot on the panel's own margins: the eye under the lines' left edge, « non » under
    // their right one.
    const foot = await page.evaluate(() => {
      const of = (s) => document.querySelector(s).getBoundingClientRect();
      const lines = of("[data-go='fiche.lines']");
      const eye = of(".go-foot .gft svg");
      return [eye.left - lines.left, lines.right - of("[data-go='fiche.still-no']").right];
    });
    check(
      "« toujours là ? » stands on the panel's margins",
      foot.every((d) => Math.abs(d) <= 1.5),
      foot.map((d) => d.toFixed(1)).join(" "),
    );
    const ink = await page.evaluate(() => {
      const foot = document.querySelector("[data-go='fiche.still']");
      return [getComputedStyle(foot.querySelector("svg")).stroke, getComputedStyle(foot).color];
    });
    check("the eye of « toujours là ? » in the ink, as on the board", ink[0] === ink[1], `${ink}`);
    const big = await outWithTextDoubled(page, "[data-go='fiche.still']");
    check("the text alone doubled: « oui » and « non » stay on screen", !big.length, big.join());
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
      (await page.evaluate(() => window.__go?.search() ?? location.search)).includes(
        "onglet=historique",
      ),
    );
    check("2.2: one row per entry", (await page.locator(hook("fiche.history-row")).count()) === 3);
    check(
      "2.2: the participants",
      (await page.textContent(hook("fiche.participants")))?.includes("1 anonyme"),
    );
    // A public pseudonym is a link wherever it is written, a private one text (P5).
    const people = await page.evaluate(() => {
      const names = (s) =>
        [...document.querySelectorAll(`${s} .who9`)].map(
          (e) =>
            `${e.textContent} ${e.hash === undefined ? (getComputedStyle(e).color === getComputedStyle(document.querySelector("[data-go='fiche.history-row'] a.who9")).color ? "as a link" : "—") : new URL(e.href).searchParams.get("profil")}`,
        );
      return {
        parts: names("[data-go='fiche.participants']"),
        rows: names("[data-go='fiche.history-row']"),
        renamed: names("[data-go='fiche.renamed']"),
      };
    });
    check(
      "2.2: a public profile's name is a link to it, a private one's is text",
      JSON.stringify(people.parts) === JSON.stringify(["ivo ivo", "rev —"]) &&
        JSON.stringify(people.rows) === JSON.stringify(["ivo ivo", "rev —"]) &&
        people.renamed.length === 0,
      JSON.stringify(people),
    );
    await tap(page, `${hook("fiche.history-row")} ${hook("fiche.profile")}`);
    await settle(page);
    check(
      "2.2: it opens the profile, and Back the sheet's history",
      (await page.evaluate(() => window.__go.current())) === "profil",
      await page.evaluate(() => window.__go?.search() ?? location.search),
    );
    await page.goBack();
    await page.waitForSelector(hook("fiche.history-row"));
    await settle(page);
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
        !(await page.evaluate(() => window.__go?.search() ?? location.search)).includes("cam="),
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
  // Come back to while the team has not decided (GET /api/camera `asked`, for her alone): what
  // waits is said, never asked again; « annuler » withdraws it, and never what was decided since.
  for (const decided of [false, true]) {
    const removal = { what: "removal", uuid: "u-gone", day: "2026-12-21" };
    const { context, page, posts } = await visit(`${APP}?cam=${CAM}${AT}`, {
      camera: answer({ asked: [removal] }),
    });
    await page.waitForSelector(hook("fiche.still-undo"), { timeout: 20000 });
    await settle(page, 800);
    const before = {
      said: await page.textContent(hook("fiche.still-said")),
      asked: await page.isVisible(hook("fiche.still-yes")),
      box: await page.isVisible(".gpd"),
    };
    await page.route("**/api/contributions/withdraw", (r) => {
      posts.push({ path: "withdraw", body: r.request().postDataJSON() });
      return r.fulfill(
        decided
          ? { status: 409, contentType: "application/json", body: '{"error":"not_pending"}' }
          : { status: 200, contentType: "application/json", body: '{"status":"withdrawn"}' },
      );
    });
    await page.route("**/api/camera?**", (r) =>
      r.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(answer({ asked: [] })),
      }),
    );
    await tap(page, hook("fiche.still-undo"));
    await settle(page, 1000);
    check(
      "« non », come back to: it waits for the team, no question, no « 7 jours »",
      /disparition signalée, en attente de l’équipe/.test(before.said ?? "") &&
        !before.asked &&
        !before.box,
      JSON.stringify(before),
    );
    const sent = JSON.stringify(posts.map((p) => [p.path, p.body.uuid]));
    if (decided) {
      const late = await page.textContent(hook("fiche.still-said")).catch(() => null);
      await tap(page, hook("fiche.still-close"));
      await settle(page, 300);
      check(
        "« annuler » after the team kept the camera: said so, nothing else taken back, then the question",
        /l’équipe a déjà décidé/.test(late ?? "") &&
          sent === '[["withdraw","u-gone"]]' &&
          (await page.isVisible(hook("fiche.still-yes"))),
        `${late} ${sent}`,
      );
    } else
      check(
        "« annuler » of a request come back to: withdrawn, the question back",
        sent === '[["withdraw","u-gone"]]' && (await page.isVisible(hook("fiche.still-yes"))),
        sent,
      );
    await context.close();
  }
  {
    // « demander la suppression »: its two choices. « elle me concerne » is a message of hers, of
    // which nothing is sent here; « fausse ou en double » is asked of the team, and taken back.
    const { context, page, posts, errors } = await visit(`${APP}?cam=${CAM}${AT}`);
    await page.waitForSelector(hook("fiche.delete"), { timeout: 20000 });
    await page.waitForSelector(hook("fiche.still-yes"), { timeout: 20000 });
    await settle(page, 800);
    // The foot, drawn late, rises under a finger already down on the link: the click it gets is
    // the link's, never « non ».
    await page.evaluate(() => {
      const at = (name) => document.querySelector(`[data-go='${name}']`);
      const how = { bubbles: true, cancelable: true, isPrimary: true, clientX: 9, clientY: 9 };
      at("fiche.delete").dispatchEvent(new PointerEvent("pointerdown", how));
      at("fiche.still-no").dispatchEvent(new MouseEvent("click", { ...how, detail: 1 }));
    });
    await page.waitForSelector(hook("fiche.delete-box"), { timeout: 5000 });
    await settle(page, 600);
    check(
      "a press begun on « demander la suppression » is never the foot's « non »",
      !posts.length,
      JSON.stringify(posts),
    );
    await tap(page, hook("fiche.delete-close"));
    await settle(page, 200);
    // Followed, a mail app would open: the link is only read.
    await page.evaluate(() =>
      addEventListener("click", (e) => {
        const a = e.target.closest?.("a[href^='mailto:']");
        if (!a) return;
        e.preventDefault();
        window.__mail = a.href;
      }),
    );
    const focus = () => page.evaluate(() => document.activeElement?.dataset.go ?? "");
    const words = () =>
      page.$$eval(`${hook("fiche.delete-box")} .gpa a`, (l) => l.map((a) => a.textContent));
    const small = () =>
      page.$$eval(".go-fiche .dl9 a", (l) =>
        l.map((a) => Math.round(a.getBoundingClientRect().height)).filter((h) => h < 44),
      );
    const fits = () =>
      page.evaluate(() => {
        const e = document.querySelector(".go-fiche .dl9");
        const r = e.getBoundingClientRect();
        return r.left >= 0 && r.right <= innerWidth && e.scrollWidth <= e.clientWidth + 1;
      });
    const quiet = {
      link: await page.textContent(hook("fiche.delete")),
      small: await small(),
      under: await page.evaluate(
        () =>
          document.querySelector("[data-go='fiche.delete']").getBoundingClientRect().top >=
          document.querySelector("[data-go='fiche.lines']").getBoundingClientRect().bottom,
      ),
    };
    await settle(page, 600);
    await page.focus(hook("fiche.delete"));
    await page.keyboard.press("Enter");
    await page.waitForSelector(hook("fiche.delete-box"), { timeout: 5000 });
    const open = { words: await words(), focus: await focus(), fits: await fits() };
    // The narrowest phone: every choice in reach.
    await page.setViewportSize({ width: 320, height: 568 });
    await settle(page, 300);
    open.narrow = await fits();
    await page.setViewportSize((device === "phone" ? PHONE : WIDE).viewport);
    await settle(page, 300);
    const thin = device === "phone" ? [...quiet.small, ...(await small())] : [];
    check(
      "« demander la suppression », under the lines: by the keyboard too, its two choices",
      quiet.link === "demander la suppression" &&
        quiet.under &&
        open.words.join() === "elle me concerne,fausse ou en double,fermer" &&
        open.focus === "fiche.delete-mine" &&
        open.fits &&
        open.narrow &&
        !thin.length,
      JSON.stringify([quiet, open, thin]),
    );
    await axe(page);
    await tap(page, hook("fiche.delete-mine"));
    await page.waitForSelector(`${hook("fiche.delete-mail")} b:not(:empty)`, { timeout: 5000 });
    const mail = decodeURIComponent((await page.evaluate(() => window.__mail)) ?? "");
    const said = await page.textContent(hook("fiche.delete-mail"));
    const at = [await focus(), await fits()];
    await settle(page, 600);
    check(
      "« elle me concerne »: a message with its subject and the camera's link, the address to read, nothing sent",
      /^mailto:[^?]*\?subject=Demande de suppression d’une caméra&body=/.test(mail) &&
        mail.includes(`/camera/${CAM}#18/48.89`) &&
        /^si rien ne s’ouvre, écrivez à \S/.test(said ?? "") &&
        !posts.length &&
        at.join() === "fiche.delete-mail,true",
      JSON.stringify([mail, said, posts, at]),
    );
    await axe(page);
    await tap(page, hook("fiche.delete-close"));
    await settle(page, 200);
    check(
      "« fermer »: the link again, the focus on it",
      (await focus()) === "fiche.delete" && !(await page.isVisible(hook("fiche.delete-box"))),
      await focus(),
    );
    // « fermer » opened the link again: it rests too, and so do its choices.
    await settle(page, 600);
    await tap(page, hook("fiche.delete"));
    await settle(page, 600);
    await tap(page, hook("fiche.delete-wrong"));
    await page.waitForSelector(hook("fiche.delete-undo"), { timeout: 10000 });
    await settle(page, 800);
    const [one] = posts;
    const asked = await page.textContent(hook("fiche.delete-said"));
    check(
      "« fausse ou en double »: asked of the team, said to wait, « toujours là ? » still put",
      posts.length === 1 &&
        one.path === "/api/contributions" &&
        one.body.kind === "remove" &&
        one.body.camera === CAM &&
        one.body.on_site === null &&
        one.body.answer === undefined &&
        asked === "suppression demandée, en attente de l’équipe" &&
        (await page.isVisible(hook("fiche.still-yes"))),
      `${asked} ${JSON.stringify(posts)}`,
    );
    await axe(page);
    await tap(page, hook("fiche.delete-undo"));
    await page.waitForSelector(hook("fiche.delete"), { timeout: 5000 });
    check(
      "« annuler »: the request withdrawn, the link again",
      posts.length === 2 &&
        posts[1].path === "/api/contributions/withdraw" &&
        posts[1].body.uuid === one.body.uuid,
      JSON.stringify(posts),
    );
    check("no page error", errors.length === 0, errors.slice(0, 2).join("; "));
    await context.close();
  }
  {
    // Come back to while the team has not decided: the request is said where it was made, never as
    // a camera said gone; decided meanwhile, « annuler » says so.
    const request = { what: "removal", request: true, uuid: "u-wrong", day: "2026-12-21" };
    const { context, page } = await visit(`${APP}?cam=${CAM}${AT}`, {
      camera: answer({ asked: [request] }),
    });
    await page.waitForSelector(hook("fiche.delete-undo"), { timeout: 20000 });
    await page.waitForSelector(hook("fiche.still-yes"), { timeout: 20000 });
    await settle(page, 800);
    const here = await page.textContent(hook("fiche.delete-said"));
    const foot = await page.isVisible(hook("fiche.still-yes"));
    await page.route("**/api/contributions/withdraw", (r) =>
      r.fulfill({
        status: 409,
        contentType: "application/json",
        body: '{"error":"not_pending"}',
      }),
    );
    await page.route("**/api/camera?**", (r) =>
      r.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(answer({ asked: [] })),
      }),
    );
    await tap(page, hook("fiche.delete-undo"));
    await page.waitForSelector(hook("fiche.delete-close"), { timeout: 5000 });
    const late = await page.textContent(hook("fiche.delete-said"));
    await settle(page, 600);
    await tap(page, hook("fiche.delete-close"));
    await settle(page, 200);
    check(
      "a request come back to: said, « toujours là ? » still put; decided since, said so",
      /suppression demandée/.test(here ?? "") &&
        foot &&
        /l’équipe a déjà décidé/.test(late ?? "") &&
        (await page.isVisible(hook("fiche.delete"))),
      `${here} ${foot} ${late}`,
    );
    await context.close();
  }
  // The choices open under the finger that asked for them: the second press of a double one, those
  // that follow, or a key held down, answer none of them.
  for (const [width, height] of [
    [320, 568],
    [390, 844],
    [768, 1024],
    [1440, 900],
  ]) {
    const { context, page, posts } = await visit(`${APP}?cam=${CAM}${AT}`, {
      size: { width, height },
    });
    await page.evaluate(() =>
      addEventListener("click", (e) => {
        if (!e.target.closest?.("a[href^='mailto:']") || e.defaultPrevented) return;
        e.preventDefault();
        window.__mail = true;
      }),
    );
    await page.waitForSelector(hook("fiche.delete"), { timeout: 20000 });
    await page.waitForSelector(hook("fiche.still-yes"), { timeout: 20000 });
    await settle(page, 800);
    const got = [];
    const still = async (how) => {
      await settle(page, 700);
      const open = await page.isVisible(hook("fiche.delete-mine"));
      const mail = await page.evaluate(() => !!window.__mail);
      if (!open || mail || posts.length) got.push([how, open, mail, posts.length]);
      if (!open) return;
      // A finger's room on a tablet too.
      const low = await page.$$eval(".go-fiche .dl9 a", (l) =>
        l.map((a) => Math.round(a.getBoundingClientRect().height)).filter((h) => h < 44),
      );
      if (device === "phone" && low.length) got.push([how, "low", ...low]);
      await tap(page, hook("fiche.delete-close"));
      await settle(page, 700);
    };
    for (const [pause, times] of [
      [80, 2],
      [250, 2],
      [250, 3],
      [250, 4],
    ]) {
      const link = page.locator(hook("fiche.delete"));
      await link.scrollIntoViewIfNeeded();
      const box = await link.boundingBox();
      const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
      const press = () =>
        device === "phone" ? page.touchscreen.tap(x, y) : page.mouse.click(x, y);
      for (let n = 1; n < times; n++) {
        await press();
        await settle(page, pause);
      }
      await press();
      await still(`${times} at ${pause} ms`);
    }
    await page.focus(hook("fiche.delete"));
    for (let i = 0; i < 6; i++) await page.keyboard.down("Enter");
    await page.keyboard.up("Enter");
    await still("key held");
    // And at its own time, the choice answers.
    await tap(page, hook("fiche.delete"));
    await settle(page, 700);
    await tap(page, hook("fiche.delete-wrong"));
    await page.waitForSelector(hook("fiche.delete-undo"), { timeout: 10000 }).catch(() => {});
    check(
      `${width} px: two presses at 80 ms, two, three and four at 250 ms, a key held, open the choices and answer none`,
      !got.length && posts.length === 1 && posts[0].body.kind === "remove",
      JSON.stringify([got, posts.length]),
    );
    await context.close();
  }
  for (const [name, options, rights] of [
    ["signed out", { signed: false }, null],
    ["not allowed", {}, { request_removal: { allowed: false, missing: 300 } }],
    ["no network", { reply: () => "offline" }, null],
    ["refused", { reply: () => ({ status: 410, error: "removed" }) }, null],
    ["too many today", { reply: () => ({ status: 429, error: "removals" }) }, null],
  ]) {
    // Whom it is offered to, and what becomes of it when it cannot leave.
    const { context, page, posts } = await visit(`${APP}?cam=${CAM}${AT}`, {
      ...options,
      camera: answer({ rights }),
    });
    await page.waitForSelector(hook("fiche.delete"), { timeout: 20000 });
    // The foot takes its room under the lines: tapped before, the link would have moved.
    await page.waitForSelector(hook("fiche.still-yes"), { timeout: 20000 });
    await settle(page, 800);
    await tap(page, hook("fiche.delete"));
    await page.waitForSelector(hook("fiche.delete-mine"), { timeout: 5000 });
    const wrong = await page.isVisible(hook("fiche.delete-wrong"));
    await settle(page, 600);
    if (name === "not allowed") {
      check("an API from before withholds it: « fausse ou en double » offered all the same", wrong);
      await context.close();
      continue;
    }
    await tap(page, hook("fiche.delete-wrong"));
    await settle(page, 1200);
    if (name === "too many today") {
      const said = await page.textContent(hook("fiche.refused")).catch(() => "");
      check(
        "more deletions asked for than a day takes: said so in one sentence, not kept to send again",
        /trop de suppressions demandées aujourd’hui, réessayez demain/.test(said) &&
          !/demain, dès que/.test(said) &&
          posts.length === 1 &&
          (await page.isVisible(hook("fiche.delete"))),
        `${said} ${posts.length}`,
      );
      await context.close();
      continue;
    }
    if (name === "signed out") {
      const url = await page.evaluate(() => window.__go?.search() ?? location.search);
      check(
        "signed out, « fausse ou en double »: the sign-in first, nothing sent",
        url.includes("compte=connexion") && !posts.length,
        url,
      );
    } else if (name === "refused") {
      const said = await page.textContent(hook("fiche.refused")).catch(() => "");
      check(
        "« fausse ou en double » refused: said why, nothing to take up again",
        /n’est plus sur la carte/.test(said) && !/reprendre/.test(said),
        said,
      );
    } else {
      const said = await page.textContent(hook("fiche.delete-said"));
      await tap(page, hook("fiche.delete-undo"));
      await settle(page, 600);
      check(
        "no network: the request is kept on the device, said so, taken out by « annuler »",
        /envoi au retour du réseau/.test(said ?? "") &&
          (await page.isVisible(hook("fiche.delete"))) &&
          !posts.some((p) => p.path.endsWith("withdraw")),
        `${said} ${JSON.stringify(posts.map((p) => p.path))}`,
      );
    }
    await context.close();
  }
  {
    // A name held for the team's look, beside the points earned: each its line, its « annuler ».
    const { context, page, posts } = await visit(`${APP}?cam=${CAM}${AT}`, {
      camera: answer({
        asked: [{ what: "name", uuid: "u-name", day: "2026-12-22", name: "Marie Dupont" }],
      }),
    });
    await page.waitForSelector(hook("fiche.held"), { timeout: 20000 });
    await earn(page);
    const held = await page.textContent(hook("fiche.held"));
    const both = await page.isVisible(hook("fiche.pending"));
    // Its help stays in the screen (a phone's edge cut it).
    await page.locator(`${hook("fiche.held")} summary`).scrollIntoViewIfNeeded();
    await tap(page, `${hook("fiche.held")} summary`);
    const help = await page.locator(`${hook("fiche.held")} details > div`).boundingBox();
    const wide = await page.evaluate(() => innerWidth);
    check(
      "a waiting box's help is whole on the screen",
      help !== null && help.x >= 0 && help.x + help.width <= wide,
      JSON.stringify([help, wide]),
    );
    await tap(page, `${hook("fiche.held")} summary`);
    await axe(page);
    await page.route("**/api/contributions/withdraw", (r) => {
      posts.push({ path: "withdraw", body: r.request().postDataJSON() });
      return r.fulfill({
        status: 200,
        contentType: "application/json",
        body: '{"status":"undone"}',
      });
    });
    await page.route("**/api/camera?**", (r) =>
      r.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(answer({ asked: [] })),
      }),
    );
    await tap(page, hook("fiche.held-undo"));
    await settle(page, 1000);
    check(
      "a name held: said to its author, who takes it back alone",
      /nom «\sMarie Dupont\s», en attente de l’équipe/.test(held ?? "") &&
        both &&
        JSON.stringify(
          posts.filter((p) => p.path === "withdraw").map((p) => [p.path, p.body.uuid]),
        ) === '[["withdraw","u-name"]]' &&
        !(await page.isVisible(hook("fiche.held"))),
      `${held} ${JSON.stringify(posts)}`,
    );
    await context.close();
  }
  {
    // Without an account: « oui » waits on the device, the window that publishes it opens, nothing is
    // asked of the API, and nobody is thanked for what has not left.
    const { context, page, posts } = await visit(`${APP}?cam=${CAM}${AT}`, { signed: false });
    await page.waitForSelector(hook("fiche.still-yes"), { timeout: 20000 });
    await settle(page, 800);
    await tap(page, hook("fiche.still-yes"));
    await page.waitForSelector(hook("connexion.camera"), { timeout: 5000 }).catch(() => {});
    const asked = await page.textContent(hook("connexion.title"), { timeout: 500 }).catch(() => "");
    await tap(page, hook("connexion.without"));
    await page.waitForSelector(hook("connexion.title"), { state: "detached", timeout: 5000 });
    const foot = await page.textContent(hook("fiche.still"));
    check(
      "signed out, « oui »: « publier votre correction », then « noté, pas encore publié »",
      /publier votre correction/i.test(asked) &&
        /noté, pas encore publié/.test(foot ?? "") &&
        !/merci/i.test(foot ?? "") &&
        posts.length === 0,
      JSON.stringify([asked, foot, posts]),
    );
    await context.close();
  }
  {
    // A pencil opens its line as for anyone; sent, the sheet says what waits and where.
    const { context, page, posts } = await visit(`${APP}?cam=${CAM}${AT}`, { signed: false });
    const lit = `[data-line='height'] ${hook("fiche.edit")}[href='#']`;
    await page.waitForSelector(lit, { timeout: 20000 });
    await settle(page, 800);
    await tap(page, lit);
    await tap(page, `${hook("modifier.choice")}[data-field='mount'][data-answer='ground']`);
    await tap(page, hook("modifier.send"));
    await page.waitForSelector(hook("connexion.camera"), { timeout: 10000 }).catch(() => {});
    const card = await page.textContent(hook("connexion.camera"), { timeout: 500 }).catch(() => "");
    await tap(page, hook("connexion.without"));
    await page.waitForSelector(hook("connexion.title"), { state: "detached", timeout: 5000 });
    const box = await page.textContent(hook("fiche.waiting"), { timeout: 5000 }).catch(() => "");
    check(
      "signed out, a line answered and sent: the camera in the window, then its sheet's box",
      /Méduse Essai/.test(card) &&
        /publier votre correction.*elle reste (sur ce téléphone|dans ce navigateur) en attendant/i.test(
          box.replace(/\s+/g, " "),
        ) &&
        posts.length === 0,
      JSON.stringify([card, box, posts]),
    );
    await axe(page);
    await tap(page, hook("fiche.waiting-publish"));
    const again = await page
      .waitForSelector(hook("connexion.camera"), { timeout: 5000 })
      .then(() => true)
      .catch(() => false);
    check("« publier » opens the window again", again);
    await context.close();
  }
  {
    // 2.12: what this page has sent, earned at once, and « annuler ».
    const { context, page, posts } = await visit(`${APP}?cam=${CAM}${AT}`);
    await earn(page);
    const line = await page.locator(hook("fiche.pending")).evaluate((e) => {
      const css = getComputedStyle(e);
      const undo = e.querySelector("a").getBoundingClientRect();
      return {
        // The words that take room on the page (WebKit's innerText is at times empty there).
        said: [...e.querySelectorAll("b, a > span")]
          .filter((x) => x.getBoundingClientRect().width > 0)
          .map((x) => x.textContent.trim())
          .join(" "),
        frame: css.borderTopWidth + css.borderLeftWidth + css.backgroundColor,
        undo: [undo.height, e.getBoundingClientRect().height],
        controls: e.querySelectorAll("a, button, summary").length,
      };
    });
    check(
      "2.12: one line with no frame, the points and « annuler » alone, nothing that waits",
      /^\+35 ?annuler$/i.test(line.said) &&
        line.frame === "0px0pxrgba(0, 0, 0, 0)" &&
        line.controls === 1 &&
        line.undo[0] >= 44 &&
        line.undo[1] < 50,
      JSON.stringify(line),
    );
    const asked = await page.isVisible(hook("fiche.still"));
    const sent = posts.find((p) => p.body.kind === "height")?.body.uuid;
    await tap(page, hook("fiche.pending-undo"));
    await settle(page, 1200);
    check(
      "2.12: « annuler » undoes the send, its points no longer said",
      posts.some((p) => p.path === "/api/contributions/undo" && p.body.uuid === sent) &&
        (await page.locator(hook("fiche.pending")).count()) === 0,
      JSON.stringify(posts),
    );
    check(
      "« toujours là ? »: not asked to who has just answered, asked again once it is taken back",
      !asked && (await page.isVisible(hook("fiche.still"))),
      `${asked} then ${await page.isVisible(hook("fiche.still"))}`,
    );
    await context.close();
  }
  for (const how of ["the server failing", "no network"]) {
    // « annuler » that does not go through says so, stays, and works once it can.
    const { context, page } = await visit(`${APP}?cam=${CAM}${AT}`);
    await earn(page);
    const gone = how === "no network";
    if (gone) await context.setOffline(true);
    let fails = true;
    let undone = 0;
    await page.route("**/api/contributions/undo", (r) => {
      if (fails && gone) return r.abort();
      if (!fails) undone++;
      const { uuid } = r.request().postDataJSON();
      return r.fulfill({
        status: fails ? 503 : 200,
        contentType: "application/json",
        body: fails
          ? "{}"
          : JSON.stringify({ uuid, undone: [uuid], withdrawn: [], status: "undone" }),
      });
    });
    await tap(page, hook("fiche.pending-undo"));
    await settle(page, 1200);
    const said = await page
      .textContent(hook("fiche.pending-failed"), { timeout: 500 })
      .catch(() => "");
    const stays =
      (await page.isVisible(hook("fiche.pending"))) &&
      (await page.isVisible(hook("fiche.pending-undo")));
    const seen = await page
      .locator(hook("fiche.pending-failed"))
      .evaluate((e) => e.getBoundingClientRect().bottom <= innerHeight, null, { timeout: 500 })
      .catch(() => false);
    fails = false;
    if (gone) await context.setOffline(false);
    await tap(page, hook("fiche.pending-undo"));
    await settle(page, 1200);
    check(
      `« annuler », ${how}: « pas annulé », the line and its button there; pressed again, undone, no more said`,
      /^pas annulé \(hors ligne \?\), réessayez$/.test((said ?? "").replace(/\s/g, " ")) &&
        seen &&
        stays &&
        undone === 1 &&
        (await page.locator(hook("fiche.pending-failed")).count()) === 0,
      JSON.stringify({ said, seen, stays, undone }),
    );
    await context.close();
  }
  if (device === "phone") {
    // Boards 2.1 and 2.12 on a phone: what is not surveyed is a pale stroke in light.
    const { context, page } = await visit(`${APP}?cam=${CAM}${AT}`);
    await page.waitForSelector(hook("fiche.gauge-small"), { timeout: 20000 });
    const off = await page
      .locator(`${hook("fiche.gauge-small")} path:not(.on)`)
      .first()
      .evaluate((e) => getComputedStyle(e).stroke);
    check(
      "the phone's gauge in light: an empty stroke is the board's lilac",
      off === "rgb(201, 194, 207)",
      off,
    );
    await context.close();
  }
  // « toujours là ? » as the API puts it: to nobody for a while after a change.
  for (const [still, title] of [
    [null, null],
    ["still", "toujours là ?"],
  ]) {
    const { context, page } = await visit(`${APP}?cam=${CAM}${AT}`, {
      camera: answer({ still }),
    });
    await page.waitForSelector(hook("fiche.name"), { timeout: 20000 });
    await page.waitForFunction(() => window.__map?.loaded(), null, { timeout: 30000 });
    if (title) await page.waitForSelector(hook("fiche.still-yes"), { timeout: 10000 });
    await settle(page, 1500);
    const foot = page.locator(hook("fiche.still"));
    check(
      `the API says ${JSON.stringify(still)}: ${title ? `« ${title} »` : "nothing is asked, no empty foot"}`,
      title
        ? (await foot.locator("b").first().textContent()).replace(/\s/g, " ") === title
        : !(await foot.isVisible()) && !(await page.locator(".go-foot").first().isVisible()),
      String(await foot.textContent().catch(() => null)),
    );
    await context.close();
  }
  {
    // An add taken back: the camera is no longer there, and the sheet says so.
    const { context, page } = await visit(`${APP}?cam=${CAM}${AT}`, {
      camera: answer({ added: true }),
    });
    await earn(page);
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
  if (device === "wide") {
    // Its field under 10 m2 (tiles `pv`): in a wall, or turned to it. No reach is said.
    const { context, page } = await visit(`${APP}${AT}`);
    await page.route("**/api/camera*", (r) =>
      r.fulfill({ contentType: "application/json", body: JSON.stringify(answer()) }),
    );
    await page.goto(`${APP}?cam=n1925222794#18/48.8960185/2.23791`);
    const unread = page.locator(hook("fiche.legend-unread"));
    await unread.waitFor({ timeout: 30000 }).catch(() => {});
    const legend = (await page.textContent(hook("fiche.legend")).catch(() => "")) ?? "";
    check(
      "a field too small to say anything: « position ou direction à vérifier », no reach",
      legend.includes("position ou direction à vérifier") &&
        !/identifie|reconnaît|détecte/.test(legend),
      legend,
    );
    await context.close();
  }
  {
    // A removed camera (410), not on the map: said.
    const { context, page } = await visit(`${APP}?cam=n1${AT}`);
    await page.waitForSelector(hook("fiche.gone"), { timeout: 30000 }).catch(() => {});
    check(
      "a removed camera says so",
      (await page.textContent(hook("fiche.gone")).catch(() => ""))?.includes(
        "n’est plus sur la carte",
      ),
    );
    await context.close();
  }
  for (const [status, id] of [
    [404, "n404"],
    [422, "5632485885"],
    [400, "5632485885"],
    [500, "n404"],
  ]) {
    // A camera the API does not know (404, not on the map), or an id that is none's (its letter
    // lost), is the « introuvable » screen; an API failing (500) is not: no such screen.
    const { context, page } = await visit(`${APP}${AT}`);
    await page.route("**/api/camera*", (r) =>
      r.fulfill({ status, contentType: "application/json", body: '{"error":"x"}' }),
    );
    await page.goto(`${APP}?cam=${id}${AT}`);
    await page.waitForSelector(hook("shell.bar"));
    await settle(page, 2500);
    const said = await page.textContent(hook("missing.text")).catch(() => null);
    // One breadcrumb: the panel's; the page's own stood under it.
    const crumbs = await page
      .locator(`${hook("shell.crumbs")}, ${hook("missing")} .crb`)
      .evaluateAll((es) =>
        es
          .filter((e) => e.getBoundingClientRect().height > 0)
          .map((e) => e.textContent.replace(/\s+/g, "")),
      );
    check(
      status !== 500
        ? `${id} (${status}): the « introuvable » screen in the panel, « Cette caméra n’est pas sur la carte. », one breadcrumb, no legend`
        : "an API failing (500): not the « introuvable » screen",
      status !== 500
        ? crumbs.join() === "carte›introuvable" &&
            said === "Cette caméra n’est pas sur la carte." &&
            !(await page.isVisible(hook("shell.legend"))) &&
            (await page.locator(`${hook("shell.panel")} ${hook("missing")}`).count()) === 1
        : said === null,
      `${said} ${crumbs.join(" | ")}`,
    );
    await context.close();
  }
  const line = (info) => `${hook("fiche.line")}[data-line='${info}']`;
  const pencil = (info) => `${line(info)} ${hook("fiche.edit")}`;
  const lit = (page, info = "height") =>
    page.waitForSelector(`${pencil(info)}[href='#']`, { timeout: 20000 });
  const text = async (page, selector) =>
    (await page.textContent(selector, { timeout: 4000 }).catch(() => ""))
      .replace(/\s+/g, " ")
      .trim();
  const named = (page, name = "Méduse Essai") =>
    page.waitForFunction(
      (name) => document.querySelector("[data-go='fiche.name']")?.textContent === name,
      name,
      { timeout: 15000 },
    );
  /** Seen between the sheet's top and its foot, without a scroll. */
  const inSheet = (page, selector) =>
    page.evaluate((s) => {
      const e = document.querySelector(s)?.getBoundingClientRect();
      const top = document
        .querySelector("[data-go='shell.panel-body']")
        .getBoundingClientRect().top;
      // The foot is not there while an answer of hers waits (« toujours là ? » is not asked).
      const foot = document.querySelector(".go-foot").getBoundingClientRect();
      const panel = document.querySelector("[data-go='shell.panel']").getBoundingClientRect();
      const fold = foot.height ? foot.top : panel.bottom;
      return Boolean(e) && e.top >= top - 1 && e.bottom <= fold + 1;
    }, selector);
  const answerHeight = async (page) => {
    await lit(page);
    await settle(page, 600);
    await tap(page, pencil("height"));
    await tap(page, `${hook("modifier.choice")}[data-field='mount'][data-answer='first']`);
    await settle(page, 200);
  };
  for (const renamed of [false, true]) {
    // The API's answer comes late: the lines stay where the tiles put them; and when something
    // does push them (« renommée par … »), the press goes to the line pressed.
    let release;
    const hold = new Promise((r) => {
      release = r;
    });
    const camera = answer(renamed ? {} : { history: [{ what: "osm", month: "2021-06" }] });
    const { context, page } = await visit(`${APP}?cam=${CAM}${AT}`, { camera, hold });
    await lit(page);
    await settle(page, 1200);
    const where = (info) =>
      page.evaluate(
        (s) =>
          document.querySelector(s).getBoundingClientRect().top -
          document.querySelector("[data-go='fiche']").getBoundingClientRect().top,
        line(info),
      );
    if (!renamed) {
      // Under the name it is given from its id, as an answer has it: another's length is no shift.
      camera.name = await text(page, hook("fiche.name"));
      const before = await where("position");
      release();
      await page.waitForFunction(
        (s) => /2021/.test(document.querySelector(s)?.textContent ?? ""),
        hook("fiche.modified"),
        { timeout: 15000 },
      );
      await settle(page, 600);
      const after = await where("position");
      check(
        "the town, the street and the date come: the lines do not move",
        Math.abs(after - before) <= 1,
        `${before.toFixed(1)} then ${after.toFixed(1)}`,
      );
    } else {
      const target = page.locator(pencil("height"));
      await target.scrollIntoViewIfNeeded();
      const before = await where("height");
      const b = await target.boundingBox();
      await page.mouse.move(b.x + 40, b.y + b.height / 2);
      await page.mouse.down();
      release();
      await named(page);
      await settle(page, 300);
      const after = await where("height");
      await page.mouse.up();
      await settle(page, 500);
      const opened = await page
        .locator(hook("modifier.line"))
        .evaluateAll((l) => l.map((e) => e.dataset.line));
      check(
        "a pencil pressed while the lines move under the pointer opens its own line",
        opened.join() === "height" && Math.abs(after - before) > 20,
        `${opened.join()}, moved by ${(after - before).toFixed(0)} px`,
      );
    }
    await context.close();
  }
  {
    // Answered without a network: the line says its new value, not sent yet; back online it
    // leaves and the sheet reads the camera again by itself.
    let offline = true;
    const { context, page, posts, reads } = await visit(`${APP}?cam=${CAM}${AT}`, {
      reply: () => (offline ? "offline" : null),
    });
    await answerHeight(page);
    await tap(page, hook("modifier.send"));
    await page.waitForSelector(hook("fiche.waiting"), { timeout: 8000 }).catch(() => {});
    const row = await text(page, line("height"));
    const said = await text(page, hook("fiche.waiting"));
    check(
      "no network: the box says it, the line has the answer, « pas envoyée », no points, no pencil",
      /ne répond pas/.test(said) &&
        /vers 4 m pas envoyée/.test(row) &&
        !/\+/.test(row) &&
        (await page.locator(`${pencil("height")}[href]`).count()) === 0 &&
        (await inSheet(page, hook("fiche.waiting"))),
      `${said} | ${row}`,
    );
    offline = false;
    const n = reads.length;
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await page
      .waitForFunction((s) => !document.querySelector(s), hook("fiche.waiting"), { timeout: 8000 })
      .catch(() => {});
    await settle(page, 1200);
    check(
      "the network back: sent, and the open sheet reads the camera again",
      reads.length > n &&
        posts.length > 1 &&
        (await page.locator(hook("fiche.waiting")).count()) === 0,
      `${reads.length - n} read`,
    );
    await context.close();
  }
  {
    // The day's limit: said as it is, not as a failure.
    const { context, page } = await visit(`${APP}?cam=${CAM}${AT}`, {
      reply: () => ({ status: 429, error: "daily_limit" }),
    });
    await page.waitForSelector(hook("fiche.still-yes"), { timeout: 20000 });
    await settle(page, 800);
    await tap(page, hook("fiche.still-yes"));
    await settle(page, 1500);
    const said = await text(page, hook("fiche.still-said"));
    check(
      "the day's limit: said in the foot, never « c’est noté » alone",
      /limite du jour/.test(said),
      said,
    );
    await context.close();
  }
  for (const what of ["not_found", "height"]) {
    // Refused by the server: said where it was answered, never as done.
    const { context, page } = await visit(`${APP}?cam=${CAM}${AT}`, {
      reply: () => ({ status: 422, error: what === "height" ? "too_far" : "too_old" }),
    });
    if (what === "height") {
      await answerHeight(page);
      await tap(page, hook("modifier.send"));
      await page.waitForSelector(hook("fiche.refused"), { timeout: 8000 }).catch(() => {});
      const said = await text(page, hook("fiche.refused"));
      await settle(page);
      const seen = await inSheet(page, hook("fiche.refused"));
      await tap(page, hook("fiche.refused-resume"));
      await settle(page);
      check(
        "a send refused: the sheet says why, « reprendre » gives the answers back",
        /refusé\s: .*trop loin/.test(said) &&
          seen &&
          /^1 modification/.test(await text(page, hook("modifier.count"))) &&
          /vers 4 m/.test(await text(page, line("height"))),
        `${said} | ${await text(page, hook("modifier.count"))}`,
      );
    } else {
      await page.waitForSelector(hook("fiche.still-no"), { timeout: 20000 });
      await settle(page, 800);
      await tap(page, hook("fiche.still-no"));
      await settle(page, 1500);
      const said = await text(page, hook("fiche.still-said"));
      check(
        "« non » refused: said refused, never « disparition signalée »",
        /^refusé/.test(said) && !/demandée/.test(said),
        said,
      );
    }
    await context.close();
  }
  {
    // While a camera is modified, the sheet is the editor's: its lines alone, one full button;
    // closed on a draft, it finds it again.
    const { context, page } = await visit(`${APP}?cam=${CAM}${AT}`);
    await lit(page);
    await settle(page, 600);
    // At rest, one filled button a view: the sheet's « oui », « + ajouter » on the map in
    // outline (a phone's sheet shows no map button).
    const addButton = () =>
      page.evaluate(() => {
        const add = document.querySelector("#fab-add");
        if (!add?.checkVisibility()) return "no add button";
        // « zoomez pour ajouter » is a hint, filled nowhere.
        if (add.getAttribute("aria-disabled") === "true") return "add disabled";
        const probe = document.body.appendChild(document.createElement("i"));
        probe.style.color = "var(--action)";
        const action = getComputedStyle(probe).color;
        probe.remove();
        return getComputedStyle(add).backgroundColor === action ? "filled" : "outline";
      });
    const filled = await addButton();
    const wanted = device === "phone" ? "no add button" : "outline";
    check("over a sheet, « oui » alone is filled", filled === wanted, filled);
    await tap(page, pencil("height"));
    await settle(page);
    const seen = async (name) => page.isVisible(name.startsWith("#") ? name : hook(name));
    const hidden = [];
    for (const name of [
      "fiche.tab-main",
      "fiche.figures",
      "shell.legend",
      "fiche.still-yes",
      "#fab-add",
    ])
      if (await seen(name)) hidden.push(name);
    const row = await page.getAttribute(line("height"), "class");
    check(
      "a line open: no tabs, no fixed row, no legend, no « toujours là ? », no « + ajouter »; « abandonner » at the foot; nothing pressed, its points still grey",
      hidden.length === 0 &&
        (await seen("modifier.abandon")) &&
        (await page.locator(`${hook("modifier.choice")}[aria-pressed='true']`).count()) === 0 &&
        row === "opn",
      `${hidden.join()} ${row}`,
    );
    await tap(page, `${hook("modifier.choice")}[data-field='mount'][data-answer='first']`);
    check(
      "answered: its points lit",
      (await page.getAttribute(`${line("height")} ${hook("fiche.points")}`, "class")) === "pt got",
    );
    await tap(page, pencil("position"));
    await settle(page, 600);
    const full = await page
      .locator(`${hook("shell.panel")} .pri`)
      .evaluateAll((l) => l.filter((e) => e.offsetParent).map((e) => e.dataset.go));
    check(
      "a line open on the map: one full button, « valider »",
      full.join() === "modifier.map-ok",
      full.join(),
    );
    await tap(page, hook("shell.close"));
    await settle(page, 800);
    await page.goto(`${APP}?cam=${CAM}${AT}`);
    await page.waitForSelector(hook("modifier.count"), { timeout: 20000 }).catch(() => {});
    check(
      "the sheet closed on a draft: found again with it",
      /^1 modification/.test(await text(page, hook("modifier.count"))) &&
        /vers 4 m/.test(await text(page, line("height"))),
      await text(page, hook("modifier.count")),
    );
    await tap(page, hook("modifier.abandon"));
    await settle(page);
    await page.goto(`${APP}?cam=${CAM}${AT}`);
    await lit(page);
    await settle(page, 600);
    check(
      "« abandonner » drops it for good",
      (await page.locator(hook("modifier.count")).count()) === 0 &&
        (await page.isVisible(hook("fiche.still-yes"))),
    );
    await tap(page, hook("shell.close"));
    await settle(page, 1500);
    const bare = await addButton();
    check("no sheet open: « + ajouter » filled", bare === "filled", bare);
    await context.close();
  }
  {
    // An API from before may still say what a tier lacks: no screen repeats it. The plate reader's
    // sticker leaves the count in view.
    const base = answer();
    const camera = answer({
      kind: "alpr",
      lines: {
        ...base.lines,
        shape: { value: "alpr", status: "surveyed", changed: false },
        height: { value: 4, status: "surveyed", changed: true },
        tilt: { value: null, status: "offered", changed: false },
      },
      rights: { move: { allowed: false, missing: 288 }, rename: { allowed: false, missing: 90 } },
    });
    const { context, page } = await visit(`${APP}?cam=${CAM}${AT}`, { camera });
    await lit(page);
    await named(page);
    await settle(page, 600);
    const row = await text(page, line("position"));
    check(
      "a move is offered to every account, its points beside",
      !/encore/.test(row) &&
        /\+/.test(row) &&
        (await page.locator(`${pencil("position")}[href]`).count()) === 1,
      row,
    );
    const gap = await page.evaluate(() => {
      const s = [...document.querySelectorAll(".go-fiche .gs svg > path")].map(
        (p) => p.getBoundingClientRect().bottom,
      );
      return (
        document.querySelector("[data-go='fiche.count']").getBoundingClientRect().top -
        Math.max(...s)
      );
    });
    check(
      "the plate reader's sticker stands over « n / 6 relevés »",
      gap >= 0,
      `${gap.toFixed(1)} px`,
    );
    await context.close();
  }
  // Other sizes: no word cut between two of its letters, nothing of the subject under an edge.
  const SIZES =
    device === "phone"
      ? [
          [844, 390],
          [740, 360],
          [360, 640],
          [320, 640],
        ]
      : [
          [1440, 900],
          [768, 1024],
        ];
  for (const [width, height] of SIZES) {
    // The longest words a line has to hold, a day of three words.
    const long = answer();
    long.lines.owner.name = "Cité administrative des Essais";
    long.history[0].day = "2026-12-22";
    long.osm = false;
    // Hers to rename, « peu courante »: the head at its widest.
    long.name = "Sentinelle Bienveillante";
    long.rights = { rename: { allowed: true, missing: 0 } };
    long.rarity = { step: "uncommon", multiplier_pct: 125 };
    const { context, page } = await visit(`${APP}?cam=${CAM}${AT}`, {
      size: { width, height },
      camera: long,
    });
    await named(page, long.name);
    await page.waitForSelector(hook("fiche.still-no"), { timeout: 10000 });
    await settle(page, 1500);
    const seen = await page.evaluate((sel) => {
      const box = (s) => document.querySelector(s)?.getBoundingClientRect();
      const cut = [];
      for (const e of document.querySelectorAll(sel)) {
        const walk = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
        for (let n = walk.nextNode(); n; n = walk.nextNode())
          for (const w of n.data.matchAll(/[^\s-]+/g)) {
            const range = document.createRange();
            range.setStart(n, w.index);
            range.setEnd(n, w.index + w[0].length);
            const tops = [...range.getClientRects()].filter((r) => r.width).map((r) => r.top);
            if (tops.length && Math.max(...tops) - Math.min(...tops) > 4) cut.push(w[0]);
          }
      }
      const day = document.querySelector("[data-go='fiche.modified']");
      const m = window.__map;
      const f = m.queryRenderedFeatures({ layers: ["camera-selected"] })[0];
      const eye = f && m.project(f.geometry.coordinates);
      return {
        cut,
        day: Math.round(day.offsetHeight / Number.parseFloat(getComputedStyle(day).lineHeight)),
        eye: eye ? Math.round(eye.y + m.getContainer().getBoundingClientRect().top) : null,
        bar: box("[data-go='shell.bar']").bottom,
        credit: box("[data-go='shell.attribution']").top,
        count: box("[data-go='fiche'] .gnum").bottom,
        foot: box(".go-foot").top,
        title: document.querySelector(".go-foot b").getClientRects().length,
        head: ["fiche.name", "fiche.rename", "fiche.rarity"].map((go) => {
          const e = document.querySelector(`[data-go='${go}']`);
          return (
            e &&
            Math.round(
              Math.max(
                box(`[data-go='${go}']`).right,
                e.lastElementChild?.getBoundingClientRect().right ?? 0,
              ),
            )
          );
        }),
      };
    }, "[data-go='fiche.name'], [data-go='fiche.figures'] b, [data-go='fiche.lines'] :is(.k, .v), .go-foot b");
    check(`${width} x ${height}: no word is cut`, seen.cut.length === 0, seen.cut.join(" "));
    check(
      `${width} x ${height}: the name, its pencil and the rarity inside the sheet`,
      seen.head.every((right) => right && right <= width - 6),
      seen.head.join(" "),
    );
    if (width === 1440)
      check("a computer: the day of the last change on one line", seen.day === 1, `${seen.day}`);
    if (height < 500)
      check(
        `${width} x ${height}: the camera and its corners between the bar and the credit, « n / 6 » over the foot`,
        seen.eye !== null &&
          seen.eye - 31 >= seen.bar &&
          seen.eye + 31 <= seen.credit &&
          seen.count <= seen.foot,
        JSON.stringify(seen),
      );
    await context.close();
  }
  {
    // The filters hide the camera the sheet is open on: neither its field nor its reaches are left.
    const { context, page } = await visit(`${APP}?qui=pri&cam=${CAM}${AT}`);
    await named(page);
    await page.waitForFunction(() => window.__map.loaded(), null, { timeout: 15000 });
    await settle(page, 1500);
    const reaches = () =>
      page.evaluate(() => window.__map.queryRenderedFeatures({ layers: ["focus-labels"] }).length);
    const hidden = await reaches();
    await page.goto(`${APP}?cam=${CAM}${AT}`);
    await named(page);
    const back = await page
      .waitForFunction(
        () => window.__map.queryRenderedFeatures({ layers: ["focus-labels"] }).length > 0,
        null,
        { timeout: 15000 },
      )
      .then(reaches);
    check(
      "a camera the filters hide: no reach without its field",
      hidden === 0 && back > 0,
      `${hidden} then ${back}`,
    );
    await context.close();
  }
  if (device === "phone")
    for (const height of [844, 664]) {
      // The sheet as it opens (half the screen, Safari's bars shown or not): the address in view
      // under the name (a camera never renamed, a breadcrumb of one line); lowered, its top says whose sheet it is.
      const { context, page } = await visit(`${APP}?cam=${CAM}${AT}`, {
        size: { width: 390, height },
        camera: answer({
          commune: null,
          history: [{ what: "osm", month: "2021-06" }],
        }),
      });
      await named(page);
      // The foot is there with the API's answer.
      await page.waitForSelector(hook("fiche.still-no"), { timeout: 10000 });
      await settle(page, 800);
      const [bottom, fold] = await page.evaluate(() => [
        document.querySelector("[data-go='fiche.address']").getBoundingClientRect().bottom,
        document.querySelector(".go-foot").getBoundingClientRect().top,
      ]);
      check(
        `${height} px high: the sheet opens with the address in view`,
        bottom <= fold,
        `${bottom.toFixed(0)} / ${fold.toFixed(0)}`,
      );
      // The reaches are read: no tag under another camera's sticker (their sizes were taken for
      // a third more than drawn, and their left was never tried).
      const covered = await page.evaluate(() => {
        const m = window.__map;
        const cams = m
          .queryRenderedFeatures({ layers: ["cameras"] })
          .map((f) => m.project(f.geometry.coordinates));
        // (A point comes once per tile that holds it.)
        const names = m.listImages().filter((n) => n.startsWith("go-tag:"));
        return m.querySourceFeatures("focus-points").map((f) => {
          const p = m.project(f.geometry.coordinates);
          const r = `|${Math.ceil(f.properties.r - 1e-9)} m`.replace(/\s/g, "");
          const image = m.getImage(names.find((n) => n.replace(/\s/g, "").endsWith(r)));
          const w = image.data.width / image.pixelRatio;
          const h = image.data.height / image.pixelRatio;
          const [left, top] = [p.x + 31, p.y - h / 2];
          const over = cams.reduce((sum, c) => {
            const x = Math.min(left + w, c.x + 16) - Math.max(left, c.x - 16);
            const y = Math.min(top + h, c.y + 12) - Math.max(top, c.y - 12);
            return sum + Math.max(0, x) * Math.max(0, y);
          }, 0);
          return Math.round((100 * over) / (w * h));
        });
      });
      check(
        `${height} px high: no reach under another camera's sticker`,
        covered.length >= 3 && covered.every((c) => c <= 10),
        `${covered.join(" ")} % of each tag`,
      );
      // Where no place is free (a crowded street, a strip of map), they are over the others.
      const order = await page.evaluate(() =>
        window.__map
          .getStyle()
          .layers.map((l) => l.id)
          .filter((id) =>
            ["cameras", "camera-gone", "focus-labels", "camera-selected"].includes(id),
          ),
      );
      check(
        `${height} px high: the reaches over the other cameras, under the open one`,
        order.join() === "cameras,camera-gone,focus-labels,camera-selected",
        order.join(" "),
      );
      // The handle steps the sheet: half, full, lowered.
      for (let i = 0; i < 2; i++) {
        await page.locator(hook("shell.grab")).first().click();
        await settle(page, 500);
      }
      const low = await page.evaluate(() => document.body.dataset.sheet);
      const crumbs = await text(page, hook("shell.crumbs"));
      check(
        `${height} px high: lowered, its top says the camera's name`,
        low === "peek" && crumbs === "Méduse Essai",
        `${low} ${crumbs}`,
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

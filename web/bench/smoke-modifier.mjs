// « Modifier » inside the camera's sheet (go/modifier: boards G-Modifier, G-Modif-proprio,
// G-Modif-inclinaison) on the built site, the API mocked as smoke-fiche.mjs does: a pencil opens
// its line in place (li.opn, aria-expanded, « je ne sais pas » first), one line at a time,
// Escape closes the line and not the sheet, Space opens one too; a choice is pressed, the gauge
// draws it dashed, the foot counts 1 then 2 with the points; « abandonner » drops the draft and
// posts nothing; « envoyer » posts the bodies the old editor's send made for the same answers
// (tests/go-modifier.test.ts's frozen case), then the after-send shows. Who films: the name's
// field (16 px on a phone), its list, a name picked. A move the API's rights forbid shows no
// pencil. No horizontal overflow on a phone; 44 px choices there; axe-core WCAG 2.2 A/AA.
// On the map (carte.ts, boards G-Viser, G-Modif-position): the direction's pencil opens its line
// and the target, Escape gives the sheet back untouched; the direction aimed, the position slid,
// then a line in the sheet: « 3 modifications », the bodies the draft makes for them
// (tests/go-modifier.test.ts « the map's setters »); a phone in map mode: no horizontal
// overflow, every button inside the screen, the page not zoomed, fields 16 px.
// Selects by data-go hooks only. WebKit on a phone, Chromium wide.
//   node bench/smoke-modifier.mjs [--browser webkit|chromium] [--port 4671]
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
const PORT = Number(arg("--port", "4671"));
const APP = `http://localhost:${PORT}/`;
const CAM = "n998633844";
const AT = "#18/48.897281/2.238582";
const CAM_AT = [2.238582, 48.897281];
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
  history: [{ what: "osm", month: "2021-06" }],
  participants: { signed: [], anonymous: 0, osm: true },
  ...extra,
});

// tests/go-modifier.test.ts FROZEN.tilt: a height, then a tilt with the height it goes with,
// as the old editor's send made them (day, batch, uuid, build and on_site normalised).
const FROZEN_TILT = [
  { kind: "height", answer: "first" },
  { kind: "tilt", answer: "slight", aim_height: "first" },
].map((b) => ({ camera: "n1", build_id: "B", day: "DAY", on_site: null, batch: "BATCH", ...b }));
// FROZEN.listed and FROZEN.multidome: a listed name with its class; « Multi-boules » and 3.
const FROZEN_LISTED = [
  { kind: "operator", answer: "business", operator_name: "Exemple Sécurité" },
].map((b) => ({ camera: "n1", build_id: "B", day: "DAY", on_site: null, batch: "BATCH", ...b }));
const FROZEN_MULTIDOME = [{ kind: "shape", answer: "multidome", dome_count: 3 }].map((b) => ({
  camera: "n1",
  build_id: "B",
  day: "DAY",
  on_site: null,
  batch: "BATCH",
  ...b,
}));
const normal = (b) => {
  const { uuid: _, ...rest } = b;
  return { ...rest, camera: "n1", build_id: "B", day: "DAY", on_site: null, batch: "BATCH" };
};
const sorted = (o) => JSON.stringify(Object.fromEntries(Object.entries(o).sort()));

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
async function visit(url, { camera = answer() } = {}) {
  const context = await browser.newContext({
    ...(device === "phone" ? PHONE : WIDE),
    locale: "fr-FR",
    colorScheme: "dark",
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
    const json = (status, body) =>
      r.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    if (u.pathname === "/api/camera") return json(200, camera);
    if (u.pathname === "/api/me") return json(200, ME);
    if (u.pathname === "/api/modify/preview") {
      // Placed where asked (free), no field drawn: the bench measures the sheet, not the field.
      const b = r.request().postDataJSON();
      return json(200, {
        position: [b.lon ?? CAM_AT[0], b.lat ?? CAM_AT[1]],
        pulled: false,
        facade: null,
        facade_m: null,
        move_m: 0,
        inside_footprint: false,
        origin: null,
        bands: { type: "FeatureCollection", features: [] },
        build_id: "B",
      });
    }
    if (u.pathname === "/api/operators")
      return json(200, {
        near: [{ name: "Exemple Sécurité", class: "business" }],
        all: [
          { name: "Exemple Sécurité", class: "business" },
          { name: "Régie Essai", class: "public" },
        ],
      });
    if (r.request().method() === "POST") {
      const body = r.request().postDataJSON();
      posts.push({ path: u.pathname, body });
      const line =
        { tilt: "tilt", shape: "shape", operator: "owner", move: "position" }[body.kind] ??
        (body.kind === "direction" ? "direction" : "height");
      return json(200, {
        uuid: body.uuid,
        status: "published",
        game: { points: 35, lines: { [line]: 35 }, pending: true },
      });
    }
    return json(401, { error: "no_session" });
  });
  await page.goto(url);
  await page.waitForSelector("[data-go='shell.bar']");
  await page.waitForFunction(
    () => document.querySelector("[data-go='fiche.name']")?.textContent === "Méduse Essai",
    null,
    { timeout: 20000 },
  );
  // The pencils are lit once the camera's place is known (the tiles in): a tap before is lost.
  await page.waitForSelector(`${pencil("shape")}[href='#']`, { timeout: 20000 });
  // The editor's module (main.ts loads it apart).
  await page.waitForTimeout(600);
  return { context, page, errors, posts };
}

const hook = (name) => `[data-go='${name}']`;
const line = (info) => `${hook("fiche.line")}[data-line='${info}']`;
const pencil = (info) => `${line(info)} ${hook("fiche.edit")}`;
const choice = (field, answer) =>
  `${hook("modifier.choice")}[data-field='${field}'][data-answer='${answer}']`;
const tap = async (page, selector) => {
  // Playwright's own tap / click: scrolled into view, waited for until it takes the event.
  const target = page.locator(selector).first();
  if (device === "phone") await target.tap({ timeout: 10000 });
  else await target.click({ timeout: 10000 });
};
const settle = (page, ms = 300) => page.waitForTimeout(ms);
const liClass = (page, info) => page.getAttribute(line(info), "class");
const dashed = (page) => page.locator(`${hook("fiche.gauge")} path.pd`).count();
const footText = (page) =>
  page
    .textContent(hook("modifier.count"))
    .then((s) => s?.replace(/\s+/g, " ").trim())
    .catch(() => null);

async function axe(page, what) {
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
    `axe WCAG 2.2 A/AA, ${what}: none in the sheet (${found.passes} passes)`,
    found.violations.length === 0,
    found.violations.slice(0, 4).join("; "),
  );
}

const server = spawn("npx", preview(PORT), { cwd: WEB, stdio: "ignore" });
await new Promise((r) => setTimeout(r, 2500));
browser = await (engine === "chromium" ? chromium : webkit).launch(launchOptions(engine));
try {
  {
    const { context, page, errors, posts } = await visit(`${APP}?cam=${CAM}${AT}`);
    // A pencil opens its line in place.
    await tap(page, pencil("height"));
    await page.waitForSelector(hook("modifier.line"), { timeout: 5000 }).catch(async () => {
      const state = await page.evaluate(() => ({
        q: location.search,
        modifying: document.body.classList.contains("modifying"),
        lines: document.querySelectorAll("[data-go='fiche.line']").length,
        active: document.activeElement?.outerHTML.slice(0, 80),
      }));
      throw new Error(`no line open: ${JSON.stringify(state)}`);
    });
    check(
      "a pencil opens its line in place: li.opn, aria-expanded",
      (await liClass(page, "height")) === "opn" &&
        (await page.getAttribute(pencil("height"), "aria-expanded")) === "true" &&
        (await page.locator(`${line("height")} ${hook("modifier.line")}`).count()) === 1,
      String(await page.getAttribute(hook("modifier.line"), "data-line").catch(() => null)),
    );
    const answers = await page
      .locator(`${line("height")} ${hook("modifier.choice")}`)
      .evaluateAll((bs) => bs.map((b) => `${b.dataset.answer}:${b.textContent?.trim()}`));
    check(
      "its choices, « je ne sais pas » first, then the rules' heights",
      answers.join() === "unknown:je ne sais pas,ground:vers 2 m,first:vers 4 m,upper:6 m et +",
      answers.join(),
    );
    check(
      "the focus on a choice",
      await page.evaluate(() => document.activeElement?.dataset.go === "modifier.choice"),
    );
    if (device === "phone") {
      const small = await page
        .locator(hook("modifier.choice"))
        .evaluateAll((bs) => bs.filter((b) => b.getBoundingClientRect().height < 44).length);
      check("a phone: each choice 44 px high at least", small === 0, `${small} below`);
    }
    await axe(page, "a line open");
    // A choice: pressed, the gauge dashed, the foot counts it.
    await tap(page, choice("mount", "first"));
    await settle(page);
    check(
      "a choice is pressed",
      (await page.getAttribute(choice("mount", "first"), "aria-pressed")) === "true" &&
        (await page.getAttribute(choice("mount", "unknown"), "aria-pressed")) === "false",
    );
    check("the gauge: one segment dashed", (await dashed(page)) === 1);
    check(
      "« 4 / 6 relevés » while it is answered",
      (await page.textContent(hook("fiche.count")))?.trim().startsWith("4"),
    );
    check(
      "the foot: « 1 modification +35 »",
      (await footText(page)) === "1 modification+35",
      String(await footText(page)),
    );
    // Escape closes the line, not the sheet; the focus back on its pencil.
    await page.keyboard.press("Escape");
    await settle(page);
    check(
      "Escape closes the line, not the sheet",
      (await page.locator(hook("modifier.line")).count()) === 0 &&
        (await page.locator(hook("fiche")).count()) === 1 &&
        (await liClass(page, "height")) === "chg",
    );
    check(
      "the focus back on the line's pencil",
      await page.evaluate(
        () =>
          document.activeElement?.dataset.go === "fiche.edit" &&
          document.activeElement.closest("[data-line]")?.dataset.line === "height",
      ),
    );
    // Space opens a line too; one line open at a time.
    await page.focus(pencil("tilt"));
    await page.keyboard.press(" ");
    await settle(page);
    check(
      "Space opens a line",
      (await liClass(page, "tilt")) === "opn" &&
        (await page.locator(hook("modifier.line")).count()) === 1,
    );
    await tap(page, choice("tilt", "slight"));
    await settle(page);
    check("the gauge: two segments dashed", (await dashed(page)) === 2);
    check(
      "the foot: « 2 modifications +70 »",
      (await footText(page)) === "2 modifications+70",
      String(await footText(page)),
    );
    await tap(page, pencil("height"));
    await settle(page);
    check(
      "one line open at a time",
      (await page.locator(`${hook("fiche.line")}.opn`).count()) === 1 &&
        (await liClass(page, "height")) === "opn" &&
        (await liClass(page, "tilt")) === "chg",
    );
    // « abandonner »: the draft dropped, nothing asked, nothing posted.
    await tap(page, hook("modifier.abandon"));
    await settle(page);
    check(
      "« abandonner » drops the draft: the lines as before, « toujours là ? » back",
      (await page.locator(hook("modifier.foot")).count()) === 0 &&
        (await page.locator(`${hook("fiche.line")}.chg, ${hook("fiche.line")}.opn`).count()) ===
          0 &&
        (await dashed(page)) === 0 &&
        (await page.locator(hook("fiche.still")).count()) === 1 &&
        posts.length === 0,
    );
    // « envoyer »: the old editor's bodies, then the after-send.
    await tap(page, pencil("height"));
    await tap(page, choice("mount", "first"));
    await tap(page, pencil("tilt"));
    await tap(page, choice("tilt", "slight"));
    await settle(page);
    if (device === "phone") {
      const over = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      check("a phone: no horizontal overflow, a line open", over <= 0, `${over} px`);
    }
    await tap(page, hook("modifier.send"));
    await page
      .waitForFunction(() => document.querySelector("[data-go='fiche.sent']"), null, {
        timeout: 15000,
      })
      .catch(() => {});
    const sent = posts.filter((p) => p.path === "/api/contributions").map((p) => p.body);
    check(
      "« envoyer » posts the old editor's bodies for the same answers",
      // The queue sends in its store's order (by uuid): the pieces compared as a set.
      sent
        .map((b) => sorted(normal(b)))
        .sort()
        .join() === FROZEN_TILT.map(sorted).sort().join() &&
        sent.every((b) => b.camera === CAM && b.uuid) &&
        new Set(sent.map((b) => b.batch)).size === 1,
      JSON.stringify(sent).slice(0, 240),
    );
    check("the after-send shows", (await page.locator(hook("fiche.sent")).count()) === 1);
    check(
      "the sheet as before once sent: no foot, no line marked",
      (await page.locator(hook("modifier.foot")).count()) === 0 &&
        (await page.locator(`${hook("fiche.line")}.chg`).count()) === 0,
    );
    check("no page error", errors.length === 0, errors.slice(0, 2).join("; "));
    await context.close();
  }
  {
    // Who films: its classes, the name's field and its list; a move forbidden: no pencil.
    const rights = {
      rename: { allowed: false, missing: 0, needs_change: true },
      move: { allowed: false, missing: 120, own: false },
      request_removal: { allowed: false, missing: 300 },
    };
    const { context, page, errors, posts } = await visit(`${APP}?cam=${CAM}${AT}`, {
      camera: answer({ rights }),
    });
    check(
      "a move the rights forbid shows no pencil",
      (await page.getAttribute(pencil("position"), "href")) === null &&
        (await page.getAttribute(pencil("shape"), "href")) === "#",
    );
    await tap(page, pencil("owner"));
    await page.waitForSelector(hook("modifier.operator"), { timeout: 5000 });
    const owners = await page
      .locator(`${line("owner")} ${hook("modifier.choice")}`)
      .evaluateAll((bs) => bs.map((b) => b.dataset.answer));
    check(
      "who films: « je ne sais pas » first, then the classes",
      owners.join() === "unknown,public,business,household",
      owners.join(),
    );
    const size = await page.$eval(hook("modifier.operator"), (i) =>
      Number.parseFloat(getComputedStyle(i).fontSize),
    );
    if (device === "phone")
      check("a phone: the name's field 16 px at least", size >= 16, `${size}`);
    await page.waitForSelector(hook("modifier.name"), { timeout: 5000 }).catch(() => {});
    await tap(page, hook("modifier.operator"));
    await page.keyboard.type("exemple");
    await settle(page);
    const names = await page
      .locator(hook("modifier.name"))
      .evaluateAll((bs) => bs.map((b) => b.dataset.name));
    check(
      "the name's search finds a listed name",
      names.join() === "Exemple Sécurité",
      names.join(),
    );
    const named = `${hook("modifier.name")}[data-name='Exemple Sécurité']`;
    await tap(page, named);
    await settle(page);
    check(
      "a name picked: pressed, its class with it, counted",
      (await page.getAttribute(named, "aria-pressed")) === "true" &&
        (await page.getAttribute(choice("operator", "business"), "aria-pressed")) === "true" &&
        (await footText(page))?.startsWith("1 modification"),
    );
    await axe(page, "who films open");
    if (device === "phone") {
      const over = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      check("a phone: no horizontal overflow, who films open", over <= 0, `${over} px`);
    }
    await tap(page, hook("modifier.send"));
    await page
      .waitForFunction(() => document.querySelector("[data-go='fiche.sent']"), null, {
        timeout: 15000,
      })
      .catch(() => {});
    const sent = posts.filter((p) => p.path === "/api/contributions").map((p) => p.body);
    check(
      "« envoyer »: who films posted as the old editor did",
      sent.map((b) => sorted(normal(b))).join() === FROZEN_LISTED.map(sorted).join(),
      JSON.stringify(sent).slice(0, 240),
    );
    check("no page error", errors.length === 0, errors.slice(0, 2).join("; "));
    await context.close();
  }
  {
    // The shape: « Multi-boules », its number of domes; the lines it offers (G-Modif-multi).
    const { context, page, errors, posts } = await visit(`${APP}?cam=${CAM}${AT}`);
    await tap(page, pencil("shape"));
    await tap(page, choice("shape", "multidome"));
    await settle(page);
    check(
      "« Multi-boules »: its number of domes asked under the shape",
      (await page.locator(choice("count", "3")).count()) === 1,
    );
    await tap(page, choice("count", "3"));
    await page.keyboard.press("Escape");
    await settle(page);
    check(
      "the shape changed; the direction and the tilt offered (li.chg, li.auto)",
      (await liClass(page, "shape")) === "chg" &&
        (await liClass(page, "direction")) === "auto" &&
        (await liClass(page, "tilt")) === "auto",
      `${await liClass(page, "shape")} ${await liClass(page, "direction")} ${await liClass(page, "tilt")}`,
    );
    check(
      "the gauge: the two offered lines dashed, « 5 / 6 relevés »",
      (await dashed(page)) === 2 &&
        (await page.textContent(hook("fiche.count")))?.trim().startsWith("5"),
    );
    check(
      "the foot: « 1 modification +79 » (the shape, and the two lines offered)",
      (await footText(page)) === "1 modification+79",
      String(await footText(page)),
    );
    await tap(page, hook("modifier.send"));
    await page
      .waitForFunction(() => document.querySelector("[data-go='fiche.sent']"), null, {
        timeout: 15000,
      })
      .catch(() => {});
    const sent = posts.filter((p) => p.path === "/api/contributions").map((p) => p.body);
    check(
      "« envoyer »: the shape posted as the old editor did",
      sent.map((b) => sorted(normal(b))).join() === FROZEN_MULTIDOME.map(sorted).join(),
      JSON.stringify(sent).slice(0, 240),
    );
    check("no page error", errors.length === 0, errors.slice(0, 2).join("; "));
    await context.close();
  }
  {
    // On the map: the direction, then the position, then a line in the sheet.
    const { context, page, errors, posts } = await visit(`${APP}?cam=${CAM}${AT}`);
    const mapLine = (info) => `${hook("modifier.line")}[data-line='${info}']`;
    const ok = `${hook("modifier.line")} ${hook("modifier.map-ok")}`;
    // The pin is a 0 px box, its tip on its point: the 2 px tip is what shows.
    const pinTip = `${hook("modifier.pin")} ${hook("modifier.pin-tip")}`;
    /** A phone in map mode: no horizontal overflow, every button inside the screen (the
     * line's two wholly), the page not zoomed, every field 16 px. */
    const phoneOnMap = async (what) => {
      if (device !== "phone") return;
      const m = await page.evaluate(() => {
        const W = document.documentElement.clientWidth;
        const H = window.innerHeight;
        const shown = (e) => {
          const r = e.getBoundingClientRect();
          return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== "hidden";
        };
        const out = [
          ...document.querySelectorAll(
            "[data-go='shell'] :is(button, a[href]), [data-go='modifier.target']",
          ),
        ]
          .filter(shown)
          .filter((e) => {
            const r = e.getBoundingClientRect();
            return r.left < -0.5 || r.right > W + 0.5;
          })
          .map((e) => e.dataset.go ?? e.className);
        const line = [
          ...document.querySelectorAll(
            "[data-go='modifier.line'] :is([data-go='modifier.map-back'], [data-go='modifier.map-ok'])",
          ),
        ].filter((e) => {
          const r = e.getBoundingClientRect();
          return r.top < 0 || r.bottom > H + 0.5 || r.left < 0 || r.right > W + 0.5;
        }).length;
        const small = [...document.querySelectorAll("input, select, textarea")]
          .filter(shown)
          .filter((e) => Number.parseFloat(getComputedStyle(e).fontSize) < 16).length;
        return {
          over: document.documentElement.scrollWidth - W,
          out,
          line,
          small,
          scale: window.visualViewport?.scale ?? 1,
        };
      });
      check(
        `a phone, ${what}: no horizontal overflow, every button inside the screen, not zoomed, fields 16 px`,
        m.over <= 0 && m.out.length === 0 && m.line === 0 && m.small === 0 && m.scale === 1,
        JSON.stringify(m),
      );
    };
    // The direction's pencil: its line in place, the target over the map. The camera's point
    // comes from the map after the API's answer: before it the pencil opens nothing.
    for (let i = 0; i < 10; i++) {
      // A tap slower to open than the wait: not tapped again (the pencil would close it).
      if (await page.locator(mapLine("direction")).count()) break;
      await tap(page, pencil("direction"));
      const opened = await page
        .waitForSelector(mapLine("direction"), { timeout: 1000 })
        .then(() => true)
        .catch(() => false);
      if (opened) break;
    }
    await page.waitForSelector(mapLine("direction"), { timeout: 5000 });
    await settle(page, 600);
    check(
      "the direction's pencil opens its line in place and the target over the map",
      (await liClass(page, "direction")) === "opn" &&
        (await page.getAttribute(pencil("direction"), "aria-expanded")) === "true" &&
        (await page.locator(hook("modifier.target")).count()) === 1 &&
        (await page.locator(hook("modifier.map-camera")).count()) === 1,
    );
    const words = await page
      .locator(
        `${mapLine("direction")} :is(${hook("modifier.hint")}, ${hook("modifier.map-back")}, ${hook("modifier.map-ok")})`,
      )
      .evaluateAll((es) => es.map((e) => e.textContent?.trim()));
    check(
      "its block: the sentence, « je ne sais pas », « valider »",
      words.join("|") === "Posez la cible sur ce que regarde l’objectif.|je ne sais pas|valider",
      words.join("|"),
    );
    await phoneOnMap("the direction on the map");
    await axe(page, "the direction on the map");
    // The field before the change is off while the new one is chosen (its levels, its streets,
    // its reaches in words): it lay over the one being aimed.
    const oldField = () =>
      page.evaluate(() => {
        const m = window.__map;
        const props = { fill: "fill-opacity", line: "line-opacity", symbol: "icon-opacity" };
        return m
          .getStyle()
          .layers.filter((l) => /^focus-(zone|streets|labels)[^~]*$/.test(l.id) && props[l.type])
          .map((l) => [l.id, m.getPaintProperty(l.id, props[l.type])]);
      });
    const aiming = await oldField();
    check(
      "aiming: the open camera's old field, its streets and its reaches are off",
      aiming.length >= 5 && aiming.every(([, v]) => v === 0),
      JSON.stringify(aiming.filter(([, v]) => v !== 0)),
    );
    // Escape: the sheet back, the draft untouched, the focus on the pencil, the map cleared.
    await page.keyboard.press("Escape");
    await settle(page);
    check(
      "Escape gives the sheet back: the line closed, nothing counted, the focus on its pencil",
      (await page.locator(hook("modifier.line")).count()) === 0 &&
        (await page.locator(hook("modifier.target")).count()) === 0 &&
        (await page.locator(hook("modifier.foot")).count()) === 0 &&
        (await page.locator(hook("fiche")).count()) === 1 &&
        (await page.evaluate(
          () =>
            document.activeElement?.dataset.go === "fiche.edit" &&
            document.activeElement.closest("[data-line]")?.dataset.line === "direction",
        )),
    );
    const back = await oldField();
    check(
      "the line closed: its field is back",
      back.length === aiming.length && back.every(([, v]) => v !== 0),
      JSON.stringify(back),
    );
    // Aimed: a phone slides the map under the fixed target; a mouse clicks where it looks.
    await tap(page, pencil("direction"));
    await page.waitForSelector(mapLine("direction"), { timeout: 5000 });
    await settle(page, 600);
    if (device === "phone") {
      await page.evaluate(() => window.__map.panBy([70, -100], { duration: 0 }));
      await settle(page, 400);
      // A finger's tap on the map brings its point under the target: the shell chooses nothing.
      const before = await page.evaluate(() => window.__map.getCenter().toArray());
      await page.touchscreen.tap(130, 260);
      await settle(page, 600);
      const after = await page.evaluate(() => window.__map.getCenter().toArray());
      check(
        "a phone's tap on the map while aiming reaches the map: its point brought under the target",
        Math.hypot(after[0] - before[0], after[1] - before[1]) > 1e-6,
        JSON.stringify([before, after]),
      );
    } else {
      const b = await page.locator(hook("modifier.map-camera")).boundingBox();
      await page.mouse.click(b.x + b.width / 2 + 90, b.y + b.height / 2 - 100);
    }
    await settle(page, 600);
    check(
      "a tap or a click on the map while aiming keeps the line, the sheet and the camera",
      (await page.locator(mapLine("direction")).count()) === 1 &&
        (await page.locator(hook("fiche")).count()) === 1 &&
        page.url().includes(`cam=${CAM}`),
      page.url(),
    );
    const deg = Number.parseInt(
      (await page.textContent(`${hook("modifier.bearing")} b`).catch(() => "")) ?? "",
      10,
    );
    check(
      "the bearing and its word in the block, the row and the tag say it",
      Number.isInteger(deg) &&
        ((await page.getAttribute(pencil("direction"), "aria-label")) ?? "").includes(
          `: ${deg}° `,
        ) &&
        ((await page.textContent(hook("modifier.tag"))) ?? "").startsWith(`${deg}° · `),
      String(deg),
    );
    await tap(page, ok);
    await page.waitForSelector(mapLine("direction"), { state: "detached", timeout: 5000 });
    await settle(page);
    check(
      "« valider »: the direction kept, its line changed, counted",
      (await liClass(page, "direction")) === "chg" &&
        (await footText(page))?.startsWith("1 modification"),
      String(await footText(page)),
    );
    // The position: the map slides under the pin, « valider ».
    await tap(page, pencil("position"));
    await page.waitForSelector(mapLine("position"), { timeout: 5000 });
    await settle(page, 600);
    await phoneOnMap("the position on the map");
    await page.evaluate(() => window.__map.panBy([23, -31], { duration: 0 }));
    await settle(page, 800);
    const centre = await page.evaluate(() => window.__map.getCenter().toArray());
    await tap(page, ok);
    await page.waitForSelector(mapLine("position"), { state: "detached", timeout: 5000 });
    await settle(page);
    check(
      "« valider »: the move kept, « · à n m » on its line, the pin on the proposed place",
      (await liClass(page, "position")) === "chg" &&
        / · à \d+ m/.test((await page.getAttribute(pencil("position"), "aria-label")) ?? "") &&
        (await page.locator(pinTip).isVisible()),
      String(await page.getAttribute(pencil("position"), "aria-label")),
    );
    // A line in the sheet: three modifications.
    await tap(page, pencil("height"));
    await tap(page, choice("mount", "first"));
    await settle(page);
    check(
      "the foot: « 3 modifications »",
      (await footText(page))?.startsWith("3 modifications"),
      String(await footText(page)),
    );
    await tap(page, hook("modifier.send"));
    await page
      .waitForFunction(() => document.querySelector("[data-go='fiche.sent']"), null, {
        timeout: 15000,
      })
      .catch(() => {});
    const sent = posts.filter((p) => p.path === "/api/contributions").map((p) => p.body);
    // The draft's bodies for these answers (tests/go-modifier.test.ts « the map's setters »):
    // the move where the map's free centre was, the direction from the place it proposes.
    const want = [
      { kind: "move", lon: centre[0], lat: centre[1], placement: "free" },
      { kind: "direction", direction: deg, from_lon: centre[0], from_lat: centre[1] },
      { kind: "height", answer: "first", aim_direction: deg },
    ].map((b) => ({
      camera: "n1",
      build_id: "B",
      day: "DAY",
      on_site: null,
      batch: "BATCH",
      ...b,
    }));
    check(
      "« envoyer » posts the draft's bodies: the move, the direction from it, the height",
      sent
        .map((b) => sorted(normal(b)))
        .sort()
        .join() === want.map(sorted).sort().join() &&
        sent.every((b) => b.camera === CAM && b.uuid) &&
        new Set(sent.map((b) => b.batch)).size === 1,
      JSON.stringify(sent).slice(0, 300),
    );
    check(
      "once sent: no pin, no foot",
      !(await page.locator(pinTip).isVisible()) &&
        (await page.locator(hook("modifier.foot")).count()) === 0,
    );
    check("no page error", errors.length === 0, errors.slice(0, 2).join("; "));
    await context.close();
  }
} catch (e) {
  check("ran to the end", false, String(e).split("\n").slice(0, 3).join(" | "));
} finally {
  await browser.close();
  server.kill();
}
const failed = checks.filter((c) => !c.ok);
console.log(`${checks.length - failed.length}/${checks.length} ok`);
process.exit(failed.length ? 1 : 0);

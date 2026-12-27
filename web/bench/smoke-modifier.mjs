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
import { preview, requireTiles, served, WEB } from "./dist.mjs";
import { launchOptions, outWithTextDoubled, pageErrors } from "./ui.mjs";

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
/** Where the last button pressed was, before and after: said beside a failure (a press without
 * effect has been seen once, its cause unknown). */
let lastPress = null;
const BOX = ([e]) => {
  const r = e?.getBoundingClientRect();
  return r ? [r.x, r.y, r.width, r.height].map(Math.round) : null;
};
function check(name, ok, detail = "") {
  checks.push({ name, ok, detail });
  console.log(
    `${ok ? "ok  " : "FAIL"} [${engine} ${device}] ${name}${detail ? ` — ${detail}` : ""}${ok ? "" : ` — last press ${JSON.stringify(lastPress)}`}`,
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

/** The mock's field: at each estimate the three levels, squares of 4, 8 and 16 m around the
 * point asked, so that where it is drawn from can be read back. */
function bandsAround([lon, lat]) {
  const features = [];
  for (const b of [0, 1, 2])
    for (const lv of [1, 2, 3]) {
      const m = 32 / 2 ** lv;
      const [x, y] = [m / (111320 * Math.cos((lat * Math.PI) / 180)), m / 111320];
      const ring = [
        [lon - x, lat - y],
        [lon + x, lat - y],
        [lon + x, lat + y],
        [lon - x, lat + y],
        [lon - x, lat - y],
      ];
      features.push({
        type: "Feature",
        geometry: { type: "Polygon", coordinates: [ring] },
        properties: { b, lv, r: m },
      });
    }
  return { type: "FeatureCollection", features };
}

/** What the map draws of the open camera's field, read in the page: the map's own drawing of it
 * (`own`) or the draft's (`draft`), each at its whole opacity or not, the levels and the streets
 * of the one shown, the shift it is carried by, the light possible field of a new camera. */
const FIELD_READER = `/** The draft's field is drawn on two sheets by turns (field.ts): the name of the one seen. */
window.__sheet = () => ["", "~b"].find((s) => window.__map.getLayer("go-carte-field-3" + s) &&
  window.__map.getPaintProperty("go-carte-field-3" + s, "fill-opacity") !== 0) ?? "";
/** Where the draft's field starts, on the screen: the middle of its closest level as computed, and
 * the shift it is drawn with. */
window.__fieldAt = () => {
  const m = window.__map;
  const side = window.__sheet();
  const f = m.getSource("go-carte-field" + side) &&
    m.querySourceFeatures("go-carte-field" + side).filter((x) => x.properties.lv === 3);
  if (!f || !f.length) return null;
  const all = f.flatMap((x) => x.geometry.coordinates.flat(3));
  const mid = (k) => {
    const v = all.filter((_, i) => i % 2 === k);
    return (Math.min(...v) + Math.max(...v)) / 2;
  };
  const p = m.project([mid(0), mid(1)]);
  const [dx, dy] = m.getPaintProperty("go-carte-field-3" + side, "fill-translate") ?? [0, 0];
  const c = m.getContainer().getBoundingClientRect();
  return { x: c.left + p.x + dx, y: c.top + p.y + dy };
};
/** How far it is from the camera's point on the ground, at each frame the map draws; read by
 * __gaps(). */
window.__follow = (tip) => {
  const gaps = [];
  const look = () => {
    const r = document.querySelector(tip)?.getBoundingClientRect();
    const at = window.__fieldAt();
    gaps.push(r && at ? Math.hypot(r.left + r.width / 2 - at.x, r.top + r.height / 2 - at.y) : 999);
  };
  window.__map.on("render", look);
  // Data given to the sheet that is seen: its tiles change one by one under the reader's eyes.
  let shown = 0;
  let unseen = 0;
  const sources = ["", "~b"].map((s) => [s, window.__map.getSource("go-carte-field" + s)]);
  for (const [s, source] of sources)
    if (source) source.setData = (data) => {
      if (window.__sheet() === s) shown++;
      else unseen++;
      return Object.getPrototypeOf(source).setData.call(source, data);
    };
  window.__gaps = () => {
    window.__map.off("render", look);
    for (const [, source] of sources) if (source) delete source.setData;
    return { gaps, shown, unseen };
  };
};
window.__field = () => {
  const m = window.__map;
  const on = (id, prop) => {
    const v = m.getLayer(id) ? m.getPaintProperty(id, prop) : 0;
    return v === 0 ? "" : JSON.stringify(v ?? 1).includes("0.45") ? "pale" : "whole";
  };
  const zone = (name, end = "") => [...new Set([1, 2, 3].flatMap((lv) =>
    [on(name + "-" + lv + end, "fill-opacity"), on(name + "-" + lv + "-line" + end, "line-opacity")]))].join();
  const side = window.__sheet();
  // Both sheets seen at once would be two fields.
  const twice = zone("go-carte-field", side ? "" : "~b") ? " twice" : "";
  const [own, draft] = [zone("focus-zone"), zone("go-carte-field", side) + twice];
  const levels = (source) => [...new Set(m.getSource(source)
    ? m.querySourceFeatures(source).map((f) => f.properties.lv) : [])].sort().join("");
  const shown = own ? "focus-zone-3" : "go-carte-field-3" + side;
  return {
    own, draft,
    levels: own ? "123" : levels("go-carte-field" + side),
    streets: on("focus-streets", "line-opacity") ? "own"
      : m.getSource("go-carte-streets") && on("go-carte-streets", "line-opacity")
        ? String(m.querySourceFeatures("go-carte-streets").length > 0) : "",
    shift: m.getLayer(shown) ? (m.getPaintProperty(shown, "fill-translate") ?? [0, 0]).join() : "",
    possible: levels("go-carte-possible" + side),
    reaches: on("focus-labels", "icon-opacity") || "0",
  };
};
/** The same at every frame, until read. */
window.__film = () => {
  const frames = [];
  let on = true;
  const next = () => { if (!on) return; frames.push(window.__field()); requestAnimationFrame(next); };
  next();
  window.__cut = () => { on = false; return frames; };
};`;
/** One field, whole: the map's own or the draft's, its three levels, never the possible one. */
const wholeField = (f) =>
  [f.own, f.draft].sort().join() === ",whole" && f.levels === "123" && f.possible === "";

/** The camera where the move sent has put it, as the API says it once published. */
function movedTo(posts, camera) {
  const m = posts.find((p) => p.body?.kind === "move")?.body;
  if (!m) return camera;
  const position = { value: [m.lon, m.lat], status: "surveyed", changed: true };
  return { ...camera, moved: true, lines: { ...camera.lines, position } };
}

let browser;
async function visit(
  url,
  { camera = answer(), fieldIn = 0, api = {}, wide = false, held = null } = {},
) {
  const context = await browser.newContext({
    ...(device === "phone" && !wide ? PHONE : WIDE),
    locale: "fr-FR",
    colorScheme: "dark",
  });
  await context.addInitScript(() => {
    try {
      localStorage.setItem("lacarte.welcome", "1");
    } catch {}
  });
  await context.addInitScript(FIELD_READER);
  const page = await context.newPage();
  const errors = [];
  const posts = [];
  pageErrors(page, (e) => errors.push(e));
  await page.route("**/api/**", async (r) => {
    const u = new URL(r.request().url());
    const json = (status, body) =>
      r.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    if (u.pathname === "/api/camera")
      return json(200, api.camera?.(posts) ?? movedTo(posts, camera));
    if (u.pathname === "/api/live" && api.live) return json(200, api.live(posts));
    if (u.pathname === "/api/me") return json(200, ME);
    if (u.pathname === "/api/modify/preview") {
      // Placed where asked (free), its field around it, `fieldIn` ms later.
      const b = r.request().postDataJSON();
      if (api.tooFar) return json(422, { error: "too_far" });
      if (fieldIn) await new Promise((done) => setTimeout(done, fieldIn));
      return json(200, {
        position: [b.lon ?? CAM_AT[0], b.lat ?? CAM_AT[1]],
        pulled: false,
        facade: null,
        facade_m: null,
        move_m: 0,
        inside_footprint: false,
        origin: null,
        bands: bandsAround([b.lon ?? CAM_AT[0], b.lat ?? CAM_AT[1]]),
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
      // The server out of reach, or its refusal of a send (`api.fails`: "down" or [status, code]).
      if (u.pathname === "/api/contributions" && api.fails)
        return api.fails === "down" ? r.abort() : json(api.fails[0], { error: api.fails[1] });
      // As the server: what it holds is published on receipt, what it never had is not found.
      if (u.pathname === "/api/contributions/withdraw")
        return posts.some((p) => p.body.uuid === body.uuid)
          ? json(409, { error: "published" })
          : json(404, { error: "not_found" });
      if (u.pathname === "/api/contributions/undo") {
        posts.push({ path: u.pathname, body });
        return json(200, { uuid: body.uuid, status: "undone", undone: [body.uuid] });
      }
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
  // `held`: a file (a glob), and the promise it waits for.
  if (held)
    await page.route(held[0], async (r) => {
      await held[1];
      await r.continue();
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
  const place = () =>
    page
      .locator(selector)
      .evaluateAll(BOX)
      .catch(() => null);
  lastPress = { on: selector, before: await place() };
  if (device === "phone") await target.tap({ timeout: 10000 });
  else await target.click({ timeout: 10000 });
  lastPress.after = await place();
};
/** The open camera's field on the map: its tiles in, drawn. */
const fieldDrawn = (page) =>
  page.waitForFunction(
    () =>
      // Loaded machines: the page is there before its map.
      window.__map?.isStyleLoaded() &&
      window.__map.queryRenderedFeatures({
        layers: [1, 2, 3]
          .flatMap((lv) => [`focus-zone-${lv}`, `focus-zone-${lv}~live`])
          .filter((id) => window.__map.getLayer(id)),
      }).length > 0,
    null,
    { timeout: 20000 },
  );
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
await served(APP);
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
    await settle(page, 800);
    const on = await page.evaluate(() => {
      const e = document.activeElement;
      return [Boolean(e?.closest("[data-go='shell.panel']")), e?.dataset.go ?? e?.tagName];
    });
    check("once sent, the keyboard goes on in the sheet", on[0], String(on[1]));
    const pill = await page.evaluate(() => {
      const e = document.querySelector("[data-go='fiche.sent-pill']");
      if (!e) return null;
      const r = e.getBoundingClientRect();
      const by = ["account", "menu"]
        .map((h) => document.querySelector(`[data-go='shell.${h}']`))
        .find((b) => b?.offsetWidth)
        .getBoundingClientRect();
      const near = r.right > by.left && r.left < by.right && r.bottom > by.top;
      return { in: r.left >= 0 && r.right <= innerWidth && r.top >= 0, near, at: r.left };
    });
    check(
      "the points gained, by the account's button (a phone's « ⋯ »), on the screen",
      pill?.in && pill.near,
      JSON.stringify(pill),
    );
    // Its box is seen whole on the map: under neither the bar, the panel or the sheet, the credit,
    // nor the map's buttons and legend; each line's points inside it.
    const sentBox = await page.evaluate(() => {
      const box = document.querySelector("[data-go='fiche.sent'] .lg7");
      if (!box) return null;
      const r = box.getBoundingClientRect();
      const on = (s) => {
        const o = document.querySelector(s)?.getBoundingClientRect();
        return Boolean(
          o?.width && r.left < o.right && r.right > o.left && r.top < o.bottom && r.bottom > o.top,
        );
      };
      return {
        out: r.left < 0 || r.right > innerWidth || r.top < 0 || r.bottom > innerHeight,
        under: [
          "[data-go='shell.bar']",
          ".go-panel",
          "[data-go='shell.attribution']",
          "[data-go='shell.controls']",
          "[data-go='shell.legend']",
        ].filter(on),
        cut: [...box.querySelectorAll(".l b")].filter(
          (b) => b.getBoundingClientRect().right > r.right,
        ).length,
      };
    });
    check(
      "the after-send's box is seen whole, beside, under or over its camera",
      sentBox !== null && !sentBox.out && !sentBox.under.length && !sentBox.cut,
      JSON.stringify(sentBox),
    );
    // Its corners close on the map's own around the camera (62 px, go/stickers.ts MAP_FRAME): one
    // frame is seen, not two a hair apart.
    await page.waitForTimeout(1500);
    const frame = await page.evaluate(() => {
      const r = document.querySelector("[data-go='fiche.sent'] .vf7")?.getBoundingClientRect();
      return r ? [Math.round(r.width), Math.round(r.height)] : null;
    });
    check(
      "the after-send's corners close on the map's own",
      frame !== null && frame[0] === 62 && frame[1] === 62,
      JSON.stringify(frame),
    );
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
    if (device === "phone") {
      check("a phone: the name's field 16 px at least", size >= 16, `${size}`);
      // A line taller than the sheet that grows (the names come after it opened): it stays where
      // she has scrolled it; brought back to its row, the finger met something else.
      const kept = await page.evaluate(async (sel) => {
        const sheet = document.querySelector("[data-go='shell.panel-body']");
        const li = document.querySelector(sel);
        const slot = li.querySelector("[data-slot], .go-fiche-slot");
        // The name's field is brought into view once, a frame after it comes (keepInView): on a
        // loaded machine that was still to come, and counted as the line moving back.
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        sheet.scrollTop += 60;
        const was = sheet.scrollTop;
        const more = document.createElement("div");
        more.style.height = `${sheet.clientHeight}px`;
        slot.append(more);
        await new Promise((r) => setTimeout(r, 300));
        const now = sheet.scrollTop;
        more.remove();
        return { was, now, tall: li.offsetHeight };
      }, line("owner"));
      check(
        "a phone: an open line that grows past the sheet stays where it was scrolled",
        kept.was === kept.now,
        JSON.stringify(kept),
      );
    }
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
    // Typed whole, it is picked without a press; not while it is half typed.
    const half = await page.getAttribute(named, "aria-pressed");
    await page.keyboard.type(" securite");
    await settle(page);
    const whole = await page.getAttribute(named, "aria-pressed");
    for (let i = 0; i < 9; i++) await page.keyboard.press("Backspace");
    await settle(page);
    check(
      "a listed name typed whole is picked; no longer once the typing leaves it",
      half === "false" &&
        whole === "true" &&
        (await page.getAttribute(named, "aria-pressed")) === "false" &&
        !(await footText(page))?.startsWith("1 modification"),
      `${half} ${whole}`,
    );
    // Lit by the typing, then pressed: kept (the press is no second pick).
    await page.keyboard.type(" securite");
    await settle(page);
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
    // A pencil tapped before the editor's code is there (a slow network): its line opens as soon
    // as it comes; the last one tapped, not every one.
    let come = () => {};
    const code = new Promise((done) => {
      come = done;
    });
    const { context, page, errors } = await visit(`${APP}?cam=${CAM}${AT}`, {
      held: ["**/assets/modifier-*.js", code],
    });
    await tap(page, pencil("height"));
    await tap(page, pencil("shape"));
    await settle(page, 1500);
    const early = await page.locator(hook("modifier.line")).count();
    come();
    const opened = await page
      .waitForSelector(choice("shape", "dome"), { timeout: 8000 })
      .then(() => true)
      .catch(() => false);
    await settle(page, 600);
    const lines = await page.locator(hook("modifier.line")).count();
    check(
      "a pencil tapped before the editor's code came: its line opens with it",
      early === 0 && opened && lines === 1,
      JSON.stringify({ early, opened, lines }),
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
    // The question the answer brings is seen, its last choice too: it opened under the foot.
    const [asked, fold] = await page.evaluate(() => {
      const all = [...document.querySelectorAll("[data-go='modifier.choice'][data-field='count']")];
      return [
        Math.max(...all.map((b) => b.getBoundingClientRect().bottom)),
        document.querySelector(".go-foot").getBoundingClientRect().top,
      ];
    });
    check(
      "the number of domes is brought into view, over the foot",
      asked <= fold,
      `${asked.toFixed(2)} / ${fold.toFixed(2)}`,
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
    await fieldDrawn(page);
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
    // Opened, nothing aimed yet: the field its sheet showed, its reaches in words off.
    const opened = await page.evaluate(() => window.__field());
    check(
      "the direction opened: the camera keeps the field its sheet showed, its streets with it",
      wholeField(opened) &&
        opened.own === "whole" &&
        opened.streets === "own" &&
        opened.reaches === "0",
      JSON.stringify(opened),
    );
    const oldField = () =>
      page.evaluate(() => {
        const m = window.__map;
        const props = { fill: "fill-opacity", line: "line-opacity", symbol: "icon-opacity" };
        return (
          m
            .getStyle()
            // Its twins of the living layer too: the one drawn once it has been changed.
            .layers.filter((l) => /^focus-(zone|streets|labels)/.test(l.id) && props[l.type])
            .map((l) => [l.id, m.getPaintProperty(l.id, props[l.type])])
        );
      });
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
      back.length >= 5 &&
        back.some(([id]) => id.endsWith("~live")) &&
        back.every(([, v]) => v !== 0),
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
    let deg = Number.parseInt(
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
    // The field before the change lay over the one being aimed.
    const aiming = await oldField();
    const aimed = await page.evaluate(() => window.__field());
    check(
      "aimed: the field of that direction in its place, whole, its streets worked out; the old one off",
      aiming.length >= 5 && aiming.every(([, v]) => v === 0) && wholeField(aimed),
      JSON.stringify([aimed, aiming.filter(([, v]) => v !== 0)]),
    );
    await page.evaluate(() => window.__film());
    await tap(page, ok);
    await page.waitForSelector(mapLine("direction"), { state: "detached", timeout: 5000 });
    await settle(page, 900);
    const kept = await page.evaluate(() => window.__cut());
    check(
      "« valider » of a direction: its field never goes out, at any frame",
      kept.length > 5 && kept.every(wholeField),
      `${kept.length} frames, ${JSON.stringify(kept.find((f) => !wholeField(f)) ?? "")}`,
    );
    check(
      "« valider »: the direction kept, its line changed, counted",
      (await liClass(page, "direction")) === "chg" &&
        (await footText(page))?.startsWith("1 modification"),
      String(await footText(page)),
    );
    // Aimed elsewhere, then another line's pencil without « valider »: what was shown is kept.
    {
      const said = async () =>
        Number.parseInt(
          /: (\d+)° /.exec((await page.getAttribute(pencil("direction"), "aria-label")) ?? "")?.[1],
          10,
        );
      const was = await said();
      await tap(page, pencil("direction"));
      await page.waitForSelector(mapLine("direction"), { timeout: 5000 });
      await settle(page, 600);
      if (device === "phone")
        await page.evaluate(() => window.__map.panBy([-160, 40], { duration: 0 }));
      else {
        const b = await page.locator(hook("modifier.map-camera")).boundingBox();
        await page.mouse.click(b.x + b.width / 2 - 110, b.y + b.height / 2 + 60);
      }
      await settle(page, 600);
      const aimed = await said();
      await tap(page, pencil("height"));
      await settle(page);
      check(
        "another line's pencil keeps what the map's line shows, as « valider » does",
        aimed !== was &&
          (await said()) === aimed &&
          (await liClass(page, "direction")) === "chg" &&
          (await liClass(page, "height")) === "opn" &&
          (await footText(page))?.startsWith("1 modification"),
        `${was}° → ${aimed}° → ${await said()}°, ${await footText(page)}`,
      );
      deg = aimed;
      await page.keyboard.press("Escape");
      await settle(page);
    }
    // The position: the camera itself taken up over its point on the ground.
    await tap(page, pencil("position"));
    await page.waitForSelector(mapLine("position"), { timeout: 5000 });
    await settle(page, 800);
    await phoneOnMap("the position on the map");
    // Nothing touched, the map rests: it drew sixty frames a second while a place or a direction
    // was being chosen, a phone's battery with it.
    await page.waitForTimeout(1200);
    const frames = await page.evaluate(async () => {
      let n = 0;
      const count = () => n++;
      window.__map.on("render", count);
      await new Promise((r) => setTimeout(r, 1500));
      window.__map.off("render", count);
      return n;
    });
    check("the map rests while a place is being chosen, nothing touched", frames < 5, `${frames}`);
    /** The camera's point on the ground: on the screen, and the map's point drawn there. */
    const ground = () =>
      page.evaluate((sel) => {
        const m = window.__map;
        const r = document.querySelector(sel)?.getBoundingClientRect();
        if (!r) return null;
        const c = m.getContainer().getBoundingClientRect();
        const [x, y] = [r.left + r.width / 2, r.top + r.height / 2];
        return { x, y, at: m.unproject([x - c.left, y - c.top]).toArray() };
      }, pinTip);
    const fieldAt = () => page.evaluate(() => window.__fieldAt());
    const gap = (a, b) => (a && b ? Math.hypot(a.x - b.x, a.y - b.y) : Number.NaN);
    const taken = await ground();
    /** The camera is drawn by the draft alone: not by the tiles' layers nor their living twins,
     * even once the filters have set the map's paint again. */
    const oldSticker = () =>
      page.evaluate(async () => {
        const m = window.__map;
        m.setPaintProperty("portions", "line-color", "#123456");
        m.triggerRepaint();
        await new Promise((r) => {
          m.once("idle", r);
          setTimeout(r, 3000);
        });
        return m
          .getStyle()
          .layers.filter((l) => /^(cameras|camera-selected|camera-gone)(~live)?$/.test(l.id))
          .map((l) => [l.id, JSON.stringify(m.getPaintProperty(l.id, "icon-opacity") ?? null)]);
      });
    const hidden = await oldSticker();
    check(
      "the camera is taken up: over its point, its grey shape left where it stands, its old sticker gone",
      (await page.locator(hook("modifier.pin")).count()) === 1 &&
        (await page.locator(hook("modifier.ghost")).getAttribute("aria-label")) ===
          "Où elle est aujourd’hui" &&
        hidden.length >= 3 &&
        hidden.every(([, v]) => /^\["case",\["==",\["id"\],\d+\],0,1\]$/.test(v)),
      JSON.stringify(hidden),
    );
    check(
      "its new field starts from its point on the ground",
      gap(await fieldAt(), taken) < 2,
      JSON.stringify([await fieldAt(), taken]),
    );
    check(
      "not moved yet: « valider » waits, the focus on the camera, its name says how to move it",
      (await page.getAttribute(ok, "aria-disabled")) === "true" &&
        (await page.evaluate(() => document.activeElement?.dataset.go)) === "modifier.lift" &&
        ((await page.getAttribute(hook("modifier.lift"), "aria-label")) ?? "").includes("Flèches"),
    );
    const floating = () =>
      page.evaluate(
        (sel) =>
          document
            .querySelector(sel)
            .getAnimations({ subtree: true })
            .filter((a) => a.playState === "running").length,
        hook("modifier.pin"),
      );
    const moving = await floating();
    await page.emulateMedia({ reducedMotion: "reduce" });
    await settle(page, 100);
    const still = await floating();
    await page.emulateMedia({ reducedMotion: "no-preference" });
    check(
      "it floats, and is still when less motion is asked",
      moving > 0 && still === 0,
      `${moving} then ${still}`,
    );
    if (device === "phone") {
      // The map slides under the camera, which stays: a tap brings its point there, an arrow
      // steps the map.
      await page.evaluate(() => window.__map.panBy([23, -31], { duration: 0 }));
      await settle(page, 800);
      const slid = await ground();
      const aim = await page.evaluate(
        ([x, y]) => {
          const c = window.__map.getContainer().getBoundingClientRect();
          return window.__map.unproject([x - c.left, y - c.top]).toArray();
        },
        [slid.x + 60, slid.y - 50],
      );
      await page.touchscreen.tap(slid.x + 60, slid.y - 50);
      await settle(page, 800);
      const tapped = await ground();
      check(
        "a phone: the camera stays, the map slides under it; a tap brings its point there",
        gap(slid, taken) < 1 &&
          gap(tapped, taken) < 1 &&
          Math.hypot(tapped.at[0] - aim[0], tapped.at[1] - aim[1]) < 2e-6,
        JSON.stringify([taken, slid, tapped, aim]),
      );
    } else {
      // Held by its sticker, well above its point: it goes by the gesture, never to the pointer.
      await page.mouse.move(taken.x + 8, taken.y - 70);
      await page.mouse.down();
      const under = [];
      for (let i = 1; i <= 8; i++) {
        await page.mouse.move(taken.x + 8 + i * 9, taken.y - 70 - i * 6);
        await settle(page, 60);
        under.push(gap(await fieldAt(), await ground()));
      }
      const dragged = await ground();
      await page.mouse.up();
      check(
        "held by the mouse, the camera goes where the gesture goes",
        gap(dragged, { x: taken.x + 72, y: taken.y - 48 }) < 1,
        JSON.stringify([taken, dragged]),
      );
      check(
        "its field goes with it, from its point on the ground, at every step",
        under.every((d) => d < 2),
        under.map((d) => d.toFixed(1)).join(" "),
      );
      const view = await page.evaluate(() => window.__map.getCenter().toArray());
      await page.mouse.click(taken.x - 90, taken.y + 40);
      await settle(page, 600);
      const put = await ground();
      check(
        "a click on the map puts it there, the map still",
        gap(put, { x: taken.x - 90, y: taken.y + 40 }) < 1 &&
          (await page.evaluate(() => window.__map.getCenter().toArray())).join() === view.join(),
        JSON.stringify(put),
      );
    }
    // Frame after frame, on a long way back and forth: at none is the field elsewhere than at its
    // point (its new data drawn before their shift, it was thrown forward for one frame).
    await page.evaluate((tip) => window.__follow(tip), pinTip);
    if (device === "phone") {
      await page.evaluate(async () => {
        for (let i = 0; i < 300; i++) {
          const [x, y] = [Math.cos(i / 12) * 7, Math.sin(i / 9) * 4];
          window.__map.panBy([x, y], { duration: 0 });
          await new Promise((ok) => requestAnimationFrame(ok));
        }
      });
    } else {
      const from = await ground();
      const at = (i) => [from.x + 8 + Math.sin(i / 14) * 110, from.y - 40 + Math.sin(i / 9) * 50];
      await page.mouse.move(from.x + 8, from.y - 40);
      await page.mouse.down();
      for (let i = 0; i < 300; i++) {
        await page.mouse.move(...at(i));
        await settle(page, 12);
      }
      await page.mouse.move(from.x + 8, from.y - 40);
      await page.mouse.up();
    }
    await settle(page, 400);
    const { gaps, shown, unseen } = await page.evaluate(() => window.__gaps());
    const thrown = gaps.filter((d) => d > 2);
    check(
      "its field starts from its point at every frame of a long move",
      gaps.length > 60 && thrown.length === 0 && unseen > 0 && shown === 0,
      `${thrown.length} of ${gaps.length} frames off, ${Math.round(Math.max(0, ...thrown))} px at most; new data ${unseen} times out of sight, ${shown} in sight`,
    );
    // The arrows, right after a press on the map: a step of 8 px, 40 with Shift.
    const before = await ground();
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("Shift+ArrowUp");
    await settle(page, 800);
    const stepped = await ground();
    const wasAt = await page.evaluate((at) => {
      const c = window.__map.getContainer().getBoundingClientRect();
      const p = window.__map.project(at);
      return { x: c.left + p.x, y: c.top + p.y };
    }, before.at);
    check(
      "the arrows move it: 8 px left, 40 px up with Shift",
      gap({ x: stepped.x + 8, y: stepped.y + 40 }, wasAt) < 1,
      JSON.stringify([wasAt, stepped]),
    );
    check(
      "at rest its field is the one of its place",
      gap(await fieldAt(), stepped) < 2 &&
        String(
          await page.evaluate(() =>
            window.__map.getPaintProperty(`go-carte-field-3${window.__sheet()}`, "fill-translate"),
          ),
        ) === "0,0",
    );
    // The mode changed meanwhile: the streets take the new one's colours, and keep them after.
    const stray = () =>
      page.evaluate(() => {
        const known = new Set(Object.values(window.__palette()).flat());
        const c = JSON.stringify(window.__map.getPaintProperty("portions", "line-color"));
        return (c.match(/#[0-9a-f]{6}/gi) ?? []).filter((x) => !known.has(x));
      });
    const flip = () =>
      page.evaluate(() =>
        document.querySelector("[data-go='shell.mode'], [data-go='shell.menu.theme']").click(),
      );
    if (device === "wide") {
      await flip();
      await settle(page, 1200);
      const during = await stray();
      await flip();
      await settle(page, 1200);
      check(
        "the mode changed meanwhile: the streets in its colours",
        during.length === 0,
        during.join(),
      );
    }
    // The point drawn is the point sent.
    const centre = (await ground()).at;
    await tap(page, ok);
    await page.waitForSelector(mapLine("position"), { state: "detached", timeout: 5000 });
    await settle(page, 600);
    check(
      "« valider »: the move kept, « · à n m » on its line, the camera put down on its new place",
      (await liClass(page, "position")) === "chg" &&
        / · à\s\d+\sm/.test((await page.getAttribute(pencil("position"), "aria-label")) ?? "") &&
        (await page.locator(pinTip).isVisible()) &&
        Math.hypot(...(await ground()).at.map((v, i) => v - centre[i])) < 2e-6,
      String(await page.getAttribute(pencil("position"), "aria-label")),
    );
    check(
      "the draft on the map: its field from there, one camera, its grey shape where it stands",
      gap(await fieldAt(), await ground()) < 2 &&
        (await page.locator(hook("modifier.pin")).count()) === 1 &&
        (await page.locator(hook("modifier.ghost")).count()) === 1 &&
        (await oldSticker()).every(([, v]) => v !== "null"),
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
    // the move where the camera's point on the ground was drawn, the direction from there.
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
    // The point read on the screen is a rounded pixel's: the same point within 0.2 m.
    const near = (a, b) => Math.abs(a - b) < 2e-6;
    const same = (a, b) => {
      const [x, y] = [normal(a), b];
      const num = (k) => /^(from_)?(lon|lat)$/.test(k);
      const keys = [...new Set([...Object.keys(x), ...Object.keys(y)])];
      return keys.every((k) =>
        num(k) ? near(x[k], y[k]) : sorted({ v: x[k] }) === sorted({ v: y[k] }),
      );
    };
    check(
      "« envoyer » posts the draft's bodies: the move where the camera was drawn, the direction from there, the height",
      sent.length === want.length &&
        want.every((w) => sent.filter((b) => same(b, w)).length === 1) &&
        sent.every((b) => b.camera === CAM && b.uuid) &&
        new Set(sent.map((b) => b.batch)).size === 1,
      JSON.stringify(sent).slice(0, 300),
    );
    // What was sent stays drawn until the map has read it again.
    await page
      .waitForFunction((s) => !document.querySelector(s), hook("modifier.ghost"), { timeout: 8000 })
      .catch(() => {});
    check(
      "once sent: no camera put down, no grey shape, no foot",
      !(await page.locator(pinTip).isVisible()) &&
        (await page.locator(hook("modifier.ghost")).count()) === 0 &&
        (await page.locator(hook("modifier.foot")).count()) === 0,
    );
    // The points are played where it was put, not where it stood: one camera is seen, not two.
    const put = sent.find((b) => b.kind === "move");
    const played = await page
      .waitForSelector(hook("fiche.sent-sticker"), { timeout: 10000 })
      .then(() =>
        page.evaluate(
          ([lon, lat]) => {
            const r = document
              .querySelector("[data-go='fiche.sent-sticker']")
              .getBoundingClientRect();
            const p = window.__map.project([lon, lat]);
            return {
              off: Math.round(Math.hypot(r.left + r.width / 2 - p.x, r.top + r.height / 2 - p.y)),
              others: document.querySelectorAll(
                "[data-go='modifier.pin'], [data-go='modifier.map-camera']",
              ).length,
            };
          },
          [put.lon, put.lat],
        ),
      )
      .catch(() => null);
    check(
      "the points played on the camera at its new place, the only one drawn",
      played !== null && played.off <= 4 && played.others === 0,
      JSON.stringify(played),
    );
    check("no page error", errors.length === 0, errors.slice(0, 2).join("; "));
    await context.close();
  }
  if (device === "wide") {
    // The camera held: the wheel, the keyboard after the map is dragged, the map's edges.
    const api = {};
    const { context, page, errors } = await visit(`${APP}?cam=${CAM}${AT}`, { api });
    await fieldDrawn(page);
    await tap(page, pencil("position"));
    await page.waitForSelector(hook("modifier.map-ok"), { timeout: 5000 });
    await settle(page, 900);
    const pinTip = `${hook("modifier.pin")} ${hook("modifier.pin-tip")}`;
    /** The camera's point on the ground, on the screen and on the map; the map's centre. */
    const ground = () =>
      page.evaluate((sel) => {
        const m = window.__map;
        const r = document.querySelector(sel).getBoundingClientRect();
        const c = m.getContainer().getBoundingClientRect();
        const [x, y] = [r.left + r.width / 2, r.top + r.height / 2];
        return {
          x,
          y,
          at: m.unproject([x - c.left, y - c.top]).toArray(),
          centre: m.getCenter().toArray(),
        };
      }, pinTip);
    const gap = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
    const start = await ground();
    await page.mouse.move(start.x + 8, start.y - 70);
    await page.mouse.down();
    await page.mouse.move(start.x + 48, start.y - 50, { steps: 4 });
    await settle(page, 200);
    const held = await ground();
    const zoom = await page.evaluate(() => window.__map.getZoom());
    await page.mouse.wheel(0, -120);
    await settle(page, 900);
    const zoomed = await ground();
    const closer = (await page.evaluate(() => window.__map.getZoom())) - zoom;
    await page.mouse.move(start.x + 49, start.y - 50);
    await settle(page, 200);
    const after = await ground();
    check(
      "the wheel while it is held: the map zooms around its point, and the hand goes on without a jump",
      closer > 0.1 &&
        gap(held, zoomed) < 1 &&
        Math.hypot(held.at[0] - zoomed.at[0], held.at[1] - zoomed.at[1]) < 3e-6 &&
        gap(after, { x: zoomed.x + 1, y: zoomed.y }) < 1,
      JSON.stringify([closer, held, zoomed, after]),
    );
    await page.mouse.up();
    // The map dragged: the camera keeps the keyboard.
    await page.mouse.move(start.x - 200, start.y + 200);
    await page.mouse.down();
    await page.mouse.move(start.x - 120, start.y + 160, { steps: 5 });
    await settle(page, 100);
    await page.mouse.up();
    await settle(page, 700);
    const dragged = await ground();
    await page.keyboard.press("ArrowRight");
    await settle(page, 300);
    const stepped = await ground();
    check(
      "the map dragged: the arrows still move the camera, not the map",
      (await page.evaluate(() => document.activeElement?.dataset.go)) === "modifier.lift" &&
        gap(stepped, { x: dragged.x + 8, y: dragged.y }) < 1 &&
        stepped.centre.join() === dragged.centre.join(),
      JSON.stringify([dragged, stepped]),
    );
    // Carried to the top, and kept there: the map comes along, the camera wholly in view.
    await page.evaluate(() => window.__map.setZoom(19));
    await settle(page, 400);
    const low = await ground();
    const bar = await page.evaluate(
      () => document.querySelector("[data-go='shell.bar']").getBoundingClientRect().bottom,
    );
    await page.mouse.move(low.x, low.y - 70);
    await page.mouse.down();
    await page.mouse.move(low.x, bar + 30, { steps: 10 });
    await settle(page, 200);
    const edge = await ground();
    await settle(page, 900);
    const further = await ground();
    const sticker = await page.locator(hook("modifier.lift")).boundingBox();
    check(
      "carried to the top of the map and kept there: the map comes along, the camera in view",
      further.at[1] - edge.at[1] > 5e-5 && gap(edge, further) < 1 && sticker.y >= bar,
      JSON.stringify([edge, further, sticker.y, bar]),
    );
    // Farther than the rules allow, no field is given any more: the last one goes with it, whole,
    // its data brought along (drawn too far from their tiles, pieces of it are missing).
    api.tooFar = true;
    await page.mouse.move(low.x, bar + 5);
    await settle(page, 1800);
    const far = await page.evaluate(() => {
      const side = window.__sheet();
      const f = window.__map.querySourceFeatures(`go-carte-field${side}`);
      return {
        levels: [...new Set(f.map((x) => x.properties.lv))].sort().join(""),
        shift: window.__map.getPaintProperty(`go-carte-field-3${side}`, "fill-translate"),
      };
    });
    const gone = await ground();
    check(
      "farther than a field is given for: the last one still goes with it, whole",
      (gone.at[1] - further.at[1]) * 111320 > 30 &&
        far.levels === "123" &&
        Math.hypot(...far.shift) < 300,
      JSON.stringify([far, further.at, gone.at]),
    );
    api.tooFar = false;
    await page.mouse.up();
    await settle(page, 200);
    const left = await ground();
    await settle(page, 400);
    check(
      "let go there: the map stops",
      (await ground()).centre.join() === left.centre.join() &&
        Math.hypot(left.at[0] - gone.at[0]) < 1e-5,
      JSON.stringify([gone, left]),
    );
    // A click by the map's buttons: the camera, put there, would be under them.
    const buttons = await page.locator(hook("shell.controls")).boundingBox();
    const spot = { x: buttons.x - 12, y: buttons.y + buttons.height };
    const aimed = await page.evaluate(({ x, y }) => {
      const c = window.__map.getContainer().getBoundingClientRect();
      return window.__map.unproject([x - c.left, y - c.top]).toArray();
    }, spot);
    await page.mouse.click(spot.x, spot.y);
    await settle(page, 900);
    const put = await ground();
    const box = await page.locator(hook("modifier.lift")).boundingBox();
    check(
      "a click by the map's buttons: the camera on the point clicked, the map brings it out from under them",
      Math.hypot(put.at[0] - aimed[0], put.at[1] - aimed[1]) < 2e-6 &&
        (box.x + box.width <= buttons.x || box.y >= buttons.y + buttons.height),
      JSON.stringify([aimed, put, box, buttons]),
    );
    check("no page error", errors.length === 0, errors.slice(0, 2).join("; "));
    await context.close();
  }
  {
    // The map is painted otherwise while a line is answered on it: here the filter's table, which
    // marks the streets it keeps, comes meanwhile, and on a wide screen the mode changes. At the end the map is painted as when its page
    // is loaded, not as when the line was opened.
    let come = () => {};
    const table = new Promise((done) => {
      come = done;
    });
    const { context, page, errors } = await visit(`${APP}?qui=pub&cam=${CAM}${AT}`, {
      held: ["**/tiles/cameras.json*", table],
    });
    await fieldDrawn(page);
    const painted = () =>
      page.evaluate(() => {
        const m = window.__map;
        const zones = [1, 2, 3].flatMap((lv) => [
          [`field-${lv}`, "fill-pattern"],
          [`field-${lv}-line`, "line-color"],
          [`focus-zone-${lv}`, "fill-opacity"],
        ]);
        const read = [
          ...zones,
          ["streets", "line-opacity"],
          ["portions", "line-color"],
          ["portions", "line-opacity"],
          ["focus-streets", "line-opacity"],
          ["cameras", "icon-opacity"],
          ["camera-selected", "icon-opacity"],
          ["focus-labels", "icon-opacity"],
        ].map(([id, prop]) => [`${id} ${prop}`, m.getPaintProperty(id, prop) ?? null]);
        read.push(["cameras icon-image", m.getLayoutProperty("cameras", "icon-image")]);
        return Object.fromEntries(read.map(([k, v]) => [k, JSON.stringify(v)]));
      });
    const early = await painted();
    await tap(page, pencil("position"));
    await page.waitForSelector(hook("modifier.map-ok"), { timeout: 5000 });
    await settle(page, 900);
    const answered = page.waitForResponse("**/tiles/cameras.json*", { timeout: 10000 });
    come();
    await answered;
    if (device === "wide") await page.click(hook("shell.mode"));
    await settle(page, 1500);
    await tap(page, hook("modifier.map-back"));
    await settle(page, 1500);
    const end = await painted();
    await page.reload();
    await fieldDrawn(page);
    await settle(page, 2500);
    const anew = await painted();
    const off = Object.keys(anew).filter((k) => anew[k] !== end[k]);
    check(
      "a line answered on the map closed: the map painted as its page loaded again",
      off.length === 0 && Object.keys(anew).some((k) => anew[k] !== early[k]),
      off.join(", "),
    );
    check("no page error", errors.length === 0, errors.slice(0, 2).join("; "));
    await context.close();
  }
  {
    // A computer's Safari refuses more than 100 writes of the address in 10 s, by an exception:
    // the map taken along for seconds is one movement, its address written and the proposals
    // asked once, and the move goes on to its end. In both engines, with the mouse and the keys.
    const { context, page, errors } = await visit(`${APP}?cam=${CAM}#19/48.897281/2.238582`, {
      wide: true,
    });
    await fieldDrawn(page);
    let asked = 0;
    page.on("request", (r) => {
      if (new URL(r.url()).pathname === "/api/proposals") asked++;
    });
    await page.evaluate(() => {
      window.__count = { writes: 0, ends: 0 };
      for (const k of ["replaceState", "pushState"]) {
        const own = history[k].bind(history);
        history[k] = (...a) => {
          window.__count.writes++;
          own(...a);
        };
      }
      window.__map.on("moveend", () => window.__count.ends++);
    });
    const counted = async (from) => {
      const c = await page.evaluate(() => ({
        ...window.__count,
        lat: window.__map.getCenter().lat,
        hash: Number(location.hash.split("/")[1]),
      }));
      return {
        writes: c.writes - (from?.writes ?? 0),
        ends: c.ends - (from?.ends ?? 0),
        asked: asked - (from?.asked ?? 0),
        lat: c.lat,
        hash: c.hash,
      };
    };
    const totals = async () => ({ ...(await page.evaluate(() => window.__count)), asked });
    const once = (c) => c.writes === 1 && c.ends === 1 && c.asked === 1;
    const onPage = (c) => Math.abs(c.hash - c.lat) < 2e-5;
    await page.click(pencil("position"));
    await page.waitForSelector(hook("modifier.map-ok"), { timeout: 5000 });
    await settle(page, 1200);
    const at = await page.locator(hook("modifier.lift")).boundingBox();
    const [x, y] = [at.x + at.width / 2, at.y + at.height / 2];
    const bar = await page.locator(hook("shell.bar")).boundingBox();
    const start = { ...(await totals()), lat: (await counted()).lat };
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, bar.y + bar.height + 20, { steps: 8 });
    await settle(page, 4500);
    await page.mouse.up();
    await settle(page, 1200);
    const held = await counted(start);
    check(
      "the camera kept 4 s at the map's edge: one movement of the map, one address, one request",
      once(held) && onPage(held) && (held.lat - start.lat) * 111320 > 60,
      JSON.stringify([start, held]),
    );
    const before = { ...(await totals()), lat: held.lat };
    for (let i = 0; i < 140; i++) {
      await page.keyboard.down("ArrowUp");
      await settle(page, 25);
    }
    await page.keyboard.up("ArrowUp");
    await settle(page, 1200);
    const keyed = await counted(before);
    check(
      "an arrow held down till the map comes along: the same",
      once(keyed) && onPage(keyed) && (keyed.lat - before.lat) * 111320 > 60,
      JSON.stringify([before, keyed]),
    );
    // Back by its place (farther than the rules allow, « valider » is off), some 15 m from it.
    const near = await page.evaluate((c) => {
      window.__map.jumpTo({ center: c });
      const p = window.__map.project([c[0] + 0.0002, c[1]]);
      return { x: p.x, y: p.y + window.__map.getContainer().getBoundingClientRect().top };
    }, CAM_AT);
    await settle(page, 300);
    await page.mouse.click(near.x, near.y);
    await page.waitForSelector(`${hook("modifier.map-ok")}:not([aria-disabled='true'])`, {
      timeout: 8000,
    });
    await page.click(hook("modifier.map-ok"));
    await settle(page, 600);
    const kept = await page.locator(hook("modifier.send")).isEnabled();
    await page.click(hook("modifier.abandon"));
    await settle(page, 600);
    await page.click(hook("shell.close"));
    const closed = await page
      .waitForFunction(() => !document.querySelector("[data-go='fiche']"), null, { timeout: 5000 })
      .then(() => true)
      .catch(() => false);
    check(
      "then « valider » keeps the move, « abandonner » and « ✕ » answer",
      kept && closed && !(await page.evaluate(() => location.search.includes("cam="))),
      JSON.stringify([kept, closed]),
    );
    check("no page error", errors.length === 0, errors.slice(0, 2).join("; "));
    await context.close();
  }
  {
    // A camera whose direction nobody has surveyed (most of them), each field asked answered
    // 400 ms later: moved, validated, found again after a reload, it keeps its field whole.
    const { context, page, errors } = await visit(`${APP}?cam=${CAM}${AT}`, { fieldIn: 400 });
    await fieldDrawn(page);
    const map = () => page.evaluate(() => window.__field());
    const film = () => page.evaluate(() => window.__film());
    const cut = async (what, more = () => true) => {
      const frames = await page.evaluate(() => window.__cut());
      const bad = frames.filter((f) => !wholeField(f) || !more(f));
      check(
        `no direction, ${what}: its field whole at every frame`,
        frames.length > 5 && bad.length === 0,
        `${frames.length} frames, ${bad.length} without${bad.length ? `: ${JSON.stringify(bad[0])}` : ""}`,
      );
      return frames;
    };
    const mapLine = `${hook("modifier.line")}[data-line='position']`;
    await film();
    await tap(page, pencil("position"));
    await page.waitForSelector(mapLine, { timeout: 5000 });
    await settle(page, 900);
    await cut("the position opened", (f) => f.own === "whole" && f.streets === "own");
    await film();
    if (device === "phone") {
      for (let i = 0; i < 8; i++) {
        await page.evaluate(() => window.__map.panBy([9, -6], { duration: 0 }));
        await settle(page, 40);
      }
    } else {
      const b = await page.locator(hook("modifier.lift")).boundingBox();
      const [x, y] = [b.x + b.width / 2, b.y + b.height / 2];
      await page.mouse.move(x, y);
      await page.mouse.down();
      for (let i = 1; i <= 8; i++) {
        await page.mouse.move(x + 9 * i, y - 6 * i);
        await settle(page, 40);
      }
      await page.mouse.up();
    }
    await settle(page, 1000);
    const moved = await cut("moved");
    check(
      "no direction, moved: what its sheet showed is carried until the field of the place is there",
      moved.some((f) => f.own === "whole" && f.shift !== "0,0") && moved.at(-1).draft === "whole",
      JSON.stringify(moved.at(-1)),
    );
    check(
      "no direction, moved: the streets in its field at the new place",
      moved.at(-1).streets === "true",
      moved.at(-1).streets,
    );
    await film();
    await tap(page, hook("modifier.map-ok"));
    await page.waitForSelector(mapLine, { state: "detached", timeout: 5000 });
    await settle(page, 900);
    await cut("« valider »", (f) => f.draft === "whole");
    // Reloaded: the draft is found again, on the map as in the sheet.
    await page.reload();
    await page.waitForSelector(hook("modifier.pin"), { timeout: 20000 });
    await page
      .waitForFunction(() => window.__field().draft === "whole", null, { timeout: 8000 })
      .catch(() => {});
    await settle(page, 600);
    const again = await map();
    check(
      "no direction, reloaded: the draft's field on the map, whole, with its streets",
      wholeField(again) && again.draft === "whole" && again.streets === "true",
      JSON.stringify(again),
    );
    await tap(page, hook("modifier.abandon"));
    await settle(page, 600);
    const back = await map();
    check(
      "« abandonner »: the map's own field, its streets and its reaches are back where it stands",
      wholeField(back) &&
        back.own === "whole" &&
        back.shift === "0,0" &&
        back.streets === "own" &&
        back.reaches === "whole",
      JSON.stringify(back),
    );
    check("no page error", errors.length === 0, errors.slice(0, 2).join("; "));
    await context.close();
  }
  {
    // A move that does not leave: the map says what the sheet says, for as long as it waits.
    const api = {
      fails: "down",
    };
    const { context, page, errors, posts } = await visit(`${APP}?cam=${CAM}${AT}`, { api });
    await fieldDrawn(page);
    await tap(page, pencil("position"));
    await page.waitForSelector(hook("modifier.map-ok"), { timeout: 5000 });
    await settle(page, 700);
    await page.locator(hook("modifier.lift")).focus();
    for (let i = 0; i < 2; i++) await page.keyboard.press("Shift+ArrowUp");
    await settle(page, 700);
    await tap(page, hook("modifier.map-ok"));
    await page.waitForSelector(hook("modifier.map-ok"), { state: "detached", timeout: 5000 });
    /** What the map says of the camera: where it is drawn, its grey shape, « pas envoyée ». */
    const drawn = (mark = "modifier.pin") =>
      page.evaluate((mark) => {
        const m = window.__map;
        const box = (go) => document.querySelector(`[data-go='${go}']`)?.getBoundingClientRect();
        const c = m.getContainer().getBoundingClientRect();
        const p = box(mark);
        const at = p && m.unproject([p.left + p.width / 2 - c.left, p.top + p.height / 2 - c.top]);
        return {
          at: at ? at.toArray() : null,
          ghost: Boolean(box("modifier.ghost")),
          unsent: document.querySelector("[data-go='modifier.unsent']")?.textContent ?? "",
          field: window.__field(),
        };
      }, mark);
    await settle(page, 600); // it comes down on it
    const place = (await drawn()).at;
    const there = (d) => d.at !== null && Math.hypot(d.at[0] - place[0], d.at[1] - place[1]) < 4e-6;
    // Out of reach whole: its files too, what is needed is in the page already.
    const missed = [];
    await page.route("**/assets/**", (r) => {
      missed.push(new URL(r.request().url()).pathname);
      return r.abort();
    });
    await tap(page, hook("modifier.send"));
    await page.waitForSelector(hook("fiche.waiting"), { timeout: 10000 });
    await settle(page, 2500);
    const says = async (what) => {
      const d = await drawn();
      check(
        `${what}: the map keeps the new place, « pas envoyée », its field whole, its grey shape where it stood`,
        there(d) && d.ghost && d.unsent === "pas envoyée" && wholeField(d.field),
        JSON.stringify(d),
      );
    };
    await says("a move not sent (the site does not answer)");
    await tap(page, hook("shell.close"));
    await page.waitForSelector(hook("modifier.waiting"), { timeout: 4000 }).catch(() => {});
    await settle(page, 600);
    const offline = await drawn("modifier.waiting");
    check(
      "its sheet closed with no network: the move stays on the map, no file asked for",
      there(offline) && offline.ghost && offline.unsent === "pas envoyée" && !missed.length,
      JSON.stringify([offline, missed]),
    );
    await page.unroute("**/assets/**");
    if (await page.locator(hook("modifier.waiting")).count()) {
      await tap(page, hook("modifier.waiting"));
      await page.waitForSelector(hook("fiche.waiting"), { timeout: 10000 });
      await settle(page, 1200); // its requests answered before the page is loaded again
    }
    api.fails = [429, "daily_limit"];
    await page.reload();
    await page.waitForSelector(hook("fiche.waiting"), { timeout: 20000 });
    await page.waitForSelector(hook("modifier.pin"), { timeout: 10000 }).catch(() => {});
    await settle(page, 1500);
    await says("the day's limit reached, the page loaded again");
    // Its sheet closed: the same on the map, a press opens it again.
    await tap(page, hook("shell.close"));
    await page.waitForSelector(hook("modifier.waiting"), { timeout: 8000 }).catch(() => {});
    await settle(page, 600);
    const closed = await drawn("modifier.waiting");
    check(
      "its sheet closed: the move still on the map, « pas envoyée », its grey shape where it stood",
      there(closed) && closed.ghost && closed.unsent === "pas envoyée",
      JSON.stringify(closed),
    );
    await tap(page, hook("modifier.waiting"));
    await page.waitForSelector(hook("fiche.waiting"), { timeout: 10000 });
    await page.waitForSelector(hook("modifier.pin"), { timeout: 10000 }).catch(() => {});
    await settle(page, 600);
    await says("opened again from the map");
    check(
      "drawn once: the open sheet's alone",
      (await page.locator(hook("modifier.waiting")).count()) === 0 &&
        (await page.locator(hook("modifier.ghost")).count()) === 1,
    );
    // Sent at last: nothing left of it once the map has been asked again.
    api.fails = null;
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await page
      .waitForFunction((s) => !document.querySelector(s), hook("modifier.ghost"), {
        timeout: 12000,
      })
      .catch(() => {});
    const sent = await drawn();
    check(
      "sent at last: the draft's drawing gone, the move posted once",
      sent.at === null &&
        !sent.ghost &&
        sent.unsent === "" &&
        posts.filter((p) => p.body.kind === "move").length === 1,
      JSON.stringify([sent, posts.length]),
    );
    check("no page error", errors.length === 0, errors.slice(0, 2).join("; "));
    await context.close();
  }
  {
    // A refused send outlives the page; « toujours là ? » and a line sent, each taken back alone.
    const api = {
      fails: [422, "too_far"],
      camera: (posts) => {
        const undone = posts.filter((p) => p.path.endsWith("/undo")).map((p) => p.body.uuid);
        const uuids = posts
          .filter((p) => p.path === "/api/contributions" && !undone.includes(p.body.uuid))
          .map((p) => p.body.uuid);
        return uuids.length
          ? answer({
              pending_points: {
                points: 40,
                counts_on: null,
                waits: ["confirm"],
                uuids,
                undo: true,
              },
            })
          : null;
      },
    };
    const { context, page, errors, posts } = await visit(`${APP}?cam=${CAM}${AT}`, { api });
    const sendHeight = async () => {
      await tap(page, pencil("height"));
      await tap(page, choice("mount", "first"));
      await tap(page, hook("modifier.send"));
    };
    await sendHeight();
    await page.waitForSelector(hook("fiche.refused"), { timeout: 10000 });
    await page.reload();
    const said = await page
      .waitForSelector(hook("fiche.refused"), { timeout: 20000 })
      .then((e) => e.textContent())
      .catch(() => "");
    check(
      "a refused send, the page loaded again: why, and « reprendre », are still there",
      /refusé\s: c’est trop loin/.test(said ?? ""),
      said ?? "",
    );
    await page.waitForSelector(`${pencil("shape")}[href='#']`, { timeout: 20000 });
    await settle(page, 600);
    await tap(page, hook("fiche.refused-resume"));
    await settle(page);
    check(
      "« reprendre » after that: its answers back in the draft",
      (await footText(page))?.startsWith("1 modification") &&
        (await liClass(page, "height")) === "chg",
      String(await footText(page)),
    );
    const resumed = await page.evaluate((sel) => {
      const row = document.querySelector(sel);
      const r = row.getBoundingClientRect();
      const body = document.querySelector("[data-go='shell.panel-body']").getBoundingClientRect();
      const foot = document.querySelector(".go-foot").getBoundingClientRect().top;
      const whole = r.top >= body.top - 1 && r.bottom <= Math.min(foot, body.bottom) + 1;
      return { whole, focused: document.activeElement === row, top: r.top, bottom: r.bottom, foot };
    }, pencil("height"));
    check(
      "the line taken up again whole over the foot, the keyboard on its pencil",
      resumed.whole && resumed.focused,
      JSON.stringify(resumed),
    );
    await tap(page, hook("modifier.abandon"));
    await settle(page);
    // « oui », then a height, then « annuler » in the box over the lines.
    api.fails = null;
    await tap(page, hook("fiche.still-yes"));
    await page.waitForSelector(hook("fiche.still-undo"), { timeout: 10000 });
    await settle(page, 700);
    await sendHeight();
    await page.waitForSelector(hook("fiche.sent"), { state: "attached", timeout: 15000 });
    await page.waitForSelector(hook("fiche.pending-undo"), { timeout: 10000 });
    await tap(page, hook("fiche.pending-undo"));
    await settle(page, 1200);
    const uuidOf = (kind) => posts.find((p) => p.body.kind === kind)?.body.uuid;
    const undone = () =>
      posts.filter((p) => p.path === "/api/contributions/undo").map((p) => p.body.uuid);
    const first = {
      undone: undone(),
      foot: (await page.locator(hook("fiche.still-undo")).count()) === 1,
      sent: await page.locator(hook("fiche.sent")).count(),
      box: await page.locator(hook("fiche.pending-undo")).count(),
    };
    check(
      "« annuler » of the lines sent takes them back alone; the map's box goes at once, the foot still thanks",
      first.undone.join() === uuidOf("height") && first.foot && first.sent === 0 && first.box === 0,
      JSON.stringify([first, uuidOf("verify"), uuidOf("height")]),
    );
    await tap(page, hook("fiche.still-undo"));
    await settle(page, 1000);
    check(
      "the foot's « annuler » takes « oui » back, and asks again",
      undone().join() === [uuidOf("height"), uuidOf("verify")].join() &&
        (await page.locator(hook("fiche.still-yes")).isVisible()),
      undone().join(),
    );
    check("no page error", errors.length === 0, errors.slice(0, 2).join("; "));
    await context.close();
  }
  {
    // The camera kept where it is seen: a refused move taken up again after the map has gone
    // elsewhere, then the phone turned, with the draft and with the sheet alone.
    const api = { fails: [422, "too_far"] };
    const { context, page, errors } = await visit(`${APP}?cam=${CAM}${AT}`, { api });
    await fieldDrawn(page);
    await tap(page, pencil("position"));
    await page.waitForSelector(hook("modifier.map-ok"), { timeout: 5000 });
    await settle(page, 900);
    await page.locator(hook("modifier.lift")).focus();
    for (let i = 0; i < 2; i++) await page.keyboard.press("Shift+ArrowUp");
    await settle(page, 700);
    await tap(page, hook("modifier.map-ok"));
    await tap(page, hook("modifier.send"));
    await page.waitForSelector(hook("fiche.refused"), { timeout: 10000 });
    /** The camera's frame — the draft's, else the map's — whole on the free map. */
    const seen = () =>
      page.evaluate((at) => {
        const box = (e) => e.getBoundingClientRect();
        const map = box(window.__map.getContainer());
        const pin = document.querySelector("[data-go='modifier.pin'] [data-go='modifier.pin-tip']");
        const r = pin && box(pin);
        const q = window.__map.project(at);
        const p = r
          ? { x: r.left + r.width / 2, y: r.top + r.height / 2 }
          : { x: q.x + map.left, y: q.y + map.top };
        const frame = { left: p.x - 30, right: p.x + 30, top: p.y - 30, bottom: p.y + 30 };
        const under = [
          ...document.querySelectorAll(
            "[data-go='shell.bar'], [data-go='shell.panel'], [data-go-obstacle]",
          ),
        ]
          .filter((e) => {
            const b = box(e);
            return (
              b.width > 0 &&
              b.left < frame.right &&
              b.right > frame.left &&
              b.top < frame.bottom &&
              b.bottom > frame.top
            );
          })
          .map((e) => e.dataset.go);
        const out =
          frame.left < 0 || frame.right > innerWidth || frame.top < 0 || frame.bottom > innerHeight;
        return { draft: Boolean(pin), at: [Math.round(p.x), Math.round(p.y)], under, out };
      }, CAM_AT);
    const whole = async (what, draft) => {
      const v = await seen();
      check(
        `${what}: the camera whole in the free part of the map`,
        v.draft === draft && !v.out && v.under.length === 0,
        JSON.stringify(v),
      );
    };
    await page.evaluate(() => window.__map.panBy([-150, 600], { duration: 0 }));
    await settle(page, 300);
    await tap(page, hook("fiche.refused-resume"));
    await page.waitForSelector(hook("modifier.pin"), { timeout: 8000 });
    await settle(page, 1800);
    await whole("a refused move taken up again, the map elsewhere", true);
    // From some streets away, the tile of its own kept by the map, which says nothing when it is
    // back in view: they are lit all the same.
    const lit = () =>
      page.evaluate(() => {
        const m = window.__map;
        const id = "go-carte-streets";
        return m.getSource(id) && m.getPaintProperty(id, "line-opacity") === 1
          ? m.querySourceFeatures(id).length
          : 0;
      });
    const near = await lit();
    await tap(page, hook("modifier.send"));
    await page.waitForSelector(hook("fiche.refused"), { timeout: 10000 });
    await page.evaluate(([x, y]) => window.__map.jumpTo({ center: [x + 0.004, y] }), CAM_AT);
    await settle(page, 1200);
    await tap(page, hook("fiche.refused-resume"));
    await page.waitForSelector(hook("modifier.pin"), { timeout: 8000 });
    await settle(page, 2500);
    await whole("a refused move taken up again from some streets away", true);
    const far = await lit();
    check(
      "and the streets in its field lit",
      near > 0 && far > 0,
      `${near} near, ${far} from there`,
    );
    if (device === "phone") {
      const turn = async (width, height) => {
        await page.setViewportSize({ width, height });
        await settle(page, 1500);
      };
      await turn(844, 390);
      await whole("the phone turned on a draft", true);
      await turn(390, 844);
      await whole("and turned back", true);
      await tap(page, hook("modifier.abandon"));
      await settle(page, 900);
      await turn(844, 390);
      await whole("the phone turned on the sheet alone", false);
    }
    check("no page error", errors.length === 0, errors.slice(0, 2).join("; "));
    await context.close();
  }
  {
    // What the screen shows is what leaves: « envoyer » with a line still open on the map, on what
    // « valider » would keep, and on what it refuses. A direction somebody answered (90°) since the
    // tiles were built, which say another.
    const aimed = answer();
    aimed.lines.direction = { value: 90, status: "surveyed", changed: true };
    const { context, page, errors, posts } = await visit(
      `${APP}?cam=${CAM}#19/48.897281/2.238582`,
      {
        camera: aimed,
      },
    );
    await fieldDrawn(page);
    const sent = () => posts.filter((p) => p.path === "/api/contributions").map((p) => p.body);
    const send = async (n) => {
      const before = sent().length;
      await tap(page, hook("modifier.send"));
      for (let i = 0; i < 30 && sent().length < before + n; i++) await settle(page, 100);
      await settle(page, 600);
      return sent().slice(before);
    };
    const off = () => page.getAttribute(hook("modifier.send"), "aria-disabled");
    const go = async (key, n) => {
      const what = await page.evaluate(() => document.activeElement?.dataset.go);
      if (!/^modifier\.(lift|target)$/.test(what ?? ""))
        await page.locator(`${hook("modifier.lift")}, ${hook("modifier.target")}`).focus();
      for (let i = 0; i < n; i++) await page.keyboard.press(key);
      await settle(page, 700);
    };
    const open = async (info) => {
      await tap(page, pencil(info));
      await page.waitForSelector(hook("modifier.map-ok"), { timeout: 5000 });
      await settle(page, 900);
    };
    const ground = () =>
      page.evaluate(() => {
        const m = window.__map;
        const r = document.querySelector("[data-go='modifier.pin-tip']").getBoundingClientRect();
        const c = m.getContainer().getBoundingClientRect();
        return m.unproject([r.left + r.width / 2 - c.left, r.top + r.height / 2 - c.top]).toArray();
      });
    // The direction's line opened: the target stands along the one it has. The map moved by a mouse
    // under it, nothing is aimed; another line answered leaves alone.
    await tap(page, pencil("tilt"));
    await page.waitForSelector(choice("tilt", "slight"), { timeout: 5000 });
    await tap(page, choice("tilt", "slight"));
    await open("direction");
    if (device === "wide") {
      const b = await page.locator(hook("modifier.map-camera")).boundingBox();
      await page.mouse.move(b.x - 150, b.y - 120);
      await page.mouse.down();
      await page.mouse.move(b.x - 90, b.y - 160, { steps: 5 });
      await page.mouse.up();
      await settle(page, 500);
    }
    const has = (await page.textContent(`${line("direction")} .v`))?.trim();
    check(
      "the direction's line opens on the one the sheet says, not the tiles'",
      has === "90° est",
      has,
    );
    const one = await footText(page);
    const tilt = await send(1);
    check(
      "the direction's line open on the one it has, never aimed: it is no answer",
      /^1 modification/.test(one ?? "") && tilt.map((b) => b.kind).join() === "tilt",
      `${one}: ${tilt.map((b) => b.kind).join()}`,
    );
    const played = await page.locator(hook("fiche.sent")).count();
    await open("position");
    check(
      "a line opened as the last send's points still play: they give way to it",
      played === 1 && (await page.locator(hook("fiche.sent")).count()) === 0,
      `${played} then ${await page.locator(hook("fiche.sent")).count()}`,
    );
    check(
      "the camera taken up, not moved: nothing to send",
      (await off()) === "true" && !(await footText(page)),
      `${await off()} ${await footText(page)}`,
    );
    await go("Shift+ArrowUp", 16);
    const before = sent().length;
    await tap(page, hook("modifier.send")).catch(() => {});
    await settle(page, 600);
    check(
      "put too far, alone: nothing to send, the line says why",
      (await off()) === "true" &&
        sent().length === before &&
        /50/.test((await page.textContent(hook("modifier.map-status"))) ?? ""),
      `${await off()} ${await page.textContent(hook("modifier.map-status"))}`,
    );
    await page.keyboard.press("Escape");
    await settle(page);
    await tap(page, pencil("height"));
    await page.waitForSelector(choice("mount", "first"), { timeout: 5000 });
    await tap(page, choice("mount", "first"));
    await open("position");
    await go("Shift+ArrowUp", 16);
    await page.locator(hook("modifier.send")).focus();
    await tap(page, hook("modifier.send"));
    await settle(page, 600);
    check(
      "put too far, another line answered: nothing leaves, the line open and why, the focus on the camera",
      sent().length === before &&
        (await page.locator(hook("modifier.map-ok")).count()) === 1 &&
        /50/.test((await page.textContent(hook("modifier.map-status"))) ?? "") &&
        (await page.evaluate(() => document.activeElement?.dataset.go)) === "modifier.lift",
      `${sent().length - before} sent, ${await page.evaluate(() => document.activeElement?.dataset.go)}`,
    );
    await go("Shift+ArrowDown", 12);
    const at = await ground();
    const two = await footText(page);
    const both = await send(2);
    const move = both.find((b) => b.kind === "move");
    check(
      "put elsewhere, not validated: the foot counts it, « envoyer » sends the point drawn, the rest with it",
      /^2 modifications/.test(two ?? "") &&
        both.length === 2 &&
        !!move &&
        Math.hypot((move.lon - at[0]) * 73000, (move.lat - at[1]) * 111320) < 0.05,
      `${two}: ${both.map((b) => b.kind).join()} ${JSON.stringify(at)} ${JSON.stringify([move?.lon, move?.lat])}`,
    );
    await open("direction");
    await go("Shift+ArrowDown", 5);
    const said = (await page.textContent(`${line("direction")} .v`))?.trim();
    const third = await footText(page);
    const [direction] = await send(1);
    check(
      "a direction aimed, not validated: counted, and the one shown is sent",
      /^1 modification/.test(third ?? "") &&
        direction?.kind === "direction" &&
        direction.direction !== 90 &&
        said?.startsWith(`${direction.direction}°`),
      `${third}: ${said} ${direction?.direction}`,
    );
    check("no page error", errors.length === 0, errors.slice(0, 2).join("; "));
    await context.close();
  }
  {
    // A move refused, taken up again with the map elsewhere; then left on the device, the page
    // loaded again as the network comes back; then, on the map, taken back from its sheet.
    const moveOf = (posts) => {
      const undone = posts.filter((p) => p.path.endsWith("/undo")).map((p) => p.body.uuid);
      return posts.find(
        (p) =>
          p.path === "/api/contributions" &&
          p.body.kind === "move" &&
          !undone.includes(p.body.uuid),
      )?.body;
    };
    const api = {
      fails: [422, "too_far"],
      camera: (posts) => {
        const m = moveOf(posts);
        if (!m) return null;
        const a = answer({
          moved: true,
          pending_points: {
            points: 9,
            lines: ["position"],
            counts_on: null,
            waits: ["confirm"],
            uuids: [m.uuid],
            undo: true,
          },
        });
        a.lines.position = { value: [m.lon, m.lat], status: "surveyed", changed: true };
        a.points.position = 0;
        return a;
      },
      // The living layer: the camera where the move has put it, its field there.
      live: (posts) => {
        const m = moveOf(posts);
        const at = [m?.lon, m?.lat];
        return {
          type: "FeatureCollection",
          features: m
            ? [
                {
                  type: "Feature",
                  geometry: { type: "Point", coordinates: at },
                  properties: {
                    c: CAM,
                    k: "dome",
                    added: false,
                    moved: true,
                    reshaped: false,
                    removed: false,
                    name: "Méduse Essai",
                    from: CAM_AT,
                    bands: bandsAround(at),
                  },
                },
              ]
            : [],
        };
      },
    };
    const { context, page, errors, posts } = await visit(`${APP}?cam=${CAM}${AT}`, { api });
    await fieldDrawn(page);
    const place = async () => (await page.textContent(`${line("position")} .v`))?.trim();
    const streets = () =>
      page.evaluate(() => JSON.stringify(window.__map.getFilter("focus-streets")));
    const own = await streets();
    await tap(page, pencil("position"));
    await page.waitForSelector(hook("modifier.map-ok"), { timeout: 5000 });
    await settle(page, 900);
    await page.locator(hook("modifier.lift")).focus();
    for (let i = 0; i < 4; i++) await page.keyboard.press("Shift+ArrowUp");
    await settle(page, 700);
    await tap(page, hook("modifier.map-ok"));
    await settle(page, 600);
    const put = await place();
    await tap(page, hook("modifier.send"));
    await page.waitForSelector(hook("fiche.refused-resume"), { timeout: 10000 });
    await page.evaluate(() => {
      const c = window.__map.getCenter();
      window.__map.jumpTo({ center: [c.lng + 0.004, c.lat + 0.002] });
    });
    await settle(page, 1500);
    await tap(page, hook("fiche.refused-resume"));
    await settle(page, 2500);
    const again = await place();
    check(
      "a refused move taken up again, the map elsewhere: its line says the same street",
      !!put && !/sans rue|…/.test(put) && again === put,
      `${put} / ${again}`,
    );
    api.fails = "down";
    await tap(page, hook("modifier.send"));
    await page.waitForSelector(hook("fiche.waiting"), { timeout: 10000 });
    api.fails = null;
    await page.reload();
    for (let i = 0; i < 200 && !moveOf(posts); i++) await settle(page, 100);
    await page.waitForSelector(hook("fiche.pending-undo"), { timeout: 8000 }).catch(() => {});
    await settle(page, 1500);
    check(
      "a move left on the device, the page loaded again with the network: once it has left, its sheet says so, « annuler » there",
      !!moveOf(posts) &&
        (await page.locator(hook("fiche.pending-undo")).isVisible()) &&
        !/\+/.test((await page.textContent(line("position"))) ?? "+") &&
        !(await page.locator(hook("fiche.still-yes")).isVisible()),
      `${!!moveOf(posts)} ${await page.textContent(line("position"))}`,
    );
    // Opened as the living layer has it, then taken back.
    await page.reload();
    await page.waitForSelector(hook("fiche.pending-undo"), { timeout: 20000 });
    await page.waitForFunction(() => window.__map?.loaded(), null, { timeout: 30000 });
    await settle(page, 1500);
    const moved = await streets();
    await tap(page, hook("fiche.pending-undo"));
    await settle(page, 3500);
    const back = await streets();
    check(
      "a camera opened already moved, its move taken back: its own streets again",
      moved !== own && back === own,
      `${own} / ${moved} / ${back}`,
    );
    check("no page error", errors.length === 0, errors.slice(0, 2).join("; "));
    await context.close();
  }
  // A tablet held upright, or a page zoomed to 200 %: the panel is 384 px (--panel-w).
  // « envoyer » left it, and the tilts' words touched their tiles' borders.
  for (const width of [620, 768]) {
    const { context, page, errors } = await visit(`${APP}?cam=${CAM}${AT}`, { wide: true });
    await page.setViewportSize({ width, height: 1024 });
    await settle(page);
    await page.click(pencil("height"));
    // Its last choice, the height's (one line is open at a time).
    await page.locator(hook("modifier.choice")).last().click();
    await page.click(pencil("tilt"));
    await settle(page, 500);
    const fit = await page.evaluate(() => {
      const pan = document.querySelector("[data-go='shell.panel']").getBoundingClientRect();
      const out = [...document.querySelectorAll("[data-go^='modifier.'][href]")]
        .filter((e) => ["modifier.abandon", "modifier.send"].includes(e.dataset.go))
        .filter((e) => {
          const r = e.getBoundingClientRect();
          return r.left < pan.left || r.right > pan.right + 0.5;
        })
        .map((e) => e.dataset.go);
      // How near the nearest word of a tile comes to its border.
      const margins = [...document.querySelectorAll(".go-modifier .ops.tl button")].map((b) => {
        const range = document.createRange();
        range.selectNodeContents(b);
        const words = [...range.getClientRects()].filter((q) => q.width);
        const tile = b.getBoundingClientRect();
        return Math.min(...words.map((q) => Math.min(q.left - tile.left, tile.right - q.right)));
      });
      return { out, margins, panel: Math.round(pan.width) };
    });
    check(
      `a ${width} px window: « abandonner » and « envoyer » inside the ${fit.panel} px panel`,
      fit.out.length === 0,
      fit.out.join(", "),
    );
    check(
      `a ${width} px window: no tilt's word on its tile's border`,
      fit.margins.length === 4 && Math.min(...fit.margins) >= 3,
      fit.margins.map((m) => m.toFixed(1)).join(" "),
    );
    for (const size of [width, 1440]) {
      await page.setViewportSize({ width: size, height: 900 });
      await settle(page, 800);
      const big = await outWithTextDoubled(page, ".go-modifier-foot");
      check(
        `${size} px, the text alone doubled: the edit's foot on screen`,
        !big.length,
        big.join(),
      );
    }
    check("no page error", errors.length === 0, errors.slice(0, 2).join("; "));
    await context.close();
  }
} catch (e) {
  check("ran to the end", false, String(e).split("\n").slice(0, 14).join(" | "));
} finally {
  await browser.close();
  server.kill();
}
const failed = checks.filter((c) => !c.ok);
console.log(`${checks.length - failed.length}/${checks.length} ok`);
process.exit(failed.length ? 1 : 0);

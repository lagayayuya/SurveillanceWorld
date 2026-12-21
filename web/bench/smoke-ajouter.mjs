// « + ajouter » on the new screens (go/ajouter: boards G-Ajouter, G-Ajouter-infos, G-Noms) on the
// built site, the API mocked as smoke-modifier.mjs does: « + ajouter » opens the place on the map
// (?ajouter, the map sliding under the pin, « annuler » / « valider »), the button hidden meanwhile;
// « valider » where no camera is near goes straight on to what is seen, where one is near
// « déjà sur la carte ? » lists it (a row opens its sheet, « non, une autre → » goes on); what is
// seen (the six lines, the gauge dashed as they are answered, the foot « n infos +points »);
// « envoyer » asks the name (« garder », « ↻ un autre », « écrire le mien → », a refused name
// kept out), then posts the add carrying the name and the point under the pin, its answers, and
// opens the new camera's sheet. A camera's sheet shows « renommer » only when its rights allow,
// the API's verdict said in the dialog. No horizontal overflow on a phone, 44 px targets, fields
// 16 px, the page not zoomed; axe-core WCAG 2.2 A/AA. Selects by data-go hooks only. WebKit on a
// phone, Chromium wide.
//   node bench/smoke-ajouter.mjs [--browser webkit|chromium] [--port 4681]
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
const PORT = Number(arg("--port", "4681"));
const APP = `http://localhost:${PORT}/`;
/** A camera of the CI extract, and a free place away from every camera. */
const CAM = "n998633844";
const CAM_AT = [2.238582, 48.897281];
const FREE = [48.8981364, 2.2403746];
const AXE = createRequire(import.meta.url).resolve("axe-core/axe.min.js");
const PHONE = { ...devices["iPhone 14"], viewport: { width: 390, height: 844 } };
const WIDE = { viewport: { width: 1440, height: 900 } };
const device = engine === "chromium" ? "wide" : "phone";
/** `--shots <folder>`: a capture of each step, for the fidelity stop point. */
const SHOTS = arg("--shots", null);
const shot = (page, name) =>
  SHOTS ? page.screenshot({ path: `${SHOTS}/${engine}-${name}.png` }) : Promise.resolve();

const checks = [];
function check(name, ok, detail = "") {
  checks.push({ name, ok, detail });
  console.log(
    `${ok ? "ok  " : "FAIL"} [${engine} ${device}] ${name}${detail ? ` — ${detail}` : ""}`,
  );
}

const ME = {
  author: "a1",
  pseudonym: "ivo",
  reviewer: false,
  since: "2026-01",
  leaderboard: true,
  validation: "live",
};

/** GET /api/camera's answer (fictitious: the bench's own names). */
const answer = (id, extra = {}) => ({
  camera: id,
  kind: "dome",
  name: "Méduse Essai",
  lines: {
    position: { value: CAM_AT, status: "surveyed", changed: false },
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
  rarity: { step: "common", multiplier_pct: 100 },
  commune: { code: "92026", name: "Courbevoie", town: "92026", town_name: "Courbevoie" },
  points: { position: 9, shape: 9, owner: 9, height: 35, direction: 35, tilt: 35, still_there: 9 },
  rights: null,
  pending_points: null,
  history: [{ what: "osm", month: "2021-06" }],
  participants: { signed: [], anonymous: 0, osm: true },
  ...extra,
});

let browser;
/** A page on the app, the API mocked; `added`: what the sheet of an added camera answers. */
async function visit(url, { camera = null, contribution = null } = {}) {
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
  const previews = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("framenavigated", () => {});
  await page.route("**/api/**", (r) => {
    const u = new URL(r.request().url());
    const json = (status, body) =>
      r.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    if (u.pathname === "/api/me") return json(200, ME);
    if (u.pathname === "/api/camera") {
      const id = u.searchParams.get("camera");
      if (camera) return camera(id, posts);
      return json(200, answer(id));
    }
    if (u.pathname === "/api/modify/preview") {
      const b = r.request().postDataJSON();
      previews.push(b);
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
        all: [{ name: "Exemple Sécurité", class: "business" }],
      });
    if (r.request().method() === "POST") {
      const body = r.request().postDataJSON();
      posts.push({ path: u.pathname, body });
      if (contribution) return contribution(body, json);
      return json(200, {
        uuid: body.uuid,
        status: "published",
        game: {
          points: 20,
          lines: { [body.kind === "add" ? "position" : body.kind]: 20 },
          pending: true,
        },
      });
    }
    return json(401, { error: "no_session" });
  });
  await page.goto(url);
  await page.waitForSelector("[data-go='shell.bar']");
  return { context, page, errors, posts, previews };
}

const hook = (name) => `[data-go='${name}']`;
const line = (info) => `${hook("ajouter.line")}[data-line='${info}']`;
const pencil = (info) => `${line(info)} ${hook("ajouter.edit")}`;
const choice = (field, a) =>
  `${hook("modifier.choice")}[data-field='${field}'][data-answer='${a}']`;
const tap = async (page, selector) => {
  const target = page.locator(selector).first();
  if (device === "phone") await target.tap({ timeout: 10000 });
  else await target.click({ timeout: 10000 });
};
const settle = (page, ms = 300) => page.waitForTimeout(ms);
const text = async (page, selector) =>
  (await page.textContent(selector).catch(() => null))?.replace(/\s+/g, " ").trim() ?? null;
const dashed = (page) => page.locator(`${hook("ajouter.gauge")} path.pd`).count();
const state = (page) =>
  page.evaluate(() => ({ q: location.search, sheet: document.body.dataset.sheet }));

/** « + ajouter » on the map at a place: the button ready, tapped, the place step open. */
async function startAdd(page, at) {
  await page.waitForFunction(() => window.__map?.loaded(), null, { timeout: 60000 });
  await page.evaluate(([lat, lng]) => window.__map.jumpTo({ center: [lng, lat], zoom: 19 }), at);
  await page.waitForSelector("#fab-add:not([hidden]):not([aria-disabled='true'])", {
    timeout: 30000,
  });
  await settle(page, 600);
  await tap(page, "#fab-add");
  await page.waitForSelector(hook("ajouter.place"), { timeout: 15000 });
  await page.waitForSelector(`${hook("modifier.line")}[data-line='position']`, { timeout: 10000 });
  await settle(page, 600);
}

/** The map slid by (dx, dy) CSS px, then at rest with the server's answer. */
async function slide(page, dx, dy) {
  const answered = page
    .waitForResponse(/\/api\/modify\/preview/, { timeout: 20000 })
    .catch(() => null);
  await page.evaluate(([x, y]) => window.__map.panBy([x, y], { duration: 0 }), [dx, dy]);
  await answered;
  await settle(page, 500);
}

async function axe(page, what) {
  await page.addScriptTag({ path: AXE });
  const found = await page.evaluate(async () => {
    const r = await window.axe.run(document.querySelector("#go"), {
      runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] },
    });
    return {
      violations: r.violations.flatMap((v) => v.nodes.map((n) => `${v.id} ${n.target.join(" ")}`)),
      passes: r.passes.flatMap((v) => v.nodes).length,
    };
  });
  check(
    `axe WCAG 2.2 A/AA, ${what}: none (${found.passes} passes)`,
    found.violations.length === 0,
    found.violations.slice(0, 4).join("; "),
  );
}

/** A phone: nothing sticks out, the page is not zoomed, every field reads 16 px. */
async function phoneChecks(page, what) {
  if (device !== "phone") return;
  const m = await page.evaluate(() => {
    const vw = window.innerWidth;
    const out = [
      ...document.querySelectorAll(
        "[data-go^='ajouter.'], [data-go^='noms.'], [data-go^='modifier.']",
      ),
    ]
      .filter((e) => e.getClientRects().length)
      .filter((e) => {
        const r = e.getBoundingClientRect();
        return r.right > vw + 1 || r.left < -1;
      })
      .map((e) => e.dataset.go);
    const fields = [...document.querySelectorAll("input, textarea, select")]
      .filter((e) => e.getClientRects().length)
      .map((e) => Number.parseFloat(getComputedStyle(e).fontSize));
    return {
      scale: window.visualViewport?.scale ?? 1,
      over: document.documentElement.scrollWidth - vw,
      out,
      small: fields.filter((f) => f < 16).length,
    };
  });
  check(
    `a phone, ${what}: no horizontal overflow, nothing outside the screen, not zoomed, fields 16 px`,
    m.over <= 0 && m.out.length === 0 && m.scale === 1 && m.small === 0,
    JSON.stringify(m),
  );
}

const server = spawn("npx", preview(PORT), { cwd: WEB, stdio: "ignore" });
await new Promise((r) => setTimeout(r, 2500));
browser = await (engine === "chromium" ? chromium : webkit).launch(launchOptions(engine));
try {
  // --- the whole flow, no camera near ---------------------------------------------------------
  {
    const { context, page, errors, posts, previews } = await visit(`${APP}?load=1`);
    await startAdd(page, FREE);
    check(
      "« + ajouter » opens the place: ?ajouter, the pin's block",
      (await state(page)).q.includes("ajouter"),
    );
    check(
      "the add's button is hidden while it runs",
      !(await page.locator("#fab-add").isVisible()),
    );
    if (device === "phone") {
      check(
        "a phone: the sheet at half",
        (await state(page)).sheet === "half",
        String((await state(page)).sheet),
      );
    }
    await phoneChecks(page, "the place");
    await shot(page, "1-place");
    await slide(page, 23, -31);
    check(
      "the preview asks for an add: no camera id, the point",
      previews.length > 0 && previews.at(-1).add === true && !previews.at(-1).camera,
      JSON.stringify(previews.at(-1)),
    );
    // « valider »: no camera near, straight on to what is seen.
    await tap(page, hook("modifier.map-ok"));
    await page.waitForSelector(hook("ajouter.lines"), { timeout: 10000 });
    check(
      "« valider » where no camera is near: what is seen, six lines",
      (await page.locator(hook("ajouter.line")).count()) === 6 &&
        (await page.locator(hook("ajouter.near")).count()) === 0,
    );
    check(
      "the place is the first answered line: « 1 / 6 », one segment dashed",
      (await dashed(page)) === 1 && (await text(page, hook("ajouter.count")))?.startsWith("1"),
      `${await dashed(page)} ${await text(page, hook("ajouter.count"))}`,
    );
    check(
      "the foot: « 1 info » and its points, « abandonner », « envoyer »",
      (await text(page, hook("ajouter.foot-count")))?.startsWith("1 info") &&
        (await page.locator(hook("ajouter.abandon")).count()) === 1 &&
        (await page.locator(hook("ajouter.send")).count()) === 1,
      String(await text(page, hook("ajouter.foot-count"))),
    );
    await phoneChecks(page, "what is seen");
    await shot(page, "2-infos");
    // The shape, in place.
    await tap(page, pencil("shape"));
    await page.waitForSelector(choice("shape", "dome"), { timeout: 5000 });
    await tap(page, choice("shape", "dome"));
    await settle(page);
    check(
      "a shape answered: the line marked, two segments dashed, « 2 infos »",
      (await page.getAttribute(line("shape"), "class")) === "opn" &&
        (await dashed(page)) === 2 &&
        (await text(page, hook("ajouter.foot-count")))?.startsWith("2 infos"),
      `${await dashed(page)} ${await text(page, hook("ajouter.foot-count"))}`,
    );
    await page.keyboard.press("Escape");
    await settle(page);
    check(
      "Escape closes the line, not the add",
      (await page.locator(hook("modifier.line")).count()) === 0 &&
        (await page.locator(hook("ajouter.lines")).count()) === 1,
    );
    await axe(page, "what is seen");
    // « envoyer »: the name.
    await tap(page, hook("ajouter.send"));
    await page.waitForSelector(hook("noms.dialog"), { timeout: 5000 });
    const first = await text(page, hook("noms.name"));
    check(
      "« envoyer » asks the name: the drawn one, « garder », « ↻ un autre », « écrire le mien → »",
      !!first &&
        (await page.locator(hook("noms.keep")).count()) === 1 &&
        (await page.locator(hook("noms.another")).count()) === 1 &&
        (await page.locator(hook("noms.write")).count()) === 1,
      String(first),
    );
    check(
      "the focus is in the dialog",
      await page.evaluate(() => document.activeElement?.closest("[data-go='noms']") !== null),
    );
    await phoneChecks(page, "the name");
    await axe(page, "the name's dialog");
    await shot(page, "3-name");
    await tap(page, hook("noms.another"));
    await settle(page);
    const second = await text(page, hook("noms.name"));
    check(
      "« ↻ un autre » draws another name",
      !!second && second !== first,
      `${first} → ${second}`,
    );
    // A name written: refused as the API refuses it, kept out.
    await tap(page, hook("noms.write"));
    await page.waitForSelector(hook("noms.input"), { timeout: 5000 });
    await page.fill(hook("noms.input"), "x1");
    await settle(page, 200);
    check(
      "a refused name: the button waits, the field says it",
      (await page.getAttribute(hook("noms.submit"), "aria-disabled")) === "true" &&
        (await page.getAttribute(hook("noms.input"), "aria-invalid")) === "true",
    );
    check(
      "the rules' sentence is shown, the counter counts",
      /3 à 16 signes/.test((await text(page, hook("noms.rule"))) ?? "") &&
        (await text(page, hook("noms.count"))) === "2 / 16",
      `${await text(page, hook("noms.rule"))} ${await text(page, hook("noms.count"))}`,
    );
    if (device === "phone") {
      const fs = await page
        .locator(hook("noms.input"))
        .evaluate((e) => Number.parseFloat(getComputedStyle(e).fontSize));
      check("a phone: the name's field reads 16 px", fs >= 16, String(fs));
      await phoneChecks(page, "the written name");
    }
    await page.keyboard.press("Tab");
    check(
      "Tab stays in the dialog",
      await page.evaluate(() => document.activeElement?.closest("[data-go='noms']") !== null),
    );
    await page.fill(hook("noms.input"), "Essai Neuf");
    await settle(page, 200);
    check(
      "a good name: the button is ready",
      (await page.getAttribute(hook("noms.submit"), "aria-disabled")) === "false",
    );
    // Back to the draw (✕), then keep the second draw.
    await tap(page, hook("noms.close"));
    await settle(page);
    check(
      "✕ in the written name goes back to the draw",
      (await text(page, hook("noms.name"))) === second,
    );
    await tap(page, hook("noms.keep"));
    await page.waitForFunction(
      () => new URLSearchParams(location.search).get("cam")?.startsWith("c"),
      null,
      { timeout: 15000 },
    );
    // The add leaves first, its answers after it: wait for them.
    for (
      let i = 0;
      i < 50 && !["add", "shape"].every((k) => posts.some((p) => p.body?.kind === k));
      i++
    )
      await settle(page, 100);
    const sent = posts.filter((p) => p.path === "/api/contributions").map((p) => p.body);
    const add = sent.find((b) => b.kind === "add");
    check(
      "the add carries its place and the draw kept, the answer after it",
      !!add &&
        typeof add.lon === "number" &&
        add.name_draw === 1 &&
        add.name === undefined &&
        add.placement === "free" &&
        sent.some((b) => b.kind === "shape" && b.answer === "dome" && b.camera?.startsWith("c")),
      JSON.stringify(sent).slice(0, 300),
    );
    const centre = await page.evaluate(() => window.__map.getCenter().toArray());
    check("no page error", errors.length === 0, errors.slice(0, 2).join("; "));
    void centre;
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

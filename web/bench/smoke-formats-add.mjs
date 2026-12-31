// The formats' smoke test (smoke-formats.mjs) after « ＋ Ajouter », chained (lot V, the
// author's report of 2026-10-23: « les étiquettes décentrées après l'ajout d'une caméra… il
// arrive au hasard, et parfois un bouton sort de l'écran »). Ported to the new screens
// (go/ajouter, T-B3): on the states' servers (states/harness.mjs: the throwaway API on the
// CI build; the sends and GET /api/me/points answered in the page, as the API's 30 writes a
// minute would refuse a chain of adds), one page per format, the add made as a hand
// makes it (real taps on a touch screen: « + ajouter », « valider » on the place, a dome, the
// height, « Public », « envoyer », the drawn name kept), then the after-send played and put
// away. A variant per add, in turn:
//   watch       the after-send watched to its end, then Escape;
//   escape-mid  Escape 1 s after the name is kept;
//   tap-mid     a touch on the map 2 s after;
//   search      the operator's search typed in before « envoyer » (its field focused);
//   aim         the direction aimed on the map (its pencil, the map slid, « valider »);
//   rotate      the screen turned (or the window resized) 1.5 s after, the scene still up,
//               turned back once put away.
// Through the scene and at its end: every button shown inside the visible screen (the
// sheet's own rows scroll; its foot and the map line's buttons are measured); the after-send
// inside the screen; the page neither scrolled, zoomed nor wider than the screen. Once put
// away: nothing of the add left (its mode, its pin, its radius, its dialog, the map's
// padding). The floating controls' apartness (layout-kit.mjs SHAPES) reads the old page's
// controls and is not run here. The old points' scene (#score) and its centring measures
// are the deleted editor's: not driven here.
// The gate's budget (measured 2026-10-23, an M-series Mac: an add takes 9 s in WebKit and
// Firefox, 25 to 40 s in Chromium, whose headless map draws slowly):
//   webkit    every format, one add turned mid-scene each (a new context per format: a cold
//             cache, the punk fonts loading after the map as on a first visit); then 20 adds
//             chained in one page at 390 × 844 (a warm cache), the six variants in turn;
//   chromium  6 adds chained at 390 × 844 under a CPU 6 times slower (bench/profiles.mjs's
//             lowend, through CDP), the six variants once; one add turned on a tablet and a
//             desktop format;
//   firefox   every format, one add turned mid-scene each.
// The reproduction before the fix (lot V): no format at a fixed size ever failed (20 adds
// chained, warm and cold, WebKit, Chromium under ×6), every wide format failed once turned.
//   STATES_PORTS=app,static,api node bench/smoke-formats-add.mjs [--browser webkit|chromium|firefox]
//     [--only NAME] [--runs N] [--variants watch,rotate,…] [--cache warm|cold] [--cpu 6]
//     [--out DIR]   (any of --only, --runs, --variants, --cache, --cpu: that run alone)
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { chromium, devices, firefox, webkit } from "playwright";
import { FORMATS } from "./layout-kit.mjs";
import { COOKIE } from "./session.mjs";
import {
  APP,
  closeProxy,
  login,
  startServers,
  stopServers,
  takenPorts,
} from "./states/harness.mjs";
import { launchOptions } from "./ui.mjs";

const args = process.argv.slice(2);
const arg = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
const engine = arg("--browser", "webkit");
const OUT = arg("--out", null) && resolve(arg("--out"));
if (OUT) mkdirSync(OUT, { recursive: true });
// A facade with no camera within 20 m (score-kit.mjs FREE).
const FREE = [48.8981364, 2.2403746];
const ALL = ["watch", "escape-mid", "tap-mid", "search", "aim", "rotate"];
const named = (...names) => FORMATS.filter(([n]) => names.includes(n));

/** Legs: [formats, adds chained per format, variants, cache, CPU slowdown]. */
const custom = ["--only", "--runs", "--variants", "--cache", "--cpu"].some((o) => args.includes(o));
const PLAN = custom
  ? [
      [
        FORMATS.filter(([n]) => !arg("--only") || n.includes(arg("--only"))),
        Number(arg("--runs", "1")),
        arg("--variants", ALL.join(",")).split(","),
        arg("--cache", "warm"),
        Number(arg("--cpu", "1")),
      ],
    ]
  : {
      webkit: [
        [FORMATS, 1, ["rotate"], "warm", 1],
        [named("phone-390x844"), 20, ALL, "warm", 1],
      ],
      chromium: [
        [named("phone-390x844"), 6, ALL, "warm", 6],
        [named("tablet-1024x768", "desktop-1280x720"), 1, ["rotate"], "warm", 1],
      ],
      firefox: [[FORMATS, 1, ["rotate"], "warm", 1]],
    }[engine];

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
  console.log(`${ok ? "ok  " : "FAIL"} [${engine}] ${name}${detail ? ` — ${detail}` : ""}`);
}

/** What is wrong on the screen now (run in the page): `bad`, and `notes` (said only). */
const MEASURE = (atRest) => {
  const PHONE = "(max-width: 600px), (pointer: coarse) and (max-height: 500px)";
  const vv = window.visualViewport;
  // What the eye sees: the visual viewport (a zoomed or shifted page moves it off the
  // layout viewport, which fixed boxes follow).
  const vw = vv?.width ?? innerWidth;
  const vh = vv?.height ?? innerHeight;
  const ox = vv?.offsetLeft ?? 0;
  const oy = vv?.offsetTop ?? 0;
  const bad = [];
  const notes = [];
  if (Math.abs(ox) > 0.5 || Math.abs(oy) > 0.5) bad.push(`visual viewport shifted ${ox},${oy}`);
  if (vv && Math.abs(vv.scale - 1) > 0.001) bad.push(`page zoomed ×${vv.scale}`);
  if (scrollX || scrollY) bad.push(`page scrolled ${scrollX},${scrollY}`);
  // The body is fixed, its overflow hidden: no finger scrolls it, but a script's
  // scrollIntoView or a focus() without preventScroll does, and every control then moves
  // with it, out of reach.
  const body = document.body;
  if (body.scrollTop || body.scrollLeft)
    bad.push(`body scrolled ${body.scrollLeft},${body.scrollTop}`);
  // A page wider or taller than the screen can be panned by a finger (the body is fixed,
  // its overflow hidden: what it holds beyond the screen cannot).
  const html = document.documentElement;
  if (html.scrollWidth > innerWidth + 0.5 || html.scrollHeight > innerHeight + 0.5)
    bad.push(
      `page ${html.scrollWidth}×${html.scrollHeight} on a ${innerWidth}×${innerHeight} screen`,
    );
  const phone = matchMedia(PHONE).matches;
  const root = document.getElementById("score");
  if (root) {
    const col = root.querySelector(".score-col");
    const c = col.getBoundingClientRect();
    const mid = (r) => (r.left + r.right) / 2;
    if (phone) {
      if (Math.abs(mid(c) - ox - vw / 2) > 1)
        bad.push(`column off-centre by ${(mid(c) - ox - vw / 2).toFixed(1)} px`);
      const st = root.querySelector(".score-stack").getBoundingClientRect();
      if (st.width && Math.abs(mid(st) - mid(c)) > 1)
        bad.push(`stack off-centre by ${(mid(st) - mid(c)).toFixed(1)} px`);
      const total = root.querySelector(".score-total");
      const at = total.offsetLeft + total.offsetWidth / 2;
      if (Math.abs(at - col.clientWidth / 2) > 1)
        bad.push(`total off-centre by ${(at - col.clientWidth / 2).toFixed(1)} px`);
    } else if (Math.abs(html.clientWidth - 22 - c.right) > 1)
      // Where the sheet stood: both sheets 22 px from the right edge (theme/punk/
      // participate.css #modify-panel, sheet.css #sheet).
      bad.push(`column's right edge at ${c.right | 0} on a ${html.clientWidth} px screen`);
    for (const tk of root.querySelectorAll(".score-ticket:not([hidden])")) {
      // Mid-fall (from 330 px above, 1.25 times larger) it may pass the edges: once landed.
      if (tk.getAnimations().some((a) => a.playState !== "finished")) continue;
      const r = tk.getBoundingClientRect();
      const box = `(${r.left | 0},${r.top | 0})-(${r.right | 0},${r.bottom | 0})`;
      if (r.left - ox < -0.5 || r.right - ox > vw + 0.5) bad.push(`ticket out ${box}`);
      else if (r.top - oy < -0.5) notes.push(`ticket above the screen ${box}`);
    }
  }
  // The after-send hangs on its camera's point on the map: where the map has settled (not while
  // a turned screen's map resizes).
  const sent = atRest ? document.querySelector("[data-go='fiche.sent']") : null;
  if (sent) {
    const r = sent.getBoundingClientRect();
    if (r.left - ox < -0.5 || r.right - ox > vw + 0.5 || r.bottom - oy > vh + 0.5)
      bad.push(
        `the after-send out of the screen (${r.left | 0},${r.top | 0})-(${r.right | 0},${r.bottom | 0})`,
      );
  }
  // Every button and link of the add (and the page's buttons): inside the screen sideways;
  // vertically too, but for the panel's rows, which scroll (a row below the fold is clipped,
  // not out of reach): its foot and the map line's buttons stay put and are measured whole.
  const THINGS =
    "button, a[data-go^='ajouter.'], a[data-go^='noms.'], a[data-go^='modifier.'], a[data-go='fiche.rename'], input";
  for (const b of document.querySelectorAll(THINGS)) {
    if (!b.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
    // The camera sheet, the filters and the machine are not open here.
    if (b.closest(".maplibregl-ctrl-attrib, #sheet, #filters, .machine")) continue;
    const r = b.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    const scrolls =
      b.closest("[data-go='shell.panel']") &&
      !b.closest("[data-go='ajouter.foot'], [data-go='modifier.line'] [data-go^='modifier.map-']");
    const out =
      r.left - ox < -0.5 ||
      r.right - ox > vw + 0.5 ||
      (!scrolls && (r.top - oy < -0.5 || r.bottom - oy > vh + 0.5));
    if (out)
      bad.push(
        `« ${b.textContent.trim() || b.getAttribute("aria-label") || b.id} » out of the screen (${r.left | 0},${r.top | 0})-(${r.right | 0},${r.bottom | 0})`,
      );
  }
  return { bad, notes };
};

/** Nothing of the scene or the editor left once put away (run in the page). */
const LEFT = () => {
  const out = [];
  if (document.querySelector("#go")?.hasAttribute("data-adding")) out.push("#go[data-adding] left");
  for (const h of ["ajouter", "ajouter.near-layer", "modifier.pin", "noms.dialog", "fiche.sent"])
    if (document.querySelector(`[data-go='${h}']`)) out.push(`[data-go='${h}'] left`);
  const p = window.__map.getPadding();
  if (p.top || p.bottom || p.left || p.right) out.push(`map padding ${JSON.stringify(p)} left`);
  return out;
};

async function newPage(browser, [, w, h, dpr, touch], cpu) {
  const context = await browser.newContext({
    viewport: { width: w, height: h },
    deviceScaleFactor: dpr,
    hasTouch: touch,
    // Not in Firefox (Playwright: « isMobile … is not supported in Firefox »).
    ...(touch && engine !== "firefox"
      ? { isMobile: true, userAgent: devices["iPhone 14"].userAgent }
      : {}),
    locale: "fr-FR",
    timezoneId: "Europe/Paris",
  });
  // A returning visitor (no welcome), punk; the punk fonts not remembered: a new context
  // loads them after the map, as a first visit does (theme/fonts.ts).
  await context.addInitScript(() => {
    try {
      localStorage.setItem("lacarte.ui", "punk");
      localStorage.setItem("lacarte.welcome", "1");
    } catch {
      // about:blank has no storage.
    }
  });
  await context.addCookies([
    { name: COOKIE, value: await login("ana"), url: APP, httpOnly: true, sameSite: "Strict" },
  ]);
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  if (cpu > 1 && engine === "chromium") {
    const cdp = await context.newCDPSession(page);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: cpu });
  }
  // The sends answered here, the points from them (26a's scale: an add 50, an info 10).
  const sent = new Map();
  await page.route("**/api/contributions", (route) => {
    const req = route.request();
    if (req.method() !== "POST") return route.fallback();
    const body = req.postDataJSON();
    sent.set(body.uuid, body);
    // What the API answers a published send: the points the after-send plays.
    return route.fulfill({
      status: 201,
      contentType: "application/json",
      body: JSON.stringify({
        uuid: body.uuid,
        status: "published",
        game: {
          points: 20,
          lines: { [body.kind === "add" ? "position" : body.kind]: 20 },
          pending: true,
        },
      }),
    });
  });
  // The camera just added is not in the throwaway database (the send was answered here): its
  // sheet reads this, as the API would say it (fictitious: the bench's own).
  // Where an added camera stands: where its add said.
  const where = () => {
    const add = [...sent.values()].reverse().find((b) => b.kind === "add");
    return add ? [add.lon, add.lat] : [FREE[1], FREE[0]];
  };
  await page.route(/\/api\/camera\?camera=c[0-9a-f]{12}/, (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        camera: new URL(route.request().url()).searchParams.get("camera"),
        kind: "dome",
        name: "Méduse Essai",
        lines: {
          position: { value: where(), status: "surveyed", changed: false },
          shape: { value: "dome", status: "surveyed", changed: false },
          owner: { value: "public", status: "surveyed", changed: false, name: null },
          height: { value: 4.0, status: "assumed", changed: false },
          direction: { value: null, status: "empty", changed: false },
          tilt: { value: null, status: "empty", changed: false },
        },
        surveyed: { n: 3, of: 6 },
        added: true,
        moved: false,
        reshaped: false,
        removed: false,
        osm: false,
        bands: null,
        rarity: { step: "common", multiplier_pct: 100 },
        commune: null,
        points: {
          position: 9,
          shape: 9,
          owner: 9,
          height: 35,
          direction: 35,
          tilt: 35,
          still_there: 9,
        },
        rights: null,
        pending_points: null,
        history: [],
        participants: { signed: [], anonymous: 0, osm: false },
      }),
    }),
  );
  await page.route(/\/api\/me\/points\?/, (route) => {
    const items = new URL(route.request().url()).searchParams
      .getAll("uuid")
      .filter((u) => sent.has(u))
      .map((uuid) => {
        const add = sent.get(uuid).kind === "add";
        return {
          uuid,
          kind: sent.get(uuid).kind,
          category: add ? "add" : "info",
          points: add ? 50 : 10,
          bonus: false,
          accepted: false,
        };
      });
    const total = items.reduce((s, i) => s + i.points, 0);
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ items, total }),
    });
  });
  return { context, page, errors, touch };
}

/** A real tap on a touch screen (a click elsewhere, and in Firefox) on `target` at rest. */
async function tap(page, touch, target) {
  const loc = typeof target === "string" ? page.locator(target).first() : target;
  await loc.waitFor({ state: "visible", timeout: 20000 });
  // Into the middle of its panel's paper, as a finger scrolls it (above its foot,
  // « Envoyer »), that paper alone: scrollIntoView would scroll the body too (a box whose
  // overflow is hidden still scrolls by script), which no finger can do.
  await loc.evaluate((e) => {
    // The panel's list that scrolls (the nearest ancestor that does).
    let paper = e.parentElement;
    while (
      paper &&
      !(
        /(auto|scroll)/.test(getComputedStyle(paper).overflowY) &&
        paper.scrollHeight > paper.clientHeight + 1
      )
    )
      paper = paper.parentElement;
    if (!paper || paper === document.body || paper === document.documentElement) return;
    const r = e.getBoundingClientRect();
    const p = paper.getBoundingClientRect();
    paper.scrollTop += r.top + r.height / 2 - (p.top + p.height / 2);
  });
  // A box at rest: the sheet's lines unfold and slide (a tap on a moving target lands on
  // its neighbour).
  let b = await loc.boundingBox();
  for (let i = 0; i < 40; i++) {
    await page.waitForTimeout(80);
    const n = await loc.boundingBox();
    const same = b && n && Math.abs(n.x - b.x) < 0.5 && Math.abs(n.y - b.y) < 0.5;
    b = n;
    if (same) break;
  }
  if (!b) throw new Error(`no box for ${target}`);
  const [x, y] = [b.x + b.width / 2, b.y + b.height / 2];
  lastPress = { on: String(target), before: await loc.evaluateAll(BOX) };
  if (touch && engine !== "firefox") await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
  lastPress.after = await loc.evaluateAll(BOX).catch(() => null);
}

const MAP_LINE = (info) => `[data-go='modifier.line'][data-line='${info}']`;
const OK = "[data-go='modifier.map-ok']:not([aria-disabled='true'])";

/** Turn the screen: its width and height swapped. */
async function turn(page) {
  const vp = page.viewportSize();
  await page.setViewportSize({ width: vp.height, height: vp.width });
}

/** Turn the screen and measure every frame drawn in the 40 that follow: after its painting (a
 * message posted from its callback), so never the page between its new size and its first frame,
 * which nobody sees. */
async function turnDrawn(page) {
  await page.evaluate(`window.__measure = ${MEASURE}`);
  await page.evaluate(() => {
    const was = innerWidth;
    window.__drawn = new Promise((done) => {
      const bad = [];
      let left = 40;
      const { port1, port2 } = new MessageChannel();
      // The width as the frame begins: a size that changes between its painting and the message
      // is the next frame's.
      const next = () => port2.postMessage(innerWidth);
      port1.onmessage = ({ data: width }) => {
        if (width !== was) {
          bad.push(...window.__measure(false).bad);
          left--;
        }
        if (left > 0) requestAnimationFrame(next);
        else done(bad);
      };
      requestAnimationFrame(next);
    });
  });
  await turn(page);
  return page.evaluate(() => window.__drawn);
}

/** One add, the scene, put away; what was wrong through it. */
async function oneAdd(page, touch, variant, label) {
  const wrong = [];
  const notes = [];
  const look = async (when, atRest = false) => {
    const m = await page.evaluate(MEASURE, atRest);
    wrong.push(...m.bad.map((b) => `${when}: ${b}`));
    notes.push(...m.notes.map((n) => `${when}: ${n}`));
    return m.bad.length > 0;
  };
  await page.waitForSelector("#fab-add:not([hidden]):not([aria-disabled='true'])", {
    timeout: 60000,
  });
  await tap(page, touch, "#fab-add");
  await page.waitForSelector(MAP_LINE("position"), { timeout: 30000 });
  await page.waitForTimeout(600);
  // The point placed: the map's centre, where the pin stands.
  const placed = await page.evaluate(() => window.__map.getCenter().toArray());
  await tap(page, touch, OK);
  await page.waitForSelector("[data-go='ajouter.lines'], [data-go='ajouter.near']", {
    timeout: 30000,
  });
  if (await page.locator("[data-go='ajouter.near-other']").count()) {
    await tap(page, touch, "[data-go='ajouter.near-other']");
    await page.waitForSelector("[data-go='ajouter.lines']", { timeout: 10000 });
  }
  const pencil = (info) => `[data-go='ajouter.line'][data-line='${info}'] [data-go='ajouter.edit']`;
  const choose = async (field, answer) => {
    await tap(
      page,
      touch,
      `[data-go='modifier.choice'][data-field='${field}'][data-answer='${answer}']`,
    );
    await page.waitForTimeout(150);
  };
  await tap(page, touch, pencil("shape"));
  await choose("shape", "dome");
  if (variant === "aim") {
    // The direction on the map: the map slid so that a point 16 m east-north-east of the
    // camera is under the target (a phone's stays at the map's centre), posed by a click on
    // a wide screen.
    await tap(page, touch, pencil("direction"));
    await page.waitForSelector(MAP_LINE("direction"), { timeout: 15000 });
    await page.waitForTimeout(1200);
    const at = await page.evaluate(([lon, lat]) => {
      const k = Math.cos((lat * Math.PI) / 180);
      const m = window.__map;
      m.jumpTo({ center: [lon + 15 / (111320 * k), lat + 6 / 111320] });
      const r = m.getCanvas().getBoundingClientRect();
      const q = m.project(m.getCenter());
      return { x: r.left + q.x, y: r.top + q.y };
    }, placed);
    if (!touch) await page.mouse.click(at.x, at.y);
    await page.waitForSelector(OK, { timeout: 15000 });
    await tap(page, touch, OK);
    await page.waitForSelector(MAP_LINE("direction"), { state: "detached", timeout: 15000 });
  }
  await tap(page, touch, pencil("height"));
  await choose("mount", "first");
  await tap(page, touch, pencil("owner"));
  await choose("operator", "public");
  if (variant === "search") {
    await tap(page, touch, "[data-go='modifier.operator']");
    await page.keyboard.type("Vil", { delay: 60 });
    await page.waitForTimeout(400);
  }
  await page.waitForTimeout(300);
  await look("before « envoyer »");
  await tap(page, touch, "[data-go='ajouter.rename']");
  await page.waitForSelector("[data-go='noms.keep']", { timeout: 20000 });
  await look("the name's dialog");
  await tap(page, touch, "[data-go='noms.keep']");
  await page.waitForSelector("[data-go='noms.dialog']", { state: "detached", timeout: 5000 });
  await tap(page, touch, "[data-go='ajouter.send']:not([aria-disabled='true'])");
  await page.waitForSelector("[data-go='fiche.sent']", { state: "attached", timeout: 30000 });
  const sent = Date.now();
  if (variant === "escape-mid" || variant === "tap-mid") {
    await page.waitForTimeout(
      Math.max(0, (variant === "escape-mid" ? 1000 : 2000) - (Date.now() - sent)),
    );
    if (variant === "escape-mid") await page.keyboard.press("Escape");
    else {
      // A touch on the map, clear of the controls: a third down, in the middle.
      const vp = page.viewportSize();
      if (touch && engine !== "firefox") await page.touchscreen.tap(vp.width / 2, vp.height / 3);
      else await page.mouse.click(vp.width / 2, vp.height / 3);
    }
  } else {
    let turned = variant !== "rotate";
    while (Date.now() - sent < 4500) {
      if (!turned && Date.now() - sent > 1500) {
        wrong.push(...(await turnDrawn(page)).map((b) => `a frame drawn as it turns: ${b}`));
        turned = true;
      }
      await look("during the scene");
      await page.waitForTimeout(150);
    }
    await page.evaluate(() =>
      // The finite ones (the new screens keep a few going for good: a never-resolving wait).
      Promise.all(
        document
          .getAnimations()
          .filter((a) => Number.isFinite(a.effect?.getComputedTiming().endTime ?? 0))
          .map((a) => a.finished.catch(() => {})),
      ),
    );
    await page.waitForTimeout(300);
    if ((await look("the scene at rest", true)) && OUT)
      await page.screenshot({ path: `${OUT}/${label}-scene.png` });
    await page.keyboard.press("Escape");
  }
  // Escape closes the sheet; the after-send goes with its time (9 s at most).
  await page
    .waitForSelector("[data-go='fiche.sent']", { state: "detached", timeout: 12000 })
    .catch(() => {});
  if (await page.locator("[data-go='fiche']").count()) await page.keyboard.press("Escape");
  await page.waitForTimeout(800);
  const after = await look("put away");
  const left = await page.evaluate(LEFT);
  // layout-kit's SHAPES still reads the old page's controls (#ticket, #estimate, the map's own
  // credit): on the shell it throws. The shell's buttons are measured by `look` (every button
  // inside the screen); the controls' apartness is the shell's bench.
  wrong.push(...left.map((l) => `put away: ${l}`));
  if (OUT && (after || left.length)) await page.screenshot({ path: `${OUT}/${label}-after.png` });
  if (variant === "rotate") {
    await turn(page);
    await page.waitForTimeout(500);
  }
  return { wrong: [...new Set(wrong)], notes: [...new Set(notes)] };
}

const taken = await takenPorts();
if (taken.length) {
  console.log(`FAIL ports taken: ${taken.join(", ")}`);
  process.exit(2);
}
let browser;
const t0 = Date.now();
try {
  await startServers();
  browser = await { chromium, webkit, firefox }[engine].launch(launchOptions(engine));
  for (const [formats, runs, variants, cache, cpu] of PLAN) {
    for (const format of formats) {
      const name = format[0];
      let open = null;
      let failed = 0;
      for (let i = 0; i < runs; i++) {
        const variant = variants[i % variants.length];
        const label = `${engine}-${name}-${cache}-cpu${cpu}-${i}-${variant}`;
        const what = `${name}${cpu > 1 ? ` CPU ×${cpu}` : ""}, add ${i + 1}/${runs} (${variant}, ${cache} cache)`;
        try {
          if (cache === "cold" || !open) {
            await open?.context.close();
            open = await newPage(browser, format, cpu);
            await open.page.goto(`${APP}?add=${i}#18/${FREE[0]}/${FREE[1]}`);
            await open.page.waitForFunction(() => window.__map?.loaded(), null, {
              timeout: 60000,
            });
          }
          // Each camera's sheet leaves the map some 33 m farther south, where the next add starts (it
          // does not move the map): the extract ends 500 m away. Every ten, back, on a free place.
          else if (i % 10 === 0)
            await open.page.evaluate(
              ([lat, lon]) => window.__map.jumpTo({ center: [lon, lat + 0.0003] }),
              FREE,
            );
          const r = await oneAdd(open.page, open.touch, variant, label);
          const errors = open.errors.splice(0);
          if (r.wrong.length || errors.length) failed++;
          check(
            `${what}: the tickets centred or in the sheet's column, every button on the screen, nothing left, the controls apart`,
            r.wrong.length === 0 && errors.length === 0,
            [...r.wrong, ...errors].join(" | "),
          );
          if (r.notes.length) console.log(`note [${engine}] ${what}: ${r.notes.join(" | ")}`);
        } catch (e) {
          failed++;
          check(
            `${what}: the add went through`,
            false,
            `${String(e).split("\n")[0]} — last press ${JSON.stringify(lastPress)}`,
          );
          if (OUT && open)
            await open.page.screenshot({ path: `${OUT}/${label}-error.png` }).catch(() => {});
          await open?.context.close().catch(() => {});
          open = null;
        }
      }
      if (runs > 1) console.log(`     [${engine}] ${name}: ${failed}/${runs} adds wrong`);
      await open?.context.close().catch(() => {});
    }
  }
} finally {
  await browser?.close();
  await stopServers();
  closeProxy();
}
const failed = checks.filter((c) => !c.ok);
console.log(
  `[${engine}] ${failed.length}/${checks.length} adds wrong, ${Math.round((Date.now() - t0) / 1000)} s`,
);
if (OUT) writeFileSync(`${OUT}/checks-${engine}.json`, JSON.stringify(checks, null, 1));
process.exit(failed.length ? 1 : 0);

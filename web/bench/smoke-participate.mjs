// Smoke test of participation on Surveillance Go's screens, on a phone profile (« iPhone 14 »),
// WebKit by default, Chromium with --browser chromium, against a REAL API on a throwaway
// database (the mocked benches: smoke-fiche, smoke-modifier, smoke-ajouter, smoke-suivi,
// smoke-compte): what it proves is the chain, browser -> API -> database -> what another
// visitor then sees. The API runs in `live` mode (rules/participation.yaml: a contribution is
// published at receipt, its points pending until a confirmation or seven days).
//   - « toujours là ? » on the sheet (verify, undone by « annuler », on site by the position);
//   - « + ajouter » (the place on the map, « déjà sur la carte ? », what is seen, the name):
//     the add stored where the pin stands, its answers, offline, abandoned, « Multi-boules »;
//   - « Modifier » in the sheet (the pencils, the map's lines): the pieces of a send in one
//     batch, offline, cut or refused mid-send; a move on one's own add, refused on another's
//     camera (the tier's rights); the tube's height then tilt;
//   - what another account sees (the living layer), the sheet's pending box and « annuler »,
//     « Vos contributions », the points pending then counted;
//   - /revue, the suivi (the team's page): access, the tabs, « comptes », the journal,
//     « réglages », the Content-Security-Policy;
//   - « Me localiser » (followed position, « on site » from it).
// Real taps on every button (page.touchscreen.tap). Sliding the map under the pin:
//   - Chromium: a real finger drag through CDP (Input.dispatchTouchEvent);
//   - WebKit: Playwright's touchscreen has only tap(), so the map is slid with touch events
//     dispatched on the map's canvas. The finger drag on an iPhone is checked by hand.
// Behind the real Caddy site file (deploy/preview.caddy rendered by deploy/site.py) when
// caddy is installed (CI), else behind a small Node proxy doing what the site file does:
// basic auth (the gate), X-Author and client-address headers dropped, /revue for everyone
// past the gate. Each account then signs in to the API itself (POST /api/session, the
// bench's accounts of tests/apiserver.py, web/bench/session.mjs; rev, an administrator, by
// /revue's privileged entry, POST /api/review/session, once through /revue's own form).
//   node bench/smoke-participate.mjs [--browser webkit|chromium] [--proxy auto|caddy|node]
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium, devices, webkit } from "playwright";
import { DIST, INDEX, preview, requireTiles, WEB } from "./dist.mjs";
import { BENCH_PASSWORD, COOKIE, entryOf, reauthOf, sessionOf } from "./session.mjs";
import { benchBrowser, launchOptions } from "./ui.mjs";

const args = process.argv.slice(2);
const arg = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
// The API loads data/build/ci (tests/apiserver.py): the map must show the same build.
requireTiles("ci", true);
const engine = arg("--browser", "webkit");
const hasCaddy = (() => {
  try {
    execFileSync("caddy", ["version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
})();
const proxyMode =
  arg("--proxy", "auto") === "auto" ? (hasCaddy ? "caddy" : "node") : arg("--proxy");
const ROOT = resolve(import.meta.dirname, "../..");
// SMOKE_PORTS="app,static,api" moves them (two runs side by side on one machine).
const [APP_PORT, STATIC_PORT, API_PORT] = (process.env.SMOKE_PORTS ?? "4280,4281,8793") // not 4190: on the Fetch spec's blocked-port list
  .split(",")
  .map(Number);
const APP = `http://localhost:${APP_PORT}/`;
const PW = "pw-smoke";
const USERS = ["ana", "bob", "rev"];
const checks = [];
const children = [];
const tmp = mkdtempSync(join(tmpdir(), "smoke-part-"));

function check(name, ok, detail = "") {
  checks.push({ name, ok, detail });
  console.log(
    `${ok ? "ok  " : "FAIL"} [${engine}/${proxyMode}] ${name}${detail ? ` — ${detail}` : ""}`,
  );
}

function run(cmd, argv, opts = {}) {
  const p = spawn(cmd, argv, { stdio: ["ignore", "pipe", "pipe"], ...opts });
  children.push(p);
  p.stderr.on("data", (d) => process.env.SMOKE_VERBOSE && process.stderr.write(d));
  return p;
}

const waitFor = async (what, test, ms = 60000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (await test()) return;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`timeout waiting for ${what}`);
};

const basic = (user) => `Basic ${Buffer.from(`${user}:${PW}`).toString("base64")}`;
const ORIGIN = APP.slice(0, -1);
/** Past the gate as `user`, signed in to the API as the account of the same name. */
async function asUser(user, path, init = {}) {
  const token = await sessionOf(APP, ORIGIN, user, { Authorization: basic(user) });
  return fetch(new URL(path, APP), {
    ...init,
    headers: { Authorization: basic(user), cookie: `${COOKIE}=${token}`, ...(init.headers ?? {}) },
  });
}
/** A browser context past the gate as `user` signs in to the API as that account, as the
 * page's form does (POST /api/session, or /revue's POST /api/review/session for rev; the
 * cookie lands in the context). */
async function signedIn(context, user) {
  const r = await context.request.post(new URL(entryOf(user), APP).href, {
    headers: { origin: ORIGIN },
    data: { pseudonym: user, password: BENCH_PASSWORD },
  });
  if (r.status() !== 204) throw new Error(`sign-in as ${user}: ${r.status()}`);
  return context;
}
/** rev's password given again (POST /api/review/reauth, 10 minutes): the CSV is an
 * administrator's destructive route (lot 2). */
const reauthed = () => reauthOf(APP, ORIGIN, "rev", { Authorization: basic("rev") });
/** The whole review list: an administrator's, within the reauthentication, as the CSV. */
const reviewList = async (query = "") => {
  await reauthed();
  return (await asUser("rev", `/api/review/contributions${query}`)).json();
};
const review = async () => (await reviewList()).contributions;

// --- servers -----------------------------------------------------------------------------
async function startApi() {
  const fixtures = join(tmp, "fixtures.json");
  const api = run(
    "uv",
    [
      "run",
      "python",
      "tests/apiserver.py",
      "--region",
      "ci",
      "--port",
      String(API_PORT),
      "--origin",
      `http://localhost:${APP_PORT}`,
      "--review-user",
      "rev",
      "--fixtures",
      fixtures,
      "--reset",
      "--validation",
      "live",
    ],
    { cwd: ROOT },
  );
  let ready = false;
  api.stdout.on("data", (d) => {
    if (String(d).includes("api ready")) ready = true;
  });
  await waitFor("the API", () => ready && existsSync(fixtures), 180000);
  await waitFor("the API port", async () => {
    try {
      await fetch(`http://127.0.0.1:${API_PORT}/api/`);
      return true;
    } catch {
      return false;
    }
  });
  return JSON.parse(readFileSync(fixtures, "utf8"));
}

async function startCaddy() {
  const hash = execFileSync("caddy", ["hash-password", "--plaintext", PW]).toString().trim();
  const env = {
    ...process.env,
    PREVIEW_HOST: `http://localhost:${APP_PORT}`,
    PREVIEW_ROOT: DIST,
    PREVIEW_ACCOUNTS: USERS.map((u) => `${u} ${hash}`).join(";"),
    API_PORT: String(API_PORT),
  };
  const siteFile = execFileSync("uv", ["run", "python", "deploy/site.py", "render"], {
    cwd: ROOT,
    env,
  }).toString();
  writeFileSync(join(tmp, "preview.caddy"), siteFile);
  writeFileSync(
    join(tmp, "Caddyfile"),
    "{\n\tadmin off\n\tauto_https off\n}\n\nimport preview.caddy\n",
  );
  run("caddy", ["run", "--adapter", "caddyfile", "--config", join(tmp, "Caddyfile")]);
}

/** What the site file does, for a machine without caddy. */
async function startNodeProxy() {
  run("npx", preview(STATIC_PORT, "127.0.0.1"), { cwd: WEB });
  await waitFor("vite preview", async () => {
    try {
      await fetch(`http://127.0.0.1:${STATIC_PORT}/`);
      return true;
    } catch {
      return false;
    }
  });
  http
    .createServer((req, res) => {
      const auth = req.headers.authorization ?? "";
      const [user, pw] = Buffer.from(auth.replace(/^Basic /, ""), "base64")
        .toString()
        .split(":");
      if (!auth.startsWith("Basic ") || !USERS.includes(user) || pw !== PW) {
        res.writeHead(401, { "WWW-Authenticate": 'Basic realm="restricted"' });
        res.end();
        return;
      }
      const url = new URL(req.url, "http://x");
      const headers = { ...req.headers };
      for (const h of ["x-forwarded-for", "x-real-ip", "forwarded", "x-author"]) delete headers[h];
      let port = STATIC_PORT;
      let path = req.url;
      if (url.pathname.startsWith("/api/")) port = API_PORT;
      else if (url.pathname === "/revue" || url.pathname === "/revue.html") path = "/revue.html";
      const up = http.request(
        { host: "127.0.0.1", port, path, method: req.method, headers },
        (r) => {
          res.writeHead(r.statusCode, r.headers);
          r.pipe(res);
        },
      );
      up.on("error", () => {
        res.writeHead(502);
        res.end();
      });
      req.pipe(up);
    })
    .listen(APP_PORT);
}

// --- gestures ----------------------------------------------------------------------------
async function tap(page, locator) {
  await locator.scrollIntoViewIfNeeded();
  // Where it rests (Playwright's « stable »: the same box twice): a sheet still sliding in
  // would send the finger elsewhere, to the map under it, which then selects a camera.
  let b = await locator.boundingBox();
  for (let i = 0; i < 40; i++) {
    await page.waitForTimeout(50);
    const now = await locator.boundingBox();
    const same = now && b && ["x", "y", "width", "height"].every((k) => now[k] === b[k]);
    b = now;
    if (same) break;
  }
  await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
}

/** Slide a finger from `from` to `to`; `hold` runs with the finger still down, before
 * it lifts (the pin must already follow). */
async function slide(page, context, from, to, hold = async () => {}) {
  const steps = 12;
  const point = (i) => ({
    x: from.x + ((to.x - from.x) * i) / steps,
    y: from.y + ((to.y - from.y) * i) / steps,
  });
  if (engine === "chromium") {
    const cdp = await context.newCDPSession(page);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point(0)] });
    for (let i = 1; i <= steps; i++) {
      await page.waitForTimeout(25);
      await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [point(i)] });
    }
    await page.waitForTimeout(60);
    await hold();
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    return;
  }
  // WebKit: no finger drag in Playwright (see the header), and no Touch constructor in its
  // desktop build. Events named touchstart / touchmove / touchend carrying the touch lists
  // MapLibre's touch pan handler reads, dispatched on the map canvas.
  const send = (type, pts) =>
    page.evaluate(
      async ([kind, list]) => {
        const canvas = window.__map.getCanvas();
        for (const p of list) {
          const touch = {
            identifier: 1,
            target: canvas,
            clientX: p.x,
            clientY: p.y,
            pageX: p.x,
            pageY: p.y,
          };
          const touches = kind === "touchend" ? [] : [touch];
          const ev = new Event(kind, { bubbles: true, cancelable: true });
          for (const [k, v] of Object.entries({
            touches,
            targetTouches: touches,
            changedTouches: [touch],
          }))
            Object.defineProperty(ev, k, { value: v });
          canvas.dispatchEvent(ev);
          await new Promise((r) => setTimeout(r, 25));
        }
      },
      [type, pts],
    );
  await send("touchstart", [point(0)]);
  await send(
    "touchmove",
    Array.from({ length: steps }, (_, i) => point(i + 1)),
  );
  await page.waitForTimeout(60);
  await hold();
  await send("touchend", [point(steps)]);
}

async function idle(page) {
  await page.evaluate(
    () =>
      new Promise((r) => {
        window.__map.once("idle", r);
        window.__map.triggerRepaint();
        setTimeout(r, 4000);
      }),
  );
}

const TOLERANCE_PX = 10; // the map's clickTolerance (main.ts)
/** Screen points of `target` and of the map's centre (where the pin's tip rests). */
const targetAndCentre = (page, target) =>
  page.evaluate((t) => {
    const m = window.__map;
    const box = m.getContainer().getBoundingClientRect();
    const p = m.project(t);
    const c = m.project(m.getCenter());
    return [
      { x: box.left + p.x, y: box.top + p.y },
      { x: box.left + c.x, y: box.top + c.y },
    ];
  }, target);

/** Slide the map so that `target` comes to the centre. A pan starts only past the map's
 * click tolerance (10 px): each slide travels the distance plus that tolerance, and is
 * repeated until the target is within 3 px. `hold` runs on each slide, finger down: the
 * last one is the state with the target at the centre. After five slides, a target still
 * farther than the tolerance stops the run here, with the distance after each, instead of
 * a check further on failing on a map that never got there; closer, the run goes on
 * (Chromium: five slides for the last 6.2 px moved nothing, as they did before this check). */
async function bringToCentre(page, context, target, hold) {
  const trail = [];
  for (let i = 0; ; i++) {
    await idle(page);
    const [from, to] = await targetAndCentre(page, target);
    const d = Math.hypot(to.x - from.x, to.y - from.y);
    trail.push(d.toFixed(1));
    if (d < 3) break;
    if (i === 5) {
      // Under twice the tolerance the run goes on, as before this check (CI run
      // 38010355680, WebKit: two slides for the last 11.2 px moved nothing); farther, the
      // map stopped short (the « free » failures: tens of px).
      if (d < 2 * TOLERANCE_PX) break;
      throw new Error(`the map never brought the target to the centre: ${trail} px`);
    }
    const k = (d + TOLERANCE_PX) / d;
    const start = { x: to.x - (to.x - from.x) * k, y: to.y - (to.y - from.y) * k };
    await slide(page, context, start, to, hold);
  }
  await page.waitForTimeout(700); // debounce + preview
}

const metres = (a, b) => {
  const rad = Math.PI / 180;
  const dx = (b[0] - a[0]) * rad * Math.cos(((a[1] + b[1]) / 2) * rad) * 6371008.8;
  const dy = (b[1] - a[1]) * rad * 6371008.8;
  return Math.hypot(dx, dy);
};

/** The author's own ghost (pale pictogram) drawn without anyone moving the map, polled
 * for 5 s: of `camera`, or (an add still in the queue, no id known here) an add within
 * 5 m of `near`. Also how many times the map moved meanwhile. */
async function ghostShown(pg, { camera = null, near = null, absent = false }) {
  await pg.evaluate(() => {
    window.__moved = 0;
    window.__map.on("moveend", () => {
      window.__moved += 1;
    });
  });
  const t0 = Date.now();
  let n = 0;
  while (Date.now() - t0 < 5000) {
    n = await pg.evaluate(
      ([c, at]) =>
        window.__map.queryRenderedFeatures({ layers: ["proposal-ghost"] }).filter((f) => {
          if (c) return f.properties.c === c;
          const [x, y] = f.geometry.coordinates;
          const k = Math.cos((at[1] * Math.PI) / 180);
          return f.properties.a === 1 && Math.hypot((x - at[0]) * k, y - at[1]) * 111320 < 5;
        }).length,
      [camera, near],
    );
    if (absent ? n === 0 : n > 0) break;
    await pg.waitForTimeout(250);
  }
  return { shown: n > 0, moved: await pg.evaluate(() => window.__moved) };
}

const newMove = async (before) =>
  (await review()).find((c) => c.kind === "move" && !before.has(c.uuid));

// --- what a failure leaves --------------------------------------------------------------
// A run that times out says where (its stack) but not why. Each page keeps the last clicks
// (where a tap landed) and the map's camera calls (a padding or a jump under a finger
// stops the drag); the API requests still unanswered are counted here. On a failure they
// go into failure.txt beside failure.png, and into the log.
const RECORD = () => {
  const log = [];
  window.__smokeLog = log;
  const note = (s) => {
    log.push(`${new Date().toISOString().slice(11, 23)} ${s}`);
    if (log.length > 40) log.shift();
  };
  const name = (e) =>
    e?.tagName
      ? `${e.tagName.toLowerCase()}${e.id ? `#${e.id}` : ""}${typeof e.className === "string" && e.className ? `.${e.className.trim().split(/\s+/).join(".")}` : ""}${e.disabled ? "[disabled]" : ""}`
      : String(e);
  document.addEventListener("click", (e) => note(`click ${name(e.target)}`), true);
  const hook = () => {
    const m = window.__map;
    if (!m) return void setTimeout(hook, 200);
    for (const k of ["jumpTo", "setPadding", "easeTo", "flyTo", "stop"]) {
      const f = m[k].bind(m);
      m[k] = (...a) => {
        note(`map.${k}${m.dragPan.isActive() ? " under a finger" : ""}`);
        return f(...a);
      };
    }
  };
  hook();
};
const unanswered = new Map(); // API request -> when it left
/** Watch what a failure would need to explain itself, in `context`. */
async function recorded(context) {
  await context.addInitScript(RECORD);
  const api = (r) => new URL(r.url()).pathname.startsWith("/api/");
  context.on("request", (r) => api(r) && unanswered.set(r, Date.now()));
  context.on("requestfinished", (r) => unanswered.delete(r));
  context.on("requestfailed", (r) => unanswered.delete(r));
  return context;
}
async function failureReport(page) {
  const state = await page
    ?.evaluate(() => ({
      url: location.href.replace(location.origin, ""),
      online: navigator.onLine,
      panels: [...document.querySelectorAll("[data-go='shell.panel']")].map((p) => {
        const bs = [...p.querySelectorAll("button")];
        return `${p.dataset.go} buttons disabled ${bs.filter((b) => b.disabled).length}/${bs.length}`;
      }),
      queue: document.getElementById("queue-count")?.textContent ?? null,
      log: window.__smokeLog ?? [],
    }))
    .catch((e) => ({ error: String(e) }));
  const now = Date.now();
  const pending = [...unanswered].map(
    ([r, t]) => `${r.method()} ${new URL(r.url()).pathname} for ${((now - t) / 1000).toFixed(1)} s`,
  );
  return [
    JSON.stringify({ ...state, log: undefined }),
    ...(state?.log ?? []).map((l) => `  ${l}`),
    `API requests unanswered: ${pending.length ? pending.join(", ") : "none"}`,
  ].join("\n");
}

// --- the new screens' gestures -----------------------------------------------------------
// Selected by data-go hooks only (the shell, the sheet, « Modifier » in the sheet, « + ajouter »),
// as bench/smoke-fiche.mjs, smoke-modifier.mjs and smoke-ajouter.mjs do.
const hook = (name) => `[data-go='${name}']`;
const line = (info) => `${hook("fiche.line")}[data-line='${info}']`;
const pencil = (info) => `${line(info)} ${hook("fiche.edit")}`;
const choice = (field, answer) =>
  `${hook("modifier.choice")}[data-field='${field}'][data-answer='${answer}']`;
const aline = (info) => `${hook("ajouter.line")}[data-line='${info}']`;
const apencil = (info) => `${aline(info)} ${hook("ajouter.edit")}`;
/** « ＋ Ajouter »: the participation's button in the shell's container of map buttons. */
const ADD_BUTTON = `${hook("shell.madd")} > button:not([data-go])`;
/** The line open on the map (position, direction): « Modifier »'s block. */
const mapLine = (info) => `${hook("modifier.line")}[data-line='${info}']`;
const hasHook = async (page, name) => (await page.locator(hook(name)).count()) > 0;
const said = async (page, name) =>
  ((await page.textContent(hook(name)).catch(() => null)) ?? "").replace(/\s+/g, " ").trim();

/** A camera's sheet, open on its point; its foot and its lines in. */
let opened = 0;
async function openCamera(page, fx) {
  lastPage = page;
  const [lon, lat] = fx.at;
  // Leave only a settled map: WebKit reports the tile fetches a navigation cuts off as page
  // errors, and a full circle (direction not surveyed) loads many tiles around the camera.
  if (await page.evaluate(() => Boolean(window.__map)).catch(() => false)) await idle(page);
  // A new query each time: a URL differing only by its hash is not reloaded (Chromium).
  await page.goto(`${APP}?cam=${fx.camera}&open=${++opened}#18.00/${lat}/${lon}`);
  await page.waitForSelector(hook("fiche.name"), { timeout: 60000 });
  await page.waitForSelector(hook("fiche.line"), { timeout: 20000 });
}

/** A line's pencil opened (the sheet's lines, or the map's block for the position and the
 * direction). The editor's module loads apart and the camera's point comes from the map: a
 * pencil tapped too early opens nothing, tried again (not while a tap is still opening). */
async function openLine(page, info, onMap = false) {
  const open = onMap ? mapLine(info) : `${line(info)}.opn`;
  for (let i = 0; i < 12; i++) {
    if (await page.locator(open).count()) return;
    await tap(page, page.locator(pencil(info)).first());
    const ok = await page
      .waitForSelector(open, { timeout: 1200 })
      .then(() => true)
      .catch(() => false);
    if (ok) return;
  }
  throw new Error(`the ${info} line never opened`);
}

/** The foot's « envoyer » tapped: the after-send plays on the sheet. */
async function sendDraft(page) {
  await tap(page, page.locator(hook("modifier.send")));
  await page.waitForSelector(hook("fiche.sent"), { timeout: 20000 });
}

/** « Valider » on the map's block (position or direction). */
async function validateOnMap(page, info) {
  await tap(page, page.locator(`${mapLine(info)} ${hook("modifier.map-ok")}`));
  await page.waitForSelector(mapLine(info), { state: "detached", timeout: 10000 });
}

/** « + ajouter » at a place: a page of its own, zoomed on the place, the button ready and
 * tapped, the place step open. The preview's answer at rest said. */
let loads = 0;
async function startAdd(page, at, { online = true, reuse = false } = {}) {
  lastPage = page;
  if (reuse) {
    // The same page (its modules already loaded: offline nothing more can be fetched): the
    // sheet put away, the map taken to the place, its tiles in.
    if (await page.locator(hook("fiche")).count()) {
      await page.keyboard.press("Escape");
      await page.waitForSelector(hook("fiche"), { state: "detached", timeout: 10000 });
    }
    await page.evaluate(
      ([lat, lng]) => window.__map.jumpTo({ center: [lng, lat], zoom: 19 }),
      [at[1], at[0]],
    );
    await idle(page);
  } else if (online) {
    if (await page.evaluate(() => Boolean(window.__map)).catch(() => false)) await idle(page);
    await page.goto(`${APP}?load=${++loads}#19.00/${at[1]}/${at[0]}`);
  }
  await page.waitForFunction(() => window.__map?.loaded(), null, { timeout: 60000 });
  await page.waitForSelector(`${ADD_BUTTON}:not([hidden]):not([aria-disabled='true'])`, {
    timeout: 60000,
  });
  await idle(page);
  await tap(page, page.locator(ADD_BUTTON));
  await page.waitForSelector(hook("ajouter.place"), { timeout: 20000 });
  await page.waitForSelector(mapLine("position"), { timeout: 10000 });
  await page.waitForTimeout(600);
}

/** « valider » on the place: the six lines, or « déjà sur la carte ? » where one is near. */
async function placeValidated(page, { past = true } = {}) {
  await tap(page, page.locator(hook("modifier.map-ok")));
  await page.waitForSelector(`:is(${hook("ajouter.lines")}, ${hook("ajouter.near")})`, {
    timeout: 20000,
  });
  if (past && (await hasHook(page, "ajouter.near"))) {
    await tap(page, page.locator(hook("ajouter.near-other")));
    await page.waitForSelector(hook("ajouter.lines"), { timeout: 10000 });
  }
}

/** An add's line answered in place (its pencil, then the choice). */
async function answerAdd(page, info, field, answer) {
  await tap(page, page.locator(apencil(info)));
  await page.waitForSelector(choice(field, answer), { timeout: 10000 });
  await tap(page, page.locator(choice(field, answer)));
  await page.waitForTimeout(200);
}

/** The direction aimed on the map: the map slid until the point `east`, `north` metres from
 * the camera is under the target; returns the bearing the block says (null: none yet). */
async function aimOnMap(page, from, east = 11, north = 11) {
  const k = Math.cos((from[1] * Math.PI) / 180);
  const target = [from[0] + east / (111320 * k), from[1] + north / 111320];
  await bringToCentre(page, page.context(), target);
  await page.waitForTimeout(400);
  const deg = Number.parseInt((await said(page, "modifier.bearing")) || "", 10);
  return Number.isInteger(deg) ? deg : null;
}

/** The name's dialog after « envoyer »: the draw kept, the new camera's sheet open. */
async function keepName(page, { sheet = true } = {}) {
  await page.waitForSelector(hook("noms.dialog"), { timeout: 10000 });
  await tap(page, page.locator(hook("noms.keep")));
  await page.waitForFunction(
    () => new URLSearchParams(location.search).get("cam")?.startsWith("c"),
    null,
    { timeout: 20000 },
  );
  // Offline the API cannot answer for the new camera: nothing to show yet.
  if (sheet) await page.waitForSelector(hook("fiche.name"), { timeout: 20000 });
}

// --- the run -----------------------------------------------------------------------------
const pageErrors = [];
let offline = false; // requests fail by design while offline
let browser;
let lastPage = null; // screenshot on failure
/** The console errors being read (their argument's message), awaited before the check. */
const consoleRead = [];
try {
  const fx = await startApi();
  if (proxyMode === "caddy") await startCaddy();
  else await startNodeProxy();
  await waitFor("the proxy", async () => {
    try {
      return (await fetch(APP)).status === 401;
    } catch {
      return false;
    }
  });

  // Nothing without the password, the API included.
  const anon = await Promise.all(
    ["/", "/api/me/contributions", "/revue"].map(
      async (p) => (await fetch(new URL(p, APP))).status,
    ),
  );
  check(
    "anonymous: 401 everywhere",
    anon.every((s) => s === 401),
    anon.join(","),
  );

  browser = benchBrowser(
    await (engine === "chromium" ? chromium : webkit).launch(launchOptions(engine)),
    true,
  );
  const newContext = browser.newContext.bind(browser);
  browser.newContext = async (options) => {
    const context = await recorded(await newContext(options));
    const user = options?.httpCredentials?.username;
    return user ? signedIn(context, user) : context;
  };
  const phone = (user, extra = {}) =>
    browser.newContext({
      ...devices["iPhone 14"],
      httpCredentials: { username: user, password: PW },
      ...extra,
    });
  const context = await phone("ana");
  const page = await context.newPage();
  page.on("pageerror", (e) => pageErrors.push(`${e.message} ${e.stack?.split("\n")[1] ?? ""}`));
  // Offline fetches fail by design (the queue keeps what did not leave): the engines' fetch
  // failures are not errors of the page. An Error object logged (MapLibre's error event,
  // a tile that failed while offline and was told after the network came back) reads
  // « Error » here, its message in the argument (Chromium: « Failed to fetch »).
  const NETWORK =
    /Failed to load resource|ERR_INTERNET_DISCONNECTED|NetworkError|Load failed|Failed to fetch/;
  const watchConsole = (pg) =>
    pg.on("console", (m) => {
      if (m.type() !== "error" || offline) return;
      const where = `${m.location().url}:${m.location().lineNumber}`;
      consoleRead.push(
        (async () => {
          const said = await m
            .args()[0]
            ?.evaluate((e) => (e instanceof Error ? `${e.name}: ${e.message}` : null))
            .catch(() => null);
          const text = said ?? m.text();
          if (!NETWORK.test(text) && !NETWORK.test(m.text())) pageErrors.push(`${text} @ ${where}`);
        })(),
      );
    });
  watchConsole(page);

  const failedRequests = [];
  page.on("requestfailed", (r) =>
    failedRequests.push(`${r.method()} ${r.url()} ${r.failure()?.errorText}`),
  );
  page.on("response", (r) => r.status() >= 400 && failedRequests.push(`${r.status()} ${r.url()}`));

  // 1. Verify: « toujours là ? » then « oui » on the sheet, stored for the author.
  await openCamera(page, fx);
  await tap(page, page.locator(hook("fiche.still-yes")));
  await page.waitForSelector(hook("fiche.still-said"), { timeout: 15000 });
  const thanked = await said(page, "fiche.still-said");
  check(
    "verify: thanked on the sheet, taken back by « annuler »",
    /merci/.test(thanked) && /annuler/.test(thanked),
    thanked,
  );
  await waitFor("the verify stored", async () =>
    (await review()).some((c) => c.author === "ana" && c.answer === "present"),
  );
  check("verify: stored with author ana", true);

  // 2. Rights by tier (rules/game.yaml tiers): a new account may not move a camera someone
  // else placed (300 points), nor ask its removal (1000): the row has no pencil, and a move
  // posted anyway is refused by the API.
  const camAnswer = await (await asUser("ana", `/api/camera?camera=${fx.camera}`)).json();
  const meta = await (await asUser("ana", "/tiles/meta.json")).json();
  const today = new Date().toLocaleDateString("sv");
  const post = (user, body) =>
    asUser(user, "/api/contributions", {
      method: "POST",
      headers: { origin: ORIGIN, "content-type": "application/json" },
      body: JSON.stringify({
        build_id: meta.build_id,
        day: today,
        on_site: null,
        uuid: crypto.randomUUID(),
        ...body,
      }),
    });
  const forced = await post("ana", {
    kind: "move",
    camera: fx.camera,
    lon: fx.target[0],
    lat: fx.target[1],
    placement: "free",
  });
  const forcedBody = await forced.json().catch(() => ({}));
  check(
    "rights: another's camera, a new account: the API says what is missing, no pencil on the position, a move posted anyway refused",
    camAnswer.rights.move.allowed === false &&
      camAnswer.rights.move.missing === 300 &&
      camAnswer.rights.move.own === false &&
      camAnswer.rights.request_removal.allowed === false &&
      (await page.getAttribute(pencil("position"), "href")) === null &&
      (await page.getAttribute(pencil("height"), "href")) === "#" &&
      forced.status === 403,
    JSON.stringify({ rights: camAnswer.rights, forced: forced.status, forcedBody }),
  );

  // 3. « + ajouter » (Points of the CI extract, tests/fixtures/ci.osm.pbf: three facades with no
  // camera within 20 m, and one 2 m from the OSM camera n1925222797).
  const ADD = {
    full: [2.2403746, 48.8981364],
    alone: [2.2415777, 48.899896],
    offline: [2.2363862, 48.8969081],
    near: [2.2384104, 48.8967635],
    nearCamera: "n1925222797",
  };
  const adds = async () => (await review()).filter((c) => c.kind === "add");
  const onAdd = async (add) =>
    (await review()).filter((c) => c.target === add.uuid && c.kind !== "add");
  const page6 = await context.newPage();
  watchConsole(page6);
  page6.on(
    "pageerror",
    (e) => !offline && pageErrors.push(`${e.message} ${e.stack?.split("\n")[1] ?? ""}`),
  );
  const posted = [];
  page6.on("request", (r) => {
    if (r.method() === "POST" && new URL(r.url()).pathname === "/api/contributions")
      posted.push(r.postDataJSON());
  });
  /** The map's centre, in lon/lat, once the finger has let go. */
  const centreOf = (pg) => pg.evaluate(() => window.__map.getCenter().toArray());
  /** A finger slides the map under the pin by (dx, dy) CSS px. */
  const slideMap = async (pg, dx, dy) => {
    const mid = await pg.evaluate(() => {
      const m = window.__map;
      const box = m.getContainer().getBoundingClientRect();
      const c = m.project(m.getCenter());
      return { x: box.left + c.x, y: box.top + c.y };
    });
    await slide(
      pg,
      context,
      { x: mid.x - dx / 2, y: mid.y - dy / 2 },
      { x: mid.x + dx / 2, y: mid.y + dy / 2 },
    );
    await pg.waitForTimeout(700);
  };
  /** Every selector's element wholly inside the screen (a phone's buttons). */
  const insideScreen = (pg, selectors) =>
    pg.evaluate(
      (sels) =>
        sels.map((s) => {
          const r = document.querySelector(s)?.getBoundingClientRect();
          return Boolean(
            r &&
              r.width > 0 &&
              r.left >= 0 &&
              r.top >= 0 &&
              r.right <= window.innerWidth &&
              r.bottom <= window.innerHeight,
          );
        }),
      selectors,
    );
  /** The living layer draws the camera at `near` (within 5 m), polled for 8 s. */
  const liveShown = async (pg, near, absent = false) => {
    const t0 = Date.now();
    let n = 0;
    while (Date.now() - t0 < 8000) {
      n = await pg.evaluate(
        (at) =>
          window.__map.querySourceFeatures("live-cameras").filter((f) => {
            const [x, y] = f.geometry.coordinates;
            const k = Math.cos((at[1] * Math.PI) / 180);
            return Math.hypot((x - at[0]) * k, y - at[1]) * 111320 < 5;
          }).length,
        near,
      );
      if (absent ? n === 0 : n > 0) break;
      await pg.waitForTimeout(250);
    }
    return n > 0;
  };
  let full;
  {
    // 3a. A complete add: a dome, aimed, at the first floor, public. Nothing leaves before
    // « envoyer »; the add is stored where the pin stood when « valider » was tapped (the
    // map slid by a finger first), the bearing is the one aimed from that point.
    await startAdd(page6, ADD.full);
    await slideMap(page6, 60, 70);
    const centre = await centreOf(page6);
    await placeValidated(page6);
    await answerAdd(page6, "shape", "shape", "dome");
    await page6.keyboard.press("Escape");
    await tap(page6, page6.locator(apencil("direction")));
    await page6.waitForSelector(mapLine("direction"), { timeout: 10000 });
    await page6.waitForTimeout(600);
    const bearing = await aimOnMap(page6, centre);
    const inScreen = await insideScreen(page6, [
      `${mapLine("direction")} ${hook("modifier.map-ok")}`,
      `${mapLine("direction")} ${hook("modifier.map-back")}`,
    ]);
    await validateOnMap(page6, "direction");
    await answerAdd(page6, "height", "mount", "first");
    await page6.keyboard.press("Escape");
    await answerAdd(page6, "owner", "operator", "public");
    await page6.keyboard.press("Escape");
    const beforeSend = { posted: posted.length, adds: (await adds()).length };
    check(
      "add: nothing leaves before « envoyer »",
      beforeSend.posted === 0 && beforeSend.adds === 0 && bearing !== null,
      JSON.stringify(beforeSend),
    );
    check(
      "add: on a phone the direction's two buttons are inside the screen",
      inScreen.every(Boolean),
      JSON.stringify(inScreen),
    );
    await tap(page6, page6.locator(hook("ajouter.send")));
    await keepName(page6);
    await waitFor("the add and its answers", async () => (await adds()).length === 1);
    full = (await adds())[0];
    await waitFor("its four answers", async () => (await onAdd(full)).length === 4);
    const answers = await onAdd(full);
    const dir = answers.find((a) => a.kind === "direction");
    check(
      "add: stored where the pin stood at « valider » (the map slid first), free, not pulled",
      full.payload.placement === "free" &&
        full.payload.pulled === false &&
        metres([full.lon, full.lat], centre) < 0.5,
      JSON.stringify({ at: [full.lon, full.lat], centre, placement: full.payload.placement }),
    );
    check(
      "add: the bearing is the one aimed from the pin (11 m north-east: about 45°)",
      dir?.direction !== undefined &&
        Math.abs(dir.direction - 45) <= 8 &&
        bearing === dir.direction,
      JSON.stringify({ stored: dir?.direction, shown: bearing }),
    );
    check(
      "add: complete — the camera's id from its uuid, four answers on it (shape, direction, height, who films)",
      full.camera === `c${full.uuid.replaceAll("-", "").slice(0, 12)}` &&
        full.osm_type === null &&
        answers.every((a) => a.camera === full.camera && a.osm_type === null) &&
        new Set(answers.map((a) => a.kind)).size === 4 &&
        answers.find((a) => a.kind === "shape")?.answer === "dome" &&
        answers.find((a) => a.kind === "height")?.answer === "first" &&
        answers.find((a) => a.kind === "operator")?.answer === "public",
      JSON.stringify(answers.map((a) => [a.kind, a.answer])),
    );
    await page6.waitForSelector(hook("fiche.pending"), { timeout: 15000 });
    check(
      "add: the new camera's sheet opens on its id, its pending box with « modifier » and « annuler », its camera drawn at once on the map",
      new URL(page6.url()).searchParams.get("cam") === full.camera &&
        (await hasHook(page6, "fiche.pending-modify")) &&
        (await hasHook(page6, "fiche.pending-undo")) &&
        (await liveShown(page6, [full.lon, full.lat])),
      page6.url(),
    );
  }

  let alone;
  let beside;
  {
    // 3b. Every line left alone: the add leaves with no answer (an untouched line sends
    // nothing), stored free.
    await startAdd(page6, ADD.alone);
    await placeValidated(page6);
    await tap(page6, page6.locator(hook("ajouter.send")));
    await keepName(page6);
    await waitFor("the add with no answer", async () => (await adds()).length === 2);
    alone = (await adds()).find((c) => c.uuid !== full.uuid);
    await page6.waitForTimeout(800);
    check(
      "add: every line left alone, stored free with no answer",
      alone.payload.placement === "free" && (await onAdd(alone)).length === 0,
      JSON.stringify((await onAdd(alone)).map((a) => a.kind)),
    );

    // 3c. Duplicates: a camera of the map 2 m away is listed; a row opens its sheet and sends
    // nothing; « non, une autre → » goes on and the camera is kept in `near`.
    await startAdd(page6, ADD.near);
    await page6.waitForFunction(
      () => window.__map.querySourceFeatures("detail", { sourceLayer: "cameras" }).length > 0,
      null,
      { timeout: 30000 },
    );
    await placeValidated(page6, { past: false });
    const dupes = await page6
      .locator(hook("ajouter.near-camera"))
      .evaluateAll((as) => as.map((a) => a.dataset.camera));
    check("add: duplicates list the camera 2 m away", dupes.includes(ADD.nearCamera), `${dupes}`);
    await tap(
      page6,
      page6.locator(`${hook("ajouter.near-camera")}[data-camera='${ADD.nearCamera}']`),
    );
    await page6.waitForFunction(
      (c) => new URLSearchParams(location.search).get("cam") === c,
      ADD.nearCamera,
      { timeout: 15000 },
    );
    await page6.waitForTimeout(4000);
    check(
      "add: a listed camera's row goes to its address (?cam=), nothing sent",
      (await adds()).length === 2 && posted.filter((b) => b.kind === "add").length === 2,
      `${(await adds()).length} adds`,
    );
    // PAGE DEFECT (also met by smoke-ajouter's mock, both engines): the address says ?cam= but
    // the panel stays empty and hidden, the add over.
    const listedSheet = await page6
      .waitForSelector(hook("fiche.name"), { timeout: 8000 })
      .then(() => true)
      .catch(() => false);
    check("add: a listed camera's row opens its sheet (its name shown)", listedSheet, page6.url());
    // 3d. Abandoned after an answer: nothing leaves, nothing waits on the phone.
    const beforeAbandon = { adds: (await adds()).length, posted: posted.length };
    await startAdd(page6, [ADD.full[0], ADD.full[1] + 0.0004]); // ~45 m north
    await placeValidated(page6);
    await answerAdd(page6, "shape", "shape", "dome");
    await page6.keyboard.press("Escape");
    await tap(page6, page6.locator(hook("ajouter.abandon")));
    await page6.waitForFunction(() => !location.search.includes("ajouter"), null, {
      timeout: 10000,
    });
    await page6.waitForTimeout(1500);
    check(
      "add: abandoned after an answer, nothing sent nor queued",
      (await adds()).length === beforeAbandon.adds &&
        posted.length === beforeAbandon.posted &&
        (await page6.locator("#queue-count").isHidden()),
      JSON.stringify({ ...beforeAbandon, posted: posted.length }),
    );
    // 3c'. « non, une autre → » sends, the camera kept in `near`.
    await startAdd(page6, ADD.near);
    await placeValidated(page6);
    await tap(page6, page6.locator(hook("ajouter.send")));
    await keepName(page6);
    await waitFor("the add beside a camera", async () => (await adds()).length === 3);
    beside = (await adds()).find((c) => ![full.uuid, alone.uuid].includes(c.uuid));
    check(
      "add: « non, une autre » sends, the camera kept in near",
      beside.payload.near.includes(ADD.nearCamera),
      JSON.stringify(beside.payload.near),
    );

    // 3e. Offline: the add and its answers wait on the phone, then leave, the add first.
    await page6.evaluate(
      ([lat, lng]) => window.__map.jumpTo({ center: [lng, lat], zoom: 19 }),
      [ADD.offline[1], ADD.offline[0]],
    );
    await idle(page6);
    offline = true;
    await context.setOffline(true);
    await startAdd(page6, ADD.offline, { online: false, reuse: true });
    const offlineAt = await centreOf(page6);
    await placeValidated(page6);
    // A tube: its height, then its tilt; the direction left on « je ne sais pas » on the map.
    await answerAdd(page6, "shape", "shape", "bullet");
    await page6.keyboard.press("Escape");
    await tap(page6, page6.locator(apencil("direction")));
    await page6.waitForSelector(mapLine("direction"), { timeout: 10000 });
    await tap(page6, page6.locator(`${mapLine("direction")} ${hook("modifier.map-back")}`));
    await page6.waitForSelector(mapLine("direction"), { state: "detached", timeout: 10000 });
    await answerAdd(page6, "height", "mount", "first");
    await answerAdd(page6, "tilt", "tilt", "slight");
    await page6.keyboard.press("Escape");
    await tap(page6, page6.locator(hook("ajouter.send")));
    await keepName(page6, { sheet: false });
    const waiting = await page6
      .waitForFunction(
        () => /[1-9]\d* en attente/.test(document.getElementById("queue-count")?.textContent ?? ""),
        null,
        { timeout: 15000 },
      )
      .then(() => page6.locator("#queue-count").innerText())
      .catch(() => "none");
    check(
      "add: offline, the add and its answers (a tube: shape, height, tilt) wait on the phone, the counter says so",
      /^[4-9] en attente/.test(waiting),
      waiting,
    );
    await context.setOffline(false);
    await page6.waitForFunction(() => document.getElementById("queue-count").hidden, null, {
      timeout: 60000,
    });
    await idle(page6);
    offline = false;
    await waitFor("the offline add stored", async () =>
      (await adds()).some((c) => metres([c.lon, c.lat], offlineAt) < 0.5),
    );
    const queuedAdd = (await adds()).find((c) => metres([c.lon, c.lat], offlineAt) < 0.5);
    await waitFor("its answers", async () => (await onAdd(queuedAdd)).length === 3, 60000);
    const queuedAnswers = await onAdd(queuedAdd);
    check(
      "add: offline, sent on reconnect, the add first and its answers on it (shape, height, tilt carrying the height)",
      queuedAnswers.find((a) => a.kind === "shape")?.answer === "bullet" &&
        queuedAnswers.find((a) => a.kind === "height")?.answer === "first" &&
        queuedAnswers.find((a) => a.kind === "tilt")?.answer === "slight" &&
        queuedAnswers.find((a) => a.kind === "tilt")?.payload.aim_height === "first",
      JSON.stringify(queuedAnswers.map((a) => [a.kind, a.answer, a.payload.aim_height])),
    );

    // 3f. « Multi-boules »: « Nombre de boules » under the shape (« je ne sais pas », 2 to the
    // build's max), the direction no longer asked (all around: a line offered, not asked), a
    // height; sent with dome_count 3, then with « je ne sais pas » (no dome_count at all).
    const multiAdd = async (at, count) => {
      await startAdd(page6, at);
      await placeValidated(page6);
      await tap(page6, page6.locator(apencil("shape")));
      await page6.waitForSelector(choice("shape", "multidome"), { timeout: 10000 });
      await tap(page6, page6.locator(choice("shape", "multidome")));
      await page6.waitForSelector(choice("count", "3"), { timeout: 10000 });
      const counts = await page6
        .locator(`${hook("modifier.choice")}[data-field='count']`)
        .evaluateAll((bs) => bs.map((b) => b.dataset.answer));
      await tap(page6, page6.locator(choice("count", count)));
      await page6.keyboard.press("Escape");
      await answerAdd(page6, "height", "mount", "first");
      await page6.keyboard.press("Escape");
      return counts;
    };
    const countsSeen = await multiAdd([ADD.full[0], ADD.full[1] + 0.0004], "3");
    await tap(page6, page6.locator(hook("ajouter.send")));
    await keepName(page6);
    await waitFor("the multi-dome with 3 domes", async () =>
      posted.some((b) => b.kind === "shape" && b.answer === "multidome" && b.dome_count === 3),
    );
    const multi3 = (await adds()).find((c) => !beforeMulti(c));
    function beforeMulti(c) {
      return [full.uuid, alone.uuid, beside.uuid, queuedAdd.uuid].includes(c.uuid);
    }
    await waitFor("its shape stored", async () =>
      (await onAdd(multi3)).some((a) => a.kind === "shape"),
    );
    const shape3 = (await onAdd(multi3)).find((a) => a.kind === "shape");
    check(
      "add: « Multi-boules », « Nombre de boules » from « je ne sais pas » then 2 to 6; sent with dome_count 3",
      countsSeen.join(",") === "unknown,2,3,4,5,6" &&
        shape3?.answer === "multidome" &&
        shape3.dome_count === 3,
      JSON.stringify({ countsSeen, shape: shape3?.answer, n: shape3?.dome_count }),
    );
    const bodies = posted.length;
    await multiAdd([ADD.full[0] + 0.0006, ADD.full[1] + 0.0004], "unknown");
    await tap(page6, page6.locator(hook("ajouter.send")));
    await keepName(page6);
    await waitFor("the multi-dome with no count sent", async () =>
      posted
        .slice(bodies)
        .some((b) => b.kind === "shape" && b.answer === "multidome" && !("dome_count" in b)),
    );
    check("add: « Multi-boules » with « je ne sais pas » leaves without dome_count", true);
  }
  console.log("STOP");
  await Promise.all(consoleRead);
  check("no page or console errors", pageErrors.length === 0, pageErrors.slice(0, 3).join(" | "));
} catch (e) {
  const shot = join(tmp, "failure.png");
  await lastPage?.screenshot({ path: shot }).catch(() => {});
  const report = await failureReport(lastPage);
  writeFileSync(join(tmp, "failure.txt"), `${report}\n`);
  check(
    "run",
    false,
    `${e instanceof Error ? e.stack : String(e)}\n  screenshot: ${shot}\n${report}`,
  );
} finally {
  await browser?.close();
  for (const c of children) c.kill("SIGTERM");
}
const failed = checks.filter((c) => !c.ok);
console.log(`${checks.length - failed.length}/${checks.length} checks passed`);
process.exit(failed.length ? 1 : 0);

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
//   - /revue, the suivi (the team's page): access, the tabs, « comptes », « changements »,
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
/** The proof of one grave gesture, which its route takes once. */
const proofOf = (gesture) => reauthOf(APP, ORIGIN, "rev", { Authorization: basic("rev") }, gesture);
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

/** Slide the map so that `target` comes to the centre, the finger going past the centre by half
 * the way: a target far from it may stand under the bar, where no finger takes the map. A pan
 * starts only past the map's click tolerance (10 px): each slide travels the distance plus that
 * tolerance, and is repeated until the target is within 3 px. `hold` runs on each slide, finger down: the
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
    const half = { x: ((to.x - from.x) * k) / 2, y: ((to.y - from.y) * k) / 2 };
    const start = { x: to.x - half.x, y: to.y - half.y };
    await slide(page, context, start, { x: to.x + half.x, y: to.y + half.y }, hold);
  }
  await page.waitForTimeout(700); // debounce + preview
}

const metres = (a, b) => {
  const rad = Math.PI / 180;
  const dx = (b[0] - a[0]) * rad * Math.cos(((a[1] + b[1]) / 2) * rad) * 6371008.8;
  const dy = (b[1] - a[1]) * rad * 6371008.8;
  return Math.hypot(dx, dy);
};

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
const ADD_BUTTON = "#fab-add";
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
  // The map on the camera (a slow start can leave it at the page's default view for a moment).
  await page
    .waitForFunction(
      ([x, y]) => {
        const c = window.__map?.getCenter();
        return c && Math.hypot(c.lng - x, c.lat - y) < 0.001;
      },
      [lon, lat],
      { timeout: 15000 },
    )
    .catch(() => {});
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

/** The foot's « envoyer » tapped: the after-send plays on the sheet (offline, nothing answers:
 * the counter shows what waits on the phone). */
async function sendDraft(page, { queued = false } = {}) {
  await tap(page, page.locator(hook("modifier.send")));
  if (queued)
    await page.waitForFunction(() => !document.getElementById("queue-count")?.hidden, null, {
      timeout: 20000,
    });
  else await page.waitForSelector(hook("fiche.sent"), { state: "attached", timeout: 20000 });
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

/** After « envoyer » (the name shown is the one that goes): the new camera's sheet open. */
async function newSheet(page, { sheet = true } = {}) {
  await page.waitForFunction(
    () => new URLSearchParams(location.search).get("cam")?.startsWith("c"),
    null,
    { timeout: 20000 },
  );
  // Offline the API cannot answer for the new camera: nothing to show yet.
  if (sheet) await page.waitForSelector(hook("fiche.name"), { timeout: 20000 });
}

/** The sheet put away (Escape): the map's buttons and the queue's counter are not under it. */
async function closeSheet(page) {
  if (!(await page.locator(hook("fiche")).count())) return;
  await page.keyboard.press("Escape");
  await page.waitForSelector(hook("fiche"), { state: "detached", timeout: 10000 });
}

/** « Vos contributions »: the queue's counter clicked (its place among the shell's buttons
 * changes with the layout: the click is the button's own, not a finger on a spot), the dialog in. */
const WITHDRAW = ":is(.mine-withdraw, [data-withdraw])";
async function openMineList(page) {
  await page.locator("#queue-count").dispatchEvent("click");
  await page.waitForSelector("#mine", { timeout: 10000 });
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
  // « envoi… » first: thanked once the site has it.
  await page
    .waitForFunction(
      (s) => /merci/.test(document.querySelector(s)?.textContent ?? ""),
      hook("fiche.still-said"),
      { timeout: 15000 },
    )
    .catch(() => {});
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
    return absent ? n === 0 : n > 0;
  };
  /** Another name, by its pencil: written, or drawn again until it differs (« garder »). */
  const nameIt = async (written = null) => {
    await tap(page6, page6.locator(hook("ajouter.rename")));
    await page6.waitForSelector(hook("noms.input"), { timeout: 10000 });
    if (written) await page6.fill(hook("noms.input"), written);
    else await tap(page6, page6.locator(hook("noms.another")));
    await tap(page6, page6.locator(hook("noms.keep")));
    await page6.waitForSelector(hook("noms.dialog"), { state: "detached", timeout: 10000 });
  };
  /** The name shown as « envoyer » is pressed is the one stored (the add's row, null for the one
   * drawn), the one the API gives to anybody and the one the new camera's sheet shows. */
  const nameStored = async (how, shown, add, stored) => {
    const theirs = (await (await asUser("bob", `/api/camera?camera=${add.camera}`)).json()).name;
    const sheet = await said(page6, "fiche.name");
    check(
      `add: the name ${how}: shown at « envoyer », stored, answered and on its sheet the same`,
      shown !== "" &&
        (add.payload.name ?? null) === stored &&
        add.payload.name_draw === undefined &&
        theirs === shown &&
        sheet === shown,
      JSON.stringify({ shown, row: add.payload.name ?? null, theirs, sheet }),
    );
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
    const drawn = await said(page6, "ajouter.name");
    await tap(page6, page6.locator(hook("ajouter.send")));
    await newSheet(page6);
    await waitFor("the add and its answers", async () => (await adds()).length === 1);
    full = (await adds())[0];
    await waitFor("its four answers", async () => (await onAdd(full)).length === 4);
    await nameStored("drawn, its shape said before the send", drawn, full, null);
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
      "add: the new camera's sheet opens on its id, its points that wait and « annuler », its camera drawn at once on the map",
      new URL(page6.url()).searchParams.get("cam") === full.camera &&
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
    await nameIt("Essai Mirador");
    const written = await said(page6, "ajouter.name");
    const viewNow = () =>
      page6.evaluate(() => {
        const m = window.__map;
        return { at: m.getCenter().toArray(), z: m.getZoom() };
      });
    const viewSent = await viewNow();
    await tap(page6, page6.locator(hook("ajouter.send")));
    await newSheet(page6);
    // The camera on the map, its sheet open, its points played: 55 m of field, more than is seen.
    await page6.waitForSelector(hook("fiche.sent"), { state: "attached", timeout: 15000 });
    await page6.waitForFunction(() => document.body.classList.contains("focus"), null, {
      timeout: 15000,
    });
    await page6.waitForTimeout(1500);
    const viewAfter = await viewNow();
    check(
      "add: once sent, the view stays as the camera was put, close by",
      metres(viewAfter.at, viewSent.at) < 0.2 && Math.abs(viewAfter.z - viewSent.z) < 0.01,
      JSON.stringify({ viewSent, viewAfter }),
    );
    await waitFor("the add with no answer", async () => (await adds()).length === 2);
    alone = (await adds()).find((c) => c.uuid !== full.uuid);
    await nameStored("written", written, alone, "Essai Mirador");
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
    // The row is handled once: the add's own view goes, the camera's sheet mounts and stays.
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
    const firstDrawn = await said(page6, "ajouter.name");
    await nameIt();
    const other = await said(page6, "ajouter.name");
    check("add: « un autre » shows another name", other !== firstDrawn, `${firstDrawn} ${other}`);
    await tap(page6, page6.locator(hook("ajouter.send")));
    await newSheet(page6);
    await waitFor("the add beside a camera", async () => (await adds()).length === 3);
    beside = (await adds()).find((c) => ![full.uuid, alone.uuid].includes(c.uuid));
    await nameStored("« un autre », kept", other, beside, other);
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
    // With adds made since the build in view, their streets are worked out on the page: once
    // drawn, the map is at rest. (A paint set again at each rest draws it again, without end.)
    // Waited for: on a busy machine the last of the settling comes late, a map that draws for good
    // never leaves these 1.5 s.
    const atRest = await page6.evaluate(
      () =>
        new Promise((done) => {
          const start = performance.now();
          let [last, frames] = [start, 0];
          const drew = () => {
            last = performance.now();
            frames++;
          };
          window.__map.on("render", drew);
          const look = setInterval(() => {
            const now = performance.now();
            const quiet = now - last >= 1500;
            if (!quiet && now - start < 20000) return;
            clearInterval(look);
            window.__map.off("render", drew);
            done({ quiet, frames, s: Math.round((now - start) / 100) / 10 });
          }, 50);
        }),
    );
    check(
      "add: the map at rest draws nothing more, the adds' streets on it",
      atRest.quiet,
      JSON.stringify(atRest),
    );
    offline = true;
    await context.setOffline(true);
    await startAdd(page6, ADD.offline, { online: false, reuse: true });
    const offlineAt = await centreOf(page6);
    await placeValidated(page6);
    await nameIt("Essai Hors Ligne");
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
    const offlineName = await said(page6, "ajouter.name");
    await tap(page6, page6.locator(hook("ajouter.send")));
    await newSheet(page6, { sheet: false });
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
    await nameStored(
      "written, the shape changed after, sent once the network is back",
      offlineName,
      queuedAdd,
      "Essai Hors Ligne",
    );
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
    // Drawn, then its shape said and changed: the name is the last shape's.
    const asMulti = await said(page6, "ajouter.name");
    await answerAdd(page6, "shape", "shape", "dome");
    const asDome = await said(page6, "ajouter.name");
    await tap(page6, page6.locator(choice("shape", "multidome")));
    await tap(page6, page6.locator(choice("count", "3")));
    await page6.keyboard.press("Escape");
    const again = await said(page6, "ajouter.name");
    check(
      "add: a drawn name follows the shape, and comes back with it",
      asMulti !== asDome && again === asMulti,
      `${asMulti} / ${asDome} / ${again}`,
    );
    await tap(page6, page6.locator(hook("ajouter.send")));
    await newSheet(page6);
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
    await nameStored("drawn, the shape changed after", again, multi3, null);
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
    await newSheet(page6);
    await waitFor("the multi-dome with no count sent", async () =>
      posted
        .slice(bodies)
        .some((b) => b.kind === "shape" && b.answer === "multidome" && !("dome_count" in b)),
    );
    check("add: « Multi-boules » with « je ne sais pas » leaves without dome_count", true);
  }

  // 4. Seen from another account: the camera ana added is on the map for bob at once (the
  // living layer) and has its sheet; its pending box is ana's alone. His « oui » confirms
  // it: ana's points, pending until then, count (rules/game.yaml, score.py).
  const dashboard = async (user) => (await asUser(user, "/api/me/dashboard")).json();
  const anaCam = async () => (await asUser("ana", `/api/camera?camera=${full.camera}`)).json();
  const anaBefore = await dashboard("ana");
  const pendingBefore = (await anaCam()).pending_points;
  check(
    "points: ana's add and its four answers are pending, waiting for a confirmation, none counted yet",
    pendingBefore?.points > 0 &&
      pendingBefore.waits.includes("confirmation") &&
      pendingBefore.uuids.length === 5 &&
      pendingBefore.undo === true &&
      anaBefore.points.total === 0 &&
      anaBefore.points.pending >= pendingBefore.points,
    JSON.stringify({ pendingBefore, points: anaBefore.points }),
  );
  const bobContext = await phone("bob");
  const bobPage = await bobContext.newPage();
  watchConsole(bobPage);
  bobPage.on("pageerror", (e) => pageErrors.push(`${e.message}`));
  await openCamera(bobPage, { camera: full.camera, at: [full.lon, full.lat] });
  const bobName = await said(bobPage, "fiche.name");
  check(
    "add: another account sees the camera on its map at once and has its sheet, without the author's pending box",
    bobName !== "" &&
      !(await hasHook(bobPage, "fiche.pending")) &&
      (await liveShown(bobPage, [full.lon, full.lat])),
    bobName,
  );
  await tap(bobPage, bobPage.locator(hook("fiche.still-yes")));
  await bobPage.waitForSelector(hook("fiche.still-said"), { timeout: 15000 });
  await waitFor("bob's confirmation stored", async () =>
    (await review()).some(
      (c) => c.author === "bob" && c.camera === full.camera && c.answer === "present",
    ),
  );
  const anaAfter = await dashboard("ana");
  check(
    "points: bob's confirmation counts ana's points of that camera, her others stay pending",
    (await anaCam()).pending_points === null &&
      anaAfter.points.total === pendingBefore.points &&
      anaBefore.pending.some((p) => p.camera === full.camera) &&
      anaAfter.pending.every((p) => p.camera !== full.camera),
    JSON.stringify({
      was: pendingBefore.points,
      before: anaBefore.points,
      points: anaAfter.points,
      box: (await anaCam()).pending_points,
    }),
  );

  // 5. « Modifier » the position of one's own add (the tier's right: a camera one added is
  // one's own to move): the pencil opens the map's line, the pin's tip stays where the map's
  // centre is while the finger is down, « valider » keeps the point, « envoyer » stores the move
  // where the target stood, free, with its field.
  await openCamera(page, { camera: full.camera, at: [full.lon, full.lat] });
  const ownRights = (await anaCam()).rights;
  check(
    "rights: one's own add may be moved (own), whatever the points",
    ownRights.move.allowed === true && ownRights.move.own === true,
    JSON.stringify(ownRights.move),
  );
  const movesBefore = new Set((await review()).map((c) => c.uuid));
  await openLine(page, "position", true);
  const k = Math.cos((full.lat * Math.PI) / 180);
  const movedTo = [full.lon + 12 / (111320 * k), full.lat];
  const [far] = await targetAndCentre(page, movedTo);
  await slide(page, context, far, { x: far.x - 80, y: far.y - 60 });
  let tip = null;
  await bringToCentre(page, context, movedTo, async () => {
    tip = await page.evaluate(() => {
      const m = window.__map;
      const box = m.getContainer().getBoundingClientRect();
      const c = m.project(m.getCenter());
      const r = document.querySelector("[data-go='modifier.pin-tip']")?.getBoundingClientRect();
      return r
        ? Math.hypot(
            r.left + r.width / 2 - (box.left + c.x),
            r.top + r.height / 2 - (box.top + c.y),
          )
        : null;
    });
  });
  const centreMove = await centreOf(page);
  const inScreenMove = await insideScreen(page, [
    `${mapLine("position")} ${hook("modifier.map-ok")}`,
    `${mapLine("position")} ${hook("modifier.map-back")}`,
  ]);
  await validateOnMap(page, "position");
  await sendDraft(page);
  await waitFor("the move stored", async () =>
    (await review()).some((c) => c.kind === "move" && !movesBefore.has(c.uuid)),
  );
  const move = (await review()).find((c) => c.kind === "move" && !movesBefore.has(c.uuid));
  check(
    "move: the pin's tip follows the map's centre while the finger is down; the buttons are inside the screen",
    tip !== null && tip < 2 && inScreenMove.every(Boolean),
    JSON.stringify({ tip, inScreenMove }),
  );
  check(
    "move: stored where the target stood (the map's centre at « valider »), free, never pulled, with its field, on the camera's add",
    move.camera === full.camera &&
      metres([move.lon, move.lat], centreMove) < 0.5 &&
      move.payload.placement === "free" &&
      move.payload.pulled === false &&
      (move.payload.bands?.features.length ?? 0) > 0,
    JSON.stringify({
      at: [move.lon, move.lat],
      centre: centreMove,
      placement: move.payload.placement,
    }),
  );
  const drawnForAuthor = await liveShown(page, [move.lon, move.lat]);
  await openCamera(bobPage, { camera: full.camera, at: [move.lon, move.lat] });
  const drawnForBob = await liveShown(bobPage, [move.lon, move.lat]);
  const oldPlaceBob = await liveShown(bobPage, [full.lon, full.lat], true);
  check(
    "move: the camera is drawn at its new place at once for its author, and for another account (not at the old one)",
    drawnForAuthor && drawnForBob && oldPlaceBob,
    JSON.stringify({ drawnForAuthor, drawnForBob, oldPlaceBob }),
  );

  // 6. « Modifier » in the sheet, on a camera of the map (the CI fixture's: type unknown, who
  // films unknown or private, direction not surveyed): the shape, the direction aimed from the
  // camera on the map, who films; the three leave in one batch where each is published.
  const d2 = fx.complete;
  const page3 = await context.newPage();
  watchConsole(page3);
  page3.on("pageerror", (e) => !offline && pageErrors.push(`${e.message}`));
  const sentPieces = async (before) =>
    (await review()).filter((c) => c.batch && !before.has(c.uuid));
  {
    await openCamera(page3, d2.three);
    const known3 = new Set((await review()).map((c) => c.uuid));
    await openLine(page3, "shape");
    await tap(page3, page3.locator(choice("shape", "dome")));
    await page3.keyboard.press("Escape");
    await openLine(page3, "direction", true);
    await page3.waitForTimeout(600);
    // The aim starts from the camera: the map's centre is on it, nothing aimed yet.
    const startCentre = await centreOf(page3);
    const waitsAtFirst =
      (await page3.getAttribute(
        `${mapLine("direction")} ${hook("modifier.map-ok")}`,
        "aria-disabled",
      )) === "true" || !(await hasHook(page3, "modifier.bearing"));
    const bearing3 = await aimOnMap(page3, d2.three.at);
    await validateOnMap(page3, "direction");
    await openLine(page3, "owner");
    await tap(page3, page3.locator(choice("operator", "household")));
    await page3.keyboard.press("Escape");
    const footCount = await said(page3, "modifier.count");
    await sendDraft(page3);
    await waitFor("the send stored", async () => (await sentPieces(known3)).length === 3);
    const sent3 = await sentPieces(known3);
    const dir3 = sent3.find((c) => c.kind === "direction");
    check(
      "modify: the aim starts from the camera (the map's centre on it, nothing aimed yet), then the bearing slid under the target",
      metres(startCentre, d2.three.at) < 1 &&
        waitsAtFirst &&
        bearing3 !== null &&
        Math.abs(bearing3 - 45) <= 8,
      JSON.stringify({ startCentre, at: d2.three.at, waitsAtFirst, bearing3 }),
    );
    check(
      "modify: one send, its three pieces in one batch, each published, the bearing as aimed",
      /^3 modifications/.test(footCount) &&
        new Set(sent3.map((c) => c.batch)).size === 1 &&
        sent3.every((c) => c.status === "published" && c.camera === d2.three.camera) &&
        dir3?.direction === bearing3 &&
        sent3.some((c) => c.kind === "shape" && c.answer === "dome") &&
        sent3.some((c) => c.kind === "operator" && c.answer === "household"),
      JSON.stringify({ footCount, pieces: sent3.map((c) => [c.kind, c.answer, c.direction]) }),
    );
  }

  {
    // 6b. Offline: a tube at the first floor, a business; the three pieces kept on the phone,
    // then sent whole, in one batch.
    await openCamera(page3, d2.three);
    offline = true;
    await context.setOffline(true);
    await openLine(page3, "shape");
    await tap(page3, page3.locator(choice("shape", "bullet")));
    await openLine(page3, "height");
    await tap(page3, page3.locator(choice("mount", "first")));
    await openLine(page3, "owner");
    await tap(page3, page3.locator(choice("operator", "business")));
    await page3.keyboard.press("Escape");
    const known3 = new Set((await review()).map((c) => c.uuid));
    await sendDraft(page3, { queued: true });
    const counter3 = await page3
      .waitForFunction(
        () => /^3 en attente/.test(document.getElementById("queue-count")?.textContent ?? ""),
        null,
        { timeout: 15000 },
      )
      .then(() => page3.locator("#queue-count").innerText())
      .catch(async () => (await page3.locator("#queue-count").innerText()).trim());
    check(
      "modify offline: a tube's shape, height and who films kept on the phone, the counter says three",
      /^3 en attente/.test(counter3),
      counter3,
    );
    // The counter stays in sight over the open sheet and can be tapped there: without network the
    // « hors ligne » bar's, alone (docs/interface/map.md 1.11), which opens the window at once where
    // nothing is kept (p17-keep: by its page). The window follows the queue: once the network is
    // back, nothing « attend encore ».
    const seen = await page3.evaluate((bar) => {
      const shown = [document.getElementById("queue-count"), document.querySelector(bar)].filter(
        (e) => e?.getClientRects().length,
      );
      const r = shown[0].getBoundingClientRect();
      const at = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      return {
        sheet: Boolean(document.querySelector("[data-go='fiche']")),
        counters: shown.length,
        size: [Math.round(r.width), Math.round(r.height)],
        top: at === shown[0],
        out: r.right > innerWidth || r.left < 0,
      };
    }, hook("shell.waiting"));
    check(
      "one counter of what waits stays in sight over an open sheet",
      seen.sheet && seen.counters === 1 && seen.size[1] >= 32 && seen.top && !seen.out,
      JSON.stringify(seen),
    );
    await tap(page3, page3.locator(hook("shell.waiting")));
    await page3.waitForSelector("#mine [data-withdraw]", { timeout: 10000 });
    const mineLines = () =>
      page3.evaluate(() => ({
        waiting: document.querySelectorAll("#mine li[data-uuid]").length,
        still: /attend(ent)? encore/.test(
          [...document.querySelectorAll("#mine p:not([hidden])")]
            .map((p) => p.textContent)
            .join(" "),
        ),
        sent: document.querySelectorAll("#mine .mine-list li:not([data-uuid])").length,
        offline: /Hors ligne/.test(document.getElementById("mine")?.textContent ?? ""),
      }));
    const mineBefore = await mineLines();
    await context.setOffline(false);
    await page3.waitForFunction(() => document.getElementById("queue-count").hidden, null, {
      timeout: 60000,
    });
    offline = false;
    let sentOffline = [];
    await waitFor("the offline send stored", async () => {
      sentOffline = await sentPieces(known3);
      return sentOffline.length === 3;
    });
    await page3
      .waitForFunction(
        () => document.querySelectorAll("#mine .mine-list li:not([data-uuid])").length > 0,
        null,
        { timeout: 10000 },
      )
      .catch(() => {});
    const mineAfter = await mineLines();
    const mineWords = await page3.evaluate(() => document.getElementById("mine").innerText);
    check(
      "« vos contributions » says what is, a day in French: no review to pass, no build's name, no ISO day",
      !/revue|au build|\(carte |\d{4}-\d{2}-\d{2}/.test(mineWords) &&
        /\d{1,2}(er)? (janv|févr|mars|avr|mai|juin|juil|août|sept|oct|nov|déc)/.test(mineWords),
      mineWords.replace(/\s+/g, " ").slice(0, 400),
    );
    check(
      "« vos contributions » open while the send leaves: nothing waits any more, the list is there",
      mineBefore.waiting === 3 &&
        mineBefore.still &&
        mineAfter.waiting === 0 &&
        !mineAfter.still &&
        !mineAfter.offline &&
        mineAfter.sent >= 3,
      JSON.stringify({ mineBefore, mineAfter }),
    );
    // Escape closes the window alone: the sheet under it stays.
    await page3.keyboard.press("Escape");
    check(
      "Escape on « vos contributions » leaves the sheet open",
      (await page3.locator("#mine").count()) === 0 &&
        (await page3.locator(hook("fiche")).count()) === 1,
    );
    check(
      "modify offline: resent whole, one batch, each published",
      new Set(sentOffline.map((c) => c.batch)).size === 1 &&
        sentOffline.every((c) => c.status === "published") &&
        sentOffline.some((c) => c.kind === "shape" && c.answer === "bullet") &&
        sentOffline.some((c) => c.kind === "height" && c.answer === "first") &&
        sentOffline.some((c) => c.kind === "operator" && c.answer === "business"),
      JSON.stringify(sentOffline.map((c) => [c.kind, c.answer, c.status])),
    );
  }

  {
    // 6c. A send leaves one piece at a time: cut after its first piece, the rest waits on the
    // phone. Withdrawn there (« Vos contributions »), the piece already on the server goes too;
    // refused by the server (its second piece), none of it is kept and the author is told.
    const contribPath = (u) => u.pathname === "/api/contributions";
    let posts = 0;
    let refuseSecond = false;
    let held = Promise.resolve();
    const cut = async (route) => {
      if (route.request().method() !== "POST") return route.continue();
      posts++;
      if (posts === 1) return route.continue();
      if (refuseSecond && posts === 2) {
        await held;
        return route.fulfill({
          status: 422,
          contentType: "application/json",
          body: JSON.stringify({ error: "too_far" }),
        });
      }
      return route.abort("internetdisconnected");
    };
    await page3.route(contribPath, cut);
    // A tube at the first floor, and slightly down with `tilt`: two or three pieces.
    const editTwo = async (tilt) => {
      await openCamera(page3, d2.household);
      await openLine(page3, "shape");
      await tap(page3, page3.locator(choice("shape", "bullet")));
      await openLine(page3, "height");
      await tap(page3, page3.locator(choice("mount", "first")));
      if (tilt) {
        await openLine(page3, "tilt");
        await tap(page3, page3.locator(choice("tilt", "slight")));
      }
      await page3.keyboard.press("Escape");
    };
    // The review's list leaves withdrawn and undone rows out unless asked: every list.
    const everyPiece = async () => [
      ...new Map(
        [
          ...(await review()),
          ...(await reviewList("?status=withdrawn")).contributions,
          ...(await reviewList("?status=undone")).contributions,
        ].map((c) => [c.uuid, c]),
      ).values(),
    ];
    const piecesSince = async (before) =>
      (await everyPiece()).filter((c) => c.batch && !before.has(c.uuid));
    const goneOne = (rows) => rows.length === 1 && ["withdrawn", "undone"].includes(rows[0].status);
    await editTwo(false);
    const knownCut = new Set((await everyPiece()).map((c) => c.uuid));
    await tap(page3, page3.locator(hook("modifier.send")));
    await waitFor("the cut send's first piece stored", async () => {
      return (await piecesSince(knownCut)).length === 1;
    });
    // The counter is one of the map's buttons: a phone shows it once the sheet is closed.
    await closeSheet(page3);
    await page3.waitForSelector("#queue-count:not([hidden])", { timeout: 20000 });
    await openMineList(page3);
    const queuedWithdraw = page3.locator(`#mine ${WITHDRAW}`).first();
    await tap(page3, queuedWithdraw);
    await tap(page3, queuedWithdraw);
    let cutRows = [];
    await waitFor("the cut send withdrawn on the server", async () => {
      cutRows = await piecesSince(knownCut);
      return goneOne(cutRows);
    }).catch(() => {});
    const cutQueue = await page3.evaluate(() => document.getElementById("queue-count").hidden);
    // Live mode: the send's first piece is published at once; « Retirer » on the phone undoes
    // it (the withdrawal only takes pending rows: participate/api.ts takeBack).
    check(
      "modify cut mid-send, withdrawn on the phone: its piece on the server goes too, none left waiting",
      goneOne(cutRows) && cutQueue,
      JSON.stringify({ rows: cutRows.map((c) => [c.kind, c.status]), cutQueue }),
    );
    await tap(page3, page3.locator("#mine :is(.x, .close)").first());
    // What arrived before the cut is the author's published change: the sheet's pending box
    // takes it back (« annuler »), on the server, in the camera's history.
    await openCamera(page3, d2.household);
    const arrived = (await piecesSince(knownCut)).find((c) => c.status === "published");
    if (arrived) {
      await page3.waitForSelector(hook("fiche.pending-undo"), { timeout: 20000 }).catch(() => {});
      if (await hasHook(page3, "fiche.pending-undo"))
        await tap(page3, page3.locator(hook("fiche.pending-undo")));
      await waitFor("the arrived piece undone", async () =>
        goneOne(await piecesSince(knownCut)),
      ).catch(() => {});
    }
    check(
      "modify: what a cut send had published is taken back from the sheet's pending box (undone on the server)",
      goneOne(await piecesSince(knownCut)),
      JSON.stringify((await piecesSince(knownCut)).map((c) => [c.kind, c.status])),
    );
    await closeSheet(page3);
    posts = 0;
    refuseSecond = true;
    await editTwo(true);
    const knownRefused = new Set((await everyPiece()).map((c) => c.uuid));
    await tap(page3, page3.locator(hook("modifier.send")));
    // Its sheet is open: said there, where the answers are, not among the map's buttons.
    await page3.waitForSelector(hook("fiche.refused"), { timeout: 30000 }).catch(() => {});
    const refusedSaid = await page3
      .locator(hook("fiche.refused"))
      .innerText({ timeout: 1000 })
      .catch(() => "");
    const refusedCounter = await page3.locator("#queue-count").innerText();
    let refusedRows = [];
    await waitFor("the refused send's arrived piece withdrawn", async () => {
      refusedRows = await piecesSince(knownRefused);
      return goneOne(refusedRows);
    }).catch(() => {});
    // Three pieces: the first stored, the second refused, the third never sent.
    // « rien n'en est gardé »: the piece that arrived before the refusal is undone (takeBack).
    check(
      "modify refused mid-send: the whole send dropped (its arrived piece withdrawn, the rest never sent), said on the sheet and not on the counter",
      goneOne(refusedRows) &&
        posts === 2 &&
        /refusé/i.test(refusedSaid) &&
        !/refusé/.test(refusedCounter),
      JSON.stringify({
        rows: refusedRows.map((c) => [c.kind, c.status]),
        refusedSaid,
        refusedCounter,
        posts,
      }),
    );
    // Taken up again, its sheet closed before the answer comes: the counter says it, on the bare
    // map of a phone. It stays on the screen with the buttons beside it: its short word there, its
    // sentence for a reader.
    if (engine === "webkit") {
      posts = 0;
      let answer;
      held = new Promise((r) => {
        answer = r;
      });
      await tap(page3, page3.locator(hook("fiche.refused-resume")));
      await tap(page3, page3.locator(hook("modifier.send")));
      await waitFor("the piece refused on its way", async () => posts === 2);
      await closeSheet(page3);
      answer();
      const said = () =>
        /envoi refusé/.test(
          getComputedStyle(document.getElementById("queue-count"), "::after").content,
        );
      await page3.waitForFunction(said, null, { timeout: 20000 }).catch(() => {});
      const bare = await page3.evaluate(() => {
        const keys = [...document.querySelectorAll("#go .madd > button:not([hidden])")];
        const e = document.getElementById("queue-count");
        return {
          sheet: document.querySelector("#go").hasAttribute("data-panel"),
          past: keys.filter((k) => {
            const r = k.getBoundingClientRect();
            return r.width > 0 && (r.right > innerWidth || r.left < 0);
          }).length,
          shown: getComputedStyle(e, "::after").content,
          name: e.getAttribute("aria-label"),
          high: Math.round(e.getBoundingClientRect().height),
        };
      });
      check(
        "a refusal on the bare map of a phone: its short word, no button past the screen",
        !bare.sheet &&
          bare.past === 0 &&
          /envoi refusé/.test(bare.shown) &&
          bare.name === "envoi refusé\u00a0: voir" &&
          bare.high >= 44,
        JSON.stringify(bare),
      );
      await tap(page3, page3.locator("#queue-count"));
      await page3.waitForSelector(hook("fiche.refused"), { timeout: 20000 }).catch(() => {});
      check(
        "a refusal on the bare map: its counter opens the sheet that says why",
        /trop loin/.test(
          await page3
            .locator(hook("fiche.refused"))
            .innerText({ timeout: 1000 })
            .catch(() => ""),
        ),
      );
    }
    await page3.unroute(contribPath, cut);
  }

  {
    // 7. The tube whose height is not known: the height first, then its tilt; the tilt leaves
    // with the height it was aimed from and the field the send gives.
    await openCamera(page3, d2.tube);
    const known7 = new Set((await review()).map((c) => c.uuid));
    await openLine(page3, "height");
    await tap(page3, page3.locator(choice("mount", "first")));
    await openLine(page3, "tilt");
    await tap(page3, page3.locator(choice("tilt", "slight")));
    await page3.keyboard.press("Escape");
    await sendDraft(page3);
    await waitFor("the tube's send stored", async () => (await sentPieces(known7)).length === 2);
    const sent7 = await sentPieces(known7);
    const tilt7 = sent7.find((c) => c.kind === "tilt");
    check(
      "modify: a tube's height then its tilt leave in one batch, the tilt with the height it was aimed from and its field",
      new Set(sent7.map((c) => c.batch)).size === 1 &&
        sent7.every((c) => c.status === "published" && c.camera === d2.tube.camera) &&
        sent7.some((c) => c.kind === "height" && c.answer === "first") &&
        tilt7?.answer === "slight" &&
        tilt7.payload.aim_height === "first" &&
        (tilt7.payload.bands?.features.length ?? 0) > 0,
      JSON.stringify(sent7.map((c) => [c.kind, c.answer, c.payload.aim_height])),
    );
  }
  {
    // 8. « Non » on « toujours là ? » is a request, not a deletion: pending, the camera stays
    // for everyone; the team sees it among what to look at and grants it (the camera leaves)
    // or refuses it (kept).
    const d3 = fx.complete.mounted;
    await openCamera(page3, d3);
    const known8 = new Set((await review()).map((c) => c.uuid));
    await tap(page3, page3.locator(hook("fiche.still-no")));
    await page3.waitForSelector(hook("fiche.still-said"), { timeout: 15000 });
    await waitFor("the removal request stored", async () =>
      (await review()).some((c) => !known8.has(c.uuid) && c.camera === d3.camera),
    );
    const req = (await review()).find((c) => !known8.has(c.uuid) && c.camera === d3.camera);
    const stillThere = async () => (await asUser("bob", `/api/camera?camera=${d3.camera}`)).status;
    const watch = JSON.stringify(await (await asUser("rev", "/api/review/suivi/watch")).json());
    check(
      "removal: « non » stores a pending request (not a deletion), the camera stays for another account, the team's list has it",
      req.kind === "verify" &&
        req.answer === "not_found" &&
        req.status === "pending" &&
        req.author === "ana" &&
        (await stillThere()) === 200 &&
        watch.includes('"removal"') &&
        watch.includes(d3.camera),
      JSON.stringify({
        kind: req.kind,
        answer: req.answer,
        status: req.status,
        there: await stillThere(),
      }),
    );
    const decide = (decision) =>
      asUser("rev", "/api/review/suivi/removal", {
        method: "POST",
        headers: { "content-type": "application/json", origin: ORIGIN },
        body: JSON.stringify({ camera: d3.camera, decision }),
      });
    const refused = await decide("keep");
    const afterRefuse = (await review()).find((c) => c.uuid === req.uuid);
    check(
      "removal: refused by the team, the request is closed and the camera is kept",
      refused.status === 200 && afterRefuse.status === "rejected" && (await stillThere()) === 200,
      `${refused.status} ${afterRefuse.status}`,
    );
    // A second request, granted: the camera leaves the map for everyone.
    await openCamera(page3, d3);
    const known8b = new Set((await review()).map((c) => c.uuid));
    await tap(page3, page3.locator(hook("fiche.still-no")));
    await waitFor("the second request stored", async () =>
      (await review()).some((c) => !known8b.has(c.uuid) && c.camera === d3.camera),
    );
    const granted = await decide("remove");
    const gone = await stillThere();
    check(
      "removal: granted by the team, the camera is gone for everyone (its sheet says so)",
      granted.status === 200 && (gone === 410 || gone === 404),
      `${granted.status} ${gone}`,
    );
  }
  {
    // 9. « Sur place »: the verification says whether the phone was within reach of the camera
    // (true), far from it (false), or that it cannot tell (null: « Me localiser » off, above).
    const lonOf = (c, m) => c.at[0] + m / (111320 * Math.cos((c.at[1] * Math.PI) / 180));
    for (const [label, target, offset, want] of [
      ["near the camera", fx.complete.three, 0, true],
      ["far from the camera", fx.complete.household, 1000, false],
    ]) {
      const pos = [lonOf(target, offset), target.at[1]];
      const cam = target.camera;
      const ctx = await phone("bob", {
        geolocation: { longitude: pos[0], latitude: pos[1], accuracy: 5 },
        permissions: ["geolocation"],
      });
      const p = await ctx.newPage();
      watchConsole(p);
      p.on("pageerror", (e) => pageErrors.push(`${e.message}`));
      await openCamera(p, target);
      // The sheet's foot comes once the participation is ready: waited for, not tapped under.
      await p.waitForSelector(hook("fiche.still-yes"), { state: "visible", timeout: 30000 });
      // « Me localiser » sits under the sheet's foot on a phone: its own click, not a finger.
      await p.locator("#fab-locate").dispatchEvent("click");
      await p
        .waitForFunction(
          () =>
            document.querySelector("#fab-locate")?.getAttribute("aria-pressed") === "true" ||
            document.querySelector("#fab-locate")?.classList.contains("on"),
          null,
          { timeout: 15000 },
        )
        .catch(() => {});
      await p.waitForTimeout(1500);
      const before = new Set((await review()).map((c) => c.uuid));
      await tap(p, p.locator(hook("fiche.still-yes")));
      await waitFor(`${label}: the verification stored`, async () =>
        (await review()).some((c) => !before.has(c.uuid) && c.camera === cam && c.author === "bob"),
      );
      const v = (await review()).find(
        (c) => !before.has(c.uuid) && c.camera === cam && c.author === "bob",
      );
      check(
        `verify ${label}: stored with « sur place » ${want}`,
        v.on_site === want,
        JSON.stringify({ on_site: v.on_site, answer: v.answer }),
      );
      // Seen by someone, the camera would be asked about to nobody (rules/game.yaml asked_again):
      // taken back, the removal below is still asked there.
      const back = await asUser("bob", "/api/contributions/undo", {
        method: "POST",
        headers: { origin: ORIGIN, "content-type": "application/json" },
        body: JSON.stringify({ uuid: v.uuid }),
      });
      if (!back.ok) throw new Error(`verify ${label}: undone, ${back.status}`);
      await ctx.close();
    }
  }
  // A removal request left pending for the team's list (and its small map).
  {
    const known = new Set((await review()).map((c) => c.uuid));
    // The sends above on this one were all taken back: nothing of hers waits there, and she is
    // asked (not on a camera she has answered about today, as the tube).
    await openCamera(page3, fx.complete.household);
    await tap(page3, page3.locator(hook("fiche.still-no")));
    await waitFor("the last removal request stored", async () =>
      (await review()).some((c) => !known.has(c.uuid) && c.camera === fx.complete.household.camera),
    );
  }
  // 5. The team's page, /revue: the suivi (boards V-Suivi-*; bench/smoke-suivi.mjs checks
  // each tab, both modes and sizes). Behind the real site file (caddy) the page meets its
  // Content-Security-Policy: no violation.
  // Past the gate the page itself loads for everyone (its sign-in); what it shows comes from
  // the API, which answers only a session its privileged entry opened (POST
  // /api/review/session), a reviewer's or an administrator's.
  const ana = await asUser("ana", "/revue");
  const anaApi = await asUser("ana", "/api/review/suivi/watch");
  const revOrdinary = await fetch(new URL("/api/session", APP), {
    method: "POST",
    headers: { origin: ORIGIN, "content-type": "application/json", Authorization: basic("rev") },
    body: JSON.stringify({ pseudonym: "rev", password: BENCH_PASSWORD }),
  });
  check(
    "review: closed to a contributor (401 privileged); /api/session refuses the administrator",
    ana.status === 200 &&
      anaApi.status === 401 &&
      (await anaApi.json()).error === "privileged" &&
      revOrdinary.status === 401,
    `${ana.status} ${anaApi.status} ${revOrdinary.status}`,
  );
  const revCsp = (await asUser("rev", "/revue")).headers.get("content-security-policy") ?? "";
  const revContext = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    httpCredentials: { username: "rev", password: PW },
  });
  /** Every violation of the page's Content-Security-Policy in `ctx`, told by the browser. */
  const cspListen = (ctx) =>
    ctx.addInitScript(() => {
      window.__csp = [];
      document.addEventListener("securitypolicyviolation", (e) =>
        window.__csp.push(`${e.violatedDirective} ${e.blockedURI}`),
      );
    });
  await cspListen(revContext);
  const desk = await revContext.newPage();
  lastPage = desk;
  desk.on("pageerror", (e) => pageErrors.push(String(e)));
  desk.on("console", (m) => {
    if (m.type() === "error" && /Content.Security.Policy|Refused to/i.test(m.text()))
      pageErrors.push(`revue CSP: ${m.text()}`);
  });
  /** An element of the suivi by its hook (bench/smoke-suivi.mjs checks each tab). */
  const go = (name, extra = "") => `[data-go="${name}"]${extra}`;
  await desk.goto(`${APP}revue`);
  await desk.waitForSelector(go("suivi.tab.watch"), { timeout: 60000 });
  const tabsShown = await desk.$$eval('[data-go^="suivi.tab."]', (bs) =>
    bs.map((b) => b.dataset.go.slice(10)),
  );
  check(
    `review: /revue is the suivi, an administrator's five tabs${INDEX ? " and the register's" : ""}`,
    tabsShown.join() === `watch,changes,accounts,stats,settings${INDEX ? ",registre" : ""}`,
    tabsShown.join(),
  );
  const proof = { "X-Proof": await proofOf("export:contributions") };
  const csv = await (await asUser("rev", "/api/review/export.csv", { headers: proof })).text();
  const csvRows = csv.split("\n").filter((l) => /^[0-9a-f]{8}-[0-9a-f]{4}-/.test(l)).length;
  // One list per status the CSV itself carries (the review's default leaves some out), together.
  const header = csv.split("\n", 1)[0].split(",");
  const statusAt = header.indexOf("status");
  const statuses = new Set(
    csv
      .split("\n")
      .filter((l) => /^[0-9a-f]{8}-[0-9a-f]{4}-/.test(l))
      .map((l) => l.split(",")[statusAt]),
  );
  const everyRow = new Set(
    (
      await Promise.all(
        [...statuses].map(async (st) => (await reviewList(`?status=${st}`)).contributions),
      )
    )
      .flat()
      .map((c) => c.uuid),
  );
  // The review's list leaves out the blank answers (« Je ne sais pas », « Je ne vois pas »: no
  // decision awaited); the CSV, every contribution, has them: those are the lines the lists lack.
  const answerAt = header.indexOf("answer");
  const csvLines = csv.split("\n").filter((l) => /^[0-9a-f]{8}-[0-9a-f]{4}-/.test(l));
  const unlisted = csvLines.filter((l) => !everyRow.has(l.slice(0, 36)));
  const blank = unlisted.filter((l) => ["unknown", "not_visible"].includes(l.split(",")[answerAt]));
  const csvHas = new Set(csvLines.map((l) => l.slice(0, 36)));
  check(
    "review: CSV export (the API's, the administrator's after the password again), one line per contribution",
    csv.startsWith("uuid,kind,camera") &&
      [...everyRow].every((u) => csvHas.has(u)) &&
      unlisted.length === blank.length &&
      csvRows === everyRow.size + blank.length,
    `${csvRows} rows = ${everyRow.size} listed (${[...statuses].join()}) + ${blank.length} blank answers; unexplained: ${unlisted.length - blank.length}`,
  );

  // 5b. The privileged entry through the suivi's own form, the address kept; « comptes »:
  // gil (a bench account this smoke never signs in) found by a search, its role changed after
  // « Confirmez avec votre mot de passe », blocked and unblocked, deleted in two taps; one's
  // own sheet offers none of those; « changements » names the gestures; « réglages » closes and
  // opens sign-ups at once.
  const entry = await recorded(
    await newContext({
      viewport: { width: 1280, height: 900 },
      httpCredentials: { username: "rev", password: PW },
    }),
  );
  await cspListen(entry);
  const gate = await entry.newPage();
  lastPage = gate;
  gate.on("pageerror", (e) => pageErrors.push(String(e)));
  await gate.goto(`${APP}revue?vue=comptes`);
  const form = go("suivi.signin.form");
  await gate.waitForSelector(form, { timeout: 60000 });
  await gate.fill(`${form} input[autocomplete="username"]`, "rev");
  await gate.fill(`${form} input[autocomplete="current-password"]`, BENCH_PASSWORD);
  await gate.click(`${form} button[type=submit]`);
  await gate.waitForSelector(go("suivi.accounts.search"), { timeout: 60000 });
  check(
    "review: the privileged entry by the suivi's form, the address kept (« comptes » opened)",
    gate.url().includes("vue=comptes"),
    gate.url(),
  );
  const accountId = async (name) => {
    const { active, others } = await (
      await asUser("rev", `/api/review/suivi/accounts?q=${name}`)
    ).json();
    return [...active.accounts, ...others.accounts].find((a) => a.pseudonym === name)?.id;
  };
  const accountOf = async (id) =>
    (await asUser("rev", `/api/review/suivi/account?id=${id}`)).json();
  /** An account's sheet, found by the search. */
  const openSheet = async (name) => {
    const id = await accountId(name);
    await gate.fill(go("suivi.accounts.search"), name);
    await gate.click(`.rw[data-row="${id}"]`, { timeout: 20000 });
    await gate.waitForFunction(
      ([h2, n]) => document.querySelector(h2)?.textContent.trim() === n,
      [go("suivi.sheet.h2"), name],
      { timeout: 20000 },
    );
    return id;
  };
  const act = (id) => `[data-arm="${id}"]`;
  /** A gesture inside a panel of the sheet (« changer son rôle », « limiter, ou bloquer »). */
  const inside = async (panel, id) => {
    if (!(await gate.$(act(id)))) await gate.click(act(panel));
    await gate.click(act(id));
  };
  const own = await openSheet("rev");
  const ownActs = await gate.$$eval("[data-arm]", (b) => b.map((x) => x.dataset.arm));
  check(
    "review: one's own sheet offers neither the role, the limit nor « supprimer le compte »",
    Boolean(own) && !ownActs.some((a) => ["role", "access", "delete"].includes(a)),
    ownActs.join(),
  );
  const gil = await openSheet("gil");
  /** The password, asked for every grave gesture: what the window says of it, then given. */
  const prove = async () => {
    await gate.waitForSelector(`${go("suivi.reauth")}[open]`, { timeout: 20000 });
    const focus = await gate.evaluate(() => document.activeElement?.id);
    await gate.fill("#review-reauth-password", BENCH_PASSWORD);
    await gate.keyboard.press("Enter");
    await gate.waitForSelector(go("suivi.reauth"), { state: "hidden" });
    return focus;
  };
  await inside("role", "role:reviewer");
  const dialogFocus = await prove();
  await waitFor("gil a reviewer", async () => (await accountOf(gil))?.role === "reviewer");
  await inside("role", "role:contributor");
  await prove();
  await waitFor(
    "gil a contributor again",
    async () => (await accountOf(gil))?.role === "contributor",
  );
  check(
    "review: « changer son rôle » after « Confirmez avec votre mot de passe », and back",
    dialogFocus === "review-reauth-password",
    String(dialogFocus),
  );
  await inside("access", "block");
  await prove();
  await waitFor("gil blocked", async () => (await accountOf(gil))?.disabled === true);
  await inside("access", "block");
  await prove();
  await waitFor("gil unblocked", async () => (await accountOf(gil))?.disabled === false);
  check("review: « bloquer » then « débloquer »", true);
  await gate.click(act("delete"));
  await prove();
  await waitFor("gil deleted", async () => !(await accountId("gil")));
  check("review: « supprimer le compte » after the password, the account gone", true);
  // « changements », the team's: the gestures above, the account named, never a uuid.
  await gate.click(go("suivi.tab.changes"));
  await gate.selectOption(go("suivi.filter.quoi"), "team");
  await gate.waitForSelector('.rw[data-type="team"]', { timeout: 20000 });
  const journal = await gate.locator(go("suivi.list")).innerText();
  check(
    "review: « changements », the team's lines name the gestures and the account, no uuid",
    /gil/.test(journal) && !/[0-9a-f]{8}-[0-9a-f]{4}-/.test(journal),
    journal.replace(/\n/g, " | ").slice(0, 200),
  );
  // « réglages »: sign-ups closed and open again, at once: this password holds ten minutes.
  await gate.click(go("suivi.tab.settings"));
  await gate.click(act("no:signups_open"));
  await gate.click(go("suivi.confirm.yes"));
  await prove();
  await gate.waitForSelector(`${act("no:signups_open")}[aria-pressed="true"]`);
  const closedConfig = await (
    await fetch(new URL("/api/config", APP), { headers: { Authorization: basic("ana") } })
  ).json();
  await gate.click(act("yes:signups_open"));
  await gate.waitForSelector(`${act("yes:signups_open")}[aria-pressed="true"]`);
  const openConfig = await (
    await fetch(new URL("/api/config", APP), { headers: { Authorization: basic("ana") } })
  ).json();
  check(
    "review: « réglages » closes and opens sign-ups at once",
    closedConfig.signups === false && openConfig.signups === true,
    `${JSON.stringify(closedConfig)} ${JSON.stringify(openConfig)}`,
  );
  // The sign-in, « comptes », the password dialog and « réglages » met the policy too.
  const gateCsp = await gate.evaluate(() => window.__csp ?? []);
  const deskCsp = await desk.evaluate(() => window.__csp ?? []);
  await entry.close();

  // A sheet's map drawn (MapLibre's worker and tiles under the policy) before reading.
  await desk.goto(`${APP}revue`);
  await desk.click(".rw", { timeout: 60000 });
  const mapDrawn = await desk
    .waitForSelector(go("suivi.map-box", "[data-drawn]"), { timeout: 20000 })
    .then(
      () => true,
      () => false,
    );
  const violations = [...deskCsp, ...(await desk.evaluate(() => window.__csp ?? [])), ...gateCsp];
  check(
    "review: no Content-Security-Policy violation (the sign-in, the tabs, the dialog, a map)" +
      (proxyMode === "caddy" ? " behind the real site file" : " (node proxy: no policy sent)"),
    mapDrawn &&
      violations.length === 0 &&
      (proxyMode !== "caddy" || revCsp.includes("script-src 'self'")),
    `map ${mapDrawn}; ${violations.join(" | ")} [${revCsp}]`,
  );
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

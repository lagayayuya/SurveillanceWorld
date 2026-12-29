// Shared by the journeys of smoke-parcours.mjs: a person (a browser context at one format) who
// acts on the screen with a mouse or a finger, and what every step must hold (no page error, no
// broken text, nothing sticking out sideways). Waits are for a state, never for a fixed time; the
// only pauses are inside a gesture (a finger resting before it lifts, so that nothing flings).
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { devices } from "playwright";

export const FORMATS = {
  ordi: { engine: "chromium", context: { viewport: { width: 1440, height: 900 } } },
  tel: {
    engine: "webkit",
    context: { ...devices["iPhone 14"], viewport: { width: 390, height: 844 } },
  },
};

/** How long a wait lasts before it fails: the machine is shared and loaded. A journey broken on
 * purpose waits less: it only has to turn red, and its line says what turned it. */
export const PATIENCE = 60_000;
const BROKEN_PATIENCE = 15_000;

export const go = (name) => `[data-go='${name}']`;

export const metres = (a, b) => {
  const rad = Math.PI / 180;
  const dx = (b[0] - a[0]) * rad * Math.cos(((a[1] + b[1]) / 2) * rad) * 6371008.8;
  const dy = (b[1] - a[1]) * rad * 6371008.8;
  return Math.hypot(dx, dy);
};

/** A point `east` and `north` metres away from [lon, lat]. */
export const away = ([lon, lat], east, north) => [
  lon + east / (111320 * Math.cos((lat * Math.PI) / 180)),
  lat + north / 111320,
];

const flat = (s) => (s ?? "").replace(/\s+/g, " ").trim();

/** The expected failure of a journey (a fault injected on purpose): its first check wins. */
export class Stop extends Error {}

export class Journey {
  /** `env`: the run's ({format, app, browser, place, shots, failShots, fault, shared, harness,
   * say}); `n` the journey's number. */
  constructor(n, env) {
    this.n = n;
    this.env = env;
    this.format = env.format;
    this.phone = env.format === "tel";
    this.app = env.app;
    this.place = env.place;
    this.shared = env.shared;
    this.tag = `[${env.format} p${String(n).padStart(2, "0")}]`;
    this.failures = [];
    this.checks = 0;
    this.people = [];
    this.current = "start";
    this.patience = env.fault ? BROKEN_PATIENCE : PATIENCE;
  }

  ok(cond, name, why = "") {
    this.checks++;
    if (!cond) this.failures.push(`${name}${why ? ` — ${why}` : ""}`);
    // Broken on purpose: the first red says enough, and the line is not a failure of the run.
    const word = cond ? "ok  " : this.env.fault ? "    " : "FAIL";
    this.env.say(`${word} ${this.tag} ${name}${!cond && why ? ` — ${why}` : ""}`);
    if (!cond && this.env.fault) throw new Stop(name);
    return cond;
  }

  /** As `ok`, and the journey cannot go on without it. */
  need(cond, name, why = "") {
    if (!this.ok(cond, name, why)) throw new Stop(name);
  }

  /** The gesture under way, said when something throws. */
  step(name) {
    this.current = name;
    if (process.env.PARCOURS_TRACE) this.env.say(`     ${this.tag} ... ${name}`);
  }

  /** A new person: nobody signed in, a returning visit unless `first`; `role` tells the fault
   * injection who it is. */
  async person({ role = "me", first = false, who = null } = {}) {
    return this.welcome(await this.env.browser.newContext(this.options()), { role, first, who });
  }

  options() {
    return {
      ...FORMATS[this.format].context,
      locale: "fr-FR",
      timezoneId: "Europe/Paris",
      colorScheme: "light",
      acceptDownloads: true,
    };
  }

  /** A person in `context`, a browser of her own (p17: one closed and opened again). */
  async welcome(context, { role = "me", first = false, who = null, app = this.app } = {}) {
    context.setDefaultTimeout(this.patience);
    context.setDefaultNavigationTimeout(this.patience);
    await context.addInitScript((firstVisit) => {
      try {
        localStorage.setItem("lacarte.fonts", "1");
        if (!firstVisit) localStorage.setItem("lacarte.welcome", "1");
      } catch {
        // about:blank and the fake OpenStreetMap's page have no storage of the site's.
      }
    }, first);
    // Never the real OpenStreetMap: a site without the fake one must not be signed into.
    await context.route(/^https?:\/\/([a-z0-9.-]+\.)?openstreetmap\.org\//, (route) =>
      route.abort(),
    );
    if (this.env.fault) await this.env.fault.apply(context, role, this);
    const page = await context.newPage();
    const person = new Person(this, context, page, app);
    this.people.push(person);
    if (who) await person.signIn(who);
    return person;
  }

  async close() {
    for (const p of this.people) await p.context.close().catch(() => {});
    this.people = [];
  }

  /** What each person's screen shows when the journey failed. */
  async leaveShots() {
    mkdirSync(this.env.failShots, { recursive: true });
    for (const [i, p] of this.people.entries()) {
      await p.page
        .screenshot({
          path: join(this.env.failShots, `${this.format}-p${this.n}-failed-${i}.png`),
          timeout: 10_000,
        })
        .catch(() => {});
    }
  }
}

export class Person {
  /** `app`: the site's address for her, another than the run's when the journey stands between
   * them (p17). */
  constructor(journey, context, page, app = journey.env.app) {
    this.j = journey;
    this.app = app;
    this.phone = journey.phone;
    this.context = context;
    this.page = page;
    this.errors = [];
    this.patience = journey.patience;
    // WebKit reports a fetch of this site cut by leaving the page as « access control checks »
    // (no such check exists from a site to itself): not an error of the page.
    const host = new URL(app).host;
    page.on("pageerror", (e) => {
      const line = String(e).split("\n")[0];
      if (line.includes("due to access control checks") && line.includes(host)) return;
      this.errors.push(line);
    });
    // A screen whose mounting threw is drawn, and dead: the router says it in the console.
    page.on("console", (m) => {
      if (m.type() === "error" && /^(un)?mount /.test(m.text())) this.errors.push(m.text());
    });
  }

  // --- the screen -----------------------------------------------------------------------------
  el(selector) {
    return typeof selector === "string" ? this.page.locator(selector).first() : selector;
  }

  /** A link followed: the address opened in this person's browser. */
  async open(path = "") {
    await this.page.goto(`${this.app}${path}`);
  }

  /** A click, or a tap: Playwright waits for the target to be there, still and on top. */
  async press(target, options = {}) {
    const l = this.el(target);
    if (this.phone) await l.tap(options);
    else await l.click(options);
  }

  /** The field pressed, then typed on the keyboard. */
  async type(target, text) {
    await this.press(target);
    await this.page.keyboard.press("ControlOrMeta+a");
    await this.page.keyboard.type(text);
  }

  async see(target, options = {}) {
    await this.el(target).waitFor({ state: "visible", ...options });
  }

  /** True once `selector` is truly to be seen: faded in, not just laid out. */
  async lit(selector, ms = this.patience) {
    return this.until(
      (s) => {
        let e = document.querySelector(s);
        if (!e?.getClientRects().length) return false;
        for (; e; e = e.parentElement) {
          const style = getComputedStyle(e);
          if (style.visibility === "hidden" || Number(style.opacity) < 0.9) return false;
        }
        return true;
      },
      selector,
      ms,
    );
  }

  async gone(target, options = {}) {
    await this.el(target).waitFor({ state: "detached", ...options });
  }

  /** True once `target` shows, false when it does not come in `ms`. */
  async shows(target, ms = this.patience) {
    return this.see(target, { timeout: ms }).then(
      () => true,
      () => false,
    );
  }

  async text(selector) {
    const l = this.el(selector);
    if (!(await l.count())) return null;
    return flat(await l.textContent());
  }

  /** True once `test` (run in the page) holds, false when it does not in `ms`. An asynchronous one
   * is asked again until its answer is true: Playwright takes the promise itself for a yes. */
  async until(test, arg, ms = this.patience) {
    const end = Date.now() + Math.min(ms, this.patience);
    for (;;) {
      const timeout = Math.max(1, end - Date.now());
      const held = await this.page.waitForFunction(test, arg, { timeout, polling: 100 }).then(
        (h) => h.evaluate((v) => Boolean(v)),
        () => null,
      );
      if (held !== false) return held === true;
      if (Date.now() >= end) return false;
      await new Promise((done) => setTimeout(done, 100));
    }
  }

  /** True once the text of `selector` matches `pattern`. */
  async reads(selector, pattern, ms = this.patience) {
    return this.until(
      ([s, source, flags]) =>
        new RegExp(source, flags).test(
          (document.querySelector(s)?.textContent ?? "").replace(/\s+/g, " "),
        ),
      [selector, pattern.source, pattern.flags],
      ms,
    );
  }

  query(name) {
    return new URL(this.page.url()).searchParams.get(name);
  }

  /** True once the address holds `name`=`value` (null: does not hold `name`). */
  async address(name, value, ms = this.patience) {
    return this.until(
      ([k, v]) => new URLSearchParams(location.search).get(k) === v,
      [name, value],
      ms,
    );
  }

  // --- what every step must hold ----------------------------------------------------------------
  /** No page error so far, no broken text on screen or in a name, nothing out sideways. */
  async healthy(label) {
    const r = await this.page.evaluate(() => {
      const vw = window.innerWidth;
      const bad = /\bundefined\b|\bNaN\b|\{\{|\}\}|\[object [A-Z]\w*\]/;
      const text = document.body.innerText;
      const at = bad.exec(text);
      let broken = at ? text.slice(Math.max(0, at.index - 40), at.index + 40) : null;
      if (!broken) {
        const named = document.querySelectorAll("[aria-label],[title],[placeholder],[alt],input");
        for (const e of named) {
          for (const a of ["aria-label", "title", "placeholder", "alt", "value"]) {
            const v = a === "value" ? e.value : e.getAttribute(a);
            if (v && bad.test(v)) broken = `${a}="${v.slice(0, 80)}" on ${e.tagName}`;
          }
        }
      }
      const over = Math.max(
        document.documentElement.scrollWidth - vw,
        document.body.scrollWidth - vw,
      );
      const out = [];
      for (const e of document.querySelectorAll("[data-go]")) {
        if (!e.getClientRects().length) continue;
        if (getComputedStyle(e).visibility === "hidden") continue;
        const b = e.getBoundingClientRect();
        // Cut by an edge; wholly outside is put away (a drawer, a mark kept off screen). The
        // drawing of the account's little map is larger than its frame, which crops it.
        if (/^compte\.plan-(around|plane|outline|ground)$/.test(e.dataset.go)) continue;
        // The suivi's tabs slide under a finger, the next one half seen (its phone boards).
        if (/^suivi\.tab\./.test(e.dataset.go)) continue;
        if (b.width && ((b.right > vw + 1 && b.left < vw) || (b.left < -1 && b.right > 0)))
          out.push(`${e.dataset.go} ${Math.round(b.left)}..${Math.round(b.right)}`);
      }
      const panels =
        "[data-go='shell.panel-body'],[data-go='shell.page'],[data-go='shell.modal']," +
        "[data-go='shell.side'],[data-go='shell.window'],[data-go='compte.page']," +
        "[data-go='suivi.root']";
      for (const e of document.querySelectorAll(panels)) {
        const style = getComputedStyle(e);
        if (e.getClientRects().length && style.overflowX !== "visible") {
          if (e.scrollWidth > e.clientWidth + 1)
            out.push(`${e.dataset.go} scrolls sideways ${e.scrollWidth}>${e.clientWidth}`);
        }
      }
      return { broken, over, out: out.slice(0, 5) };
    });
    const faults = [];
    if (this.errors.length) faults.push(`page error: ${this.errors.splice(0).join(" | ")}`);
    if (r.broken) faults.push(`broken text: ${flat(r.broken)}`);
    if (r.over > 0) faults.push(`the page is ${r.over} px wider than the screen`);
    if (r.out.length) faults.push(`out sideways: ${r.out.join(", ")}`);
    this.j.ok(
      faults.length === 0,
      `sound ${label}: no page error, no broken text, no overflow`,
      faults.join("; "),
    );
  }

  /** The browser's Back, then `test` (run in the page) holds: still on the site, where expected. */
  async back(label, test, arg) {
    this.j.step(`back ${label}`);
    await this.page.goBack();
    const held = await this.until(test, arg, 20_000);
    const here = this.page.url();
    this.j.ok(
      held && here.startsWith(this.app),
      `Back ${label}: still on the site, where expected`,
      here,
    );
  }

  async shot(name) {
    if (!this.j.env.shots) return;
    mkdirSync(this.j.env.shots, { recursive: true });
    await this.page.screenshot({
      path: join(
        this.j.env.shots,
        `${this.j.format}-p${String(this.j.n).padStart(2, "0")}-${name}.png`,
      ),
    });
  }

  // --- the API, read as this person (her session cookie) --------------------------------------
  async api(path) {
    // A read, asked again when the server closed the kept connection as it was taken up again.
    const options = { timeout: PATIENCE, maxRetries: 2 };
    const r = await this.context.request.get(`${this.app}${path}`, options);
    return { status: r.status(), body: await r.json().catch(() => null) };
  }

  // --- the account ------------------------------------------------------------------------------
  /** Signed in by the password form (the team's and the test accounts' way in). */
  async signIn(who) {
    this.j.step(`sign in as ${who}`);
    await this.open("?compte=motdepasse");
    await this.type(go("connexion.user"), who);
    await this.type(go("connexion.secret"), "bench-password-not-a-secret");
    await this.press(go("connexion.enter"));
    await this.see(go("compte.summary"));
  }

  /** The team's own door: /revue's form, the only way in (a reviewer's or an administrator's). */
  async signInTeam(who) {
    this.j.step(`sign in to the suivi as ${who}`);
    await this.open("revue");
    const form = go("suivi.signin.form");
    await this.type(`${form} input[autocomplete='username']`, who);
    await this.type(
      `${form} input[autocomplete='current-password']`,
      "bench-password-not-a-secret",
    );
    await this.press(`${form} button[type='submit']`);
    await this.see(go("suivi.root"));
  }

  /** Signed in by the site's OpenStreetMap button, on the fake one (web/bench/parcours/
   * apiserver.py): her name there typed, « Autoriser », and back on the site. */
  async signInOsm(name) {
    this.j.step(`sign in with OpenStreetMap as ${name}`);
    if (this.phone) {
      await this.press(go("shell.menu"));
      await this.press(go("shell.menu.account"));
    } else await this.press(go("shell.account"));
    await this.see(go("connexion.osm"));
    await this.healthy("on the sign-in");
    await this.press(go("connexion.osm"));
    await this.see("#osm-name");
    await this.type("#osm-name", name);
    await this.press("#osm-allow");
    await this.page.waitForURL((u) => u.href.startsWith(this.app));
  }

  /** Whether the site's OpenStreetMap button leads to a local fake, and never anywhere else. */
  async fakeOsm() {
    const r = await this.context.request.get(`${this.app}api/osm/login?then=%2F`, {
      maxRedirects: 0,
      timeout: PATIENCE,
    });
    const to = r.headers().location ?? "";
    return /^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(to);
  }

  // --- the map ----------------------------------------------------------------------------------
  async mapReady() {
    await this.page.waitForFunction(() => window.__map?.getLayer("cameras~live") !== undefined);
    await this.atRest();
  }

  /** The map at rest: nothing moving, its tiles in, for a few frames running. */
  async atRest() {
    await this.page.evaluate(() => {
      window.__still = 0;
    });
    try {
      await this.page.waitForFunction(
        () => {
          const m = window.__map;
          // Not loaded(): a map that redraws without end never says it is (quiet()).
          const still = m && !m.isMoving() && m.areTilesLoaded();
          window.__still = still ? (window.__still ?? 0) + 1 : 0;
          return window.__still > 3;
        },
        null,
        { polling: "raf", timeout: this.patience },
      );
    } catch {
      const state = await this.page.evaluate(() => {
        const m = window.__map;
        const busy = Object.keys(m.getStyle().sources).filter((id) => !m.isSourceLoaded(id));
        return { moving: m.isMoving(), tiles: m.areTilesLoaded(), busy };
      });
      throw new Error(`the map never came to rest: ${JSON.stringify(state)}`);
    }
  }

  /** Whether the map stops redrawing once nothing is touched: 20 frames in a row without one
   * (counted in frames, not in time, so that a loaded machine says the same). A map that
   * redraws at rest empties a phone's battery. */
  async quiet() {
    await this.atRest();
    await this.page.evaluate(() => {
      window.__drawn = false;
      window.__quiet = 0;
      window.__onDraw ??= () => {
        window.__drawn = true;
      };
      window.__map.on("render", window.__onDraw);
    });
    let quiet = true;
    try {
      await this.page.waitForFunction(
        () => {
          window.__quiet = window.__drawn ? 0 : window.__quiet + 1;
          window.__drawn = false;
          return window.__quiet >= 20;
        },
        null,
        { polling: "raf", timeout: Math.min(15_000, this.patience) },
      );
    } catch (e) {
      if (e.name !== "TimeoutError") throw e;
      quiet = false;
    }
    await this.page.evaluate(() => window.__map.off("render", window.__onDraw));
    return quiet;
  }

  zoom() {
    return this.page.evaluate(() => window.__map.getZoom());
  }

  /** Where [lon, lat] is on the screen. */
  screenOf(lonLat) {
    return this.page.evaluate((ll) => {
      const m = window.__map;
      const p = m.project(ll);
      const r = m.getCanvas().getBoundingClientRect();
      return { x: r.left + p.x, y: r.top + p.y };
    }, lonLat);
  }

  /** The point of the ground under a screen point. */
  groundAt({ x, y }) {
    return this.page.evaluate(
      ([px, py]) => {
        const m = window.__map;
        const r = m.getCanvas().getBoundingClientRect();
        return m.unproject([px - r.left, py - r.top]).toArray();
      },
      [x, y],
    );
  }

  /** Would a finger at this screen point touch the map, and nothing over it? */
  isMap({ x, y }) {
    return this.page.evaluate(
      ([px, py]) => {
        const e = document.elementFromPoint(px, py);
        return Boolean(e && e === window.__map.getCanvas());
      },
      [x, y],
    );
  }

  /** The middle of the part of the map that the bar, the panel and the sheet leave free. */
  freeMiddle() {
    return this.page.evaluate(() => {
      const box = (name) => {
        const e = document.querySelector(`[data-go='${name}']`);
        if (!e || e.hidden || !e.getClientRects().length) return null;
        return e.getBoundingClientRect();
      };
      const top = box("shell.bar")?.bottom ?? 0;
      const panel = box("shell.panel");
      const window_ = box("shell.window");
      let right = innerWidth;
      let bottom = innerHeight;
      if (panel) {
        if (panel.width >= innerWidth - 2) bottom = panel.top;
        else right = panel.left;
      }
      if (window_ && window_.width >= innerWidth - 30) bottom = Math.min(bottom, window_.top);
      return { x: right / 2, y: (top + bottom) / 2, width: right, height: bottom - top };
    });
  }

  /** One finger (or the mouse held) from `from` to `to`, at rest before it lifts. */
  async drag(from, to) {
    if (!this.phone) {
      await this.page.mouse.move(from.x, from.y);
      await this.page.mouse.down();
      await this.page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 5 });
      await this.page.mouse.move(to.x, to.y, { steps: 5 });
      await this.page.waitForTimeout(220);
      await this.page.mouse.up();
      // Let go over the legend, MapLibre hears of it at the hand's next move only; a hand moves.
      await this.page.mouse.move(to.x + 1, to.y);
      return;
    }
    await this.fingers([[from, to]]);
  }

  /** Touch events on the map's canvas, one path per finger (its two ends, or more points on the
   * way), at rest before they lift unless `flick`: Playwright's touchscreen only taps
   * (as smoke-participate.mjs: the events MapLibre's handlers read). */
  async fingers(paths, flick = false) {
    await this.page.evaluate(
      async ([list, quick]) => {
        const canvas = window.__map.getCanvas();
        const STEPS = Math.max(10, list[0].length - 1);
        const frame = () => new Promise((r) => requestAnimationFrame(() => r()));
        const touches = (i) =>
          list.map((path, n) => {
            const along = (i * (path.length - 1)) / STEPS;
            const from = Math.min(path.length - 2, Math.floor(along));
            const [a, b] = [path[from], path[from + 1]];
            const x = a.x + (b.x - a.x) * (along - from);
            const y = a.y + (b.y - a.y) * (along - from);
            const at = { identifier: n + 1, target: canvas, clientX: x, clientY: y };
            return { ...at, pageX: x, pageY: y };
          });
        const send = async (type, all) => {
          const ev = new Event(type, { bubbles: true, cancelable: true });
          const down = type === "touchend" ? [] : all;
          for (const [k, v] of Object.entries({
            touches: down,
            targetTouches: down,
            changedTouches: all,
          }))
            Object.defineProperty(ev, k, { value: v });
          canvas.dispatchEvent(ev);
          await frame();
          await frame();
        };
        await send("touchstart", touches(0));
        for (let i = 1; i <= STEPS; i++) await send("touchmove", touches(i));
        // Resting before the lift: no fling.
        if (!quick) await new Promise((r) => setTimeout(r, 220));
        await send("touchmove", touches(STEPS));
        await send("touchend", touches(STEPS));
      },
      [paths, flick],
    );
  }

  /** How the map is turned, in degrees from north, and what the compass says of it. */
  turned() {
    return this.page.evaluate(() => {
      const compass = document.querySelector("[data-go='shell.north']");
      return {
        bearing: window.__map.getBearing(),
        pitch: window.__map.getPitch(),
        compass: !!compass?.getClientRects().length,
      };
    });
  }

  /** The map turned by hand until it is about `deg` from north: two fingers round one another, or
   * the mouse's right button. */
  async turnTo(deg) {
    for (let i = 0; i < 12; i++) {
      await this.atRest();
      const { bearing } = await this.turned();
      const left = ((deg - bearing + 540) % 360) - 180;
      if (Math.abs(left) < 6) return bearing;
      const { x, y } = await this.freeMiddle();
      if (this.phone) {
        // The map turns once the fingers have gone some way (src/go/flat.ts TWIST).
        const by = Math.sign(left) * Math.min(100, Math.abs(left) + 22);
        const [steps, r] = [20, 70];
        const arc = (from) =>
          Array.from({ length: steps + 1 }, (_, k) => {
            const a = ((from - (by * k) / steps) * Math.PI) / 180;
            return { x: x + r * Math.cos(a), y: y + r * Math.sin(a) };
          });
        await this.fingers([arc(0), arc(180)]);
      } else {
        await this.page.mouse.move(x, y + 60);
        await this.page.mouse.down({ button: "right" });
        // MapLibre: 0.8 degree a pixel.
        await this.page.mouse.move(x + Math.max(-250, Math.min(250, left / 0.8)), y + 60, {
          steps: 12,
        });
        await this.page.mouse.up({ button: "right" });
      }
    }
    throw new Error(`the map never turned to ${deg}: ${(await this.turned()).bearing}`);
  }

  /** The map dragged until [lon, lat] stands in the middle of its free part. */
  async bring(lonLat) {
    // Under a phone's sheet a drag is short: many of them for a place out of sight.
    for (let i = 0; i < 24; i++) {
      await this.atRest();
      const at = await this.screenOf(lonLat);
      const middle = await this.freeMiddle();
      const dx = middle.x - at.x;
      const dy = middle.y - at.y;
      if (Math.hypot(dx, dy) < 40) return;
      // A pan starts past the click tolerance (10 px): each drag travels that much more.
      const d = Math.hypot(dx, dy);
      const reach = Math.min(1, Math.min(middle.width * 0.7, middle.height * 0.7) / d);
      const k = reach + 10 / d;
      const from = { x: middle.x - (dx * k) / 2, y: middle.y - (dy * k) / 2 };
      await this.drag(from, { x: from.x + dx * k, y: from.y + dy * k });
    }
    await this.atRest();
  }

  /** One zooming gesture at a screen point: the wheel, or two fingers parting (`levels` > 0). */
  async zoomStep(at, levels) {
    const before = await this.zoom();
    if (!this.phone) {
      await this.page.mouse.move(at.x, at.y);
      // A quick turn of the wheel: MapLibre gives one level at most for one event.
      await this.page.mouse.wheel(0, -levels * 600);
    } else {
      const wide = 80 * 2 ** Math.abs(levels);
      const [start, end] = levels > 0 ? [80, wide] : [wide, 80];
      const pair = (d) => [
        { x: at.x - d / 2, y: at.y },
        { x: at.x + d / 2, y: at.y },
      ];
      const a = pair(Math.min(start, 320));
      const b = pair(Math.min(end, 320));
      await this.fingers([
        [a[0], b[0]],
        [a[1], b[1]],
      ]);
    }
    await this.until((z) => Math.abs(window.__map.getZoom() - z) > 0.05, before, 10_000);
    await this.atRest();
  }

  /** Zoomed by hand on [lon, lat] until the zoom reaches `zoom`; `each` runs after each step. */
  async zoomTo(lonLat, zoom, each) {
    for (let i = 0; i < 40; i++) {
      const now = await this.zoom();
      if (now >= zoom - 0.05) return;
      let at = await this.screenOf(lonLat);
      const middle = await this.freeMiddle();
      // The zoom goes toward the point under the hand: brought back when it drifts.
      if (!(await this.isMap(at)) || Math.hypot(at.x - middle.x, at.y - middle.y) > 160) {
        await this.bring(lonLat);
        at = await this.screenOf(lonLat);
      }
      await this.zoomStep(at, Math.min(1.5, zoom - now + 0.1));
      if (each) await each();
    }
    throw new Error(`the map never reached zoom ${zoom}: ${await this.zoom()}`);
  }

  async tapAt({ x, y }) {
    if (this.phone) await this.page.touchscreen.tap(x, y);
    else await this.page.mouse.click(x, y);
  }

  /** A tap (a click) on the map at [lon, lat], dragged into view first when it is covered. */
  async tapMap(lonLat) {
    await this.atRest();
    let at = await this.screenOf(lonLat);
    if (!(await this.isMap(at))) {
      await this.bring(lonLat);
      at = await this.screenOf(lonLat);
    }
    await this.tapAt(at);
  }

  /** The territory at [lon, lat] opened from the bare map: a click, or on a phone a first tap that
   * names it in the bar, then the bar's « ouvrir ». */
  async openGround(lonLat) {
    await this.tapMap(lonLat);
    if (this.phone) await this.press(go("map.aimed-open"));
  }

  /** The cameras drawn now, by id: the tiles' and the living layer's (each said). */
  cameras() {
    return this.page.evaluate(() => {
      const m = window.__map;
      const out = {};
      for (const layer of ["cameras", "camera-selected", "cameras~live", "camera-selected~live"]) {
        if (!m.getLayer(layer)) continue;
        for (const f of m.queryRenderedFeatures({ layers: [layer] })) {
          const [lon, lat] = f.geometry.coordinates;
          const live = layer.endsWith("~live");
          out[f.properties.id] = { at: [lon, lat], k: f.properties.k, o: f.properties.o, live };
        }
      }
      return out;
    });
  }

  /** The camera `id` drawn (waited for): where it is. Seen and placed in one reading: a camera
   * changed since the build leaves the tiles' layer a moment before the living one draws it. */
  async drawnAt(id, ms = this.patience) {
    const end = Date.now() + ms;
    do {
      const seen = (await this.cameras())[id];
      if (seen) return seen.at;
      await this.page.waitForTimeout(100);
    } while (Date.now() < end);
    return null;
  }

  /** Where the camera `id` is drawn once that holds `ok`: the tiles draw it first, what has
   * changed since comes over them a moment later. Where it still is, after waiting, if not. */
  async drawnWhen(id, ok, ms = this.patience / 2) {
    const end = Date.now() + ms;
    let at = null;
    do {
      at = (await this.cameras())[id]?.at ?? null;
      if (ok(at)) return at;
      await this.page.waitForTimeout(100);
    } while (Date.now() < end);
    return at;
  }

  /** The camera drawn on the map, tapped: its sheet opens. */
  async tapCamera(id) {
    this.j.step(`tap the camera ${id}`);
    await this.atRest();
    const at = await this.drawnAt(id);
    if (!at) throw new Error(`camera ${id} is not drawn`);
    await this.tapMap(at);
    if (!(await this.address("cam", id, 15_000))) throw new Error(`tapping ${id} did not open it`);
    await this.see(go("fiche.name"));
  }

  /** The map opened on a place by its link, then this camera tapped. */
  async openCamera(id, lonLat, zoom = 18) {
    await this.open(`#${zoom}/${lonLat[1]}/${lonLat[0]}`);
    await this.mapReady();
    await this.tapCamera(id);
  }
}

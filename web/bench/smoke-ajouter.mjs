// « + ajouter » on the new screens (go/ajouter: boards G-Ajouter, G-Ajouter-infos, G-Noms) on the
// built site, the API mocked as smoke-modifier.mjs does: « + ajouter » opens the place on the map
// (?ajouter, the map sliding under the pin, « annuler » / « valider »), the button hidden meanwhile;
// « valider » where no camera is near goes straight on to what is seen, where one is near
// « déjà sur la carte ? » lists it (a row opens its sheet, « non, une autre → » goes on); what is
// seen (the six lines, the gauge dashed as they are answered, the foot « n infos +points »);
// the name's window (one button « renommer », a refused name kept out; a person's name: the field
// gives way to what happens to it, « compris »); « envoyer » posts the add carrying the name and
// the point under the pin, its answers, and opens the new camera's sheet. A camera's sheet shows
// « renommer » only when its rights allow, the API's verdict said in the dialog. No horizontal overflow on a phone, 44 px targets, fields
// 16 px, the page not zoomed; axe-core WCAG 2.2 A/AA. Selects by data-go hooks only. WebKit on a
// phone, Chromium wide, Firefox on a phone's size (clicks).
//   node bench/smoke-ajouter.mjs [--browser webkit|chromium|firefox] [--port 4681]
// Exits non-zero if a check failed.
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { chromium, devices, firefox, webkit } from "playwright";
import { DASH } from "./compte-mock.mjs";
import { preview, requireTiles, served, WEB } from "./dist.mjs";
import { launchOptions, outWithTextDoubled, pageErrors } from "./ui.mjs";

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
let device = engine === "chromium" ? "wide" : "phone";
// Firefox has no touch emulation (Playwright: « isMobile is not supported in Firefox »): the
// phone's size and pixel ratio, clicks for taps.
const TOUCH = engine !== "firefox";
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
/** What the API says of a new camera's place (POST /api/modify/preview `game`): Courbevoie's
 * tables, the extract's own. Null: it does not answer. */
const PLACE = {
  kind: "unknown",
  commune: { code: "92026", name: "Courbevoie", town: "92026", town_name: "Courbevoie" },
};
let BUILD = "";
/** A page on the app, the API mocked; `added`: what the sheet of an added camera answers. */
async function visit(
  url,
  { extra = {}, contribution = null, place = PLACE, sea = false, viewport = null } = {},
) {
  const context = await browser.newContext({
    ...(device === "phone"
      ? TOUCH
        ? PHONE
        : { viewport: PHONE.viewport, deviceScaleFactor: PHONE.deviceScaleFactor }
      : WIDE),
    ...(viewport ? { viewport } : {}),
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
  pageErrors(page, (e) => errors.push(e));
  await page.route("**/api/**", (r) => {
    const u = new URL(r.request().url());
    const json = (status, body) =>
      r.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    if (u.pathname === "/api/me") return json(200, ME);
    if (u.pathname === "/api/camera") {
      const id = u.searchParams.get("camera");
      // A camera just added stands where the add said (the API's own answer would).
      const added = posts.find((p) => p.body?.kind === "add" && id.startsWith("c"))?.body;
      if (added) {
        const base = answer(id, extra);
        base.lines.position.value = [added.lon, added.lat];
        base.added = true;
        return json(200, base);
      }
      // Its add has not come: the API knows nothing of it.
      if (id.startsWith("c")) return json(404, { error: "unknown_camera" });
      return json(200, answer(id, extra));
    }
    if (u.pathname === "/api/modify/preview") {
      const b = r.request().postDataJSON();
      previews.push(b);
      // « late »: the network is slow, the refusal comes after her « valider ».
      const refuse = () => json(422, { error: "outside_communes" });
      if (sea === "late") return void setTimeout(refuse, 2500);
      if (sea) return refuse();
      if (!place) return json(503, { error: "busy" });
      return json(200, {
        position: [b.lon ?? CAM_AT[0], b.lat ?? CAM_AT[1]],
        pulled: false,
        facade: null,
        facade_m: null,
        move_m: 0,
        inside_footprint: false,
        origin: null,
        bands: { type: "FeatureCollection", features: [] },
        build_id: BUILD,
        ...(b.add ? { game: place } : {}),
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
  if (device === "phone" && TOUCH) await target.tap({ timeout: 10000 });
  else await target.click({ timeout: 10000 });
};
const settle = (page, ms = 300) => page.waitForTimeout(ms);
const text = async (page, selector) =>
  (await page.textContent(selector).catch(() => null))?.replace(/\s+/g, " ").trim() ?? null;
const dashed = (page) => page.locator(`${hook("ajouter.gauge")} path.pd`).count();
const state = (page) =>
  page.evaluate(() => ({ q: location.search, sheet: document.body.dataset.sheet }));

/** The add is over: the shell no longer says « adding ». */
const addEnded = (page) =>
  page.evaluate(() => !document.querySelector("#go")?.hasAttribute("data-adding"));

/** « + ajouter » on the map at a place: the button ready, tapped, the place step open. */
const stands = new Map();
async function startAdd(page, at) {
  await page.waitForFunction(() => window.__map?.loaded(), null, { timeout: 60000 });
  const size = JSON.stringify(page.viewportSize());
  const open = async () => {
    // The place at the point of the screen where the new camera comes (the map does not move for it).
    await page.evaluate(
      ([lat, lng, from]) => {
        const m = window.__map;
        m.jumpTo({ center: [lng, lat], zoom: 19 });
        if (!from) return;
        const p = m.project([lng, lat]);
        m.panBy([p.x - from[0], p.y - from[1]], { duration: 0 });
      },
      [...at, stands.get(size)],
    );
    await page.waitForSelector("#fab-add:not([hidden]):not([aria-disabled='true'])", {
      timeout: 30000,
    });
    await settle(page, 600);
    await tap(page, "#fab-add");
    await page.waitForSelector(hook("ajouter.place"), { timeout: 15000 });
    await page.waitForSelector(`${hook("modifier.line")}[data-line='position']`, {
      timeout: 10000,
    });
    await settle(page, 600);
  };
  await open();
  if (stands.has(size)) return;
  // The first at this size: where that point is, then again from there.
  const g = await ground(page);
  stands.set(
    size,
    await page.evaluate((at) => {
      const p = window.__map.project(at);
      return [p.x, p.y];
    }, g),
  );
  await tap(page, hook("modifier.map-back"));
  await page.waitForSelector(hook("ajouter.place"), { state: "detached", timeout: 10000 });
  await open();
}

/** G-Ajouter .pop9: to put the camera and to compare it, a window and not the panel. A phone's at
 * the bottom on the credit, 12 px off the edges, most of the map over it; a wide screen's 360 px,
 * beside the map's buttons, as high as what it says. */
async function theWindow(page, what) {
  const w = await page.evaluate(() => {
    const box = (h) => document.querySelector(`[data-go='${h}']`).getBoundingClientRect();
    const p = box("shell.panel");
    const credit = box("shell.attribution");
    return {
      left: Math.round(p.left),
      right: Math.round(innerWidth - p.right),
      width: Math.round(p.width),
      height: Math.round(p.height),
      gap: Math.round(credit.top - p.bottom),
      map: +((p.top - box("shell.bar").bottom) / innerHeight).toFixed(2),
      full: Math.round(credit.width) === innerWidth,
    };
  });
  check(
    `${what}: the board's window over the map, not a panel beside it`,
    w.full &&
      (device === "phone"
        ? w.left === 12 && w.right === 12 && w.gap === 12 && w.map > 0.45
        : w.width === 360 && w.right === 88 && w.height < 400),
    JSON.stringify(w),
  );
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

/** The point on the ground as the screen draws it, through the map's own projection. */
const ground = (page) =>
  page.evaluate(
    (sel) => {
      const m = window.__map;
      const r = document.querySelector(sel).getBoundingClientRect();
      const c = m.getContainer().getBoundingClientRect();
      return m.unproject([r.left + r.width / 2 - c.left, r.top + r.height / 2 - c.top]).toArray();
    },
    `${hook("modifier.pin")} ${hook("modifier.pin-tip")}`,
  );
const apart = (a, b) =>
  a && b ? Math.hypot((a[0] - b[0]) * 73000, (a[1] - b[1]) * 111320) : Number.POSITIVE_INFINITY;

/** The camera held, put (dx, dy) CSS px further: a phone's map slides under it, a mouse carries it. */
async function carry(page, dx, dy) {
  if (device === "phone") {
    await slide(page, dx, dy);
    return;
  }
  const b = await page.locator(hook("modifier.lift")).boundingBox();
  const [x, y] = [b.x + b.width / 2, b.y + b.height / 2];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx / 2, y + dy / 2, { steps: 4 });
  await page.mouse.move(x + dx, y + dy, { steps: 4 });
  await page.mouse.up();
  await settle(page, 900);
}

/** The target aimed (dx, dy) CSS px from the middle of the map's free part. */
async function aim(page, dx, dy) {
  if (device === "phone") {
    await page.evaluate(([x, y]) => window.__map.panBy([x, y], { duration: 0 }), [dx, dy]);
  } else {
    const b = await page.locator(hook("modifier.map-camera")).boundingBox();
    await page.mouse.click(b.x + b.width / 2 + dx, b.y + b.height / 2 + dy);
  }
  await settle(page, 600);
}

/** Every frame from now on: where a point fixed on the ground (the middle of the map as it is now) is
 * drawn, and the zoom. */
const watchView = (page) =>
  page.evaluate(() => {
    const m = window.__map;
    window.__seen?.stop();
    const c = m.getContainer();
    const at = m.unproject([c.clientWidth / 2, c.clientHeight / 2]);
    const seen = { frames: [], on: true };
    const look = () => {
      const p = m.project(at);
      seen.frames.push([p.x - c.clientWidth / 2, p.y - c.clientHeight / 2, m.getZoom()]);
    };
    const each = () => {
      if (!seen.on) return;
      look();
      requestAnimationFrame(each);
    };
    m.on("render", look);
    seen.stop = () => {
      seen.on = false;
      m.off("render", look);
    };
    window.__seen = seen;
    each();
  });
/** What was seen since: the farthest the point went (px), its zooms, whether it ever went back on
 * its way, how many movements. */
const viewSeen = (page) =>
  page.evaluate(() => {
    const { frames, stop } = window.__seen;
    stop();
    const off = frames.map(([x, y]) => Math.hypot(x, y));
    const zooms = frames.map((f) => f[2]);
    const steps = (v) => v.slice(1).map((x, i) => x - v[i]);
    // A movement: frames that differ, after at least three alike.
    let still = 3;
    let moves = 0;
    for (let i = 1; i < frames.length; i++) {
      const moved = frames[i].some((x, k) => Math.abs(x - frames[i - 1][k]) > 0.001);
      if (moved && still >= 3) moves += 1;
      still = moved ? 0 : still + 1;
    }
    const back = (v) => steps(v).some((d) => d > 0.05) && steps(v).some((d) => d < -0.05);
    return {
      far: Math.max(...off),
      back: [0, 1, 2].some((k) => back(frames.map((f) => f[k]))),
      zoom: [zooms[0], zooms[zooms.length - 1]].map((z) => +z.toFixed(2)),
      moves,
      frames: frames.length,
    };
  });
/** Where the camera's point on the ground stands, and the middle of the strip of map left to it:
 * between the bar and what lies on the bottom, or beside the window. */
const heldAt = (page) =>
  page.evaluate(() => {
    const box = (h) => document.querySelector(`[data-go='${h}']`)?.getBoundingClientRect();
    const tip = box("modifier.pin-tip");
    const lift = box("modifier.lift");
    const panel = box("shell.panel");
    const credit = box("shell.attribution");
    const across = panel.width > innerWidth / 2;
    const bottom = across
      ? Math.min(panel.top, credit.top > 0 ? credit.top : innerHeight)
      : innerHeight;
    const right = across ? innerWidth : panel.left;
    const top = box("shell.bar").bottom;
    const r = lift ? { top: lift.top, bottom: tip.bottom } : tip;
    return {
      x: tip.left + tip.width / 2 - right / 2,
      y: (r.top + r.bottom) / 2 - (top + bottom) / 2,
      seen: r.top >= top && r.bottom <= bottom && tip.left >= 0 && tip.right <= right,
    };
  });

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

/** A line's choices (G-Ajouter-infos .ops): `columns` to a row, none alone on the last, all of one
 * size, no word against its borders. */
async function tiles(page, what, field, columns) {
  await settle(page, 200);
  const m = await page.$$eval(`[data-go='modifier.choice'][data-field='${field}']`, (all) =>
    all.map((b) => {
      const r = b.getBoundingClientRect();
      const words = document.createRange();
      words.selectNodeContents(b);
      const w = words.getBoundingClientRect();
      return {
        x: Math.round(r.left),
        size: `${Math.round(r.width)}x${Math.round(r.height)}`,
        room: Math.min(w.left - r.left, r.right - w.right, w.top - r.top, r.bottom - w.bottom),
      };
    }),
  );
  check(
    `${what}: ${columns} to a row, none alone, one size, their words off the borders`,
    new Set(m.map((t) => t.x)).size === columns &&
      m.length % columns === 0 &&
      new Set(m.map((t) => t.size)).size === 1 &&
      m.every((t) => t.room >= 4),
    JSON.stringify(m),
  );
}

const server = spawn("npx", preview(PORT), { cwd: WEB, stdio: "ignore" });
await served(APP);
BUILD = (await (await fetch(`${APP}data/jeu/tables.json`)).json()).build_id;
browser = await { chromium, webkit, firefox }[engine].launch(launchOptions(engine));
try {
  // --- « + ajouter » does not shake the map (the author's report A1 of 2026-12-27) --------------
  // Frame by frame: close enough, not a pixel; too far, one glide around the place. Then the sheet
  // that changes height leaves the view where it is, but for one glide where it covers the camera.
  if (TOUCH) {
    const own = device;
    for (const [width, height] of [
      [320, 568],
      [390, 844],
      [1440, 900],
    ]) {
      device = width < 600 ? "phone" : "wide";
      const size = `${width} px`;
      const { context, page, errors } = await visit(`${APP}?still=${width}`, {
        viewport: { width, height },
      });
      for (const zoom of [19, 17.2, 15.6]) {
        await page.waitForFunction(() => window.__map?.loaded(), null, { timeout: 60000 });
        await page.evaluate(
          ([lat, lng, z]) => window.__map.jumpTo({ center: [lng, lat], zoom: z }),
          [...FREE, zoom],
        );
        await page.waitForSelector("#fab-add:not([hidden]):not([aria-disabled='true'])");
        await settle(page, 700);
        await watchView(page);
        await tap(page, "#fab-add");
        await page.waitForSelector(hook("modifier.pin-tip"), { state: "attached", timeout: 15000 });
        await settle(page, 1300);
        const v = await viewSeen(page);
        const h = await heldAt(page);
        const say = JSON.stringify({ ...v, ...h });
        if (zoom >= 17)
          check(
            `${size}, zoom ${zoom}: « + ajouter » does not move the map by a pixel`,
            v.far < 0.05 && v.zoom[0] === v.zoom[1],
            say,
          );
        else
          check(
            `${size}, zoom ${zoom}: « + ajouter » brings the map closer in one glide, never back`,
            v.moves === 1 && !v.back && v.zoom[1] === 19,
            say,
          );
        check(
          `${size}, zoom ${zoom}: the new camera stands in the middle of the map left free`,
          // (A wide screen's free part leaves 30 px beside the window.)
          h.seen && Math.abs(h.x) < 16 && Math.abs(h.y) < 14,
          say,
        );
        if (zoom === 17.2) {
          // Its place put: the lines' sheet comes, then the shapes, then the owner's.
          const at = await ground(page);
          await watchView(page);
          await tap(page, hook("modifier.map-ok"));
          await page.waitForSelector(line("shape"), { timeout: 15000 });
          await settle(page, 1300);
          const up = await viewSeen(page);
          const stood = await heldAt(page);
          const moved = up.far >= 0.05;
          check(
            `${size}: the lines' sheet: the map still, or one glide that puts the camera in the middle`,
            up.moves <= 1 &&
              !up.back &&
              // The narrowest: the lines take the whole screen until she puts them down.
              (stood.seen || width < 360) &&
              (!moved || (Math.abs(stood.x) < 2 && Math.abs(stood.y) < 14)),
            JSON.stringify({ ...up, ...stood }),
          );
          for (const info of ["shape", "owner"]) {
            await watchView(page);
            await tap(page, pencil(info));
            await page.waitForSelector(hook("modifier.choice"), { timeout: 5000 });
            await settle(page, 1000);
            const s = await viewSeen(page);
            const h2 = await heldAt(page);
            check(
              `${size}: « ${info} » unfolded: the map still, or one glide`,
              s.moves <= 1 && !s.back && (width < 360 || h2.seen),
              JSON.stringify({ ...s, ...h2 }),
            );
          }
          if (width < 360) {
            await tap(page, hook("shell.grab"));
            await settle(page, 600);
            const h3 = await heldAt(page);
            check(
              `${size}: the lines put down, the camera is in the middle of the strip`,
              h3.seen && Math.abs(h3.x) < 2 && Math.abs(h3.y) < 14,
              JSON.stringify(h3),
            );
          }
          check(
            `${size}: the camera has stayed on its place`,
            apart(at, await ground(page)) < 0.3,
            String(apart(at, await ground(page))),
          );
          await tap(page, hook("ajouter.abandon"));
        } else await tap(page, hook("modifier.map-back"));
        await page.waitForFunction(() => !document.querySelector("#go")?.dataset.adding);
        await settle(page, 400);
      }
      check(`${size}: no page error`, errors.length === 0, errors.slice(0, 2).join("; "));
      await context.close();
    }
    device = own;
  }

  // --- « déjà sur la carte ? » on a phone: what it lists is seen ------------------------------
  // The cameras listed and the point, whole, between the bar and the window: on a tall phone, on
  // one with Safari's bars, on the smallest. Where four cameras stand (boulevard de la Mission
  // Marchand).
  if (device === "phone")
    for (const [width, height] of [
      [390, 664],
      [390, 844],
      [320, 568],
    ]) {
      const size = `${width} × ${height}`;
      const { context, page } = await visit(`${APP}?near=${width}`);
      await page.setViewportSize({ width, height });
      await startAdd(page, [48.899022, 2.2396917]);
      await page.waitForFunction(
        () => window.__map.querySourceFeatures("detail", { sourceLayer: "cameras" }).length > 0,
        null,
        { timeout: 30000 },
      );
      await tap(page, hook("modifier.map-ok"));
      await page.waitForSelector(hook("ajouter.near"), { timeout: 10000 });
      await settle(page, 1200);
      const seen = await page.evaluate(() => {
        const box = (e) => e.getBoundingClientRect();
        const part = (h) => box(document.querySelector(`[data-go='${h}']`));
        const top = part("shell.bar").bottom;
        const bottom = part("shell.panel").top;
        const whole = (e) => {
          const r = box(e);
          const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
          return (
            r.top >= top &&
            r.bottom <= bottom &&
            r.left >= 0 &&
            r.right <= innerWidth &&
            !at?.closest(".mctl, #fabs, [data-go='shell.attribution']")
          );
        };
        const marks = [...document.querySelectorAll("[data-go='ajouter.near-mark']")];
        return {
          listed: marks.length,
          hidden: marks.filter((m) => !whole(m)).length,
          point: whole(document.querySelector("[data-go='modifier.pin-tip']")),
          strip: Math.round(bottom - top),
          zoom: +window.__map.getZoom().toFixed(2),
        };
      });
      check(
        `a phone ${size}: « déjà sur la carte ? » hides none of the cameras it lists, nor the point`,
        seen.listed >= 3 && seen.hidden === 0 && seen.point,
        JSON.stringify(seen),
      );
      await shot(page, `near-${width}x${height}`);
      await context.close();
    }

  // --- a place refused after « valider » (a slow network) ------------------------------------
  {
    const { context, page, errors } = await visit(`${APP}?sea=late`, { sea: "late" });
    if (device === "phone") await page.setViewportSize({ width: 320, height: 568 });
    await startAdd(page, FREE);
    await tap(page, hook("modifier.map-ok"));
    await page.waitForSelector(hook("ajouter.lines"), { timeout: 10000 });
    await tap(page, pencil("shape"));
    await tap(page, choice("shape", "bullet"));
    await page.waitForSelector(hook("ajouter.off-land"), { timeout: 15000 }).catch(() => {});
    await settle(page, 400);
    const said = await page.evaluate(() => {
      const e = document.querySelector("[data-go='ajouter.off-land']");
      const r = e?.getBoundingClientRect();
      return {
        text: e?.textContent.replace(/\s+/g, " ").trim() ?? "",
        within: !!r && r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight,
        over: document.documentElement.scrollWidth - innerWidth,
      };
    });
    check(
      "a place refused after « valider »: said on the screen she is on, with the way back to it",
      /moins de 100.m .*pont.*Rapprochez.*replacer la caméra/.test(said.text) &&
        said.within &&
        said.over <= 0,
      JSON.stringify(said),
    );
    await shot(page, "off-land");
    await tap(page, hook("ajouter.put-back"));
    await page.waitForSelector(`${line("position")}.opn`, { timeout: 10000 }).catch(() => {});
    check(
      "« replacer la caméra »: the place's line on the map, what she had answered kept",
      (await page.locator(`${line("position")}.opn`).count()) === 1 &&
        (await text(page, `${line("shape")} .v`)) === "tube",
      String(await text(page, `${line("shape")} .v`)),
    );
    check("no page error", errors.length === 0, errors.slice(0, 2).join("; "));
    await context.close();
  }

  // --- an add refused once the network is back: never lost without a word ----------------------
  {
    const { context, page, errors } = await visit(`${APP}?refused=back`);
    let down = true;
    let sent = 0;
    await page.route("**/api/contributions", (r) => {
      if (down) return r.abort("internetdisconnected");
      if (r.request().method() !== "POST") return r.fallback();
      sent++;
      return r.fulfill({
        status: 422,
        contentType: "application/json",
        body: JSON.stringify({ error: "outside_communes" }),
      });
    });
    const counter = () =>
      page.evaluate(() => {
        const e = document.getElementById("queue-count");
        return e && !e.hidden ? e.textContent.replace(/\s+/g, " ") : null;
      });
    const closeSheet = () =>
      tap(page, `${hook("shell.close")}:visible, ${hook("shell.close-sheet")}:visible`);
    await startAdd(page, FREE);
    await tap(page, hook("modifier.map-ok"));
    await page.waitForSelector(hook("ajouter.lines"), { timeout: 10000 });
    await tap(page, pencil("shape"));
    await tap(page, choice("shape", "bullet"));
    await settle(page, 300);
    await tap(page, hook("ajouter.send"));
    await settle(page, 1500);
    await closeSheet();
    await settle(page, 800);
    down = false;
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await settle(page, 13000);
    check(
      "refused with its sheet closed: « envoi refusé : voir » stays, past the old 12 s",
      (await counter()) === "envoi refusé : voir",
      String(await counter()),
    );
    await page.reload();
    await page.waitForFunction(() => window.__map?.loaded(), null, { timeout: 60000 });
    await settle(page, 1500);
    check(
      "and after a page loaded again, nothing sent again by itself",
      (await counter()) === "envoi refusé : voir" && sent === 1,
      `${await counter()} ${sent}`,
    );
    await tap(page, "#queue-count");
    await page.waitForSelector(hook("fiche.refused-resume"), { timeout: 15000 }).catch(() => {});
    check(
      "it opens the camera's sheet, which says why",
      /moins de 100.m/.test((await text(page, hook("fiche.refused"))) ?? ""),
      String(await text(page, hook("fiche.refused"))),
    );
    await settle(page, 500);
    await closeSheet();
    await settle(page, 800);
    check(
      "opened: the counter still leads to the add kept",
      (await counter()) === "1 ajout refusé",
      String(await counter()),
    );
    await tap(page, "#queue-count");
    await page.waitForSelector(hook("mine.resume"), { timeout: 10000 }).catch(() => {});
    const kept = (await text(page, "#mine [data-refused]")) ?? "";
    check(
      "« vos contributions »: the refused add, its reason, « reprendre » and « effacer »",
      /ajout refusé.*moins de 100.m.*reprendre.*effacer/.test(kept),
      kept,
    );
    await shot(page, "refused-kept");
    await tap(page, hook("mine.resume"));
    await page.waitForSelector(hook("ajouter.lines"), { timeout: 15000 }).catch(() => {});
    await settle(page, 800);
    check(
      "« reprendre »: « + ajouter » with what she had answered, nothing kept beside",
      (await text(page, `${line("shape")} .v`)) === "tube" && (await counter()) === null,
      `${await text(page, `${line("shape")} .v`)} ${await counter()}`,
    );
    await tap(page, hook("ajouter.abandon"));
    await settle(page, 600);
    // « effacer », in two steps, on one kept as the queue keeps them.
    await page.evaluate(() => {
      const body = {
        kind: "add",
        camera: "",
        day: new Date().toISOString().slice(0, 10),
        lon: 2.24,
        lat: 48.898,
      };
      const items = [{ uuid: "5eed5009-0000-4000-8000-000000000009", body }];
      localStorage.setItem(
        "go-refusals",
        JSON.stringify([["c5eed5009000", { code: "outside_communes", items, seen: true }]]),
      );
    });
    await page.reload();
    await page.waitForFunction(() => window.__map?.loaded(), null, { timeout: 60000 });
    await settle(page, 1500);
    await tap(page, "#queue-count");
    await tap(page, hook("mine.erase"));
    await tap(page, hook("mine.erase"));
    await settle(page, 600);
    check(
      "« effacer », confirmed: gone, the counter with it",
      (await page.locator("#mine [data-refused]").count()) === 0 && (await counter()) === null,
      `${await page.locator("#mine [data-refused]").count()} ${await counter()}`,
    );
    check("no page error", errors.length === 0, errors.slice(0, 2).join("; "));
    await context.close();
  }

  // --- what is kept of a refusal: two tabs, a camera gone, an add under way, her account ----------
  {
    const day = new Date().toISOString().slice(0, 10);
    const refusedAdd = (n, place) => {
      const uuid = `5eed500${n}-0000-4000-8000-00000000000${n}`;
      const body = { kind: "add", camera: "", day, lon: 2.24, lat: 48.898 };
      const shape = { kind: "shape", camera: `c5eed500${n}000`, day, answer: "bullet" };
      const items = [
        { uuid, body, owner: "ivo", ...(place ? { place } : {}) },
        { uuid: `${uuid}-s`, body: shape, owner: "ivo" },
      ];
      return [`c5eed500${n}000`, { code: "outside_communes", items, seen: true }];
    };
    const { context, page, errors } = await visit(`${APP}?kept=1`);
    // A page left while its tiles are coming: WebKit reports the aborted reads as errors.
    const quiet = async (p) => {
      await p.waitForFunction(() => window.__map?.areTilesLoaded(), null, { timeout: 30000 });
      await settle(p, 500);
    };
    const load = async (p) => {
      await quiet(p);
      await p.reload();
      await p.waitForFunction(() => window.__map?.loaded(), null, { timeout: 60000 });
      await settle(p, 1500);
    };
    const seed = async (list) => {
      await page.evaluate((l) => localStorage.setItem("go-refusals", JSON.stringify(l)), list);
      await load(page);
    };
    const keptOnes = () =>
      page.evaluate(() => JSON.parse(localStorage.getItem("go-refusals") ?? "[]").map(([c]) => c));
    const counter = (p = page) =>
      p.evaluate(() => {
        const e = document.getElementById("queue-count");
        return e && !e.hidden ? e.textContent.replace(/\s+/g, " ") : null;
      });

    await seed([refusedAdd(1, "rue Exemple, Puteaux"), refusedAdd(2)]);
    await tap(page, "#queue-count");
    await page.waitForSelector("#mine [data-refused]", { timeout: 10000 });
    const listed = (await page.locator("#mine [data-refused]").allTextContents())
      .join(" / ")
      .replace(/\s+/g, " ");
    check(
      "each refused add says its shape, its place and its day, or its coordinates",
      /tube · rue Exemple, Puteaux · \d/.test(listed) && /tube · 48,8980, 2,2400 · \d/.test(listed),
      listed,
    );

    const other = await context.newPage();
    await other.route("**/api/**", (r) =>
      r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(ME) }),
    );
    await other.goto(`${APP}?kept=other`);
    await other.waitForFunction(() => window.__map?.loaded(), null, { timeout: 60000 });
    await settle(other, 1500);
    const before = await counter(other);
    await tap(page, hook("mine.erase"));
    await tap(page, hook("mine.erase"));
    await settle(other, 800);
    check(
      "erased in one tab: the other says it, without a reload",
      before === "2 ajouts refusés" && (await counter(other)) === "1 ajout refusé",
      `${before} -> ${await counter(other)}`,
    );
    await other.close();

    // An add under way: « reprendre » asks before it takes its place.
    await seed([refusedAdd(3, "rue Exemple, Puteaux")]);
    await startAdd(page, FREE);
    await tap(page, hook("modifier.map-ok"));
    await page.waitForSelector(hook("ajouter.lines"), { timeout: 10000 });
    await tap(page, `${hook("shell.close")}:visible, ${hook("shell.close-sheet")}:visible`);
    await settle(page, 800);
    const under = () => page.evaluate(() => JSON.parse(sessionStorage.getItem("go-add"))?.uuid);
    const first = await under();
    await tap(page, "#queue-count");
    await tap(page, hook("mine.resume"));
    await settle(page, 600);
    const asked = (await page.locator(hook("mine.resume")).count())
      ? await text(page, hook("mine.resume"))
      : "";
    check(
      "« reprendre » over an add under way asks first",
      Boolean(first) && (await under()) === first && /remplacer l.ajout en cours/.test(asked),
      `${asked} ${first}`,
    );
    if (asked) await tap(page, hook("mine.resume"));
    await page.waitForSelector(hook("ajouter.lines"), { timeout: 15000 }).catch(() => {});
    await settle(page, 800);
    check(
      "confirmed: the refused add takes its place",
      (await under())?.startsWith("5eed5003") === true,
      String(await under()),
    );

    // Her account deleted: nothing of hers stays in this browser.
    await seed([refusedAdd(4)]);
    const settings = { pseudonym: "ivo", public: true, history_pseudonym: true, leaderboard: true };
    await page.route("**/api/me/settings", (r) =>
      r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(settings) }),
    );
    await page.route("**/api/me/dashboard**", (r) =>
      r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(DASH) }),
    );
    await page.route("**/api/me/delete", (r) =>
      r.fulfill({ status: 200, contentType: "application/json", body: "null" }),
    );
    await page.route("**/api/contributions", (r) => r.abort("internetdisconnected"));
    await page.evaluate(
      () =>
        new Promise((done) => {
          const req = indexedDB.open("participation", 1);
          req.onsuccess = () => {
            const t = req.result.transaction("outbox", "readwrite");
            for (const [uuid, owner] of [
              ["5eed6000-0000-4000-8000-000000000001", "ivo"],
              ["5eed6000-0000-4000-8000-000000000002", "ana"],
            ])
              t.objectStore("outbox").put({
                uuid,
                owner,
                tries: 0,
                body: { kind: "verify", camera: "n1", day: "2026-12-27", answer: "yes" },
              });
            t.oncomplete = () => done();
          };
        }),
    );
    await quiet(page);
    await page.goto(`${APP}?compte=reglages`);
    await page.waitForSelector(hook("reglages.delete"), { timeout: 30000 }).catch(() => {});
    await tap(page, hook("reglages.delete"));
    await page.locator(hook("reglages.delete-input")).fill("ivo");
    await tap(page, hook("reglages.delete-confirm"));
    await page
      .waitForSelector(hook("reglages.delete-input"), { state: "detached" })
      .catch(() => {});
    await settle(page, 1500);
    const left = await page.evaluate(
      () =>
        new Promise((done) => {
          const req = indexedDB.open("participation", 1);
          req.onsuccess = () => {
            const all = req.result.transaction("outbox").objectStore("outbox").getAll();
            all.onsuccess = () => done(all.result.map((i) => i.owner).join());
          };
        }),
    );
    check(
      "her account deleted: her refusals, what waited and her add under way go with it",
      (await keptOnes()).length === 0 && left === "ana" && !(await under()),
      `${await keptOnes()} ${left} ${await under()}`,
    );

    // A camera gone: the refusal reads and goes as the others do.
    await page.route("**/api/camera**", (r) =>
      r.fulfill({ status: 410, contentType: "application/json", body: '{"error":"removed"}' }),
    );
    const body = { kind: "shape", camera: "n5", day, answer: "bullet" };
    const items = [{ uuid: "5eed7000-0000-4000-8000-000000000001", owner: "ivo", body }];
    await seed([["n5", { code: "removed", items }]]);
    await tap(page, "#queue-count");
    await page.waitForSelector(hook("fiche.refused"), { timeout: 10000 }).catch(() => {});
    await settle(page, 600);
    const said = (await page.locator(hook("fiche.refused")).count())
      ? await text(page, hook("fiche.refused"))
      : "";
    check(
      "a camera gone: the refused send is said, with its reason and no « reprendre »",
      /n.est plus sur la carte/.test(said) && !/reprendre/.test(said),
      said,
    );
    if (said) await tap(page, hook("fiche.refused-close"));
    await settle(page, 600);
    check(
      "and « fermer » erases it",
      (await keptOnes()).length === 0 && (await counter()) === null,
      `${await keptOnes()} ${await counter()}`,
    );
    check("no page error", errors.length === 0, errors.slice(0, 2).join("; "));
    await context.close();
  }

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
    await theWindow(page, "the place");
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
    const big = await outWithTextDoubled(page, ".go-ajouter-foot");
    check("the text alone doubled: the add's foot stays on screen", !big.length, big.join());
    if (device === "phone") {
      // Its one glide ended.
      await settle(page, 500);
      const y = await page.evaluate((sel) => {
        const r = document.querySelector(sel).getBoundingClientRect();
        return Math.round(r.top + r.height / 2);
      }, hook("modifier.pin"));
      const half = page.viewportSize().height / 2;
      check(
        "a phone: the camera is in the strip a half sheet leaves to the map",
        y > 90 && y < half - 60,
        `${y} / ${half}`,
      );
    }
    await phoneChecks(page, "what is seen");
    await shot(page, "2-infos");
    // The shape, in place.
    await tap(page, pencil("shape"));
    await page.waitForSelector(choice("shape", "dome"), { timeout: 5000 });
    check(
      "a line its shape has not asked yet says so, and promises no point",
      /d’abord la forme/.test((await text(page, `${line("tilt")} .v`)) ?? "") &&
        (await text(page, `${line("tilt")} ${hook("ajouter.points")}`)) === "",
      `${await text(page, `${line("tilt")} .v`)}`,
    );
    await tiles(page, "the shapes", "shape", 3);
    await tap(page, choice("shape", "multidome"));
    await settle(page);
    await tiles(page, "a multi-dome's number of domes", "count", 3);
    // The first multi-dome of Courbevoie: unique; the shape and the two lines it offers are paid at
    // the rarity they find, ×1,25 as the place, the lines after them at ×2.
    check(
      "a multi-dome: its rarity, and what the send earns with the direction and the tilt it offers",
      /^2 infos\s*\+100$/.test((await text(page, hook("ajouter.foot-count"))) ?? "") &&
        (await text(page, hook("ajouter.rarity"))) === "unique×2" &&
        (await text(page, `${line("height")} ${hook("ajouter.points")}`)) === "+40",
      `${await text(page, hook("ajouter.foot-count"))} ${await text(page, hook("ajouter.rarity"))}`,
    );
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
    // The name shown is the one that goes: « envoyer » asks nothing. Its pencil opens the one window.
    const first = await text(page, hook("ajouter.name"));
    const field = () => page.inputValue(hook("noms.input"));
    const rename = async () => {
      await tap(page, hook("ajouter.rename"));
      await page.waitForSelector(hook("noms.dialog"), { timeout: 5000 });
    };
    await rename();
    check(
      "the name's pencil: one window, the name shown in its field, selected, « effacer », one button « renommer », no « un autre »",
      !!first &&
        (await field()) === first &&
        (await page.evaluate(() => {
          const e = document.querySelector("[data-go='noms.input']");
          return (
            e === document.activeElement &&
            e.selectionStart === 0 &&
            e.selectionEnd === e.value.length
          );
        })) &&
        (await text(page, hook("noms.keep"))) === "renommer" &&
        (await page.locator(hook("noms.another")).count()) === 0 &&
        (await page.locator(hook("noms.clear")).count()) === 1 &&
        // As wide as the window's own words.
        (await page.evaluate(() => {
          const wide = (h) =>
            document.querySelector(`[data-go='${h}']`).getBoundingClientRect().width;
          return Math.abs(wide("noms.keep") - wide("noms.why")) <= 1;
        })),
      `${first} / ${await field()}`,
    );
    await phoneChecks(page, "the name");
    await axe(page, "the name's dialog");
    await shot(page, "3-name");
    await tap(page, hook("noms.clear"));
    await settle(page, 200);
    check(
      "« effacer » empties the field, the focus in it; « renommer » waits",
      (await field()) === "" &&
        (await page.evaluate(() => document.activeElement?.dataset.go)) === "noms.input" &&
        (await page.getAttribute(hook("noms.keep"), "aria-disabled")) === "true",
    );
    // The same with a name being typed, the caret in the field: emptied, typed again.
    const typing = [];
    await page.keyboard.type("Bonjour");
    typing.push(await field());
    await tap(page, hook("noms.clear"));
    await settle(page, 200);
    typing.push(await field(), await text(page, hook("noms.count")));
    await page.keyboard.type("ab");
    typing.push(await field());
    check(
      "typed, « effacer »: the field empty; typed again: that alone",
      typing.join("|") === "Bonjour||0 / 24|ab",
      typing.join("|"),
    );
    // A name written: refused as the API refuses it, kept out.
    await page.fill(hook("noms.input"), "x1");
    await settle(page, 200);
    check(
      "a refused name: the button waits, the field says it",
      (await page.getAttribute(hook("noms.keep"), "aria-disabled")) === "true" &&
        (await page.getAttribute(hook("noms.input"), "aria-invalid")) === "true",
    );
    // The rule in the way, by the field as it is typed; the box does not move for it.
    const high = () => page.locator(hook("noms.dialog")).evaluate((e) => e.offsetHeight);
    const before = await high();
    const why = {};
    for (const [typed, want] of [
      ["ab", /^3 signes au moins$/],
      ["Une Caméra Vraiment Trop Longue", /^24 signes au plus$/],
      ["exemple.fr", /lien/],
      ["Méduse 7", /chiffre/],
      ["Méduse !", /lettres/],
      ["Essai Neuf", /^$/],
    ]) {
      await page.fill(hook("noms.input"), typed);
      await settle(page, 80);
      const said = (await text(page, hook("noms.why"))) ?? "?";
      if (!want.test(said)) why[typed] = said;
    }
    check(
      "a name refused says which rule is in the way, and nothing moves",
      Object.keys(why).length === 0 && (await high()) === before,
      JSON.stringify(why),
    );
    await page.fill(hook("noms.input"), "ab");
    await settle(page, 80);
    check(
      "too short while it is typed: no fault yet",
      (await page.getAttribute(hook("noms.input"), "aria-invalid")) === "false",
    );
    await page.fill(hook("noms.input"), "x1");
    await settle(page, 80);
    check(
      "the rules' sentence is shown, the counter counts",
      /3 à 24 signes/.test((await text(page, hook("noms.rule"))) ?? "") &&
        (await text(page, hook("noms.count"))) === "2 / 24",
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
      (await page.getAttribute(hook("noms.keep"), "aria-disabled")) === "false",
    );
    // Escape and ✕ close the window, and it alone: the name is the one it was.
    for (const way of ["✕", "Escape"]) {
      if (way === "✕") await tap(page, hook("noms.close"));
      else await page.keyboard.press("Escape");
      await settle(page, 600);
      check(
        `${way} closes the window, not the add: the name as it was, the focus on its pencil`,
        (await page.locator(hook("noms.dialog")).count()) === 0 &&
          (await page.locator(hook("ajouter.lines")).count()) === 1 &&
          (await state(page)).q.includes("ajouter") &&
          (await text(page, hook("ajouter.name"))) === first &&
          (await page.evaluate(() => document.activeElement?.dataset.go)) === "ajouter.rename",
        `${(await state(page)).q} ${await page.evaluate(() => document.activeElement?.dataset.go)}`,
      );
      await rename();
    }
    // A name that may be a person's, the camera not sent: the window says what will happen, not
    // that anything has been sent.
    const before3 = posts.length;
    await page.fill(hook("noms.input"), "La Martine");
    await tap(page, hook("noms.keep"));
    await page.waitForSelector(hook("noms.sent"), { timeout: 5000 });
    check(
      "a person's name on a camera not sent: « nom à vérifier », nothing posted, « compris » focused",
      (await page.getAttribute(hook("noms.dialog"), "aria-label")) === "nom à vérifier" &&
        /La Martine.*Il sera envoyé avec la caméra\./.test(
          (await text(page, hook("noms.sent"))) ?? "",
        ) &&
        (await page.locator(hook("noms.input")).count()) === 0 &&
        (await page.evaluate(() => document.activeElement?.dataset.go)) === "noms.ok" &&
        posts.length === before3,
      `${await text(page, hook("noms.sent"))}`,
    );
    await axe(page, "a name to check, on the add");
    await shot(page, "3-name-to-check");
    await tap(page, hook("noms.ok"));
    await page.waitForSelector(hook("noms.dialog"), { state: "detached", timeout: 5000 });
    check(
      "« compris »: the add still there, the focus on the name's pencil",
      (await page.locator(hook("ajouter.lines")).count()) === 1 &&
        (await page.evaluate(() => document.activeElement?.dataset.go)) === "ajouter.rename",
    );
    await rename();
    const kept = "Essai Neuf";
    await page.fill(hook("noms.input"), kept);
    await tap(page, hook("noms.keep"));
    await page.waitForSelector(hook("noms.dialog"), { state: "detached", timeout: 5000 });
    check(
      "« renommer »: the sheet of the add says the name written",
      (await text(page, hook("ajouter.name"))) === kept && kept !== first,
      `${kept} / ${await text(page, hook("ajouter.name"))}`,
    );
    const zoom = await page.evaluate(() => window.__map.getZoom());
    await tap(page, hook("ajouter.send"));
    check("« envoyer » asks nothing", (await page.locator(hook("noms.dialog")).count()) === 0);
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
        add.name_draw === undefined &&
        add.name === kept &&
        add.placement === "free" &&
        sent.some((b) => b.kind === "shape" && b.answer === "dome" && b.camera?.startsWith("c")),
      JSON.stringify(sent).slice(0, 300),
    );
    await page.waitForSelector(hook("fiche.sent-sticker"), { timeout: 15000 }).catch(() => {});
    const on = await page.evaluate(() => {
      const e = document.activeElement;
      return [Boolean(e?.closest("[data-go='shell.panel']")), e?.dataset.go ?? e?.tagName];
    });
    check("once sent, the keyboard goes on in the new camera's sheet", on[0], String(on[1]));
    check(
      "the after-send plays on the new camera's sheet, on its point",
      (await page.locator(hook("fiche.sent")).count()) === 1 &&
        (await page.locator(hook("fiche.sent-sticker")).isVisible()) &&
        (await page.locator(hook("fiche.sent-total")).isVisible()),
    );
    await settle(page, 1200);
    const seen = await page.evaluate(() => {
      const box = document.querySelector("[data-go='fiche.sent'] .lg7")?.getBoundingClientRect();
      if (!box) return null;
      const sticker = document
        .querySelector("[data-go='fiche.sent-sticker']")
        .getBoundingClientRect();
      const over = [...document.querySelectorAll("[data-go-obstacle], #fabs > *")]
        .map((e) => [e.dataset.go ?? e.id, e.getBoundingClientRect()])
        .filter(([, r]) => r.width && r.height)
        .filter(
          ([, r]) =>
            r.left < box.right && r.right > box.left && r.top < box.bottom && r.bottom > box.top,
        )
        .map(([name]) => name);
      const top = document.querySelector("[data-go='shell.bar']").getBoundingClientRect().bottom;
      const low = document
        .querySelector("[data-go='shell.attribution']")
        .getBoundingClientRect().top;
      return {
        over,
        room: [box.top - top, low - box.bottom, box.left, innerWidth - box.right],
        apart: Math.max(
          box.left - sticker.right,
          sticker.left - box.right,
          box.top - sticker.bottom,
          sticker.top - box.bottom,
        ),
        lines: [...document.querySelectorAll("[data-go='fiche.sent'] .l i span")].map(
          (e) => e.textContent.split(" ")[1],
        ),
        zoom: window.__map.getZoom(),
        sheet: document.body.dataset.sheet,
      };
    });
    check(
      "its box is seen whole, its total too: in the map's free part, off its buttons, off the camera",
      !!seen && seen.over.length === 0 && seen.room.every((r) => r >= 0) && seen.apart >= 0,
      JSON.stringify(seen),
    );
    check(
      "its lines follow the sheet's; the map stays as close as when the camera was put",
      seen?.lines.join() === "position,forme" && Math.abs(seen.zoom - zoom) < 0.05,
      `${seen?.lines} ${zoom} → ${seen?.zoom}`,
    );
    if (device === "phone") {
      check("a phone: the map whole while the points are played", seen?.sheet === "peek");
      // Turned while the map still glides: MapLibre then says « resize » alone, no « move ».
      const glide = (on) =>
        page.evaluate((v) => {
          window.__map._camera._moving = v;
        }, on);
      const size = page.viewportSize();
      await settle(page, 2000);
      await glide(true);
      await page.setViewportSize({ width: size.height, height: size.width });
      await settle(page, 600);
      const off = await page.evaluate(
        (at) => {
          const p = window.__map.project(at);
          const o = window.__map.getContainer().getBoundingClientRect();
          const r = document.querySelector("[data-go='fiche.sent']")?.getBoundingClientRect();
          const bar = document.querySelector("[data-go='shell.bar']").getBoundingClientRect();
          return (
            r && {
              px: Math.hypot(r.left - o.left - p.x, r.top - o.top - p.y),
              seen: r.top > bar.bottom && r.top < innerHeight && r.left > 0 && r.left < innerWidth,
            }
          );
        },
        [add.lon, add.lat],
      );
      await glide(false);
      await page.setViewportSize(size);
      await settle(page, 600);
      check(
        "turned meanwhile: the points stay on their camera, and it is seen",
        !!off && off.px < 2 && off.seen,
        JSON.stringify(off),
      );
      await page
        .waitForSelector(hook("fiche.sent"), { state: "detached", timeout: 15000 })
        .catch(() => {});
      await settle(page, 400);
      check(
        "then its sheet comes up by itself, nobody having touched the screen",
        (await state(page)).sheet === "half",
        String((await state(page)).sheet),
      );
      await settle(page, 800);
      const stood = await page.evaluate(
        (at) => {
          const p = window.__map.project(at);
          const c = window.__map.getContainer().getBoundingClientRect();
          const top = document.querySelector("[data-go='shell.bar']").getBoundingClientRect();
          const low = document.querySelector("[data-go='shell.attribution']");
          return {
            y: c.top + p.y,
            middle: (top.bottom + low.getBoundingClientRect().top) / 2,
            x: c.left + p.x,
          };
        },
        [add.lon, add.lat],
      );
      check(
        "and the camera it covered is back in the middle of the strip",
        Math.abs(stood.y - stood.middle) < 12 && Math.abs(stood.x - 195) < 60,
        JSON.stringify(stood),
      );
    }
    // Closing the new camera's sheet leaves the map: the add's step is not in the history.
    await page.keyboard.press("Escape");
    await settle(page, 800);
    check(
      "closing the new camera's sheet does not bring the add back",
      (await page.locator(hook("ajouter")).count()) === 0 &&
        !(await page.evaluate(() => location.search)).includes("ajouter"),
      await page.evaluate(() => location.search),
    );
    check("no page error", errors.length === 0, errors.slice(0, 2).join("; "));
    await context.close();
  }
  // --- « je ne sais pas », the order of the send; the API out of reach -------------------------
  {
    const { context, page, posts } = await visit(`${APP}?load=1b`);
    await startAdd(page, FREE);
    await tap(page, hook("modifier.map-ok"));
    await page.waitForSelector(hook("ajouter.lines"), { timeout: 10000 });
    await settle(page);
    const placed = await text(page, hook("ajouter.foot-count"));
    for (const [info, field, a] of [
      ["height", "mount", "first"],
      ["owner", "operator", "public"],
      ["shape", "shape", "bullet"],
      ["tilt", "tilt", "unknown"],
    ]) {
      await tap(page, pencil(info));
      await page.waitForSelector(choice(field, a), { timeout: 5000 });
      if (info === "tilt") await tiles(page, "the tilts", "tilt", device === "phone" ? 2 : 4);
      if (info === "height") await tiles(page, "the heights", "mount", 4);
      await tap(page, choice(field, a));
      await settle(page, 150);
    }
    check(
      "« je ne sais pas » counts for no information, no point, no segment",
      /^1 info\s*\+25$/.test(placed ?? "") &&
        (await text(page, hook("ajouter.foot-count")))?.startsWith("4 infos") &&
        (await dashed(page)) === 4 &&
        (await page.locator(`${line("tilt")} .pt.got`).count()) === 0,
      `${placed} ${await text(page, hook("ajouter.foot-count"))} ${await dashed(page)}`,
    );
    await tap(page, hook("ajouter.send"));
    const kinds = () =>
      posts.filter((p) => p.path === "/api/contributions").map((p) => p.body.kind);
    for (let i = 0; i < 60 && kinds().length < 5; i++) await settle(page, 100);
    check(
      "the pieces leave in the order their points were worked out in",
      kinds().join() === "add,shape,operator,height,tilt",
      kinds().join(),
    );
    await context.close();
  }
  {
    const { context, page } = await visit(`${APP}?load=1c`, { place: null });
    await startAdd(page, FREE);
    await tap(page, hook("modifier.map-ok"));
    await page.waitForSelector(hook("ajouter.lines"), { timeout: 10000 });
    await page.waitForSelector(hook("ajouter.foot-later"), { timeout: 5000 }).catch(() => {});
    check(
      "the API out of reach: no figure is made up, the send works them out",
      (await text(page, hook("ajouter.foot-later"))) === "points calculés à l’envoi" &&
        (await page.locator(hook("ajouter.foot-points")).count()) === 0 &&
        (await text(page, hook("ajouter.rarity"))) === "rareté calculée à l’envoi" &&
        (await text(page, `${line("height")} ${hook("ajouter.points")}`)) === "",
      `${await text(page, hook("ajouter.foot-count"))} ${await text(page, hook("ajouter.rarity"))}`,
    );
    await context.close();
  }
  // --- the filters opened over it, the map taken elsewhere, ✕ -------------------------------------
  {
    const { context, page, errors } = await visit(`${APP}?load=1f`);
    const over = async () => {
      if (device === "phone") {
        await tap(page, hook("shell.menu"));
        await tap(page, hook("shell.menu.filters"));
      } else await tap(page, hook("shell.filters"));
      await page.waitForSelector(hook("filters.kind"), { state: "visible", timeout: 15000 });
      await settle(page, 600);
    };
    const view = () =>
      page.evaluate(() => {
        const m = window.__map;
        const { x, y } = m.project([2.2403746, 48.8981364]);
        return { x, y, zoom: m.getZoom() };
      });
    /** The filters opened, the map taken to `zoom`, `dx` degrees east, and ✕: what it moved. */
    const away = async (zoom, dx, then = async () => {}) => {
      await over();
      await page.evaluate(
        ([z, d]) => {
          const c = window.__map.getCenter();
          window.__map.jumpTo({ center: [c.lng + d, c.lat], zoom: z });
        },
        [zoom, dx],
      );
      await settle(page, 700);
      await then();
      const was = await view();
      await page
        .locator(`${hook("shell.close")}:visible, ${hook("shell.close-sheet")}:visible`)
        .first()
        [device === "phone" && TOUCH ? "tap" : "click"]();
      await settle(page, 1500);
      const is = await view();
      return {
        px: +Math.hypot(is.x - was.x, is.y - was.y).toFixed(1),
        zoom: +(is.zoom - was.zoom).toFixed(3),
      };
    };
    const still = (m) => m.px <= 1 && Math.abs(m.zoom) < 0.001;
    const keptAdd = () => page.evaluate(() => sessionStorage.getItem("go-add"));

    // Not put yet: back to putting it, where the map is now, too far out too (what covered the add
    // gives it back wherever the map is, docs/interface/shared.md); « annuler » is the bare map.
    await startAdd(page, FREE);
    let moved = await away(17, 0.0004);
    check(
      "a camera not put yet, ✕ of the filters: the map does not move, the place is asked there",
      still(moved) && (await page.locator(hook("ajouter.place")).count()) === 1,
      JSON.stringify(moved),
    );
    moved = await away(13, 0);
    check(
      "the same with the map far out: it does not move, the place is asked there",
      still(moved) && (await page.locator(hook("ajouter.place")).count()) === 1,
      JSON.stringify(moved),
    );
    const far = await view();
    await tap(page, hook("modifier.map-back"));
    await settle(page, 700);
    const back = await view();
    moved = {
      px: +Math.hypot(back.x - far.x, back.y - far.y).toFixed(1),
      zoom: back.zoom - far.zoom,
    };
    check(
      "« annuler » from there: the bare map, unmoved",
      still(moved) && (await addEnded(page)) && !(await state(page)).q.includes("ajouter"),
      `${JSON.stringify(moved)} ${(await state(page)).q}`,
    );

    // Put, a line answered: the add is where it was left, wherever the map is.
    await startAdd(page, FREE);
    await tap(page, hook("modifier.map-ok"));
    await page.waitForSelector(hook("ajouter.lines"), { timeout: 10000 });
    await tap(page, pencil("shape"));
    await page.waitForSelector(choice("shape", "bullet"), { timeout: 5000 });
    await tap(page, choice("shape", "bullet"));
    await settle(page, 400);
    const kept = await keptAdd();
    for (const [what, zoom, dx] of [
      ["at the streets", 17.3, 0.01],
      ["at the town", 13, 0.02],
    ]) {
      moved = await away(zoom, dx);
      check(
        `an add under way, the map taken away ${what}, ✕ of the filters: the map does not move`,
        still(moved),
        JSON.stringify(moved),
      );
      check(
        `the add is there with its answers, its draft whole (${what})`,
        (await text(page, `${line("shape")} .v`)) === "tube" &&
          (await dashed(page)) === 2 &&
          !!kept &&
          (await keptAdd()) === kept,
        `${await text(page, `${line("shape")} .v`)} ${await dashed(page)}`,
      );
    }
    await tap(page, hook("ajouter.abandon"));
    await settle(page, 600);
    check("« abandonner »: nothing of it is kept", (await keptAdd()) === null);

    // « déjà sur la carte ? » not answered: still asked, though the map no longer has its cameras.
    await startAdd(page, [CAM_AT[1], CAM_AT[0]]);
    await tap(page, hook("modifier.map-ok"));
    await page.waitForSelector(hook("ajouter.near"), { timeout: 10000 });
    await settle(page, 400);
    moved = await away(17.3, 0.01);
    check(
      "« déjà sur la carte ? » under the filters: the map does not move, it is still asked",
      still(moved) &&
        (await page.locator(hook("ajouter.near-other")).count()) === 1 &&
        (await page.locator(hook("ajouter.near-camera")).count()) >= 1,
      `${JSON.stringify(moved)} ${await page.locator(hook("ajouter.near-camera")).count()}`,
    );
    await away(17.3, 0.01, async () => {
      await page.reload();
      await page.waitForFunction(() => window.__map?.loaded(), null, { timeout: 60000 });
      await page.waitForSelector(hook("filters.kind"), { state: "visible", timeout: 15000 });
      await settle(page, 900);
    });
    await page.waitForSelector(hook("ajouter.near"), { timeout: 10000 }).catch(() => {});
    check(
      "the map elsewhere, the page loaded again, ✕: « déjà sur la carte ? » is still asked",
      (await page.locator(hook("ajouter.near-camera")).count()) >= 1,
      `${await page.locator(hook("ajouter.near-camera")).count()} ${await page.locator(hook("ajouter.lines")).count()}`,
    );
    check("no page error", errors.length === 0, errors.slice(0, 2).join("; "));
    await context.close();
  }

  // --- the add that waits on the device, then leaves; its refusal; the draft kept -----------------
  {
    const { context, page, errors, posts } = await visit(`${APP}?load=1d`);
    let down = true;
    let refuse = "";
    let slow = 0;
    await page.route("**/api/contributions", async (r) => {
      if (slow) await page.waitForTimeout(slow);
      return down
        ? r.abort()
        : refuse
          ? r.fulfill({
              status: 422,
              contentType: "application/json",
              body: JSON.stringify({ error: refuse }),
            })
          : r.fallback();
    });
    const add = async () => {
      await startAdd(page, FREE);
      await tap(page, hook("modifier.map-ok"));
      await page.waitForSelector(hook("ajouter.lines"), { timeout: 10000 });
      await tap(page, pencil("shape"));
      await page.waitForSelector(choice("shape", "bullet"), { timeout: 5000 });
      await tap(page, choice("shape", "bullet"));
      await settle(page, 200);
    };
    const keepName = async () => {
      const name = await text(page, hook("ajouter.name"));
      await tap(page, hook("ajouter.send"));
      await page.waitForSelector(hook("fiche.waiting"), { timeout: 15000 }).catch(() => {});
      await settle(page, 500);
      return name;
    };
    const row = (info) => text(page, `${hook("fiche.line")}[data-line='${info}'] .v`);
    await add();
    // Loaded again in the middle: the add is where it was left.
    await page.reload();
    await page.waitForSelector(hook("ajouter.lines"), { timeout: 30000 }).catch(() => {});
    await settle(page, 600);
    check(
      "the page loaded again: the add goes on, its place and its answers there",
      (await text(page, `${line("shape")} .v`)) === "tube" && (await dashed(page)) === 2,
      `${await text(page, `${line("shape")} .v`)} ${await dashed(page)}`,
    );
    const name = await keepName();
    check(
      "the network gone: the new camera's sheet all the same, its name, its lines « pas envoyée »",
      (await text(page, hook("fiche.name"))) === name &&
        /pas envoyée/.test((await row("position")) ?? "") &&
        /^tube pas envoyée/.test((await row("shape")) ?? "") &&
        /pas encore envoyé/.test((await text(page, hook("fiche.waiting"))) ?? ""),
      `${name} / ${await text(page, hook("fiche.name"))} / ${await row("shape")}`,
    );
    check(
      "it stands on the map, « pas envoyée » by it; nobody asks its author whether it is there",
      (await page.locator(hook("modifier.waiting")).count()) === 1 &&
        !(await page.locator(hook("fiche.still")).isVisible()),
    );
    check(
      "nothing is played before it has left",
      (await page.locator(hook("fiche.sent")).count()) === 0,
    );
    down = false;
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await page.waitForSelector(hook("fiche.sent-total"), { timeout: 15000 }).catch(() => {});
    check(
      "the network back: it leaves, its points are played, both pieces'",
      /^\+40/.test((await text(page, hook("fiche.sent-total"))) ?? "") &&
        !(await page.locator(hook("fiche.waiting")).isVisible()),
      String(await text(page, hook("fiche.sent-total"))),
    );
    // Two others, the page loaded again as the network comes back: the API, asked before the send
    // has left, does not know the camera, and says so late, or is slow to say it knows it since.
    // Each piece once: one the page left behind sent again is the same for the server.
    const sent = () =>
      new Set(posts.filter((p) => p.path === "/api/contributions").map((p) => p.body.uuid)).size;
    // The living layer, which has the camera once the API has `n` pieces.
    const living = (n) =>
      page.route("**/api/live?**", async (r) => {
        const at = posts.filter((p) => p.body?.kind === "add").at(-1)?.body;
        const id = new URL(page.url()).searchParams.get("cam");
        const ring = (m) =>
          [-1, -1, 1, -1, 1, 1, -1, 1, -1, -1]
            .map((s, i) => (i % 2 ? at.lat + (s * m) / 111320 : at.lon + (s * m) / 73000))
            .reduce((l, v, i) => (i % 2 ? l.at(-1).push(v) : l.push([v]), l), []);
        const bands = [0, 1].flatMap((b) =>
          [55, 11, 6].map((m, i) => ({
            type: "Feature",
            geometry: { type: "Polygon", coordinates: [ring(m)] },
            properties: { lv: i + 1, b, r: m },
          })),
        );
        const camera = {
          type: "Feature",
          geometry: { type: "Point", coordinates: [at?.lon, at?.lat] },
          properties: {
            c: id,
            k: "dome",
            added: true,
            moved: false,
            reshaped: true,
            removed: false,
            name: "Méduse Essai",
            o: "unk",
            bands: { type: "FeatureCollection", features: bands },
          },
        };
        await r.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            type: "FeatureCollection",
            features: id && sent() >= n ? [camera] : [],
          }),
        });
      });
    for (const slow of ["the first", "the next"]) {
      await page.keyboard.press("Escape");
      await settle(page, 800);
      down = true;
      await add();
      await keepName();
      const before = sent();
      let asked = 0;
      await page.route("**/api/camera?**", async (r) => {
        const first = asked++ === 0;
        if (first && slow === "the first")
          for (let i = 0; i < 100 && (sent() < before + 2 || asked < 2); i++)
            await page.waitForTimeout(100);
        if (first === (slow === "the first")) await page.waitForTimeout(first ? 700 : 5000);
        if (!first) return r.fallback();
        await r.fulfill({
          status: 404,
          contentType: "application/json",
          body: JSON.stringify({ error: "unknown_camera" }),
        });
      });
      // The map has it before the sheet has read it.
      if (slow === "the next") await living(before + 1);
      down = false;
      await page.reload();
      await page
        .waitForSelector(`${hook("fiche.line")}, ${hook("missing")}`, { timeout: 25000 })
        .catch(() => {});
      if (slow === "the next") {
        for (let i = 0; i < 100 && (sent() < before + 2 || asked < 2); i++) await settle(page, 100);
        await settle(page, 2500);
        const rare = await text(page, hook("fiche.rarity"));
        check(
          "not read yet, on the map already: no rarity but « calculée à l’envoi »",
          /calculée/.test(rare ?? ""),
          `${asked} asked: ${rare}`,
        );
        await page.unroute("**/api/live?**");
      }
      await settle(page, 6000);
      check(
        `loaded again as it leaves, ${slow} answer slow: its sheet, never « introuvable »`,
        sent() === before + 2 &&
          asked > 1 &&
          (await page.locator(hook("missing")).count()) === 0 &&
          (await page.locator(hook("fiche.line")).count()) === 6,
        `${sent() - before} sent, ${asked} asked / ${await text(page, hook("shell.panel"))}`.slice(
          0,
          200,
        ),
      );
      await page.unroute("**/api/camera?**");
    }
    // The living layer's camera gone with its page: the next add is put at the same place.
    await page.keyboard.press("Escape");
    await page.reload();
    await settle(page, 1500);
    // The same, the API asked between the two pieces: its answer, late, says a camera without its
    // shape, and all has left before the sheet can hear it leave.
    {
      await page.keyboard.press("Escape");
      await settle(page, 800);
      down = true;
      await add();
      await keepName();
      const before = sent();
      let asked = 0;
      await page.route("**/api/camera?**", async (r) => {
        if (asked++) return r.fallback();
        for (let i = 0; i < 100 && sent() < before + 2; i++) await page.waitForTimeout(100);
        await page.waitForTimeout(700);
        const half = answer(new URL(r.request().url()).searchParams.get("camera"), {
          kind: "unknown",
          name: "Fantôme Essai",
          added: true,
        });
        half.lines.position.value = [FREE[1], FREE[0]];
        half.lines.shape = { value: null, status: "empty", changed: false };
        await r.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify(half),
        });
      });
      down = false;
      await page.reload();
      await page.waitForSelector(hook("fiche.line"), { timeout: 25000 }).catch(() => {});
      await settle(page, 5000);
      check(
        "loaded again as it leaves, read between its two pieces: read again, the camera whole",
        sent() === before + 2 &&
          /^demi-boule/.test((await row("shape")) ?? "") &&
          (await text(page, hook("fiche.name"))) === "Méduse Essai",
        `${asked} asked, ${await text(page, hook("fiche.name"))}, ${await row("shape")}`,
      );
      await page.unroute("**/api/camera?**");
    }
    // A slow network, each piece 1.5 s on its way: the camera stays drawn where she has put it, under
    // the name she has kept, from « envoyer » to its points; the sheet asks once it has all left.
    {
      await page.keyboard.press("Escape");
      await settle(page, 800);
      await add();
      const before = sent();
      let early = 0;
      slow = 1500;
      await page.route("**/api/camera?**", async (r) => {
        if (sent() >= before + 2) return r.fallback();
        early++;
        await r.fallback();
      });
      await living(before + 2);
      await page.evaluate(() => {
        window.__seen = { holes: 0, looks: 0, names: [] };
        const look = () => {
          const s = window.__seen;
          s.looks++;
          if (!document.querySelector("[data-go='modifier.pin'], [data-go='fiche.sent']"))
            s.holes++;
          const name = document.querySelector("[data-go='fiche.name']")?.textContent.trim();
          if (name && !s.names.includes(name)) s.names.push(name);
          if (!s.end) setTimeout(look, 50);
        };
        look();
      });
      const name = await text(page, hook("ajouter.name"));
      await tap(page, hook("ajouter.send"));
      await page.waitForSelector(hook("fiche.sent-total"), { timeout: 15000 }).catch(() => {});
      const seen = await page.evaluate(() => {
        window.__seen.end = true;
        return window.__seen;
      });
      check(
        "a slow network: the camera drawn all along, from « envoyer » to its points",
        seen.looks > 20 && seen.holes === 0,
        `${seen.holes} holes in ${seen.looks} looks`,
      );
      check(
        "and under its name, the sheet asked once all of it has left",
        early === 0 && seen.names[0] === name && seen.names.length <= 2,
        `${early} early, ${name}, ${seen.names.join()}`,
      );
      slow = 0;
      await page.unroute("**/api/camera?**");
      // Its points played: the map is left as the page loaded again draws it, nothing of the add's
      // own drawing on it (pale streets, neighbours lit or dimmed).
      const paints = () =>
        page.evaluate(() => {
          const out = {};
          for (const l of window.__map.getStyle().layers)
            for (const [k, v] of Object.entries({ ...l.paint, ...l.layout }))
              if (!k.endsWith("-transition")) out[`${l.id} ${k}`] = JSON.stringify(v);
          return out;
        });
      await page.waitForSelector(hook("fiche.sent"), { state: "detached", timeout: 15000 });
      await settle(page, 1000);
      const after = await paints();
      const lone = await page.locator(hook("modifier.pin")).count();
      await page.reload();
      await page.waitForSelector(hook("fiche.line"), { timeout: 25000 }).catch(() => {});
      await page.waitForFunction(() => window.__map?.loaded(), null, { timeout: 60000 });
      await settle(page, 2500);
      const again = await paints();
      const apart = [...new Set([...Object.keys(after), ...Object.keys(again)])].filter(
        (k) => after[k] !== again[k],
      );
      check(
        "its points played: the map drawn as the page loaded again draws it",
        Object.keys(again).length > 100 && apart.length === 0,
        `${apart.length} of ${Object.keys(again).length}: ${apart
          .slice(0, 3)
          .map((k) => `${k} ${after[k]} / ${again[k]}`)
          .join(" | ")}`,
      );
      check(
        "the camera the map's own by then, nothing of the add's drawing left over it",
        lone === 0,
        `${lone}`,
      );
      await page.unroute("**/api/live?**");
      await page.keyboard.press("Escape");
      await page.reload();
      await settle(page, 1500);
    }
    // Another, refused once the network is back.
    await page.keyboard.press("Escape");
    await settle(page, 800);
    down = true;
    await add();
    await keepName();
    refuse = "name_link";
    down = false;
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await page.waitForSelector(hook("fiche.refused-resume"), { timeout: 15000 }).catch(() => {});
    check(
      "refused later: its sheet says why",
      /ne passe pas\s: pas de lien/.test((await text(page, hook("fiche.refused"))) ?? ""),
      String(await text(page, hook("fiche.refused"))),
    );
    await tap(page, hook("fiche.refused-resume"));
    await page.waitForSelector(hook("ajouter.lines"), { timeout: 10000 }).catch(() => {});
    await settle(page);
    check(
      "« reprendre »: the add again, its answers there",
      (await text(page, `${line("shape")} .v`)) === "tube",
    );
    await tap(page, hook("ajouter.abandon"));
    await settle(page, 600);
    await startAdd(page, FREE).catch(() => {});
    check(
      "« abandonner » drops it: the next one starts from its place",
      (await page.locator(hook("ajouter.place")).count()) === 1,
    );
    check("no page error", errors.length === 0, errors.slice(0, 2).join("; "));
    await context.close();
  }
  // --- « toujours là ? » is not asked to the one who has just answered ------------------------------
  // Points count seven days after the answer (rules/game.yaml pending.days).
  const inDays = (n) => {
    const d = new Date(Date.now() + n * 86400000);
    const two = (v) => String(v).padStart(2, "0");
    return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
  };
  for (const [what, lines, counts_on, asked] of [
    ["a line just answered", ["shape"], inDays(7), false],
    ["a line answered three days ago", ["shape"], inDays(4), true],
    ["« toujours là ? » alone", [], inDays(7), true],
  ]) {
    const { context, page } = await visit(`${APP}?cam=${CAM}#19/${CAM_AT[1]}/${CAM_AT[0]}`, {
      extra: {
        pending_points: {
          points: 20,
          lines,
          counts_on,
          waits: ["days"],
          uuids: ["00000000-0000-4000-8000-000000000001"],
          undo: true,
        },
      },
    });
    await page.waitForSelector(hook("fiche.pending"), { timeout: 20000 });
    // The question comes once the map and the device's queue are there.
    await page.waitForFunction(() => window.__map?.loaded(), null, { timeout: 60000 });
    await page
      .waitForSelector(hook("fiche.still"), { state: "visible", timeout: asked ? 15000 : 2000 })
      .catch(() => {});
    check(
      `${what}: « toujours là ? » ${asked ? "stays" : "is not asked to its author"}`,
      (await page.locator(hook("fiche.still")).isVisible()) === asked,
    );
    await context.close();
  }
  // --- the session ended as the add leaves, the page loaded again signed out -------------------------
  {
    const { context, page, errors, posts } = await visit(`${APP}?load=1s`);
    let out = false;
    for (const path of ["me", "contributions"])
      await page.route(`**/api/${path}`, (r) =>
        out
          ? r.fulfill({
              status: 401,
              contentType: "application/json",
              body: JSON.stringify({ error: "no_session" }),
            })
          : r.fallback(),
      );
    await startAdd(page, FREE);
    await tap(page, hook("modifier.map-ok"));
    await page.waitForSelector(hook("ajouter.lines"), { timeout: 10000 });
    out = true;
    await tap(page, hook("ajouter.send"));
    const says = async (what) => {
      await page.waitForSelector(hook("fiche.waiting-login"), { timeout: 20000 }).catch(() => {});
      await page
        .waitForSelector(hook("modifier.waiting"), { state: "attached", timeout: 10000 })
        .catch(() => {});
      check(
        `${what}: its sheet says so, « se connecter » there, the camera on the map « pas envoyée »`,
        /session a expiré/.test((await text(page, hook("fiche.waiting"))) ?? "") &&
          (await page.locator(hook("fiche.waiting-login")).isVisible()) &&
          (await page.locator(hook("modifier.waiting")).count()) === 1,
        `${await text(page, hook("fiche.waiting"))} / ${await text(page, `${hook("fiche.line")}[data-line='position'] .v`)}`,
      );
    };
    await says("the session ended as the add leaves");
    await page.reload();
    await says("the page loaded again, signed out");
    out = false;
    await page.reload();
    for (let i = 0; i < 150 && !posts.some((p) => p.body?.kind === "add"); i++)
      await settle(page, 100);
    await settle(page, 1500);
    check(
      "signed in again: it leaves",
      posts.filter((p) => p.body?.kind === "add").length === 1 &&
        !(await page.locator(hook("fiche.waiting")).isVisible()),
    );
    check("no page error", errors.length === 0, errors.slice(0, 2).join("; "));
    await context.close();
  }
  // --- a phone's lines: the camera in view over them, the open one whole (G-Ajouter-infos-tel) ------
  if (device === "phone") {
    const { context, page, errors } = await visit(`${APP}?load=1r`);
    const look = () =>
      page.evaluate(() => {
        const box = (e) => {
          const r = e?.getBoundingClientRect();
          return r?.width ? { top: r.top, bottom: r.bottom, left: r.left, right: r.right } : null;
        };
        const q = (s) => document.querySelector(s);
        const li = q("[data-go='ajouter.line'].opn");
        return {
          sheet: document.body.dataset.sheet,
          body: box(q("[data-go='shell.panel-body']")),
          foot: box(q("[data-go='ajouter.foot']")),
          bar: box(q("[data-go='shell.bar']")),
          credit: box(q("[data-go='shell.attribution']")),
          line: box(li),
          slot: box(li?.querySelector("[data-go='modifier.line']") ?? li),
          buttons: box(li?.querySelector(".aimb")),
          camera: box(q("[data-go='modifier.pin'], [data-go='modifier.map-camera']")),
        };
      });
    const within = (a, b) => !!a && !!b && a.top >= b.top - 1 && a.bottom <= b.bottom + 1;
    /** The camera's frame, 62 px, whole between the bar and the credit. */
    const inStrip = (v) =>
      !!v.camera && v.camera.top >= v.bar.bottom - 1 && v.camera.bottom <= v.credit.top + 1;
    const open = async (info) => {
      await tap(page, pencil(info));
      await page.waitForSelector(`${hook("modifier.line")}[data-line='${info}']`, {
        timeout: 5000,
      });
      await settle(page, 900);
      const v = await look();
      await page.keyboard.press("Escape");
      await settle(page, 500);
      return v;
    };
    const say = (v) => JSON.stringify(v, (_, x) => (typeof x === "number" ? Math.round(x) : x));
    await startAdd(page, FREE);
    await tap(page, hook("modifier.map-ok"));
    await page.waitForSelector(hook("ajouter.lines"), { timeout: 10000 });
    await settle(page, 700);
    const first = await look();
    check(
      "the lines open under the camera, half the screen left to the map; their foot on one row",
      first.sheet === "half" && inStrip(first) && first.foot.bottom - first.foot.top < 76,
      say(first),
    );
    await tap(page, pencil("shape"));
    await tap(page, choice("shape", "bullet"));
    await page.keyboard.press("Escape");
    await settle(page, 400);
    for (const info of ["shape", "owner", "height", "direction", "tilt"]) {
      const v = await open(info);
      check(
        `the line « ${info} » opened: whole over the foot, the camera in view`,
        v.sheet === "half" && within(v.line, v.body) && inStrip(v),
        say(v),
      );
    }
    // Pulled up by its handle, then a line answered on the map: down again, the line whole.
    await tap(page, hook("shell.grab"));
    await settle(page, 600);
    const up = await look();
    const down = await open("direction");
    check(
      "the sheet pulled up, then the direction: the map back, the line whole over the foot",
      up.sheet === "full" && down.sheet === "half" && within(down.line, down.body),
      say(down),
    );
    // Sent from a sheet pulled up: it goes down at once in the page, in 0.3 s on the screen, and the
    // legend's button, back over it, waits for it under the bar (never over it, off the screen).
    if ((await look()).sheet !== "full") await tap(page, hook("shell.grab"));
    await settle(page, 600);
    await page.evaluate(() => {
      window.__top = [];
      const watch = () => {
        if (!window.__top) return;
        const b = document.querySelector("#go .legb .lgf")?.getBoundingClientRect();
        const bar = document.querySelector("[data-go='shell.bar']").getBoundingClientRect();
        if (b?.height) window.__top.push(Math.round(b.top - bar.bottom));
        requestAnimationFrame(watch);
      };
      watch();
    });
    await tap(page, hook("ajouter.send"));
    await page.waitForSelector(hook("fiche.sent"), { state: "attached", timeout: 15000 });
    await settle(page, 1200);
    const tops = await page.evaluate(() => {
      const t = window.__top;
      window.__top = null;
      return t;
    });
    check(
      "a full sheet put down as the points play: the legend's button never over the bar",
      tops.length > 10 && Math.min(...tops) >= 0,
      `${tops.length} frames, ${Math.min(...tops)} px under the bar at the least`,
    );
    await page.keyboard.press("Escape");
    await settle(page, 800);
    await startAdd(page, [FREE[0] + 0.0004, FREE[1]]);
    await tap(page, hook("modifier.map-ok"));
    await page.waitForSelector(hook("ajouter.lines"), { timeout: 10000 });
    await tap(page, pencil("shape"));
    await tap(page, choice("shape", "bullet"));
    await page.keyboard.press("Escape");
    // A line opened on the map and given up, the sheet pulled up, a question opened, the sheet put
    // down: as high as the question needs, not as the map's line did.
    await page.setViewportSize({ width: 360, height: 740 });
    await settle(page, 1200);
    await open("direction");
    await tap(page, hook("shell.grab"));
    await settle(page, 600);
    await tap(page, pencil("shape"));
    await settle(page, 900);
    const over = await look();
    for (let i = 0; i < 2; i++) {
      await tap(page, hook("shell.grab"));
      await settle(page, 600);
    }
    const under = await look();
    check(
      "360 px, a question opened in the sheet pulled up, then put down: whole over the foot",
      over.sheet === "full" && under.sheet === "half" && within(under.line, under.body),
      `${over.sheet} ${say(under)}`,
    );
    await page.keyboard.press("Escape");
    await page.setViewportSize({ width: 320, height: 568 });
    await settle(page, 1200);
    for (const info of ["shape", "direction", "owner"]) {
      const v = await open(info);
      check(
        `320 px, the line « ${info} » opened: whole over the foot`,
        v.sheet === (info === "direction" ? "half" : "full") &&
          within(v.line, v.body) &&
          (info !== "direction" || inStrip(v)),
        say(v),
      );
    }
    await tap(page, pencil("shape"));
    await settle(page, 600);
    const tiles = await page.evaluate(() =>
      [...document.querySelectorAll("[data-go='modifier.choice'][data-field='shape']")].map((b) => {
        const r = document.createRange();
        r.selectNodeContents(b);
        const words = r.getBoundingClientRect();
        const at = b.getBoundingClientRect();
        return Math.round(Math.min(words.left - at.left, at.right - words.right) * 10) / 10;
      }),
    );
    check("320 px: no shape's word on its tile's borders", Math.min(...tiles) >= 3, tiles.join());
    await page.keyboard.press("Escape");
    await page.setViewportSize({ width: 568, height: 320 });
    await settle(page, 1500);
    const low = await look();
    const middle = low.camera ? (low.camera.top + low.camera.bottom) / 2 : 0;
    check(
      "the smallest phone turned on its side: the camera in the middle of the map's low strip",
      middle > low.bar.bottom + 8 && middle < low.credit.top - 8,
      say(low),
    );
    // Upright between the two, as a phone is.
    await page.setViewportSize({ width: 320, height: 568 });
    await settle(page, 1200);
    await page.setViewportSize({ width: 844, height: 390 });
    await settle(page, 1500);
    const lying = await look();
    check("turned on its side: the camera still in the strip of map", inStrip(lying), say(lying));
    const aimed = await open("direction");
    check(
      "on its side, the direction: « je ne sais pas » and « valider » whole",
      within(aimed.buttons, aimed.body) && aimed.buttons.bottom <= 390,
      say(aimed),
    );
    check("no page error", errors.length === 0, errors.slice(0, 2).join("; "));
    await context.close();
  }
  // --- what the screen shows is what leaves: « envoyer » with a line still open on the map ---------
  {
    const { context, page, errors, posts } = await visit(`${APP}?load=1e`);
    const sent = () => posts.filter((p) => p.path === "/api/contributions").map((p) => p.body);
    const foot = () => text(page, hook("ajouter.foot-count"));
    const open = async (info) => {
      await tap(page, pencil(info));
      await page.waitForSelector(`${hook("modifier.line")}[data-line='${info}']`, {
        timeout: 5000,
      });
      await settle(page, 600);
    };
    /** Kept, its sheet closed: what left of it. */
    const keep = async (n) => {
      const before = sent().length;
      await tap(page, hook("ajouter.send"));
      for (let i = 0; i < 60 && sent().length < before + n; i++) await settle(page, 100);
      await settle(page, 600);
      await page.keyboard.press("Escape");
      await settle(page, 800);
      return sent().slice(before);
    };
    const begin = async (at) => {
      await startAdd(page, at);
      await tap(page, hook("modifier.map-ok"));
      await page.waitForSelector(hook("ajouter.lines"), { timeout: 10000 });
      await tap(page, pencil("shape"));
      await page.waitForSelector(choice("shape", "bullet"), { timeout: 5000 });
      await tap(page, choice("shape", "bullet"));
      await settle(page, 200);
    };
    await begin(FREE);
    await open("position");
    await carry(page, 90, -40);
    const seen = await ground(page);
    const [moved] = await keep(2);
    check(
      "the place put elsewhere, not validated: « envoyer » sends the point drawn on the ground",
      apart([moved?.lon, moved?.lat], seen) < 0.05 && apart(seen, [FREE[1], FREE[0]]) > 5,
      `${JSON.stringify(seen)} ${JSON.stringify([moved?.lon, moved?.lat])}`,
    );

    // By the keyboard: the place validated, the focus goes on to the first line to answer.
    await startAdd(page, [FREE[0] + 0.0004, FREE[1]]);
    await page.locator(hook("modifier.map-ok")).focus();
    await page.keyboard.press("Enter");
    await page.waitForSelector(hook("ajouter.lines"), { timeout: 10000 });
    await settle(page);
    const at = await page.evaluate(() => {
      const a = document.activeElement;
      return `${a?.dataset.go} ${a?.closest("li")?.dataset.line}`;
    });
    check(
      "the place validated from the keyboard: the focus on the shape's pencil",
      at === "ajouter.edit shape",
      at,
    );
    await tap(page, pencil("shape"));
    await page.waitForSelector(choice("shape", "bullet"), { timeout: 5000 });
    await tap(page, choice("shape", "bullet"));
    await settle(page, 200);
    const two = await foot();
    await open("direction");
    // Its line open, nothing aimed: no answer.
    if (device === "wide") {
      await page.mouse.move(500, 300);
      await settle(page, 300);
      await page.locator(hook("ajouter.send")).hover();
      await settle(page, 300);
      check(
        "a mouse on its way over the map says no direction: the line shows none once it has left",
        (await foot()) === two && !/°/.test((await text(page, `${line("direction")} .v`)) ?? ""),
        `${await text(page, `${line("direction")} .v`)}`,
      );
    }
    await aim(page, 12, 0);
    await tap(page, hook("ajouter.send"));
    await settle(page);
    check(
      "a target too close to the camera: nothing leaves, the line says why, the focus on the target",
      (await page.locator(hook("noms.dialog")).count()) === 0 &&
        /plus loin/.test((await text(page, hook("modifier.map-status"))) ?? "") &&
        (await page.evaluate(() => document.activeElement?.dataset.go)) === "modifier.target",
      String(await text(page, hook("modifier.map-status"))),
    );
    await aim(page, 90, -60);
    const said = await text(page, `${line("direction")} .v`);
    const three = await foot();
    const aimed = (await keep(3)).find((b) => b.kind === "direction");
    check(
      "a direction aimed, not validated: the foot counts it, « envoyer » sends the one shown",
      /^3 infos/.test(three ?? "") &&
        /^2 infos/.test(two ?? "") &&
        !!aimed &&
        String(said).startsWith(`${aimed.direction}°`),
      `${two} → ${three}, ${said}, ${aimed?.direction}`,
    );

    await begin([FREE[0] + 0.0008, FREE[1]]);
    await open("direction");
    const none = await keep(2);
    check(
      "the direction's line opened, never aimed: nothing is said of it",
      none.length === 2 && !none.some((b) => b.kind === "direction"),
      none.map((b) => b.kind).join(),
    );

    // Put next to a camera the map knows: the same question as « valider ». First 19 m west of
    // it, past the question's 15 m of every camera (it reached 5 m, and 12 m east was enough).
    await begin([CAM_AT[1], CAM_AT[0] - 0.00026]);
    const count = sent().length;
    const first = await ground(page);
    await open("position");
    const [dx, dy] = await page.evaluate((at) => {
      const m = window.__map;
      const p = document.querySelector("[data-go='modifier.pin-tip']").getBoundingClientRect();
      const c = m.getContainer().getBoundingClientRect();
      const q = m.project(at);
      return [q.x - (p.left + p.width / 2 - c.left), q.y - (p.top + p.height / 2 - c.top)];
    }, CAM_AT);
    await carry(page, dx, dy);
    const beside = await ground(page);
    await tap(page, hook("ajouter.send"));
    await page.waitForSelector(hook("ajouter.near"), { timeout: 5000 }).catch(() => {});
    check(
      "« envoyer » from a place next to a camera: « déjà sur la carte ? » first, nothing sent",
      (await page.locator(`${hook("ajouter.near-camera")}[data-camera='${CAM}']`).count()) === 1 &&
        (await page.locator(hook("noms.dialog")).count()) === 0 &&
        !(await page.locator(hook("ajouter.foot")).isVisible()) &&
        sent().length === count,
    );
    await tap(page, hook("ajouter.near-cancel"));
    await page.waitForSelector(hook("ajouter.lines"), { timeout: 5000 }).catch(() => {});
    await settle(page);
    check(
      "its « annuler »: the lines again, the answers there, the place as it was",
      (await text(page, `${line("shape")} .v`)) === "tube" &&
        apart(await ground(page), first) < 0.05,
      `${JSON.stringify(first)} ${JSON.stringify(await ground(page))}`,
    );
    await open("position");
    await carry(page, dx, dy);
    await tap(page, hook("modifier.map-ok"));
    await page.waitForSelector(hook("ajouter.near"), { timeout: 5000 }).catch(() => {});
    check(
      "« valider » of the line asks it too",
      (await page.locator(hook("ajouter.near-other")).count()) === 1,
    );
    await tap(page, hook("ajouter.near-cancel"));
    await page.waitForSelector(hook("ajouter.lines"), { timeout: 5000 }).catch(() => {});
    await settle(page);
    await open("position");
    await carry(page, dx, dy);
    await tap(page, pencil("height"));
    await page.waitForSelector(hook("ajouter.near"), { timeout: 5000 }).catch(() => {});
    const asked = await page.locator(hook("ajouter.near-other")).count();
    await tap(page, hook("ajouter.near-other"));
    await page.waitForSelector(hook("ajouter.lines"), { timeout: 5000 }).catch(() => {});
    await settle(page);
    check(
      "another line's pencil asks it too, and « non, une autre » opens the line pressed",
      asked === 1 && (await page.locator(`${line("height")}.opn`).count()) === 1,
    );
    await page.keyboard.press("Escape");
    await settle(page);
    await open("position");
    await carry(page, 6, 0);
    const last = await ground(page);
    const [other] = await keep(2);
    check(
      "answered « non, une autre », it is not asked again of the same camera: it leaves",
      !!other &&
        (await page.locator(hook("ajouter.near")).count()) === 0 &&
        apart(last, beside) < 3,
    );
    check(
      "and the point drawn is the one sent",
      apart([other?.lon, other?.lat], last) < 0.05,
      `${JSON.stringify(last)} ${JSON.stringify([other?.lon, other?.lat])}`,
    );
    check("no page error", errors.length === 0, errors.slice(0, 2).join("; "));
    await context.close();
  }
  // --- 8 m from a camera: farther than a double, still asked, with its distance ----------------
  {
    const { context, page } = await visit(`${APP}?load=8m`);
    await startAdd(page, [CAM_AT[1] + 8 / 111_320, CAM_AT[0]]);
    await page.waitForFunction(
      () => window.__map.querySourceFeatures("detail", { sourceLayer: "cameras" }).length > 0,
      null,
      { timeout: 30000 },
    );
    await tap(page, hook("modifier.map-ok"));
    await page.waitForSelector(hook("ajouter.near"), { timeout: 10000 }).catch(() => {});
    const row = await text(page, `${hook("ajouter.near-camera")}[data-camera='${CAM}']`);
    check(
      "a camera 8 m away: « déjà sur la carte ? » shows it with its distance",
      /(^|\D)8 ?m/.test(row ?? ""),
      String(row),
    );
    await context.close();
  }
  // --- at sea: no commune there, said, « valider » waits ----------------------------------------
  {
    const { context, page } = await visit(`${APP}?load=sea`, { sea: true });
    await startAdd(page, FREE);
    // The sentence says how far and what to do (2026-12-27: « ici » was false on a long bridge).
    const said = page.getByText("Aucune commune à moins de", { exact: false });
    await said.waitFor({ timeout: 10000 }).catch(() => {});
    const ok = page.locator(hook("modifier.map-ok"));
    check(
      "a place in no commune: said in words, « valider » waits",
      (await said.count()) === 1 &&
        (await said.isVisible()) &&
        (await ok.evaluate((b) => b.disabled || b.getAttribute("aria-disabled") === "true")),
    );
    await shot(page, "sea");
    await context.close();
  }

  // --- a camera near: « déjà sur la carte ? » -------------------------------------------------------
  {
    const { context, page, posts } = await visit(`${APP}?load=2`);
    await startAdd(page, [CAM_AT[1], CAM_AT[0]]);
    await page.waitForFunction(
      () => window.__map.querySourceFeatures("detail", { sourceLayer: "cameras" }).length > 0,
      null,
      { timeout: 30000 },
    );
    await tap(page, hook("modifier.map-ok"));
    await page.waitForSelector(hook("ajouter.near"), { timeout: 10000 });
    check(
      "« valider » next to a camera: « déjà sur la carte ? », its row and its mark on the map",
      (await page.locator(hook("ajouter.near-camera")).count()) >= 1 &&
        (await page.locator(hook("ajouter.near-mark")).count()) >= 1 &&
        (await page.locator(hook("ajouter.near-camera")).first().getAttribute("data-camera")) ===
          CAM,
      await page
        .locator(hook("ajouter.near-camera"))
        .evaluateAll((l) => l.map((a) => a.dataset.camera).join()),
    );
    check(
      "the dialog is named, the radius drawn over the map, in its container",
      (await page.getAttribute(hook("ajouter.near"), "aria-label")) ===
        "Déjà sur la carte\u00a0?" &&
        (await page.locator(`.maplibregl-map ${hook("ajouter.near-layer")} circle`).count()) === 1,
    );
    await theWindow(page, "« déjà sur la carte ? »");
    const seen = await page.evaluate(() => {
      const box = (e) => e.getBoundingClientRect();
      const row = document.querySelector("[data-go='ajouter.near-camera']");
      const mark = document.querySelector("[data-go='ajouter.near-mark']");
      const m = box(mark);
      const tip = box(document.querySelector("[data-go='modifier.pin-tip']"));
      const top = document.elementFromPoint(m.left + m.width / 2, m.top + m.height / 2);
      return {
        frame: Math.round(box(row.querySelector(".ib")).width),
        sticker: Math.round(box(row.querySelector("svg")).width),
        front: mark.contains(top),
        clear:
          box(document.querySelector("[data-go='shell.panel']")).top - tip.top > 40 ||
          box(document.querySelector("[data-go='shell.panel']")).left - tip.left > 40,
        where: document.querySelector("[data-go='ajouter.where']").textContent,
      };
    });
    check(
      "the camera near: its sticker 34 px in its 44 px frame, its mark over the one held, the place out from under the window",
      seen.frame === 44 && seen.sticker === 34 && seen.front && seen.clear,
      JSON.stringify(seen),
    );
    await shot(page, "4-near");
    await phoneChecks(page, "déjà sur la carte ?");
    await axe(page, "déjà sur la carte ?");
    check(
      "the focus on « non, une autre → »",
      await page.evaluate(() => document.activeElement?.dataset.go === "ajouter.near-other"),
    );
    // A pick opens its sheet and sends nothing.
    await tap(page, `${hook("ajouter.near-camera")}[data-camera='${CAM}']`);
    await page.waitForFunction((c) => new URLSearchParams(location.search).get("cam") === c, CAM, {
      timeout: 10000,
    });
    check(
      "a row opens its camera's sheet and posts nothing",
      (await page.locator(hook("ajouter.near")).count()) === 0 &&
        posts.filter((p) => p.path === "/api/contributions").length === 0 &&
        (await addEnded(page)),
    );
    await page.goBack();
    await page.waitForSelector(hook("ajouter.near-camera"), { timeout: 15000 }).catch(() => {});
    check(
      "Back from that sheet: the add where it was, the question asked again",
      (await page.locator(hook("ajouter.near-camera")).count()) >= 1,
    );
    await context.close();
  }
  // The département from the breadcrumb (a wide screen's), then Back: the add whole, the map on it.
  if (device === "wide") {
    const { context, page } = await visit(`${APP}?load=5`);
    await startAdd(page, FREE);
    await tap(page, hook("modifier.map-ok"));
    await page.waitForSelector(hook("ajouter.lines"), { timeout: 10000 });
    const dep = page.locator(`${hook("shell.crumbs")} a[href*='dep=']`);
    await dep.waitFor({ timeout: 10000 });
    await dep.click();
    await page.waitForFunction(() => window.__map.getZoom() < 13, null, { timeout: 15000 });
    await settle(page, 1200);
    await page.goBack();
    await page.waitForSelector(hook("ajouter.lines"), { timeout: 10000 });
    await settle(page, 1200);
    const on = await page.evaluate(([lat, lng]) => {
      const p = window.__map.project([lng, lat]);
      return { zoom: window.__map.getZoom(), x: p.x, y: p.y, w: innerWidth, h: innerHeight };
    }, FREE);
    check(
      "the département from the breadcrumb, then Back: the add where it was, the map on its place",
      on.zoom >= 15 && on.x > 0 && on.x < on.w - 500 && on.y > 0 && on.y < on.h,
      JSON.stringify(on),
    );
    await context.close();
  }
  {
    const { context, page, errors, posts } = await visit(`${APP}?load=3`);
    await startAdd(page, [CAM_AT[1], CAM_AT[0]]);
    await page.waitForFunction(
      () => window.__map.querySourceFeatures("detail", { sourceLayer: "cameras" }).length > 0,
      null,
      { timeout: 30000 },
    );
    await tap(page, hook("modifier.map-ok"));
    await page.waitForSelector(hook("ajouter.near"), { timeout: 10000 });
    await tap(page, hook("ajouter.near-other"));
    await page.waitForSelector(hook("ajouter.lines"), { timeout: 5000 });
    check(
      "« non, une autre → » goes on to what is seen, the pin kept on the map",
      (await page.locator(hook("ajouter.near")).count()) === 0 &&
        (await page.locator(`${hook("modifier.pin")}`).count()) === 1 &&
        (await page.locator(`.maplibregl-map ${hook("ajouter.near-layer")}`).count()) === 0,
    );
    // The direction on the map from the line, then « abandonner ».
    await tap(page, pencil("shape"));
    await tap(page, choice("shape", "dome"));
    await tap(page, pencil("direction"));
    await page.waitForSelector(`${hook("modifier.line")}[data-line='direction']`, {
      timeout: 5000,
    });
    check(
      "one full button at a time: « valider » on the map, not « envoyer » too",
      (await page.locator(`${hook("ajouter.send")}.pri`).count()) === 0,
    );
    await shot(page, "5-direction");
    await phoneChecks(page, "the direction on the map");
    // Aimed, then another line's pencil without « valider »: what was shown is kept.
    const before = await text(page, hook("ajouter.foot-count"));
    await aim(page, 90, -60);
    await settle(page, 400);
    const counted = await text(page, hook("ajouter.foot-count"));
    await tap(page, pencil("height"));
    await settle(page);
    check(
      "another line's pencil keeps the direction shown on the map, as « valider » does",
      counted !== before &&
        (await text(page, hook("ajouter.foot-count"))) === counted &&
        (await page.locator(`${line("height")}.opn`).count()) === 1,
      `${before} → ${counted} → ${await text(page, hook("ajouter.foot-count"))}`,
    );
    await page.keyboard.press("Escape");
    await settle(page);
    await tap(page, hook("ajouter.abandon"));
    await page.waitForFunction(() => !location.search.includes("ajouter"), null, { timeout: 5000 });
    check(
      "« abandonner »: back to the map, nothing posted, the add's button back",
      posts.filter((p) => p.path === "/api/contributions").length === 0 &&
        (await page.locator("#fab-add").isVisible()) &&
        (await page.locator(hook("modifier.pin")).count()) === 0,
    );
    check("no page error", errors.length === 0, errors.slice(0, 2).join("; "));
    await context.close();
  }
  // --- the other names: none chosen (the draw as shown), one written, one kept as drawn --------
  for (const way of ["draw", "written", "kept"]) {
    const { context, page, errors, posts } = await visit(`${APP}?load=4`);
    await startAdd(page, FREE);
    await slide(page, 40, 20);
    // The point drawn on the ground is the point sent: a phone's is the map's centre, a mouse's
    // stays where it was put while the map slides.
    const point = await page.evaluate(
      (sel) => {
        const m = window.__map;
        const r = document.querySelector(sel).getBoundingClientRect();
        const c = m.getContainer().getBoundingClientRect();
        return m.unproject([r.left + r.width / 2 - c.left, r.top + r.height / 2 - c.top]).toArray();
      },
      `${hook("modifier.pin")} ${hook("modifier.pin-tip")}`,
    );
    await tap(page, hook("modifier.map-ok"));
    await page.waitForSelector(hook("ajouter.lines"), { timeout: 10000 });
    const unknown = await text(page, hook("ajouter.name"));
    if (way !== "draw") {
      await tap(page, hook("ajouter.rename"));
      await page.waitForSelector(hook("noms.dialog"), { timeout: 5000 });
      if (way === "written") {
        await page.fill(hook("noms.input"), "Essai Neuf");
        await page.press(hook("noms.input"), "Enter");
      } else await tap(page, hook("noms.keep"));
      await page.waitForSelector(hook("noms.dialog"), { state: "detached", timeout: 5000 });
    }
    // Then its shape: a drawn name follows it, a chosen one stays.
    await tap(page, pencil("shape"));
    await tap(page, choice("shape", "bullet"));
    await settle(page, 300);
    const shown = await text(page, hook("ajouter.name"));
    check(
      `its shape said: ${way === "draw" ? "the name drawn becomes that shape's" : "the name chosen stays"}`,
      way === "draw" ? shown !== unknown : shown === (way === "written" ? "Essai Neuf" : unknown),
      `${unknown} → ${shown}`,
    );
    await tap(page, hook("ajouter.send"));
    await page.waitForFunction(
      () => new URLSearchParams(location.search).get("cam")?.startsWith("c"),
      null,
      { timeout: 15000 },
    );
    await page.waitForSelector(hook("fiche"), { timeout: 10000 }).catch(() => {});
    const add = posts.find((p) => p.body?.kind === "add")?.body;
    const pos = add ? [add.lon, add.lat] : null;
    const sameAs = (a, b) => Math.hypot((a[0] - b[0]) * 73000, (a[1] - b[1]) * 111320) < 0.5;
    check(
      way === "draw"
        ? "the draw as shown: the add carries no name, no draw (the default)"
        : `a name ${way}: the add carries it as \`name\`, no draw`,
      !!add &&
        (way === "draw" ? add.name === undefined : add.name === shown) &&
        add.name_draw === undefined,
      JSON.stringify(add),
    );
    check(
      "the add carries the point drawn under the camera when « valider » was tapped",
      !!pos && sameAs(pos, point),
      `${JSON.stringify(pos)} ${JSON.stringify(point)}`,
    );
    check(
      "the new camera's sheet opens on its id, the add is over (a phone's sheet hides the button by the shell's rule)",
      (await page.locator(hook("fiche")).count()) === 1 && (await addEnded(page)),
      "",
    );
    // Another one at once, from the sheet of the first (a phone's sheet hides the button): it opened,
    // then the sheet's closing took it away.
    if (device === "wide") {
      await tap(page, "#fab-add");
      await page.waitForSelector(hook("ajouter.place"), { timeout: 5000 }).catch(() => {});
      await settle(page, 1200);
      check(
        "« + ajouter » from the new camera's sheet: another add, and it stays; the points stop",
        (await state(page)).q.includes("ajouter") &&
          (await page.locator(hook("ajouter.place")).count()) === 1 &&
          (await page.locator(hook("fiche.sent")).count()) === 0,
        JSON.stringify(await state(page)),
      );
      await tap(page, hook("modifier.map-back"));
      await page.waitForSelector(hook("fiche"), { timeout: 5000 }).catch(() => {});
      check(
        "its « annuler »: back to that sheet",
        (await page.locator(hook("fiche")).count()) === 1 && (await addEnded(page)),
      );
    }
    check("no page error", errors.length === 0, errors.slice(0, 2).join("; "));
    await context.close();
  }
  // --- the name at its longest, 24 signs, from the narrowest phone to a computer -------------------
  {
    // One word of so many letters (the pencil with it), two with a hyphen, the longest name drawn.
    const all = [3, 10, 11, 13, 14, 15, 16, 17, 18, 20, 22, 24];
    const some = [13, 17, 24];
    const sizes = [
      ...(device === "phone"
        ? [
            [320, 568, all],
            [390, 844, some],
          ]
        : [[1440, 900, some]]),
      [600, 900, some],
      [768, 1024, all],
      [820, 1180, some],
      [1024, 768, some],
    ];
    for (const [width, height, lengths] of sizes) {
      const { context, page } = await visit(`${APP}?load=4b`, { viewport: { width, height } });
      await startAdd(page, FREE);
      await tap(page, hook("modifier.map-ok"));
      await page.waitForSelector(hook("ajouter.lines"), { timeout: 10000 });
      const wrong = [];
      const words = lengths.map((n) => "Wmbertmouwamentquelleamou".slice(0, n));
      for (const name of ["Concierge Imperturbable", "Grandissime-Observatrice", ...words]) {
        await tap(page, hook("ajouter.rename"));
        await page.waitForSelector(hook("noms.dialog"), { timeout: 5000 });
        await page.fill(hook("noms.input"), name);
        await settle(page, 100);
        const out = await page.evaluate(() =>
          [...document.querySelectorAll("[data-go='noms.dialog'], [data-go='noms.dialog'] *")]
            .filter((e) => {
              const r = e.getBoundingClientRect();
              return r.width > 1 && (r.right > innerWidth || r.left < 0);
            })
            .map((e) => e.dataset.go ?? e.className),
        );
        if (out.length) wrong.push(`the window over « ${name} »: ${out.join()}`);
        await tap(page, hook("noms.keep"));
        await page.waitForSelector(hook("noms.dialog"), { state: "detached", timeout: 5000 });
        const head = await page.evaluate(() => {
          const e = document.querySelector("[data-go='ajouter.name']");
          const cut = [];
          const rights = [];
          const walk = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
          for (let n = walk.nextNode(); n; n = walk.nextNode())
            for (const w of n.data.matchAll(/[^\s-]+-?/g)) {
              const range = document.createRange();
              range.setStart(n, w.index);
              range.setEnd(n, w.index + w[0].length);
              const rects = [...range.getClientRects()].filter((r) => r.width);
              const tops = rects.map((r) => r.top);
              if (Math.max(...tops) - Math.min(...tops) > 4) cut.push(w[0]);
              rights.push(...rects.map((r) => r.right));
            }
          rights.push(e.querySelector("svg").getBoundingClientRect().right);
          const rarity = document.querySelector("[data-go='ajouter.rarity']").lastElementChild;
          rights.push(rarity.getBoundingClientRect().right);
          const sheet = e.closest("[data-go='shell.panel']").getBoundingClientRect();
          return { cut, over: Math.round(Math.max(...rights) - sheet.right) };
        });
        // 16 px of margin, less the half one a letter's own space takes.
        if (head.cut.length || head.over > -15) wrong.push(`« ${name} » ${JSON.stringify(head)}`);
      }
      check(
        `${width} px: a name's longest word whole on the sheet, its pencil in the margins`,
        wrong.length === 0,
        wrong.join(" ; "),
      );
      await context.close();
    }
  }
  // --- a finger down on the add's sheet while it moves: the press goes to what was pressed ---------
  {
    const { context, page } = await visit(`${APP}?load=4c`);
    await startAdd(page, FREE);
    await tap(page, hook("modifier.map-ok"));
    await page.waitForSelector(hook("ajouter.lines"), { timeout: 10000 });
    await settle(page, 600);
    const opened = [];
    for (const way of ["body", "foot"]) {
      const target = way === "body" ? hook("ajouter.rename") : hook("ajouter.abandon");
      const b = await page.locator(target).first().boundingBox();
      await page.mouse.move(b.x + 14, b.y + 5);
      await page.mouse.down();
      await page.evaluate((s) => {
        window.__clicks = 0;
        const e = document.querySelector(s);
        e.addEventListener("click", () => window.__clicks++);
        const wedge = document.createElement("div");
        wedge.id = "wedge";
        const box = e.closest("[data-go='shell.panel-body']");
        wedge.style.height = box ? "60px" : "0";
        (box ?? e.parentElement).prepend(wedge);
        // The foot stands at the bottom: a line said over it pushes it by a few pixels.
        if (!box) e.style.transform = "translateY(14px)";
      }, target);
      await settle(page, 80);
      await page.mouse.up();
      await settle(page, 300);
      opened.push(await page.evaluate(() => window.__clicks));
      await page.evaluate(() => document.getElementById("wedge")?.remove());
      if (way === "body" && (await page.locator(hook("noms.close")).count()))
        await tap(page, hook("noms.close"));
      await settle(page, 300);
    }
    check(
      "pressed while the sheet moves under it: the name's button and the foot's get the press, once",
      opened.join() === "1,1",
      opened.join(),
    );
    await context.close();
  }
  // --- a written name the API still refuses on the add: said on the foot, nothing opens ----------
  {
    let refuses = true;
    const { context, page, errors, posts } = await visit(`${APP}?load=5`, {
      contribution: (body, json) =>
        body.kind === "add" && refuses
          ? json(422, { error: "name_link" })
          : json(200, { uuid: body.uuid, status: "published" }),
    });
    await startAdd(page, FREE);
    await tap(page, hook("modifier.map-ok"));
    await page.waitForSelector(hook("ajouter.lines"), { timeout: 10000 });
    await tap(page, hook("ajouter.rename"));
    await page.fill(hook("noms.input"), "Essai Neuf");
    await page.press(hook("noms.input"), "Enter");
    await tap(page, hook("ajouter.send"));
    await page.waitForSelector(hook("ajouter.said"), { timeout: 15000 }).catch(() => {});
    check(
      "a name the API refuses: the foot says which rule, the add is still there, no sheet opened",
      /lien/.test((await text(page, hook("ajouter.said"))) ?? "") &&
        (await page.locator(hook("ajouter.lines")).count()) === 1 &&
        !(await page.evaluate(() => location.search)).includes("cam="),
      String(await text(page, hook("ajouter.said"))),
    );
    const adds = () => posts.filter((p) => p.body?.kind === "add");
    check("the add was posted once", adds().length === 1);
    // Another name, and it leaves.
    refuses = false;
    await tap(page, hook("ajouter.rename"));
    await page.fill(hook("noms.input"), "Essai Encore");
    await tap(page, hook("noms.keep"));
    check(
      "another name kept: what the API said of the first goes",
      (await page.locator(hook("ajouter.said")).count()) === 0,
    );
    await tap(page, hook("ajouter.send"));
    for (let i = 0; i < 60 && adds().length < 2; i++) await settle(page, 100);
    check(
      "and the add leaves again under it, nothing lost",
      adds()[1]?.body.name === "Essai Encore",
      JSON.stringify(adds()[1]?.body),
    );
    check("no page error", errors.length === 0, errors.slice(0, 2).join("; "));
    await context.close();
  }
  // --- « renommer » from the camera's sheet ----------------------------------------------------
  {
    // Not allowed: no pencil.
    const none = await visit(`${APP}?cam=${CAM}#19/${CAM_AT[1]}/${CAM_AT[0]}`);
    await none.page.waitForSelector(hook("fiche.name"), { timeout: 20000 });
    await settle(none.page);
    check(
      "rights say no: no « renommer » pencil",
      (await none.page.locator(hook("fiche.rename")).count()) === 0,
    );
    await none.context.close();
  }
  {
    const rights = { rename: { allowed: true, missing: 0, needs_change: false } };
    let verdict = "taken";
    const { context, page, errors, posts } = await visit(
      `${APP}?cam=${CAM}#19/${CAM_AT[1]}/${CAM_AT[0]}`,
      {
        extra: { rights },
        contribution: (body, json) => {
          if (verdict === "link") return json(422, { error: "name_link" });
          if (verdict === "failed") return json(500, { error: "x" });
          if (verdict === "refused")
            return json(200, { uuid: body.uuid, status: "refused", new: false });
          if (verdict === "rights") return json(403, { error: "rename_needs_change" });
          if (verdict === "held") return json(200, { uuid: body.uuid, status: "held", new: false });
          return json(200, { uuid: body.uuid, status: "published", new: true });
        },
      },
    );
    await page.waitForSelector(hook("fiche.rename"), { timeout: 20000 });
    check(
      "rights allow: the name's pencil, labelled with the name",
      /^Renommer /.test((await page.getAttribute(hook("fiche.rename"), "aria-label")) ?? ""),
    );
    await shot(page, "6-sheet-rename");
    const size = await page.locator(hook("fiche.rename")).boundingBox();
    check(
      "the pencil is 44 px at least on a phone, 40 on a wide screen",
      !!size &&
        size.width >= (device === "phone" ? 44 : 40) &&
        size.height >= (device === "phone" ? 44 : 40),
      JSON.stringify(size),
    );
    await tap(page, hook("fiche.rename"));
    await page.waitForSelector(hook("noms.input"), { timeout: 5000 });
    check(
      "« renommer »: the same window, the name in the field, the rules' sentence, a counter",
      (await page.inputValue(hook("noms.input"))) === (await text(page, hook("fiche.name"))) &&
        /3 à 24/.test((await text(page, hook("noms.rule"))) ?? "") &&
        (await text(page, hook("noms.count")))?.endsWith("/ 24") &&
        (await text(page, hook("noms.keep"))) === "renommer" &&
        (await page.locator(hook("noms.another")).count()) === 0,
    );
    await shot(page, "7-rename");
    await phoneChecks(page, "renaming");
    await axe(page, "renaming");
    for (const [v, want, label] of [
      ["link", /pas de lien/, "a name the API refuses: the rule in the way"],
      ["rights", /pas permis/, "a rename the rights refuse: said"],
      ["failed", /n’est pas envoyé/, "a failure: said, the field kept"],
      ["refused", /Ce nom est refusé/, "a name the team refused: said, the field kept"],
    ]) {
      verdict = v;
      await page.fill(hook("noms.input"), "Essai Neuf");
      await tap(page, hook("noms.keep"));
      await page
        .waitForFunction(
          (w) =>
            new RegExp(w).test(document.querySelector("[data-go='noms.said']")?.textContent ?? ""),
          want.source,
          { timeout: 5000 },
        )
        .catch(() => {});
      check(
        label,
        want.test((await text(page, hook("noms.said"))) ?? ""),
        String(await text(page, hook("noms.said"))),
      );
      check("the dialog stays open", (await page.locator(hook("noms.dialog")).count()) === 1);
    }
    await page.keyboard.press("Escape");
    await settle(page, 600);
    check(
      "Escape closes the window, not the sheet under it",
      (await page.locator(hook("noms.dialog")).count()) === 0 &&
        (await page.locator(hook("fiche.name")).count()) === 1 &&
        (await state(page)).q.includes(CAM),
      (await state(page)).q,
    );
    // The sheet's own line open under it: it stays open.
    await tap(page, `${hook("fiche.line")}[data-line='shape'] ${hook("fiche.edit")}`);
    await page.waitForSelector(hook("modifier.line"), { timeout: 5000 });
    await tap(page, hook("fiche.rename"));
    await page.waitForSelector(hook("noms.input"), { timeout: 5000 });
    await page.keyboard.press("Escape");
    await settle(page, 600);
    check(
      "over a line being answered: the line stays open",
      (await page.locator(hook("noms.dialog")).count()) === 0 &&
        (await page.locator(hook("modifier.line")).count()) === 1,
    );
    await page.keyboard.press("Escape");
    await settle(page, 400);
    await tap(page, hook("fiche.rename"));
    await page.waitForSelector(hook("noms.input"), { timeout: 5000 });
    // A name the team has to look at: it has been taken, the field gives way.
    verdict = "held";
    const camera = await text(page, hook("fiche.name"));
    for (const way of ["compris", "✕", "Escape"]) {
      await tap(page, hook("fiche.rename"));
      await page.waitForSelector(hook("noms.input"), { timeout: 5000 });
      await page.fill(hook("noms.input"), "La Martine");
      await tap(page, hook("noms.keep"));
      await page.waitForSelector(hook("noms.sent"), { timeout: 5000 }).catch(() => {});
      if (way === "compris") {
        const said = (await text(page, hook("noms.sent"))) ?? "";
        check(
          "a name held: « nom envoyé », the name, who looks at it, the name the camera keeps",
          (await page.getAttribute(hook("noms.dialog"), "aria-label")) === "nom envoyé" &&
            (await text(page, `${hook("noms.dialog")} h2`)) === "nom envoyé" &&
            said.startsWith("La Martine") &&
            /L’équipe le regarde avant qu’il s’affiche\. D’ici là, la caméra garde son nom\s:/.test(
              said,
            ) &&
            said.endsWith(`${camera}.`) &&
            (await page.locator(hook("noms.input")).count()) === 0 &&
            (await page.locator(hook("noms.keep")).count()) === 0,
          said,
        );
        check(
          "« compris » has the focus and the sentence with it",
          (await page.evaluate(() => document.activeElement?.dataset.go)) === "noms.ok" &&
            (await page.getAttribute(hook("noms.ok"), "aria-describedby")) ===
              (await page.getAttribute(hook("noms.sent"), "id")),
        );
        await phoneChecks(page, "a name sent");
        await axe(page, "a name sent");
        await shot(page, "8-name-sent");
        if (device === "phone") {
          await page.setViewportSize({ width: 320, height: 568 });
          await settle(page, 400);
          await phoneChecks(page, "a name sent, at 320");
          await shot(page, "8-name-sent-320");
          await page.setViewportSize(PHONE.viewport);
          await settle(page, 400);
        }
        await tap(page, hook("noms.ok"));
      } else if (way === "✕") await tap(page, hook("noms.close"));
      else await page.keyboard.press("Escape");
      await settle(page, 600);
      check(
        `${way}: the window closed, the sheet under it, the focus on the pencil`,
        (await page.locator(hook("noms.dialog")).count()) === 0 &&
          (await page.locator(hook("fiche.name")).count()) === 1 &&
          (await page.evaluate(() => document.activeElement?.dataset.go)) === "fiche.rename",
      );
    }
    verdict = "taken";
    await tap(page, hook("fiche.rename"));
    await page.waitForSelector(hook("noms.input"), { timeout: 5000 });
    await page.fill(hook("noms.input"), "Essai Neuf");
    await tap(page, hook("noms.keep"));
    await page.waitForSelector(hook("noms.dialog"), { state: "detached", timeout: 5000 });
    const body = posts.filter((p) => p.body?.kind === "name").at(-1)?.body;
    check(
      "taken: the name goes as a `name` contribution on the camera, the dialog closes",
      body?.camera === CAM && body.answer === "Essai Neuf" && !!body.uuid,
      JSON.stringify(body),
    );
    check(
      "the focus goes back to the pencil",
      await page.evaluate(() => document.activeElement?.dataset.go === "fiche.rename"),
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

// « mode léger » (src/lite.ts, the page go/horsligne/) and the browser without WebGL 2
// (src/blindmap.ts, go/nomap.ts), on the built site, the API mocked. The light map: chosen on the
// « hors ligne » page, it changes the map open behind at once and gives it back at once (the points
// drawn, the buildings, the fields' patterns, the names' letters; every road stays) without moving
// it, nor losing the sheet open, nor the add under way, nor the light map itself at a change of theme;
// the theme changed before or not, its picture is that of a page opened light;
// kept for the next visit, which asks for no font; « auto » follows what the browser says of the
// network, and claims nothing where it says nothing (WebKit). Without WebGL 2: the shell says that
// the map cannot be drawn, once, « me localiser » refused under it; the search, a camera's, a
// commune's and a département's sheets open; « me localiser » then « ＋ ajouter » posts an add at that
// very point. axe-core WCAG 2.2 A/AA on both screens; no page error. WebKit on a phone, Chromium wide.
//   node bench/smoke-leger.mjs [--browser webkit|chromium] [--port 4684]
// WebGL 2 is cut by Chromium's own switch (--disable-3d-apis); WebKit has none: there the canvas
// refuses the context, as Safari's does. Exits non-zero if a check failed.
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { chromium, devices, webkit } from "playwright";
import { DASH } from "./compte-mock.mjs";
import { preview, requireTiles, served, WEB } from "./dist.mjs";
import { launchOptions, pageErrors } from "./ui.mjs";

const args = process.argv.slice(2);
const arg = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
requireTiles("ci");
const engine = arg("--browser", "webkit");
const PORT = Number(arg("--port", "4684"));
const APP = `http://localhost:${PORT}/`;
const CAM = "n998633844";
const CAM_AT = [2.238582, 48.897281];
/** A free place away from every camera, on a street of the extract. */
const FREE = [2.2403746, 48.8981364];
const AXE = createRequire(import.meta.url).resolve("axe-core/axe.min.js");
const PHONE = { ...devices["iPhone 14"], viewport: { width: 390, height: 844 } };
const WIDE = { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 };
const device = engine === "chromium" ? "wide" : "phone";
const SHOTS = arg("--shots", null);

const checks = [];
function check(name, ok, detail = "") {
  checks.push(ok);
  console.log(
    `${ok ? "ok  " : "FAIL"} [${engine} ${device}] ${name}${detail ? ` — ${detail}` : ""}`,
  );
}

const PLACE = { code: "92026", name: "Courbevoie", town: "92026", town_name: "Courbevoie" };
const line = (value) => ({ value, status: "surveyed", changed: false });
const ME = {
  author: "a1",
  pseudonym: "ivo",
  reviewer: false,
  since: "2026-01",
  leaderboard: true,
  validation: "live",
  ...DASH,
};
const camera = (id, at) => ({
  camera: id,
  kind: "dome",
  name: "Méduse Essai",
  lines: {
    position: line(at),
    shape: line("dome"),
    owner: { ...line("public"), name: null },
    height: { value: 4, status: "assumed", changed: false },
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
  commune: PLACE,
  points: { position: 9, shape: 9, owner: 9, height: 35, direction: 35, tilt: 35, still_there: 9 },
  rights: null,
  pending_points: null,
  history: [{ what: "osm", month: "2021-06" }],
  participants: { signed: [], anonymous: 0, osm: true },
});
const FOUND = {
  departements: { total: 0, rows: [] },
  communes: {
    total: 1,
    rows: [
      {
        insee: "92026",
        name: "Courbevoie",
        dep: "92",
        dep_name: "Hauts-de-Seine",
        population: 82000,
        cameras: 40,
      },
    ],
  },
  cameras: { total: 0, rows: [] },
  places: {
    total: 1,
    rows: [
      { insee: "92026", name: "Rue d’Essai", commune: "Courbevoie", cameras: 2, position: FREE },
    ],
  },
};

/** A signed-in page. `before`: run in the page before the site's own code, with `given`. */
async function visit(
  browser,
  path,
  { before = null, given = null, context: options = {}, since = null } = {},
) {
  const context = await browser.newContext({
    ...(device === "phone" ? PHONE : WIDE),
    locale: "fr-FR",
    colorScheme: "dark",
    ...options,
  });
  await context.addInitScript(() => {
    try {
      localStorage.setItem("lacarte.welcome", "1");
    } catch {}
  });
  if (before) await context.addInitScript(before, given);
  const page = await context.newPage();
  const errors = [];
  const asked = [];
  const posts = [];
  pageErrors(page, (e) => errors.push(e));
  page.on("request", (r) => asked.push(r.url()));
  await page.route("**/api/**", (r) => {
    const u = new URL(r.request().url());
    const json = (status, body) =>
      r.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    if (u.pathname === "/api/me") return json(200, ME);
    if (u.pathname === "/api/search") return json(200, FOUND);
    if (u.pathname === "/api/live" && since) return json(200, since);
    if (u.pathname === "/api/camera") {
      const id = u.searchParams.get("camera");
      const added = posts.find((p) => p.kind === "add");
      if (!id.startsWith("c")) return json(200, camera(id, CAM_AT));
      return added
        ? json(200, { ...camera(id, [added.lon, added.lat]), added: true })
        : json(404, { error: "unknown_camera" });
    }
    if (u.pathname === "/api/modify/preview") {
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
        build_id: "",
        ...(b.add ? { game: { kind: "unknown", commune: PLACE } } : {}),
      });
    }
    if (r.request().method() === "POST") {
      const body = r.request().postDataJSON();
      posts.push(body);
      return json(200, {
        uuid: body.uuid,
        status: "published",
        game: { points: 20, lines: { position: 20 }, pending: true },
      });
    }
    return json(401, { error: "no_session" });
  });
  await page.goto(`${APP}${path}`);
  await page.waitForSelector("[data-go='shell.bar']");
  await page.waitForFunction(() => window.__map?.loaded(), null, { timeout: 60000 });
  return { context, page, errors, asked, posts };
}

const hook = (name) => `[data-go='${name}']`;
const press = async (page, selector) => {
  const e = page.locator(selector).first();
  await (device === "phone" ? e.tap({ timeout: 15000 }) : e.click({ timeout: 15000 }));
};
const settle = (page, ms = 400) => page.waitForTimeout(ms);
const rest = (page) =>
  page.waitForFunction(() => window.__map.loaded() && !window.__map.isMoving(), null, {
    timeout: 60000,
  });
const [, YES, NO] = [0, 1, 2];
/** A switch of « ⋯ » (a phone's), as « yes » or « no », or pressed; the menu closed after it. */
const flip = async (page, name, want = null) => {
  await press(page, hook("shell.menu"));
  const on = (await page.locator(hook(name)).getAttribute("aria-checked")) === "true";
  if (on !== want) await press(page, hook(name));
  await press(page, hook("shell.menu"));
};
/** « mode léger »: a phone's switch in « ⋯ », a wide screen's three words on « hors ligne ». */
const pick = (page, n) =>
  device === "phone"
    ? flip(page, "shell.menu.lite", n === YES)
    : press(page, `${hook("horsligne.lite")} >> nth=${n}`);
/** The words chosen: on a phone, the choice kept on the device. */
const picked = async (page) =>
  device === "phone"
    ? page.evaluate(() => localStorage.getItem("lacarte.leger") ?? "auto")
    : (
        await page.locator(`${hook("horsligne.lite")}[aria-pressed='true']`).allTextContents()
      ).join();

/** What the map is drawn with, and where it stands. */
const drawn = (page) =>
  page.evaluate(() => {
    const m = window.__map;
    const canvas = m.getCanvas();
    const c = m.getCenter();
    /** An image of one colour only: no pattern in it. */
    const flat = (id) => {
      const d = m.getImage(id)?.data.data;
      if (!d) return null;
      for (let i = 4; i < d.length; i++) if (d[i] !== d[i % 4]) return false;
      return true;
    };
    const fills = [
      ...new Set(
        m
          .getStyle()
          .layers.flatMap((l) => JSON.stringify(l.paint?.["fill-pattern"] ?? "").match(/"[^"]+"/g))
          .filter(Boolean)
          .map((s) => JSON.parse(s)),
      ),
    ].filter((id) => m.hasImage(id));
    /** Every corner of the roads drawn in view. */
    const roads = (map) => {
      const at = new Set();
      for (const f of map.queryRenderedFeatures()) {
        if (f.sourceLayer !== "roads" || f.layer.type !== "line") continue;
        const g = f.geometry;
        for (const l of g.type === "LineString" ? [g.coordinates] : g.coordinates)
          for (const q of l) at.add(q.map((v) => v.toFixed(5)).join());
      }
      return at.size;
    };
    return {
      points: +(canvas.width / canvas.clientWidth).toFixed(2),
      buildings: m.getLayoutProperty("buildings", "visibility") !== "none",
      patterns: fills.filter((id) => flat(id) === false).length,
      grounds: fills.length,
      letters: Boolean(m.getGlyphs()),
      roads: roads(m),
      place: [m.getZoom().toFixed(3), c.lng.toFixed(6), c.lat.toFixed(6)].join(" "),
    };
  });
const isLight = (d) => d.points === 1 && !d.buildings && !d.patterns && !d.letters;
const isWhole = (d) => d.points > 1 && d.buildings && d.patterns > 0 && d.letters;

/** The « hors ligne » page as a person reaches it. */
async function openPage(page) {
  if (device === "phone") {
    await press(page, hook("shell.menu"));
    await press(page, hook("shell.menu.offline"));
  } else await press(page, hook("shell.offline"));
  await page.waitForSelector(hook("horsligne"), { timeout: 15000 });
}
const closePage = async (page) => {
  await press(page, hook("horsligne.close"));
  await page.waitForSelector(hook("horsligne"), { state: "detached", timeout: 15000 });
  await rest(page);
};

async function axe(page, what) {
  await page.addScriptTag({ path: AXE });
  const found = await page.evaluate(async () => {
    const r = await window.axe.run(document.querySelector("#go"), {
      runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] },
    });
    return r.violations.flatMap((v) => v.nodes.map((n) => `${v.id} ${n.target.join(" ")}`));
  });
  check(`${what}: axe WCAG 2.2 A/AA`, found.length === 0, found.slice(0, 4).join("; "));
}
const shot = (page, name) =>
  SHOTS ? page.screenshot({ path: `${SHOTS}/${engine}-${name}.png` }) : null;

const kinds = { chromium, webkit };
const AT = `#17.6/${CAM_AT[1]}/${CAM_AT[0]}`;
const server = spawn("npx", preview(PORT), { cwd: WEB, stdio: "ignore" });
await served(APP);

// --- the light map -----------------------------------------------------------------------------
async function light(browser) {
  // A sheet open.
  const { context, page, errors } = await visit(browser, `?cam=${CAM}${AT}`);
  await page.waitForSelector(`${hook("fiche.name")}, ${hook("fiche")}`, { timeout: 30000 });
  await rest(page);
  await settle(page, 1500);
  const before = await drawn(page);
  check("the whole map first", isWhole(before), JSON.stringify(before));
  await openPage(page);
  check("« auto » at first", (await picked(page)) === "auto", await picked(page));
  check(
    "« mode léger » is said once: in « ⋯ » on a phone, on this page on a wide screen",
    (await page.locator(hook("horsligne.lite")).count()) === (device === "phone" ? 0 : 3) &&
      (await page.locator(hook("shell.menu")).isVisible()) === (device === "phone"),
  );
  if (device !== "phone") {
    const row = await page.locator(".go-horsligne .sl").boundingBox();
    check("its words and its three choices are on one row", row.height < 90, JSON.stringify(row));
  }
  await axe(page, "« hors ligne »");
  await shot(page, "page");
  await pick(page, YES);
  await rest(page);
  const lit = await drawn(page);
  check("« oui »: the map behind is light at once", isLight(lit), JSON.stringify(lit));
  check(
    "« oui »: every road is still there",
    lit.roads === before.roads && lit.roads > 0,
    `${before.roads} → ${lit.roads}`,
  );
  check("« oui »: it has not moved", lit.place === before.place, `${before.place} → ${lit.place}`);
  check("« oui » pressed", (await picked(page)) === "oui", await picked(page));
  await closePage(page);
  const sheet = () =>
    page.evaluate(() => [
      window.__go.current(),
      new URLSearchParams(window.__go?.search() ?? location.search).get("cam"),
      Boolean(document.querySelector("[data-go='shell.panel']")?.innerText.includes("Méduse")) ||
        Boolean(document.querySelector("[data-go='shell.panel']")?.innerText.includes("MÉDUSE")),
    ]);
  check("closed, the camera's sheet is there", (await sheet()).join() === `camera,${CAM},true`);
  await settle(page, 800);
  const after = await drawn(page);
  check("closed, the light map has not moved", after.place === before.place, after.place);
  await shot(page, "light");
  // The theme changed: still light.
  if (device === "phone") await flip(page, "shell.menu.theme");
  else await page.evaluate(() => document.querySelector("[data-go='shell.mode']")?.click());
  await settle(page, 1200);
  await rest(page);
  const other = await drawn(page);
  check("another theme: still the light map", isLight(other), JSON.stringify(other));
  await openPage(page);
  await pick(page, NO);
  await rest(page);
  const back = await drawn(page);
  check("« non »: the whole map again", isWhole(back), JSON.stringify(back));
  check("« non »: it has not moved", back.place === before.place, back.place);
  check("no page error", errors.length === 0, errors.join(" | ").slice(0, 300));
  await context.close();
}

/** The map's picture at z18, moved by each of these shares of a point: a pattern's edge shows at some
 * places alone. Its layers are not touched, not to have the tiles read again. */
const SHIFTS = [0, 0.25, 0.5, 0.75];
async function pictures(page) {
  const seen = [];
  for (const by of SHIFTS) {
    await page.evaluate(
      ([at, d]) => {
        const point = 360 / (512 * 2 ** 18);
        window.__map.jumpTo({
          zoom: 18,
          center: [at[0] + d * point, at[1] + d * point * Math.cos((at[1] * Math.PI) / 180)],
        });
      },
      [CAM_AT, by],
    );
    await settle(page, 500);
    await rest(page);
    const url = await page.evaluate(() => {
      const m = window.__map;
      const from = m.getCanvas();
      const to = document.createElement("canvas");
      [to.width, to.height] = [from.width, from.height];
      const pen = to.getContext("2d");
      m.redraw();
      pen.drawImage(from, 0, 0);
      const read = new FileReader();
      read.readAsDataURL(new Blob([pen.getImageData(0, 0, to.width, to.height).data]));
      return new Promise((done) => {
        read.onload = () => done(read.result);
      });
    });
    seen.push(Buffer.from(url.slice(url.indexOf(",") + 1), "base64"));
  }
  return seen;
}
/** The share of the points of another colour, in %; a name or a sticker half a point aside leaves
 * some, a few tenths at most. */
const apart = (a, b) => {
  let n = 0;
  for (let i = 0; i < a.length; i += 4)
    if ([0, 1, 2].reduce((sum, k) => sum + Math.abs(a[i + k] - b[i + k]), 0) > 45) n++;
  return a.length === b.length ? (400 * n) / a.length : 100;
};
/** A camera added since the build, its field wider than the screen. */
const ring = (w, h) =>
  [
    [-w, -h],
    [w, -h],
    [w, h],
    [-w, h],
    [-w, -h],
  ].map(([x, y]) => [CAM_AT[0] + x, CAM_AT[1] + y]);
const SINCE = {
  type: "FeatureCollection",
  features: [
    {
      type: "Feature",
      geometry: { type: "Point", coordinates: CAM_AT },
      properties: {
        c: "c0123456789ab",
        k: "dome",
        o: "pub",
        name: null,
        added: true,
        moved: false,
        reshaped: false,
        removed: false,
        bands: {
          type: "FeatureCollection",
          features: [0, 1].flatMap((b) =>
            [1, 2, 3].map((lv) => ({
              type: "Feature",
              properties: { lv, b, r: 20 },
              geometry: {
                type: "Polygon",
                coordinates: [ring(0.004 / lv ** 2, 0.003 / lv ** 2)],
              },
            })),
          ),
        },
      },
    },
  ],
};
/** The theme changed and the light map asked for, whichever comes first: the map a page opened so
 * draws. Two causes made it another: the light map's `glyphs: null` given back to MapLibre, which
 * refused the whole style and kept the theme before; and the edge it keeps round a tile's pattern:
 * it reads the build's tiles again at a change of theme, not those of the cameras added since, and
 * the colours before stayed there, a line across the field at each repeat. */
async function themed(browser) {
  const from = `#18/${CAM_AT[1]}/${CAM_AT[0]}`;
  const shown = [];
  const zoom = async (page, z) => {
    await page.evaluate((to) => window.__map.jumpTo({ zoom: to }), z);
    await settle(page, 800);
    await rest(page);
  };
  const theme = async (page) => {
    if (device === "phone") await flip(page, "shell.menu.theme");
    else await press(page, hook("shell.mode"));
  };
  for (const [done, afar] of [
    [[null]],
    [[null, YES]],
    [[null, YES], true],
    [[null, YES, NO]],
    [[YES, null]],
    [[YES, null, NO]],
  ]) {
    const { context, page } = await visit(browser, from, { since: SINCE });
    await rest(page);
    await settle(page, 1500);
    if (afar) await zoom(page, 15);
    for (const choice of done) {
      if (choice === null) await theme(page);
      else {
        await openPage(page);
        await pick(page, choice);
        await closePage(page);
      }
      await settle(page, 1200);
      await rest(page);
    }
    if (afar) await zoom(page, 18);
    shown.push(await pictures(page));
    if (afar) await shot(page, "themed-light");
    await context.close();
  }
  const opened = async (choice) => {
    const { context, page } = await visit(browser, from, {
      before: (c) => localStorage.setItem("lacarte.leger", c),
      given: choice,
      context: { colorScheme: "light" },
      since: SINCE,
    });
    await rest(page);
    await settle(page, 1500);
    const seen = await pictures(page);
    await context.close();
    return seen;
  };
  const [whole, light] = [await opened("non"), await opened("oui")];
  for (const [what, a, b] of [
    ["another theme", shown[0], whole],
    ["another theme, then « oui »", shown[1], light],
    ["another theme, then « oui », both from afar", shown[2], light],
    ["another theme, « oui », then « non »", shown[3], whole],
    ["« oui », then another theme", shown[4], light],
    ["« oui », another theme, then « non »", shown[5], whole],
  ]) {
    const off = a.map((one, i) => apart(one, b[i]));
    check(
      `${what}: the map a page opened so draws`,
      Math.max(...off) < 0.6,
      off.map((v, i) => `${v.toFixed(2)} % at ${SHIFTS[i]}`).join(", "),
    );
  }
}

/** Kept on the device: the next visit asks for less. */
async function kept(browser) {
  const asks = async (choice) => {
    const { context, page, asked } = await visit(browser, AT, {
      before: (c) => localStorage.setItem("lacarte.leger", c),
      given: choice,
    });
    await rest(page);
    await settle(page, 2500);
    const d = await drawn(page);
    await context.close();
    return { d, fonts: asked.filter((u) => /\/basemap\/fonts\//.test(u)).length };
  };
  const whole = await asks("non");
  const lite = await asks("oui");
  check(
    "a visit in « oui »: every road of the whole map",
    lite.d.roads === whole.d.roads && whole.d.roads > 0,
    `${whole.d.roads} → ${lite.d.roads}`,
  );
  check("a visit in « oui »: light from its first frame", isLight(lite.d), JSON.stringify(lite.d));
  check(
    "it asks for no font of the map",
    lite.fonts === 0 && whole.fonts > 0,
    `${whole.fonts} → ${lite.fonts}`,
  );
}

/** An area's link asks for that area alone: neither the list of all of them, nor, framed closer than
 * z12, the country from afar. */
async function linked(browser) {
  const { context, page, asked } = await visit(browser, "?insee=92026");
  await rest(page);
  await settle(page, 1500);
  const zoom = await page.evaluate(() => window.__map.getZoom());
  const files = ["/areas.json", "/france.json"].filter((f) => asked.some((u) => u.includes(f)));
  check(
    "a commune's link: neither areas.json nor, past z12, france.json",
    files.every((f) => f === "/france.json" && zoom < 12),
    `z${zoom.toFixed(2)}: ${files.join() || "neither"}`,
  );
  await context.close();
}

/** « auto »: what the browser says, and nothing where it says nothing. */
async function auto(browser) {
  const say = (net) => {
    if (!net) return;
    const c = Object.assign(new EventTarget(), net);
    Object.defineProperty(navigator, "connection", { value: c, configurable: true });
    window.__net = c;
  };
  for (const [net, light] of [
    [engine === "webkit" ? null : { effectiveType: "4g", saveData: false }, false],
    [{ effectiveType: "4g", saveData: true }, true],
    [{ effectiveType: "3g", saveData: false }, true],
  ]) {
    const { context, page } = await visit(browser, AT, { before: say, given: net });
    const d = await drawn(page);
    const what = net ? JSON.stringify(net) : "nothing said";
    check(
      `auto, ${what}: ${light ? "light" : "whole"}`,
      light ? isLight(d) : isWhole(d),
      JSON.stringify(d),
    );
    if (net && !light) {
      await page.evaluate(() => {
        window.__net.effectiveType = "2g";
        window.__net.dispatchEvent(new Event("change"));
      });
      await rest(page);
      check("auto, the network slows down: light at once", isLight(await drawn(page)));
    }
    await context.close();
  }
}

/** The add under way, the page opened over it and closed. */
async function adding(browser) {
  const { context, page, errors } = await visit(browser, `#19/${FREE[1]}/${FREE[0]}`);
  await page.waitForSelector("#fab-add:not([hidden]):not([aria-disabled='true'])");
  await press(page, "#fab-add");
  await page.waitForSelector(`${hook("ajouter.place")} ${hook("modifier.map-ok")}`);
  await settle(page, 1000);
  await press(page, hook("modifier.map-ok"));
  const infos = `.go-ajouter[data-step='infos']`;
  const near = hook("ajouter.near-other");
  await page.waitForSelector(`${infos}, ${near}`, { timeout: 15000 });
  if (await page.locator(near).count()) await press(page, near);
  await page.waitForSelector(infos, { timeout: 15000 });
  // An answer of hers.
  const shape = `${hook("ajouter.line")}[data-line='shape']`;
  await press(page, `${shape} ${hook("ajouter.edit")}`);
  await press(page, `${hook("modifier.choice")}[data-answer='dome']`);
  await settle(page, 800);
  const now = () =>
    page.evaluate(() => {
      const text = (s) => document.querySelector(s)?.textContent.replace(/\s+/g, " ").trim();
      return {
        shape: text("[data-go='ajouter.line'][data-line='shape'] [data-go='ajouter.edit'] .k + *"),
        name: text("[data-go='ajouter.name']"),
        foot: text("[data-go='ajouter.foot-count']"),
      };
    });
  const before = await now();
  await openPage(page);
  await pick(page, YES);
  await closePage(page);
  await page.waitForSelector(infos, { timeout: 15000 });
  await settle(page, 600);
  const after = await now();
  check(
    "the add under way is found again as it was",
    JSON.stringify(before) === JSON.stringify(after) && Boolean(before.name),
    `${JSON.stringify(before)} → ${JSON.stringify(after)}`,
  );
  check("its map is light", isLight(await drawn(page)));
  check("the add: no page error", errors.length === 0, errors.join(" | ").slice(0, 300));
  await context.close();
}

// --- no WebGL 2 ----------------------------------------------------------------------------------
const cut = () => {
  const get = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (kind, ...more) {
    return /webgl/.test(kind) ? null : get.call(this, kind, ...more);
  };
};
/** « me localiser » refused: its message under the other, which stays whole with its button. */
async function refused(browser) {
  for (const height of device === "phone" ? [844, 568] : [900]) {
    const { context, page } = await visit(browser, "", {
      before: engine === "webkit" ? cut : null,
      context: { permissions: [], ...(height === 568 ? { viewport: { width: 320, height } } : {}) },
    });
    // The device's own refusal: a headless WebKit asks nobody and answers nothing.
    await page.evaluate(() => {
      navigator.geolocation.watchPosition = (_, no) => {
        setTimeout(() => no({ code: 1, message: "", PERMISSION_DENIED: 1 }), 50);
        return 1;
      };
    });
    await page.locator(hook("shell.no-map")).waitFor({ timeout: 15000 });
    await press(page, "#fab-locate");
    await page.locator(hook("shell.locate-refused")).waitFor({ timeout: 15000 });
    await settle(page, 300);
    const seen = await page.evaluate(() => {
      const box = (s) => document.querySelector(s).getBoundingClientRect();
      const [first, second] = [
        box("[data-go='shell.no-map'] > .feed"),
        box("[data-go='shell.locate-refused']"),
      ];
      const b = document.querySelector("[data-go='shell.no-map-search']");
      const r = b.getBoundingClientRect();
      const locate = box("#fab-locate");
      return {
        apart: Math.round(second.top - first.bottom),
        search: b.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)),
        corners: [...document.querySelectorAll("[data-go='shell.no-map'] > .feed > .vf")].every(
          (c) => {
            const [k, frame] = [c.getBoundingClientRect(), box("[data-go='shell.no-map']")];
            return k.left >= frame.left && k.right <= frame.right && k.top >= frame.top;
          },
        ),
        wide: document.documentElement.scrollWidth <= innerWidth,
        clear: Math.round(locate.top - box("[data-go='shell.no-map']").bottom),
      };
    });
    check(
      `refused, ${height} px high: both messages read, « chercher » under the finger`,
      seen.apart >= 8 && seen.search && seen.wide && seen.corners && seen.clear >= 0,
      JSON.stringify(seen),
    );
    await shot(page, `nomap-refused-${height}`);
    await context.close();
  }
}
async function noMap(browser) {
  const { context, page, errors, posts } = await visit(browser, "", {
    before: engine === "webkit" ? cut : null,
    context: {
      geolocation: { longitude: FREE[0], latitude: FREE[1], accuracy: 8 },
      permissions: ["geolocation"],
    },
  });
  const none = await page.evaluate(() => document.createElement("canvas").getContext("webgl2"));
  check("this browser has no WebGL 2", none === null);
  const said = page.locator(hook("shell.no-map"));
  await said.waitFor({ timeout: 15000 });
  check(
    "it says that the map cannot be drawn",
    (await said.count()) === 1 && /carte ne peut pas/.test(await said.innerText()),
  );
  check("nothing to zoom", (await page.locator(`${hook("shell.controls")}:visible`).count()) === 0);
  await axe(page, "no map");
  await shot(page, "nomap");
  await refused(browser);
  // The search, from its own button on a phone.
  await press(page, device === "phone" ? hook("shell.no-map-search") : hook("shell.search"));
  await page.waitForFunction(() => window.__go.current() === "recherche");
  await page.locator(hook("search.input")).fill("courbevoie");
  await page.locator(hook("search.row"), { hasText: "Courbevoie" }).first().waitFor();
  await page.keyboard.press("Enter");
  const panel = page.locator(hook("shell.panel"));
  const shows = (what, words) =>
    panel
      .getByText(words)
      .first()
      .waitFor({ timeout: 20000 })
      .then(() => check(`${what}'s sheet opens`, true))
      .catch(() => check(`${what}'s sheet opens`, false));
  await shows("a commune", /caméras? répertoriées?/i);
  check(
    "found by the search",
    (await page.evaluate(() => window.__go?.search() ?? location.search)).includes("insee=92026"),
  );
  await page.evaluate(() => window.__go.open({ dep: "92" }));
  await shows("a département", /communes/i);
  await page.evaluate((cam) => window.__go.open({ cam }), CAM);
  await shows("a camera", /Méduse Essai/i);
  await shot(page, "nomap-sheet");
  await page.evaluate(() => window.__go.open({}));
  // The add where one stands.
  await press(page, "#fab-locate");
  const here = page.locator(`${hook("shell.no-map-here")}:visible`);
  await here.waitFor({ timeout: 20000 });
  check("the place in words", /Courbevoie/.test(await here.innerText()), await here.innerText());
  await press(page, "#fab-add");
  await page.locator(hook("ajouter.here")).waitFor({ timeout: 15000 });
  await settle(page, 600);
  await shot(page, "nomap-add");
  await press(page, hook("modifier.map-ok"));
  const near = hook("ajouter.near-other");
  await page.waitForSelector(`.go-ajouter[data-step='infos'], ${near}`, { timeout: 15000 });
  if (await page.locator(near).count()) await press(page, near);
  await press(page, hook("ajouter.send"));
  await page.waitForFunction(() => window.__go.current() === "camera", null, { timeout: 20000 });
  const add = posts.find((p) => p.kind === "add");
  const off = add
    ? Math.hypot((add.lon - FREE[0]) * 73200, (add.lat - FREE[1]) * 111320)
    : Number.POSITIVE_INFINITY;
  check("the add is sent at the very place found", off < 0.5, `${off.toFixed(2)} m`);
  check("no map: no page error", errors.length === 0, errors.join(" | ").slice(0, 300));
  await context.close();
}

const steps = [light, themed, kept, linked, auto, adding, noMap];
const only = arg("--only", null);
for (const step of steps.filter((s) => !only || only.split(",").includes(s.name))) {
  const options =
    step === noMap && engine === "chromium"
      ? { args: ["--disable-gpu", "--disable-3d-apis"] }
      : launchOptions(engine);
  const browser = await kinds[engine].launch(options);
  try {
    await step(browser);
  } catch (e) {
    check(`${step.name} went through`, false, String(e).split("\n")[0]);
  } finally {
    await browser.close();
  }
}
server.kill();
const failed = checks.filter((ok) => !ok).length;
console.log(failed ? `${failed} FAILED of ${checks.length}` : `${checks.length} checks passed`);
process.exit(failed ? 1 : 0);

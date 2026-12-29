// The map at rest draws nothing (docs/interface/map.md 1.9): a phone in a pocket or on a table must
// not pay for a map nobody touches. On the built site, the API mocked, with a camera added since the
// build, one moved and one taken away: each everyday state is reached as a person does (a commune by
// its link, by a click, by the search; a département; a camera's sheet; a filter; an add's, a moved
// and a removed camera's own place), whole then light, and the map's frames are counted. A state
// is at rest when two seconds go by without one; `map.loaded()` is then true.
// Closer and back over the added camera: the streets in its field are those a page opened there shows.
// Told apart from a slow machine: a map that draws for good never has such two seconds, ever.
//   node bench/smoke-rest.mjs [--browser webkit|chromium] [--port 4686] [--only rest|zooms]
// WebKit on a phone, Chromium wide. Exits non-zero if a check failed.
import { spawn } from "node:child_process";
import { chromium, devices, webkit } from "playwright";
import { preview, requireTiles, served, WEB } from "./dist.mjs";
import { launchOptions, pageErrors } from "./ui.mjs";

const args = process.argv.slice(2);
const arg = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
requireTiles("ci");
const engine = arg("--browser", "webkit");
const PORT = Number(arg("--port", "4686"));
const APP = `http://localhost:${PORT}/`;
const device = engine === "chromium" ? "wide" : "phone";
const PHONE = { ...devices["iPhone 14"], viewport: { width: 390, height: 844 } };
const WIDE = { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 };
/** The quiet asked for, and how long it is waited for. */
const QUIET = 2000;
const PATIENCE = 20000;

const checks = [];
function check(name, ok, detail = "") {
  checks.push(ok);
  console.log(
    `${ok ? "ok  " : "FAIL"} [${engine} ${device}] ${name}${detail ? ` — ${detail}` : ""}`,
  );
}

const COURBEVOIE = [2.2567, 48.8973];
/** Three of the extract's cameras in Courbevoie: one read, one moved, one taken away. */
const [CAM, MOVED, GONE] = ["n998633844", "n5442645358", "n1947379971"];
const ADDED = "c0123456789ab";
const FREE = [2.2403746, 48.8981364];
const FROM = [2.237327, 48.898154];
const TO = [2.2379, 48.8986];
const WAS = [2.239781, 48.898546];

const camera = (id, at, more = {}) => {
  const line = (value) => ({ value, status: "surveyed", changed: false });
  return {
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
    commune: { code: "92026", name: "Courbevoie", town: "92026", town_name: "Courbevoie" },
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
    history: [{ what: "osm", month: "2021-06" }],
    participants: { signed: [], anonymous: 0, osm: true },
    ...more,
  };
};
/** A square field round `at`, its three levels in both estimates. */
const field = ([x, y]) => ({
  type: "FeatureCollection",
  features: [0, 1].flatMap((b) =>
    [1, 2, 3].map((lv) => {
      const [w, h] = [0.0004 / lv, 0.00026 / lv];
      const ring = [
        [x - w, y - h],
        [x + w, y - h],
        [x + w, y + h],
        [x - w, y + h],
        [x - w, y - h],
      ];
      const geometry = { type: "Polygon", coordinates: [ring] };
      return { type: "Feature", properties: { lv, b, r: 20 }, geometry };
    }),
  ),
});
const live = (c, at, p) => ({
  type: "Feature",
  geometry: { type: "Point", coordinates: at },
  properties: {
    c,
    k: "dome",
    o: "pub",
    name: null,
    added: false,
    moved: false,
    reshaped: false,
    removed: false,
    ...p,
  },
});
const SINCE = {
  type: "FeatureCollection",
  features: [
    live(ADDED, FREE, { added: true, bands: field(FREE) }),
    live(MOVED, TO, { moved: true, from: FROM, bands: field(TO) }),
    live(GONE, WAS, { removed: true }),
  ],
};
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
  places: { total: 0, rows: [] },
};

const hook = (name) => `[data-go='${name}']`;
const press = (page, selector) => {
  const e = page.locator(selector).first();
  return device === "phone" ? e.tap({ timeout: 15000 }) : e.click({ timeout: 15000 });
};

async function visit(browser, path, lite) {
  const context = await browser.newContext({
    ...(device === "phone" ? PHONE : WIDE),
    locale: "fr-FR",
    colorScheme: "dark",
  });
  await context.addInitScript((choice) => {
    localStorage.setItem("lacarte.welcome", "1");
    localStorage.setItem("lacarte.leger", choice);
  }, lite);
  const page = await context.newPage();
  const errors = [];
  let since = 0;
  pageErrors(page, (e) => errors.push(e));
  await page.route("**/api/**", (r) => {
    const u = new URL(r.request().url());
    const json = (status, body) =>
      r.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    if (u.pathname === "/api/live") {
      since++;
      return json(200, SINCE);
    }
    if (u.pathname === "/api/search") return json(200, FOUND);
    if (u.pathname === "/api/camera") {
      const id = u.searchParams.get("camera");
      if (id === ADDED) return json(200, camera(id, FREE, { added: true, osm: false }));
      if (id === MOVED) return json(200, camera(id, TO, { moved: true }));
      if (id === GONE) return json(410, { error: "removed" });
      return json(200, camera(id, [2.238582, 48.897281]));
    }
    return json(401, { error: "no_session" });
  });
  await page.goto(`${APP}${path}`);
  await page.waitForSelector(hook("shell.bar"));
  await page.waitForFunction(() => window.__map, null, { timeout: 60000 });
  return { context, page, errors, since: () => since };
}

/** Two seconds without a frame, waited for; then the map says it is loaded. */
async function quiet(page) {
  return page.evaluate(
    ([still, patience]) =>
      new Promise((done) => {
        const m = window.__map;
        const start = performance.now();
        let [last, frames] = [start, 0];
        const drew = () => {
          last = performance.now();
          frames++;
        };
        m.on("render", drew);
        const look = setInterval(() => {
          const now = performance.now();
          const ok = now - last >= still;
          if (!ok && now - start < patience) return;
          clearInterval(look);
          m.off("render", drew);
          done({ ok, loaded: m.loaded(), frames, s: Math.round((now - start) / 100) / 10 });
        }, 50);
      }),
    [QUIET, PATIENCE],
  );
}

const openCommune = (page) =>
  page.waitForFunction(() => window.__go.current() === "commune", null, { timeout: 20000 });
const STATES = [
  ["the map alone, from afar", `#7/${COURBEVOIE[1]}/${COURBEVOIE[0]}`],
  ["the map alone, over the streets", `#13/${COURBEVOIE[1]}/${COURBEVOIE[0]}`],
  ["a commune by its link", "?insee=92026", openCommune],
  [
    "a commune by a click",
    `#12.4/${COURBEVOIE[1]}/${COURBEVOIE[0]}`,
    async (page) => {
      await page.waitForFunction(() => window.__map.loaded(), null, { timeout: 60000 });
      const at = () =>
        page.evaluate((ll) => {
          const box = window.__map.getCanvas().getBoundingClientRect();
          const p = window.__map.project(ll);
          return [box.left + p.x, box.top + p.y];
        }, COURBEVOIE);
      if (device === "phone") {
        // The first tap names it, its bar opens it.
        await page.touchscreen.tap(...(await at()));
        await page.locator(hook("map.aimed-open")).tap({ timeout: 15000 });
      } else await page.mouse.click(...(await at()));
      await openCommune(page);
    },
  ],
  [
    "a commune by the search",
    `#13/${COURBEVOIE[1]}/${COURBEVOIE[0]}`,
    async (page) => {
      if (device === "phone") {
        await press(page, hook("shell.menu"));
        await press(page, hook("shell.menu.search"));
      } else await press(page, hook("shell.search"));
      await page.locator(hook("search.input")).fill("courbevoie");
      await page.locator(hook("search.row"), { hasText: "Courbevoie" }).first().waitFor();
      await page.keyboard.press("Enter");
      await openCommune(page);
    },
  ],
  ["a département", "?dep=92"],
  ["a camera's sheet", `?cam=${CAM}#17.6/48.897281/2.238582`],
  ["a filter, over the streets", `?forme=dome#13/${COURBEVOIE[1]}/${COURBEVOIE[0]}`],
  ["a filter, among the cameras", `?forme=dome#16.5/${FREE[1]}/${FREE[0]}`],
  ["a filter, a commune open", "?insee=92026&forme=dome", openCommune],
  ["a camera added since the build, beside it", `#17.6/${FREE[1]}/${FREE[0]}`],
  ["a camera added since the build, its sheet", `?cam=${ADDED}#17.6/${FREE[1]}/${FREE[0]}`],
  ["a camera moved since the build, its sheet", `?cam=${MOVED}#17.6/${TO[1]}/${TO[0]}`],
  ["a camera taken away since the build, its link", `?cam=${GONE}#17.6/${WAS[1]}/${WAS[0]}`],
];

/** The streets drawn for the cameras changed since the build, piece by piece, at rest: those the
 * view meets, and how many lie out of it (a field that leaves the screen keeps there what another
 * level's tiles had: a page opened close never read them). */
const streets = async (page) => {
  await page.waitForFunction(() => window.__map.getSource("live-streets"), null, {
    timeout: 20000,
  });
  await quiet(page);
  return page.evaluate(async () => {
    const drawn = await window.__map.getSource("live-streets").getData();
    const b = window.__map.getBounds();
    const meets = ({ geometry: { coordinates: at } }) => {
      const [xs, ys] = [at.map(([x]) => x), at.map(([, y]) => y)];
      return (
        Math.max(...xs) >= b.getWest() &&
        Math.min(...xs) <= b.getEast() &&
        Math.max(...ys) >= b.getSouth() &&
        Math.min(...ys) <= b.getNorth()
      );
    };
    const said = (f) => `${f.properties.lv} ${JSON.stringify(f.geometry.coordinates)}`;
    const all = drawn.features.map(said);
    return {
      seen: drawn.features.filter(meets).map(said).sort(),
      out: drawn.features.filter((f) => !meets(f)).length,
      twice: all.length - new Set(all).size,
    };
  });
};
/** The tiles from z16 have the sidewalks and cut the streets elsewhere; MapLibre keeps those it has
 * read, and says nothing when they come back. */
async function zooms(browser) {
  const at = (z) => `#${z}/${FREE[1]}/${FREE[0]}`;
  const opened = {};
  for (const z of [15.3, 18]) {
    const { context, page } = await visit(browser, at(z), "non");
    opened[z] = await streets(page);
    await context.close();
  }
  check(
    "a page opened at z18 has more of its streets than at z15",
    opened[18].seen.length > opened[15.3].seen.length && opened[15.3].seen.length > 0,
    `${opened[15.3].seen.length} → ${opened[18].seen.length} pieces`,
  );
  const { context, page, errors } = await visit(browser, at(18), "non");
  await streets(page);
  for (const [z, how] of [
    [15.3, "jumpTo"],
    [18, "jumpTo"],
    [15.3, "easeTo"],
    [18, "easeTo"],
  ]) {
    await page.evaluate(([zoom, move]) => window.__map[move]({ zoom, duration: 600 }), [z, how]);
    const { seen, out, twice } = await streets(page);
    check(
      `an added camera's streets, to z${z} by ${how}: in view, those of a page opened there`,
      seen.join() === opened[z].seen.join() && twice === 0,
      `${seen.length} pieces for ${opened[z].seen.length}; out of view ${out} for ${opened[z].out}, ${twice} twice`,
    );
  }
  check("closer and back: no page error", errors.length === 0, errors.join(" | ").slice(0, 300));
  await context.close();
}

const only = arg("--only", null);
const server = spawn("npx", preview(PORT), { cwd: WEB, stdio: "ignore" });
await served(APP);
const browser = await { chromium, webkit }[engine].launch(launchOptions(engine));
try {
  if (only !== "rest") await zooms(browser);
  for (const lite of only === "zooms" ? [] : ["non", "oui"])
    for (const [name, path, act] of STATES) {
      const what = `${lite === "oui" ? "light" : "whole"}, ${name}: at rest`;
      const { context, page, errors, since } = await visit(browser, path, lite);
      try {
        await act?.(page);
        const r = await quiet(page);
        const seen = `${r.frames} frames, then none for ${QUIET / 1000} s; ${r.s} s, ${since()} live`;
        check(what, r.ok && r.loaded, r.ok ? seen : `still drawing after ${r.s} s, ${r.frames}`);
        if (errors.length) check(`${what}: no page error`, false, errors.join(" | ").slice(0, 300));
      } catch (e) {
        check(what, false, String(e).split("\n")[0]);
      }
      await context.close();
    }
} finally {
  await browser.close();
  server.kill();
}
const failed = checks.filter((ok) => !ok).length;
console.log(failed ? `${failed} FAILED of ${checks.length}` : `${checks.length} checks passed`);
process.exit(failed ? 1 : 0);

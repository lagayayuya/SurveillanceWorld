// Smoke test of lot C's screens (src/go/commune/, src/go/recherche/, src/go/filtres/) on the
// production build of the CI extract, the API simulated (GET /api/area/cameras,
// /api/area/history, /api/search with bench rows): in light and dark, a commune's panel
// (?insee=, G-Commune) named, its figures, the cameras' list filtered by a shape, sorted,
// « les n autres → » asking the next page; its « historique » tab (C-Histo) and its next
// page; a département's panel (?dep=, G-Departement) and its communes; the search (?q=,
// C-Recherche) by keyboard on a wide screen (↓, entrée opens, échap closes), by touch on a
// phone, its late answers and its failure; the filters (?filtres, C-Filtres): « publiques » pressed, counted on the bar, cleared.
// axe-core on each screen, targets 44 px on a phone, no page error. Exits non-zero if a check
// failed.
//   node bench/smoke-territoires.mjs [--browser webkit|chromium] [--port N]
// The gate runs it twice: WebKit on a phone, Chromium on a wide screen.

import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { chromium, devices, webkit } from "playwright";
import { asked } from "./address.mjs";
import { preview, requireTiles, served, WEB } from "./dist.mjs";
import { launchOptions, outWithTextDoubled, pageErrors } from "./ui.mjs";

const args = process.argv.slice(2);
const arg = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
const engine = arg("--browser", "webkit");
const PORT = Number(arg("--port", "4634"));
requireTiles("ci");
const APP = `http://localhost:${PORT}/`;
const AXE = createRequire(import.meta.url).resolve("axe-core/axe.min.js");
const PHONE = { ...devices["iPhone 14"], viewport: { width: 390, height: 844 } };
const WIDE = { viewport: { width: 1440, height: 900 } };
const device = engine === "chromium" ? "wide" : "phone";
const INSEE = "92026";
const DEP = "92";
const AT = [2.2377, 48.8977];

const checks = [];
function check(name, ok, detail = "") {
  checks.push({ name, ok, detail });
  console.log(
    `${ok ? "ok  " : "FAIL"} [${engine} ${device}] ${name}${detail ? ` — ${detail}` : ""}`,
  );
}

// The simulated API: bench rows (no real camera, street or person).
const KINDS = ["fixed", "dome", "ptz"];
const COUNTS = { fixed: 7, dome: 5, ptz: 2 };
const row = (i, kind) => ({
  camera: `n9${String(i).padStart(8, "0")}`,
  name: `Banc ${i}`,
  kind,
  surveyed: { n: i % 7, of: 6 },
  street: "rue du Banc",
  position: [AT[0] + i * 0.0002, AT[1]],
  day: `2026-11-${String((i % 27) + 1).padStart(2, "0")}`,
  rarity: null,
  added: false,
});
function cameras(q) {
  const kind = q.get("kind") || null;
  const page = Number(q.get("page") || 0);
  const matched = kind ? COUNTS[kind] : 14;
  const all = Array.from({ length: matched }, (_, i) => row(i + 1, kind ?? KINDS[i % 3]));
  return {
    area: q.get("dep")
      ? { insee: null, dep: DEP, units: [INSEE] }
      : { insee: INSEE, dep: DEP, units: [INSEE] },
    total: 14,
    counts: COUNTS,
    units: { [INSEE]: 14 },
    // One share full, one of one camera in fourteen, two empty: 43 % of the lines.
    surveyed: {
      n: 36,
      of: 84,
      lines: { position: 14, shape: 12, owner: 9, height: 1, direction: 0, tilt: 0 },
    },
    kind,
    sort: q.get("sort") || "recent",
    matched,
    page,
    per_page: 8,
    rows: all.slice(page * 8, page * 8 + 8),
    todo: { total: 0, rows: [] },
  };
}
function history(q) {
  const before = q.get("before");
  const entry = (i, day) => ({
    what: i % 2 ? "named" : "seen",
    status: "published",
    day,
    by: i % 3 ? (i === 1 ? "ivo" : "rev") : null,
    ...(i === 1 && { profile: true }),
    camera: { camera: `n9${String(i).padStart(8, "0")}`, name: `Banc ${i}`, position: AT },
    count: 1,
    on_site: i % 2 === 0,
    ...(i % 2 ? { prior: "Banc", value: `Banc ${i}` } : {}),
  });
  return before
    ? { area: { insee: INSEE }, history: [entry(9, "2026-10-02")], next: null }
    : {
        area: { insee: INSEE },
        history: [1, 2, 3].map((i) => entry(i, `2026-12-0${i}`)),
        next: "2026-11-01",
      };
}
const SEARCH = {
  departements: {
    total: 1,
    rows: [{ dep: DEP, name: "Hauts-de-Seine", cameras: 94, match: null }],
  },
  communes: {
    total: 1,
    rows: [
      {
        insee: INSEE,
        name: "Courbevoie",
        dep: DEP,
        dep_name: null,
        population: null,
        cameras: null,
        parent: null,
        match: [0, 4],
      },
    ],
  },
  cameras: {
    total: 1,
    rows: [{ ...row(1, "dome"), name: "Cour du banc", insee: INSEE, commune: "Courbevoie" }],
  },
  places: { total: 0, rows: [] },
};

const none = { total: 0, rows: [] };
const NOTHING = { departements: none, communes: none, cameras: none, places: none };
/** A street of the build, as the search finds it. */
const PLACE = {
  ...NOTHING,
  places: {
    total: 1,
    rows: [
      {
        name: "Rue du Banc",
        insee: INSEE,
        commune: "Courbevoie",
        position: [AT[0] + 0.012, AT[1] + 0.004],
        cameras: 3,
        match: [0, 11],
      },
    ],
  },
};
/** More than the dialog shows: 45 communes and 45 cameras, `limit` rows of each at once. */
const LONG = (limit) => ({
  ...NOTHING,
  communes: {
    total: 45,
    rows: Array.from({ length: Math.min(limit, 45) }, (_, i) => ({
      ...SEARCH.communes.rows[0],
      insee: `920${String(i + 10).padStart(2, "0")}`,
      name: `Longue ${i}`,
    })),
  },
  cameras: {
    total: 45,
    rows: Array.from({ length: Math.min(limit, 45) }, (_, i) => ({
      ...SEARCH.cameras.rows[0],
      camera: `n${i + 1}`,
      name: `Longue vue ${i}`,
    })),
  },
});
/** What the simulated search does next: out of reach, or this slow (ms). */
const searchState = { down: false, wait: 0 };

/** The filters at zoom `z`: typed letter by letter, the operator's name stays whole in its field;
 * a chip pressed by the keyboard keeps it; and no press moves a control, at any frame after it. */
async function underTheFinger(z) {
  const { context, page } = await visit(`?filtres&mode=clair#${z}/${AT[1]}/${AT[0]}`, "clair");
  await page.waitForFunction(
    () =>
      window.__map?.loaded() &&
      /\d/.test(document.querySelector("[data-go='filters.count']")?.textContent ?? ""),
    null,
    { timeout: 60000 },
  );
  await page.waitForTimeout(600);
  const pressed = [];
  for (const [what, id] of [
    ["who", "pub"],
    ["kind", "fixed"],
    ["remain", "direction_unknown"],
    ["who", "pub"],
    ["kind", "fixed"],
  ]) {
    const chip = page.locator(`${hook(`filters.${what}`)}[data-id='${id}']`);
    if ((await chip.getAttribute("aria-disabled")) === "true") continue;
    await chip.scrollIntoViewIfNeeded();
    const moved = page.evaluate(
      () =>
        new Promise((done) => {
          const places = () => {
            const top = document.querySelector("#go-filtres > h2").getBoundingClientRect().top;
            const own = document.querySelector("#go-filtres").getBoundingClientRect().top;
            // The legend's title, whose words change, grows where it stands: from its middle.
            const what = "#go-filtres :is(h3:not([data-go='filters.legend-title']), button, input)";
            const all = [...document.querySelectorAll(what)];
            const at = all.map((e) => {
              const r = e.getBoundingClientRect();
              return [r.left, r.top - top];
            });
            // What stands over the title too, the legend at the head of a phone's filters.
            return [[0, top - own], ...at];
          };
          const before = places();
          const end = performance.now() + 900;
          let most = 0;
          const look = () => {
            const now = places();
            if (now.length !== before.length) most = 999;
            else
              now.forEach(([x, y], i) => {
                most = Math.max(most, Math.abs(x - before[i][0]), Math.abs(y - before[i][1]));
              });
            if (performance.now() < end) requestAnimationFrame(look);
            else done(Math.round(most));
          };
          look();
        }),
    );
    await page.waitForTimeout(50);
    await press(chip);
    pressed.push([id, await moved]);
  }
  check(
    `clair: z${z}, a choice in the filters moves nothing under the finger`,
    pressed.length >= 3 && pressed.every(([, px]) => px <= 1),
    JSON.stringify(pressed),
  );
  await press(page.locator(hook("filters.clear")));
  await page.waitForTimeout(500);
  const field = page.locator(hook("filters.operator"));
  await press(field);
  const at = () =>
    page.evaluate(() => {
      const e = document.activeElement;
      return [e.dataset.go ?? e.tagName, e.dataset.id, e.value].filter(Boolean).join(" ");
    });
  await page.keyboard.type("ratp", { delay: 120 });
  await page.waitForTimeout(400);
  const typed = await at();
  for (let i = 0; i < 4; i++) await page.keyboard.press("Backspace", { delay: 80 });
  await page.keyboard.type("sn", { delay: 120 });
  const again = await at();
  check(
    `clair: z${z}, an operator's name typed letter by letter stays whole, the keyboard in its field`,
    typed === "filters.operator ratp" && again === "filters.operator sn",
    JSON.stringify({ typed, again }),
  );
  for (let i = 0; i < 2; i++) await page.keyboard.press("Backspace", { delay: 80 });
  const spaced = [];
  for (const [what, id] of [
    ["who", "priv"],
    ["kind", "dome"],
  ]) {
    await page.locator(`${hook(`filters.${what}`)}[data-id='${id}']`).focus();
    for (let i = 0; i < 2; i++) {
      await page.keyboard.press("Space");
      await page.waitForTimeout(350);
      spaced.push((await at()) === `filters.${what} ${id}`);
    }
  }
  check(
    `clair: z${z}, a filter pressed by the keyboard keeps it`,
    spaced.every(Boolean),
    JSON.stringify(spaced),
  );
  await context.close();
}

/** « voir les 76 987 caméras » on one line, in the middle of its button, at every width. */
async function footLines() {
  const { context, page } = await visit(`?filtres&mode=clair#16/${AT[1]}/${AT[0]}`, "clair");
  await page.waitForSelector(hook("filters.see"), { timeout: 30000 });
  await page.waitForFunction(() => window.__map?.loaded(), null, { timeout: 60000 });
  const off = [];
  for (const width of device === "phone" ? [320, 360, 375, 390, 430] : [601, 768, 900, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    await page.waitForTimeout(250);
    const d = await page.evaluate(() => {
      const see = document.querySelector("[data-go='filters.see']");
      const was = see.textContent;
      see.textContent = "voir les 76 987 caméras";
      const words = document.createRange();
      words.selectNodeContents(see);
      const [w, b] = [words.getBoundingClientRect(), see.getBoundingClientRect()];
      const lines = words.getClientRects().length;
      see.textContent = was;
      return {
        lines,
        beside: Math.round(Math.abs(w.left + w.right - b.left - b.right) / 2),
        room: Math.round(b.width - w.width),
        out: Math.round(b.right - window.innerWidth),
      };
    });
    if (d.lines !== 1 || d.beside > 1 || d.room < 2 || d.out > 0) off.push([width, d]);
  }
  check(
    "clair: the filters' « voir les 76 987 caméras » on one line, centred, at every width",
    off.length === 0,
    JSON.stringify(off),
  );
  for (const width of device === "phone" ? [320, 390] : [768, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    await page.waitForTimeout(250);
    const big = await outWithTextDoubled(page, ".go-filtres-foot");
    check(
      `${width} px, the text alone doubled: the filters' foot on screen`,
      !big.length,
      big.join(),
    );
  }
  await context.close();
}

/** A link that keeps what no chip shows pressed: the bar counts it all the same. Several choices of
 * one question add up. */
async function linksOfAnotherHand() {
  const said = {};
  for (const link of ["qui=pri", "forme=doorbell", "f=gone", "qui=pub&forme=fixed"]) {
    const { context, page } = await visit(
      `?${link}&mode=clair#16/${AT[1]}/${AT[0]}`,
      "clair",
      (p) => p.addInitScript(() => localStorage.setItem("lacarte.welcome", "1")),
    );
    await page.waitForFunction(() => window.__map?.loaded(), null, { timeout: 60000 });
    said[link] = await page.evaluate(
      () =>
        document.querySelector("[data-go='shell.filters']")?.textContent.match(/\d+/)?.[0] ?? null,
    );
    await context.close();
  }
  check(
    "clair: the bar counts what a hand-written link filters, whatever the chips show",
    said["qui=pri"] === "1" &&
      said["forme=doorbell"] === "1" &&
      said["f=gone"] === "1" &&
      said["qui=pub&forme=fixed"] === "2",
    JSON.stringify(said),
  );
}

/** « publiques » alone: the commune under the pointer is said with the share it is painted for. Any
 * other filter takes the colours away, and the borders' green with them. */
async function publicColours() {
  const { context, page } = await visit(
    `?filtres&qui=pub&mode=clair#10.6/${AT[1]}/${AT[0]}`,
    "clair",
  );
  await page.waitForFunction(() => window.__map?.loaded(), null, { timeout: 60000 });
  await page.waitForTimeout(800);
  const over = [];
  for (const [x, y] of [
    [720, 450],
    [700, 440],
    [745, 465],
    [725, 480],
    [690, 470],
  ]) {
    await page.mouse.move(x, y, { steps: 4 });
    await page.waitForTimeout(350);
    over.push(
      await page.evaluate(
        ([x, y]) => {
          const m = window.__map;
          const layers = ["communes", "communes-none", "near", "near-none"];
          const p = m.queryRenderedFeatures([x, y], { layers })[0]?.properties;
          const words = document.querySelector("[data-go='map.legend-over']")?.innerText ?? "";
          const share = /· ([\d,]+)\s%|(aucune)/.exec(words);
          const said = share?.[2] ? "none" : (share?.[1] ?? "?");
          // Rounded down, a tenth under 1 % (go/commune/model.ts shareText).
          const down = (v) =>
            String(v >= 1 ? Math.floor(v) : Math.max(0.1, Math.floor(v * 10) / 10)).replace(
              ".",
              ",",
            );
          const painted = !p ? "?" : p.n_pub > 0 ? down(p.hi_pub) : "none";
          return { nm: p?.nm, painted, said, all: p?.hi };
        },
        [x, y],
      ),
    );
  }
  check(
    "clair: « publiques » alone, a commune is said with the share it is painted for",
    over.every((o) => o.painted === o.said) && over.some((o) => o.painted !== "?"),
    JSON.stringify(over),
  );
  const line = () =>
    page.evaluate(() => {
      const css = getComputedStyle(document.documentElement);
      const hex = (name) => css.getPropertyValue(name).trim();
      const names = { [hex("--map-area-border")]: "border", [hex("--map-area-plain")]: "plain" };
      return names[window.__map.getPaintProperty("communes-line", "line-color")] ?? "other";
    });
  const kept = await line();
  await press(page.locator(`${hook("filters.kind")}[data-id='fixed']`));
  await page.waitForTimeout(400);
  const taken = await line();
  await press(page.locator(hook("filters.clear")));
  await page.waitForTimeout(400);
  check(
    "clair: under a filter that takes their colours, the communes' borders are the ground's, then green again",
    kept === "border" && taken === "plain" && (await line()) === "border",
    JSON.stringify({ kept, taken }),
  );
  await context.close();
}

const atRest = (page) =>
  page.waitForFunction(
    () => {
      const m = window.__map;
      window.__still = m && !m.isMoving() && m.areTilesLoaded() ? (window.__still ?? 0) + 1 : 0;
      return window.__still > 5;
    },
    null,
    { timeout: 60000, polling: "raf" },
  );
/** The open département outlined, and the map at rest on it. */
const framedOn = async (page) => {
  await page.waitForFunction(
    () => {
      const m = window.__map;
      return (
        m?.getLayer("around") && m.getLayoutProperty("deps-selected", "visibility") === "visible"
      );
    },
    null,
    { timeout: 60000 },
  );
  await atRest(page);
};
/** The areas outlined under the mouse, whichever layer draws them. */
const overs = (page) =>
  page.evaluate(() => {
    const m = window.__map;
    const ids = [
      "communes-hover",
      "near-hover",
      "france-hover",
      "around-hover",
      "departements-hover",
    ];
    const shown = ids.filter((id) => m.getLayoutProperty(id, "visibility") !== "none");
    return [
      ...new Set(
        m
          .queryRenderedFeatures({ layers: shown })
          .filter((f) => f.state.over)
          .map((f) => f.properties.c),
      ),
    ];
  });
const namedOver = (page) =>
  page.evaluate(() => document.querySelector("[data-go='area.legend-over'] b")?.textContent ?? "");

/** An open département: inside it one aims at its communes, outside at a whole département, and what
 * the legend names is outlined, it alone. The extract holds one département: opened, it is the
 * inside; Paris opened, whose frame alone is made up, it is the outside. */
async function insideAndOut() {
  const paris = async (page) => {
    await page.route("**/tiles/areas.json", async (r) => {
      const areas = await (await r.fetch()).json();
      const body = JSON.stringify({ ...areas, 75: ["Paris", "75", [2.05, 48.83, 2.16, 48.9]] });
      await r.fulfill({ status: 200, contentType: "application/json", body });
    });
    await page.route("**/data/jeu/places/**", (r) => r.abort());
  };
  for (const [open, aimed, name, opens, before] of [
    [DEP, INSEE, "Courbevoie", `insee=${INSEE}`, null],
    ["75", DEP, "Hauts-de-Seine", `dep=${DEP}`, paris],
  ]) {
    const where = open === DEP ? "inside" : "outside";
    const wrong = [];
    for (const zoom of [7.4, 8.6, 9.8, 11.2]) {
      const { context, page } = await visit(`?dep=${open}&mode=clair`, "clair", before);
      await framedOn(page);
      const at = await page.evaluate(
        ([center, zoom]) => {
          const m = window.__map;
          const panel = document.querySelector("[data-go='shell.panel']").getBoundingClientRect();
          const sheet = panel.width > innerWidth * 0.8;
          const x = (sheet ? innerWidth : panel.left) / 2;
          const y = (sheet ? panel.top : innerHeight) / 2 + 20;
          m.jumpTo({ center, zoom });
          const p = m.project(center);
          m.panBy([p.x - x, p.y - y], { duration: 0 });
          return { x, y };
        },
        [AT, zoom],
      );
      await atRest(page);
      if (device === "wide") {
        await page.mouse.move(at.x + 2, at.y);
        await page.mouse.move(at.x, at.y);
        // Until it is named, or 5 s: then read as it stands.
        for (let i = 0; i < 50 && (await namedOver(page)) !== name; i++)
          await page.waitForTimeout(100);
        const [said, outlined] = [await namedOver(page), await overs(page)];
        if (said !== name || outlined.join() !== aimed)
          wrong.push(`z${zoom}: « ${said} », outlined ${outlined.join() || "nothing"}`);
        await page.mouse.click(at.x, at.y);
      } else await page.touchscreen.tap(at.x, at.y);
      const there = await page
        .waitForFunction((q) => (window.__go?.search() ?? location.search).includes(q), opens, {
          timeout: 5000,
        })
        .then(() => true)
        .catch(() => false);
      if (!there)
        wrong.push(
          `z${zoom}: opens ${await page.evaluate(() => window.__go?.search() ?? location.search)}`,
        );
      await context.close();
    }
    check(
      `clair: ${where} an open département, ${name} is what is named, outlined and opened, at every zoom`,
      wrong.length === 0,
      wrong.join("; "),
    );
  }
}

/** An area opens on its département's small file: the whole country's list of areas (tiles/areas.json,
 * 0.86 MB) is not asked for, by a link, by a click nor by the search. Neither file read, the map
 * stays where it was; once they answer the area is outlined, and framed unless the map was taken
 * elsewhere meanwhile. */
async function ownFrame() {
  const lit = (page, layer) =>
    page.evaluate((id) => {
      const m = window.__map;
      if (!m.getLayer(id) || m.getLayoutProperty(id, "visibility") !== "visible") return "";
      return (m.getFilter(id)?.[2]?.[1] ?? []).join();
    }, layer);
  const outlined = (page, layer, code) =>
    page
      .waitForFunction(
        ([id, code]) => {
          const m = window.__map;
          return (
            m?.getLayer(id) &&
            m.getLayoutProperty(id, "visibility") === "visible" &&
            m.getFilter(id)?.[2]?.[1]?.join() === code
          );
        },
        [layer, code],
        { timeout: 20000 },
      )
      .then(() => true)
      .catch(() => false);
  {
    const lists = [];
    const watch = (page) =>
      page.on("request", (r) => /areas\.json/.test(r.url()) && lists.push(r.url()));
    const { context, page } = await visit(`?insee=${INSEE}&mode=clair`, "clair", watch);
    const link = await outlined(page, "communes-selected", INSEE);
    await atRest(page);
    const zoom = await page.evaluate(() => window.__map.getZoom());
    await page.evaluate((dep) => window.__go.open({ insee: null, dep }), DEP);
    const dep = await outlined(page, "deps-selected", DEP);
    await atRest(page);
    await page.evaluate(() => window.__go.open({ dep: null, q: "" }));
    await page.locator(hook("search.input")).fill("courb");
    await page.waitForTimeout(800);
    check(
      "a commune by its link, its département, the search: the whole list of areas never asked for",
      link && dep && zoom > 11.5 && lists.length === 0,
      JSON.stringify({ link, dep, zoom, lists }),
    );
    await context.close();
  }
  for (const taken of [false, true]) {
    let down = true;
    const cut = async (page) => {
      for (const file of ["**/tiles/areas.json", "**/data/jeu/places/**"])
        await page.route(file, (r) => (down ? r.abort() : r.continue()));
    };
    const { context, page } = await visit(`?insee=${INSEE}&mode=clair`, "clair", cut);
    await page.waitForSelector(hook("area.retry"));
    await atRest(page);
    const before = await lit(page, "communes-selected");
    if (taken) await page.evaluate(() => window.__map.jumpTo({ center: [2.3, 48.93], zoom: 12.4 }));
    await atRest(page);
    const from = await page.evaluate(() => window.__map.getCenter().toArray());
    down = false;
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    const after = await outlined(page, "communes-selected", INSEE);
    await atRest(page);
    const at = await page.evaluate(() => window.__map.getCenter().toArray());
    const off = Math.hypot(at[0] - from[0], at[1] - from[1]);
    check(
      `its files late to come${taken ? ", the map moved meanwhile" : ""}: outlined, ${taken ? "the map left alone" : "framed"}`,
      before === "" && after && (taken ? off < 1e-6 : off > 0.02 && Math.abs(at[0] - AT[0]) < 0.05),
      JSON.stringify({ before, after, at }),
    );
    await context.close();
  }
}

/** Passed over quickly, the communes leave no outline behind them: at each frame the one named is
 * outlined, it alone. */
async function sweptOver() {
  const { context, page } = await visit(`?dep=${DEP}&mode=clair`, "clair");
  await framedOn(page);
  await page.evaluate((center) => window.__map.jumpTo({ center, zoom: 10.6 }), AT);
  await atRest(page);
  const p = await page.evaluate((c) => window.__map.project(c), AT);
  const seen = [];
  const names = new Map();
  for (let i = 0; i < 24; i++) {
    const a = i * 2.4;
    await page.mouse.move(p.x + Math.cos(a) * i * 2.5, p.y + Math.sin(a) * i * 2.5);
    if (i % 3 === 2) await page.evaluate(() => new Promise(requestAnimationFrame));
    const [said, outlined] = [await namedOver(page), await overs(page)];
    if (said && outlined.length === 1) names.set(said, outlined[0]);
    if (outlined.length > 1 || (said === "") !== (outlined.length === 0))
      seen.push(`« ${said} », outlined ${outlined.join() || "nothing"}`);
  }
  check(
    "clair: passed quickly from one commune to the next, the one named is outlined, it alone",
    seen.length === 0 && names.size >= 3 && new Set(names.values()).size === names.size,
    seen.join("; ") || JSON.stringify([...names]),
  );
  await context.close();
}

/** ✕ and Escape close everything, whatever was opened before, and leave the map where it is, to the
 * pixel; Back gives the screen before and its place. What only covers a screen (the filters) gives it
 * back. */
async function closedInPlace() {
  for (const by of device === "phone" ? ["✕"] : ["✕", "Escape"]) {
    const { context, page } = await visit(`?insee=${INSEE}&mode=clair`, "clair");
    await page.waitForSelector(hook("commune.camera"), { timeout: 30000 });
    await atRest(page);
    const place = () =>
      page.evaluate(() => {
        const m = window.__map;
        return { c: m.getCenter().toArray(), z: m.getZoom(), on: window.__go.current() };
      });
    /** How far what was in the middle has gone, px; 1000 more for another zoom (the address rounds
     * it: Back's is within `dz`). */
    const px = (a, dz = 1e-6) =>
      page.evaluate(
        ([a, dz]) => {
          const m = window.__map;
          const [p, box] = [m.project(a.c), m.getContainer()];
          const off = Math.hypot(p.x - box.clientWidth / 2, p.y - box.clientHeight / 2);
          return Math.round(off * 10) / 10 + (Math.abs(a.z - m.getZoom()) > dz ? 1000 : 0);
        },
        [a, dz],
      );
    const close = async () => {
      if (by === "✕") await press(page.locator(hook("shell.close")).first());
      else await page.keyboard.press("Escape");
      await page.waitForTimeout(900);
      await atRest(page);
    };
    const on = async (name) => {
      await page
        .waitForFunction((n) => window.__go.current() === n, name, { timeout: 8000 })
        .catch(() => {});
      await atRest(page);
    };
    // The département, the commune, one of its cameras: three screens, one ✕.
    await page.evaluate((dep) => void window.__go.open({ dep }), DEP);
    await on("departement");
    await page.evaluate((insee) => void window.__go.open({ insee }), INSEE);
    await on("commune");
    await press(page.locator(hook("commune.camera")).first());
    await on("camera");
    const near = await place();
    await close();
    const [bare, moved] = [await place(), await px(near)];
    check(
      `clair: ${by} on a camera opened from a commune, from a département: the bare map, unmoved`,
      bare.on === null &&
        moved < 0.5 &&
        !asked(page.url()).has("insee") &&
        !asked(page.url()).has("dep"),
      `${bare.on}, ${moved} px, ${page.url()}`,
    );
    await page.goBack();
    await on("commune");
    const area = await place();
    await page.goForward();
    await on(null);
    const [again, off] = [await place(), await px(near, 0.006)];
    check(
      `clair: ${by}, then Back and Forward: the commune, then the bare map at its place`,
      area.on === "commune" && again.on === null && off < 12,
      `${area.on}, ${again.on}, ${off} px`,
    );
    await page.goBack();
    await on("commune");
    // The filters cover the commune: closed, it is there again; closed again, nothing is.
    await page.evaluate(() => void window.__go.open({ filtres: "" }));
    await on("filtres");
    // Drawn: before, there is nothing yet to close.
    await page.waitForSelector(hook("filters.kind"));
    const under = await place();
    await close();
    const [back, slid] = [await place(), await px(under)];
    await close();
    const last = await place();
    check(
      `clair: ${by} on the filters over a commune: the commune again, unmoved; then the bare map`,
      back.on === "commune" && slid < 0.5 && last.on === null,
      `${back.on}, ${slid} px, ${last.on}`,
    );
    await context.close();
  }
}

/** The colour the page shows around a point, sRGB: the most common of a small square. */
const seenAt = async (page, { x, y }) => {
  const shot = await page.screenshot({ clip: { x: x - 6, y: y - 6, width: 12, height: 12 } });
  return page.evaluate(async (b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const image = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
    const g = new OffscreenCanvas(image.width, image.height).getContext("2d");
    g.drawImage(image, 0, 0);
    const { data } = g.getImageData(0, 0, image.width, image.height);
    const counts = new Map();
    for (let i = 0; i < data.length; i += 4) {
      const c = [data[i], data[i + 1], data[i + 2]].join();
      counts.set(c, (counts.get(c) ?? 0) + 1);
    }
    return [...counts]
      .sort((a, b) => b[1] - a[1])[0][0]
      .split(",")
      .map(Number);
  }, shot.toString("base64"));
};

/** A point of the map the panels leave free, well inside a commune that is not one of `but`, off the
 * boxes; its code, its name and the colour of its class (null without a camera: hatched). */
const neighbour = (page, but) =>
  page.evaluate((but) => {
    const m = window.__map;
    const panel = document.querySelector("[data-go='shell.panel']").getBoundingClientRect();
    const sheet = panel.width > innerWidth * 0.8;
    const right = panel.width && !sheet ? panel.left : innerWidth;
    const bottom = panel.width && sheet ? panel.top : innerHeight - 40;
    const boxes = [...document.querySelectorAll("[data-go-obstacle]")].map((e) =>
      e.getBoundingClientRect(),
    );
    const at = (x, y) =>
      m.queryRenderedFeatures([x, y], { layers: ["communes-count"] })[0]?.properties;
    for (let y = 80; y < bottom - 30; y += 12)
      for (let x = 30; x < right - 30; x += 12) {
        const p = at(x, y);
        if (!p || but.includes(p.c)) continue;
        if (
          boxes.some(
            (b) => x > b.left - 20 && x < b.right + 20 && y > b.top - 20 && y < b.bottom + 20,
          )
        )
          continue;
        const around = [-14, 14].flatMap((d) => [at(x + d, y), at(x, y + d)]);
        if (!around.every((q) => q?.c === p.c)) continue;
        const g = document.createElement("canvas").getContext("2d");
        g.fillStyle = window.__palette().area[[5, 15, 30, 50].filter((b) => p.hi >= b).length];
        g.fillRect(0, 0, 1, 1);
        const colour = p.n > 0 ? [...g.getImageData(0, 0, 1, 1).data].slice(0, 3) : null;
        return { x, y, c: p.c, nm: p.nm, n: p.n, colour };
      }
    return null;
  }, but);
const apart = (a, b) => Math.max(...a.map((v, i) => Math.abs(v - b[i])));

/** From town to town: the communes around the open one keep their colour, on the image, at whatever
 * zoom it is framed; one click opens the next, no larger than seven tenths of the free map, the zoom
 * going one way only. */
async function townToTown() {
  // The extract's four communes; Courbevoie alone has cameras, so a colour: it starts beside it.
  const from = "92035";
  const { context, page } = await visit(`?insee=${from}&mode=clair`, "clair");
  const bounds = await fetch(`${APP}tiles/areas.json`).then((r) => r.json());
  await page.waitForSelector(hook("area.name"), { timeout: 30000 });
  await atRest(page);
  await page.waitForTimeout(500);
  const wrong = [];
  const been = [from];
  let [coloured, named, inner] = [0, 0, 0];
  for (let i = 0; i < 3; i++) {
    const next = await neighbour(page, been);
    if (!next) {
      wrong.push(`no neighbour in view of ${been.at(-1)}`);
      break;
    }
    const layer = next.colour ? "communes" : "communes-none";
    const [seen, drawn] = [
      await seenAt(page, next),
      await page.evaluate(
        ([p, id, open]) => {
          const m = window.__map;
          const codes = (o) =>
            m.queryRenderedFeatures(o, { layers: [id] }).map((f) => f.properties.c);
          return codes([p.x, p.y]).includes(p.c) && !codes(undefined).includes(open);
        },
        [next, layer, been.at(-1)],
      ),
    ];
    if (!drawn) wrong.push(`${next.nm} has no colour, or ${been.at(-1)}, open, has one`);
    if (next.colour) {
      coloured++;
      if (apart(seen, next.colour) > 14) wrong.push(`${next.nm}: ${seen} for ${next.colour}`);
    }
    await page.evaluate(() => {
      const m = window.__map;
      window.__zooms = [m.getZoom()];
      m.on("render", () => window.__zooms.push(m.getZoom()));
    });
    // What the legend says from one to the next, at every frame.
    await page.evaluate(() => {
      window.__said = new Set();
      const look = () => {
        for (const e of document.querySelectorAll("[data-go='map.legend-note'] .nt > span"))
          if (!e.classList.contains("off")) window.__said.add(e.textContent);
        window.__look = requestAnimationFrame(look);
      };
      look();
    });
    await pressAt(page, next);
    await page
      .waitForFunction(
        (c) => (window.__go?.search() ?? location.search).includes(`insee=${c}`),
        next.c,
        { timeout: 5000 },
      )
      .catch(() => wrong.push(`${next.nm}: not opened`));
    await page.waitForTimeout(400);
    await atRest(page);
    const said = await page.evaluate(() => {
      cancelAnimationFrame(window.__look);
      return [...window.__said].filter((s) => /pour l’ouvrir/.test(s));
    });
    if (said.length) wrong.push(`${next.nm}: meanwhile the legend says « ${said} »`);
    await page.waitForTimeout(300);
    const names = await namesAround(page, [next.c]);
    wrong.push(...names.wrong.map((w) => `on ${next.nm}: ${w}`));
    named += names.ours;
    inner += names.inside;
    const { back, fills } = await page.evaluate(([w, s, e, n]) => {
      const zs = window.__zooms;
      const way = Math.sign(zs.at(-1) - zs[0]);
      let [far, back] = [zs[0], 0];
      for (const z of zs) {
        back = Math.max(back, (far - z) * way);
        if ((z - far) * way > 0) far = z;
      }
      const m = window.__map;
      const [a, b] = [m.project([w, n]), m.project([e, s])];
      const box = (id) => document.querySelector(`[data-go='${id}']`).getBoundingClientRect();
      const panel = box("shell.panel");
      const sheet = panel.width > innerWidth * 0.8;
      const wide = sheet ? innerWidth : panel.left;
      const high =
        (sheet ? Math.min(panel.top, box("shell.attribution").top) : box("shell.attribution").top) -
        box("shell.bar").bottom;
      return { back, fills: Math.max((b.x - a.x) / wide, (b.y - a.y) / high) };
    }, bounds[next.c][2]);
    if (back > 0.02) wrong.push(`${next.nm}: the zoom goes ${back.toFixed(2)} the other way`);
    if (fills > 0.705) wrong.push(`${next.nm}: ${Math.round(fills * 100)} % of the free map`);
    been.push(next.c);
  }
  // Closed: the basemap's names again, none of ours left.
  await page.locator(hook("shell.close")).click();
  await page.waitForFunction(() => window.__go.current() === null);
  await atRest(page);
  // MapLibre places the names again once those that go have faded.
  await page.waitForTimeout(1000);
  const left = await page.evaluate(() => {
    const m = window.__map;
    const ids = m.getStyle().layers.map((l) => l.id);
    return [
      m.queryRenderedFeatures({ layers: ids.filter((id) => /^(inside-|names-beside)/.test(id)) })
        .length,
      m.getPaintProperty("places_locality", "text-opacity"),
    ].join();
  });
  if (left !== "0,1") wrong.push(`closed: ${left}`);
  check(
    "clair: from town to town: each neighbour in its colour, open at one press, framed at 70 % at most, no zoom out and back",
    wrong.length === 0 && coloured > 0 && named > 0 && inner > 0,
    wrong.join("; ") || `${been.join(" → ")}, ${named} names beside, ${inner} inside`,
  );
  await context.close();
}
/** What the open commune's surroundings say, the map at rest: the areas over a twentieth of the free
 * map without a name of theirs, a name twice, one under a box; the basemap's own still drawn; and
 * the names inside whose place is not. */
const namesAround = (page, open) =>
  page.evaluate((open) => {
    const m = window.__map;
    const box = (id) => document.querySelector(`[data-go='${id}']`).getBoundingClientRect();
    const panel = box("shell.panel");
    const sheet = panel.width > innerWidth * 0.8;
    const [right, bottom] = sheet
      ? [innerWidth, panel.top]
      : [panel.left, box("shell.attribution").top];
    const top = box("shell.bar").bottom;
    const over = [...document.querySelectorAll("[data-go-obstacle]")]
      .map((e) => e.getBoundingClientRect())
      .filter((r) => r.width);
    const hidden = (x, y) =>
      over.some((r) => x > r.left && x < r.right && y > r.top && y < r.bottom);
    const at = (x, y) =>
      m.queryRenderedFeatures([x, y], { layers: ["communes-count"] })[0]?.properties.c;
    const seen = {};
    let all = 0;
    for (let x = 12; x < right; x += 24)
      for (let y = top + 12; y < bottom; y += 24) {
        all++;
        const c = hidden(x, y) ? null : at(x, y);
        if (c && !open.includes(c)) seen[c] = (seen[c] ?? 0) + 1;
      }
    const drawn = (ids) =>
      m.queryRenderedFeatures({ layers: ids.filter((id) => m.getLayer(id)) }).map((f) => ({
        ...f.properties,
        at: m.project(f.geometry.coordinates),
      }));
    const ours = drawn(["names-beside"]);
    const base = ["places_locality", "places_subplace"].flatMap((id) => [id, `${id}-within`]);
    const wrong = [];
    for (const [c, n] of Object.entries(seen))
      if (n / all > 0.05 && !ours.some((o) => o.c === c)) wrong.push(`${c} has no name`);
    if (new Set(ours.map((o) => o.c)).size !== ours.length) wrong.push("a name twice");
    for (const o of ours) {
      if (open.length === 1 && o.c === open[0]) wrong.push(`${o.t}: the open one, as a neighbour`);
      if (hidden(o.at.x, o.at.y) || o.at.x > right || o.at.y > bottom)
        wrong.push(`${o.t} under a box`);
    }
    if (base.some((id) => m.getPaintProperty(id, "text-opacity") !== 0))
      wrong.push("the basemap's names too");
    const inside = drawn(base.map((id) => `inside-${id}`));
    for (const f of inside) {
      const c = at(f.at.x, f.at.y);
      if (c && !open.includes(c)) wrong.push(`${f.name}, inside, stands in ${c}`);
    }
    return { wrong, ours: ours.length, inside: inside.length };
  }, open);

/** A city the map draws by its arrondissements, open whole: each of those outlined, named and opened by
 * a press, at the framing and closer; one edge around them all. The extract has none of the three:
 * its communes take each one's rule in turn (src/arrondissements.ts). */
async function cities() {
  const rules = {
    75056: "^751\\d\\d$",
    69123: "^6938\\d$",
    13055: "^132(0[1-9]|1[0-6])$",
  };
  const units = ["92026", "92035", "92050", "92062"];
  const wrong = [];
  for (const [city, rule] of Object.entries(rules))
    for (const closer of [0, 1.6]) {
      const what = `${city} +${closer}`;
      let told = 0;
      const { context, page } = await visit(`?insee=${city}&mode=clair`, "clair", (p) =>
        p.route("**/assets/*.js", async (route) => {
          const r = await route.fetch();
          const body = await r.text();
          if (body.includes(rule)) told++;
          await route.fulfill({ response: r, body: body.replaceAll(rule, "^920\\d\\d$") });
        }),
      );
      await page.waitForSelector(hook("area.name"), { timeout: 30000 });
      await atRest(page);
      if (!told) wrong.push(`${what}: its rule is not in the code`);
      if (closer) {
        await page.evaluate((z) => {
          const m = window.__map;
          m.jumpTo({ zoom: m.getZoom() + z });
        }, closer);
        await atRest(page);
      }
      await page.waitForTimeout(500);
      const { drawn, edge } = await page.evaluate(() => {
        const m = window.__map;
        const codes = (ids) =>
          m.queryRenderedFeatures({ layers: ids }).map((f) => f.properties.c ?? "edge");
        return {
          drawn: codes(["communes", "communes-none"]),
          edge: codes(["city-selected"]).length,
        };
      });
      if (units.some((c) => drawn.includes(c))) wrong.push(`${what}: a colour over its streets`);
      if (!closer && !edge) wrong.push(`${what}: no edge around it`);
      wrong.push(...(await namesAround(page, units)).wrong.map((w) => `${what}: ${w}`));
      const next = await neighbour(page, ["92026"]);
      if (!next) {
        wrong.push(`${what}: no arrondissement in view`);
        await context.close();
        continue;
      }
      if (device === "wide") {
        await page.mouse.move(next.x + 4, next.y);
        await page.mouse.move(next.x, next.y);
        const said = await page
          .waitForSelector(hook("area.legend-over"), { timeout: 5000 })
          .then((e) => e.innerText())
          .catch(() => "");
        if (!said.toLowerCase().includes(next.nm.toLowerCase()))
          wrong.push(`${what}: ${next.nm} named « ${said} »`);
        if ((await overs(page)).join() !== next.c) wrong.push(`${what}: ${next.nm} not outlined`);
      }
      await pressAt(page, next);
      await page
        .waitForFunction(
          (c) => (window.__go?.search() ?? location.search).includes(`insee=${c}`),
          next.c,
          { timeout: 5000 },
        )
        .catch(() => wrong.push(`${what}: ${next.nm} does not open`));
      await context.close();
    }
  check(
    "clair: Paris, Lyon, Marseille open whole: every arrondissement named, outlined and opened by a press",
    wrong.length === 0,
    wrong.join("; "),
  );
}

/** Out below the communes' own zoom and back: the open commune's streets never leave the memory; no
 * commune open, not one of them is asked for so far out. */
async function outAndBack() {
  const { context, page } = await visit(`?insee=${INSEE}&mode=clair`, "clair");
  const asked = [];
  page.on("request", (r) => {
    if (/streets\.pmtiles/.test(r.url())) asked.push(r.headers().range ?? "");
  });
  await page.waitForSelector(hook("area.name"), { timeout: 30000 });
  await atRest(page);
  const at = (zoom) =>
    page
      .evaluate((z) => window.__map.easeTo({ zoom: z, duration: 200 }), zoom)
      .then(() => page.waitForTimeout(400))
      .then(() => atRest(page))
      .then(() =>
        page.evaluate(
          () => window.__map.querySourceFeatures("streets", { sourceLayer: "portions" }).length,
        ),
      );
  await at(9.5);
  const far = await at(7.6);
  asked.length = 0;
  const back = await at(9.5);
  const again = asked.length;
  await page.locator(hook("shell.close")).click();
  await page.waitForFunction(() => window.__go.current() === null);
  await at(7.6);
  asked.length = 0;
  const bare = await at(9.5);
  check(
    "clair: an open commune's streets stay through a zoom out; none are read out there with none open",
    far > 0 && back > 0 && again === 0 && bare === 0 && asked.length === 0,
    `${far} at z7.6, ${back} back at z9.5, ${again} asked again; none open: ${bare}, ${asked.length} asked`,
  );
  // Closer than the tiles go, after a commune was open: MapLibre draws a line for the size it holds a
  // tile at (2026-12-28: 512 whatever the zoom, a street eight times too wide at z20).
  await page.evaluate((c) => window.__map.jumpTo({ center: c, zoom: 20.2 }), AT);
  await atRest(page);
  const sizes = await page.evaluate(() => {
    const m = window.__map.style.tileManagers.streets;
    return m.getVisibleCoordinates().map((c) => [c.overscaleFactor(), m.getTile(c).tileSize]);
  });
  check(
    "clair: a commune opened then closed, the streets are as wide at z20.2 as on a page just opened",
    sizes.length > 0 && sizes.every(([k, size]) => k > 1 && size === 512 * k),
    JSON.stringify(sizes),
  );
  await context.close();
}
const pressAt = (page, { x, y }) =>
  device === "phone" ? page.touchscreen.tap(x, y) : page.mouse.click(x, y);

/** No panel open, among the streets: the ground opens the commune aimed at, a double press or a drag
 * nothing; on a phone the first tap names it in the bar, the second opens it. */
async function groundOpens() {
  const wrong = [];
  for (const zoom of [12.5, 13.5, 14.6]) {
    const { context, page } = await visit(
      `?mode=clair#${zoom}/${AT[1]}/${AT[0]}`,
      "clair",
      async (p) => p.addInitScript(() => localStorage.setItem("lacarte.welcome", "1")),
    );
    await page.waitForFunction(() => window.__map?.loaded(), null, { timeout: 60000 });
    await atRest(page);
    let at = await neighbour(page, []);
    const search = () => page.evaluate(() => window.__go?.search() ?? location.search);
    if (device === "wide") {
      await page.mouse.dblclick(at.x, at.y);
      await page.waitForTimeout(900);
      if (/insee/.test(await search())) wrong.push(`z${zoom}: a double click opens`);
      await page.goto(`${APP}?mode=clair#${zoom}/${AT[1]}/${AT[0]}`);
      await page.reload();
      await atRest(page);
      await page.mouse.move(at.x, at.y);
      await page.mouse.down();
      await page.mouse.move(at.x + 60, at.y + 40, { steps: 5 });
      await page.mouse.up();
      await page.waitForTimeout(900);
      if (/insee/.test(await search())) wrong.push(`z${zoom}: a drag opens`);
      await atRest(page);
      at = await neighbour(page, []);
      await page.mouse.move(at.x + 4, at.y);
      await page.mouse.move(at.x, at.y);
      const said = await page
        .waitForSelector(hook("map.legend-over"), { timeout: 5000 })
        .then((e) => e.innerText())
        .catch(() => "");
      if (!/· [\d\s]+ caméras?|aucune caméra/.test(said)) wrong.push(`z${zoom}: named « ${said} »`);
      if ((await overs(page)).join() !== at.c)
        wrong.push(`z${zoom}: ${await overs(page)} outlined`);
      await page.mouse.click(at.x, at.y);
    } else {
      await page.touchscreen.tap(at.x, at.y);
      const bar = await page
        .waitForSelector(hook("map.aimed"), { timeout: 5000 })
        .then((e) => e.innerText())
        .catch(() => "");
      const [outlined, there] = [await overs(page), await search()];
      const text = bar.toLowerCase().replace(/\s+/g, " ");
      if (!new RegExp(`^${at.nm.toLowerCase()} · ${at.n} ?ouvrir →$`).test(text))
        wrong.push(`z${zoom}: the bar says « ${text} »`);
      // The board's longest: one line on a phone's width; nothing under the button on the narrowest.
      if (zoom === 13.5)
        for (const [width, lines] of [
          [390, 1],
          [320, 2],
        ]) {
          await page.setViewportSize({ width, height: 844 });
          const r = await page.evaluate(() => {
            const bar = document.querySelector("[data-go='map.aimed']");
            const [name, was] = [bar.querySelector("b"), bar.querySelector("b").textContent];
            name.textContent = "Décines-Charpieu";
            const [words, button] = ["p", "button"].map((s) => bar.querySelector(s));
            const range = document.createRange();
            range.selectNodeContents(words);
            const rects = [...range.getClientRects()];
            const out = {
              high: words.clientHeight,
              gap: button.getBoundingClientRect().left - Math.max(...rects.map((q) => q.right)),
              over: bar.scrollWidth - bar.clientWidth,
            };
            name.textContent = was;
            return out;
          });
          if (r.high > 8 + 22 * lines + 2 || r.gap < 0 || r.over > 0)
            wrong.push(`${width} px: ${JSON.stringify(r)}`);
        }
      await page.setViewportSize({ width: 390, height: 844 });
      await atRest(page);
      if (outlined.join() !== at.c) wrong.push(`z${zoom}: ${outlined} outlined`);
      if (/insee/.test(there)) wrong.push(`z${zoom}: the first tap opens`);
      if (zoom === 13.5)
        await axe(page, "clair: the bar of the commune aimed at", hook("map.aimed"));
      // The bar comes at once now: a second tap, and not the second half of a double one.
      if (zoom === 12.5) await page.waitForTimeout(600);
      if (zoom === 12.5) await page.touchscreen.tap(at.x, at.y);
      else await page.locator(hook("map.aimed-open")).tap();
    }
    const opened = await page
      .waitForFunction(
        (c) => (window.__go?.search() ?? location.search).includes(`insee=${c}`),
        at.c,
        { timeout: 5000 },
      )
      .then(() => true)
      .catch(() => false);
    if (!opened) wrong.push(`z${zoom}: ${at.nm} not opened, ${await search()}`);
    if (await page.locator(hook("map.aimed")).count()) wrong.push(`z${zoom}: the bar is left`);
    await context.close();
  }
  check(
    device === "phone"
      ? "clair: no panel, among the streets: a tap names the commune, a second or the bar opens it"
      : "clair: no panel, among the streets: a click opens the commune aimed at, a double one or a drag nothing",
    wrong.length === 0,
    wrong.join("; "),
  );
}

/** What the cameras that colour no street film, from z11.5 to z15 (go/streetless.ts): the pieces of
 * way in their field, a dot for one with none, those of the build's file in the estimate chosen, less the
 * ones the living layer takes away or moves, plus where it has them now; the ways under
 * the build's streets and the names. A click on a dot opens its camera, elsewhere the ground. The
 * ways the map does not measure (go/lanes.ts) are drawn with them, past z15 too. */
async function camerasAlone() {
  const file = await (await fetch(`${APP}data/jeu/places/streetless.json`)).json();
  const wrong = [];
  let [id, x, y] = [0, 0, 0];
  const all = file.id.map((code, i) => {
    if (typeof code === "number") id += code;
    x += file.x[i];
    y += file.y[i];
    return {
      id: typeof code === "number" ? `n${id}` : code,
      at: [x / file.scale, y / file.scale],
      dot: file.s[i][0]?.[0] === 0,
      standard: i < file.id.length - file.last && file.s[i].length > 0,
      prudent: (i < file.always || i >= file.id.length - file.last) && file.p[i].length > 0,
    };
  });
  const [gone, moved] = all.filter((d) => d.standard && d.prudent);
  const to = [moved.at[0], moved.at[1] + 0.0015];
  const live = (c, at, p) => ({
    type: "Feature",
    geometry: { type: "Point", coordinates: at },
    properties: { c, k: "dome", added: false, moved: false, reshaped: false, removed: false, ...p },
  });
  // A field of 2 m, no way in it, and one that crosses the ways around.
  const field = ([lon, lat], half) => ({
    type: "FeatureCollection",
    features: [1, 2].map((b) => ({
      type: "Feature",
      properties: { lv: 1, b, r: 9, c: 0 },
      geometry: {
        type: "Polygon",
        coordinates: [
          [
            [lon - half, lat - half],
            [lon + half, lat - half],
            [lon + half, lat + half],
            [lon - half, lat + half],
            [lon - half, lat - half],
          ],
        ],
      },
    })),
  });
  const added = "c0123456789ab";
  const place = [AT[0] - 0.004, AT[1] + 0.003];
  // In a wall under « Standard » (the API says so): nothing there, a dot under « Prudent ».
  const walled = "c0123456789ac";
  const wall = [place[0] - 0.0003, place[1]];
  const answer = {
    type: "FeatureCollection",
    features: [
      live(gone.id, gone.at, { removed: true }),
      live(moved.id, to, { moved: true, from: moved.at, bands: field(to, 0.002) }),
      live(added, place, { added: true, bands: field(place, 0.00002) }),
      live(walled, wall, { added: true, bands: field(wall, 0.00001), unread: [1] }),
    ],
  };
  const { context, page, errors } = await visit(
    `?mode=sombre#13.6/${AT[1]}/${AT[0]}`,
    "sombre",
    async (p) => {
      // Not a first visit: the welcome would stand over the legend and the map.
      await p.addInitScript(() => localStorage.setItem("lacarte.welcome", "1"));
      await p.route("**/api/live?*", (r) =>
        r.fulfill({ contentType: "application/json", body: JSON.stringify(answer) }),
      );
    },
  );
  await page.waitForFunction(() => window.__map?.loaded(), null, { timeout: 60000 });
  /** What the page draws of them: in its sources (a field of 2 m is no point of the screen). */
  const drawn = () =>
    page.evaluate(async () => {
      const m = window.__map;
      const source = m.getSource("streetless");
      if (!source) return { ids: [], dots: [], ways: 0 };
      const { features } = await source.getData();
      const ways = await m.getSource("live-streets")?.getData();
      const of = (type) => [
        ...new Set(features.filter((f) => f.geometry.type === type).map((f) => f.properties.id)),
      ];
      return {
        ids: [...of("LineString"), ...of("Point")].sort(),
        dots: of("Point"),
        ways: ways?.features.length ?? 0,
      };
    });
  const says = async (what, ids) => {
    const want = [...ids].sort().join();
    const start = Date.now();
    let now = await drawn();
    while ((now.ids.join() !== want || !now.ways) && Date.now() - start < 8000) {
      await page.waitForTimeout(100);
      now = await drawn();
    }
    if (now.ids.join() !== want)
      wrong.push(`${what}: ${now.ids.length} cameras, not ${ids.length}`);
    if (!now.ways) wrong.push(`${what}: no way for the camera moved`);
    if (!now.dots.includes(added)) wrong.push(`${what}: no dot for the one added on no way`);
    return now.dots;
  };
  const jump = (zoom) => page.evaluate((z) => window.__map.jumpTo({ zoom: z }), zoom);
  const without = (l) => l.filter((d) => d !== gone && d !== moved).map((d) => d.id);
  const standard = [...without(all.filter((d) => d.standard)), added];
  const dots = await says("Standard", standard);
  const alone = all.filter((d) => d.standard && d.dot && d !== gone && d !== moved);
  if (dots.length !== alone.length + 1) wrong.push(`${dots.length} dots, not ${alone.length + 1}`);
  await jump(14.8);
  await jump(13.6);
  await atRest(page);
  await says("back at z13.6", standard);
  if (device === "wide") {
    if (await page.locator(hook("map.legend-alone")).count()) wrong.push("the legend names a dot");
    await page
      .locator(hook("shell.estimate"))
      .filter({ hasText: /prudent/i })
      .click();
    await says("Prudent", [...without(all.filter((d) => d.prudent)), added, walled]);
    await page
      .locator(hook("shell.estimate"))
      .filter({ hasText: /standard/i })
      .click();
    await says("Standard again", standard);
  }
  // The ways under the build's streets and every name.
  const order = await page.evaluate(() => {
    const m = window.__map;
    const ids = m.getLayersOrder();
    const ours = ids.filter((id) => id.startsWith("streetless"));
    return {
      ours: ours.length,
      round: ours.filter((id) => m.getLayer(id).type === "circle"),
      over: ours.filter((id) => ids.indexOf(id) > ids.indexOf("portions")),
      symbol: ids.findIndex((id) => m.getLayer(id)?.type === "symbol") > ids.indexOf("streetless"),
    };
  });
  const only = (l) => l.join() === "streetless-alone";
  if (order.ours !== 3 || !only(order.round) || !only(order.over) || !order.symbol)
    wrong.push(`the layers: ${JSON.stringify(order)}`);
  // A click on a dot opens its camera.
  const one = { id: added, at: place };
  await page.evaluate((at) => window.__map.jumpTo({ center: at, zoom: 14 }), one.at);
  await atRest(page);
  const p = await page.evaluate((ll) => {
    const m = window.__map;
    const box = m.getCanvas().getBoundingClientRect();
    const q = m.project(ll);
    return { x: box.left + q.x, y: box.top + q.y };
  }, one.at);
  if (device === "phone") await page.touchscreen.tap(p.x, p.y);
  else await page.mouse.click(p.x, p.y);
  await page
    .waitForFunction(
      (id) => new URLSearchParams(window.__go?.search() ?? location.search).get("cam") === id,
      one.id,
      {
        timeout: 5000,
      },
    )
    .catch(() => wrong.push("a click on a dot does not open its camera"));
  // The ways the map does not measure: from afar and close to, less those of a camera removed.
  const lanes = () =>
    page.evaluate(async () => {
      const m = window.__map;
      const { features } = await m.getSource("streetless-lanes").getData();
      const seen = m.queryRenderedFeatures({ layers: ["streetless-lanes"] });
      return { all: features.length, seen: seen.length, at: features[0]?.geometry.coordinates[0] };
    });
  const { at: lane } = await lanes();
  if (!lane) wrong.push("no way the map does not measure");
  for (const zoom of lane ? [13, 14.9, 15.1, 17] : []) {
    await page.evaluate(([c, z]) => window.__map.jumpTo({ center: c, zoom: z }), [lane, zoom]);
    await atRest(page);
    if (!(await lanes()).seen) wrong.push(`z${zoom}: no way the map does not measure is drawn`);
  }
  if (errors.length) wrong.push(errors.join(" | "));
  await context.close();
  check(
    "sombre: from z11.5 to z15 a camera that colours no street has the ways in its field, or a dot when there is none, in the estimate chosen; one removed has none, one moved or added its own; the ways the map does not measure too, past z15",
    wrong.length === 0,
    wrong.join("; ") || `${all.length} in the file, ${file.always} in both`,
  );
}

/** The small files the map draws from (go/data.ts), missing, cut or without their fields: the map keeps
 * what it had, says that some of it does not come, asks again by itself, and « réessayer » asks at
 * once. Never a class nor a « 0 » in the legend for what is not drawn, nor « Chargement » for ever. */
async function filesLost() {
  const wrong = [];
  const BAD = {
    404: (r) => r.fulfill({ status: 404, body: "" }),
    503: (r) => r.fulfill({ status: 503, body: "" }),
    cut: (r) => r.abort(),
    half: (r) => r.fulfill({ contentType: "application/json", body: '{"bits":20,"arcs":"ab' }),
    empty: (r) => r.fulfill({ contentType: "application/json", body: "{}" }),
  };
  const states = (page) =>
    page.evaluate(() => {
      const m = window.__map;
      const one = (q) => document.querySelector(q);
      const drawn = (ids) => {
        const layers = ids.filter((id) => m.getLayer(id));
        return layers.length ? m.queryRenderedFeatures({ layers }).length : 0;
      };
      return {
        said: !!one("[data-go='shell.map-reload']")?.checkVisibility(),
        classes: document.querySelectorAll(".go-area-legend .sw").length,
        loading: /Chargement/.test(document.body.innerText),
        country: drawn(["france-land"]),
        coloured: drawn(["france"]),
        deps: drawn(["departements-line"]),
        ground: drawn(["earth"]),
        films: m.getSource("streetless") ? m.querySourceFeatures("streetless").length : 0,
        kept: drawn(["kept-cameras"]),
      };
    });
  const until = (page, name, js, ms = 8000) =>
    page
      .waitForFunction(js, null, { timeout: ms })
      .then(() => true)
      .catch(() => {
        wrong.push(`${name}: not in ${ms} ms`);
        return false;
      });
  const said = `!!document.querySelector("[data-go='shell.map-reload']")?.checkVisibility()`;
  const cases = [
    ...Object.keys(BAD).map((how) => ["france.json", how, `#6.4/${AT[1]}/${AT[0]}`]),
    ["france-public.json", "cut", `?qui=pub#6.4/${AT[1]}/${AT[0]}`],
    ["streetless.json", "404", `#13/${AT[1]}/${AT[0]}`],
    ["positions.json", "cut", `?forme=dome#10/${AT[1]}/${AT[0]}`],
  ];
  for (const [file, how, where] of cases) {
    const name = `${file} ${how}`;
    let [down, asked] = [true, 0];
    const { context, page, errors } = await visit(where, "clair", async (p) => {
      await p.addInitScript(() => localStorage.setItem("lacarte.welcome", "1"));
      await p.route(`**/places/${file}*`, (r) => {
        asked++;
        return down ? BAD[how](r) : r.continue();
      });
    });
    await until(page, `${name}: said`, said, 30000);
    await page.waitForTimeout(700);
    const lost = await states(page);
    if (lost.loading) wrong.push(`${name}: « Chargement » stays`);
    if (/^france/.test(file) && lost.classes) wrong.push(`${name}: ${lost.classes} classes said`);
    if (file === "france.json" && !(lost.deps && lost.ground && !lost.country))
      wrong.push(`${name}: ${JSON.stringify(lost)}`);
    if (file === "streetless.json" && lost.films) wrong.push(`${name}: ${lost.films} drawn`);
    // The map untouched: asked again by itself.
    const before = asked;
    if (how === "503") {
      down = false;
      await until(page, `${name}: back by itself`, `!(${said})`, 12000);
    } else {
      down = false;
      await press(page.locator(hook("shell.map-reload")));
      await until(page, `${name}: « réessayer »`, `!(${said})`, 5000);
    }
    if (asked <= before) wrong.push(`${name}: not asked again`);
    await atRest(page);
    await page.waitForTimeout(400);
    const back = await states(page);
    if (file === "france.json" && (back.deps || back.ground || !back.country))
      wrong.push(`${name}, back: ${JSON.stringify(back)}`);
    if (/^france/.test(file) && (back.classes !== 6 || !back.coloured))
      wrong.push(`${name}, back: ${back.classes} classes, ${back.coloured} drawn`);
    if (file === "streetless.json" && !back.films) wrong.push(`${name}, back: none drawn`);
    if (file === "positions.json" && !back.kept) wrong.push(`${name}, back: no dot kept`);
    if (errors.length) wrong.push(`${name}: ${errors.join(" | ")}`);
    await context.close();
  }
  // The filter that needed it taken off, the map untouched: the notice goes, nothing more is asked.
  for (const [file, where] of [
    ["france-public.json", `?filtres&qui=pub#6.4/${AT[1]}/${AT[0]}`],
    ["positions.json", `?filtres&forme=dome#12/${AT[1]}/${AT[0]}`],
  ]) {
    let asked = 0;
    const { context, page } = await visit(where, "clair", async (p) => {
      await p.addInitScript(() => localStorage.setItem("lacarte.welcome", "1"));
      await p.route(`**/places/${file}*`, (r) => {
        asked++;
        return BAD[503](r);
      });
    });
    await until(page, `${file}, filtered: said`, said, 30000);
    await press(page.locator(hook("filters.clear")));
    await until(page, `${file}, filter off: unsaid`, `!(${said})`, 1500);
    const before = asked;
    await page.waitForTimeout(9000);
    if (asked !== before) wrong.push(`${file}, filter off: asked ${asked - before} times more`);
    await context.close();
  }
  // Late: « Chargement », no class before the colours.
  let go = () => {};
  const held = new Promise((r) => {
    go = r;
  });
  const { context, page } = await visit(`?qui=pub#6.4/${AT[1]}/${AT[0]}`, "clair", async (p) => {
    await p.addInitScript(() => localStorage.setItem("lacarte.welcome", "1"));
    await p.route("**/places/france-public.json*", async (r) => {
      await held;
      return r.continue();
    });
  });
  await until(page, "late", `!!document.querySelector("[data-go='map.legend-coming']")`, 30000);
  if ((await states(page)).classes) wrong.push("late: the classes said before their colours");
  go();
  await until(page, "late, come", `document.querySelectorAll(".go-area-legend .sw").length === 6`);
  await context.close();
  check(
    "clair: a file of the map missing, cut or wrong: what was there stays, it is said, asked again, « réessayer » brings it",
    wrong.length === 0,
    wrong.join("; ") || `${cases.length} cases`,
  );
}

/** From afar, what the board of the country says: « 0 » in the legend as the map draws it, hatched
 * from z8; on a phone the département a tap aims at with « n caméras », the longest name whole on two
 * lines, three at 320 px. */
async function countrySaid() {
  const wrong = [];
  const { context, page } = await visit(`#6.4/${AT[1]}/${AT[0]}`, "clair", async (p) =>
    p.addInitScript(() => localStorage.setItem("lacarte.welcome", "1")),
  );
  await page.waitForFunction(() => window.__map?.loaded(), null, { timeout: 60000 });
  await atRest(page);
  const zero = () =>
    page.evaluate(() => {
      const css = getComputedStyle(document.querySelector(".go-area-legend .q0"));
      const probe = document.createElement("i");
      probe.style.color = window.__map.getPaintProperty("france-land", "fill-color");
      document.body.append(probe);
      const land = getComputedStyle(probe).color;
      probe.remove();
      return css.backgroundImage !== "none" ? "hatched" : css.backgroundColor === land;
    });
  if ((await zero()) !== true) wrong.push(`z6.4: « 0 » is ${await zero()}`);
  if (device === "phone") {
    const at = await page.evaluate((ll) => {
      const p = window.__map.project(ll);
      return { x: p.x, y: p.y + window.__map.getCanvas().getBoundingClientRect().top };
    }, AT);
    await page.touchscreen.tap(at.x, at.y);
    const bar = await page
      .waitForSelector(hook("map.aimed"), { timeout: 5000 })
      .then((e) => e.innerText())
      .catch(() => "");
    if (!/^hauts-de-seine · [\d\s]+ caméras? ?ouvrir →$/i.test(bar.replace(/\s+/g, " ")))
      wrong.push(`the bar says « ${bar} »`);
    for (const [width, lines] of [
      [390, 2],
      [320, 3],
    ]) {
      await page.setViewportSize({ width, height: 844 });
      const r = await page.evaluate(() => {
        const bar = document.querySelector("[data-go='map.aimed']");
        const range = document.createRange();
        // The longest there is.
        bar.querySelector("b").textContent = "Alpes-de-Haute-Provence";
        range.selectNodeContents(bar.querySelector("p"));
        const right = Math.max(...[...range.getClientRects()].map((q) => q.right));
        return {
          high: bar.querySelector("p").clientHeight,
          gap: bar.querySelector("button").getBoundingClientRect().left - right,
          over: bar.scrollWidth - bar.clientWidth,
        };
      });
      if (r.high > 8 + 22 * lines + 2 || r.gap < 0 || r.over > 0)
        wrong.push(`${width} px: ${JSON.stringify(r)}`);
    }
  }
  await page.evaluate(() => window.__map.jumpTo({ zoom: 9 }));
  await atRest(page);
  if ((await zero()) !== "hatched") wrong.push("z9: « 0 » is not hatched");
  await context.close();
  check(
    "clair: from afar « 0 » is said as it is drawn, plain; hatched closer; a phone's bar says « n caméras »",
    wrong.length === 0,
    wrong.join("; "),
  );
}

/** The address says what the map shows, and Back, Forward and the page loaded again give it back
 * (go/router.ts): stopped while it moves, left in flight, loaded again; a link frames its area. */
async function addressTrue() {
  const { context, page } = await visit(`?insee=${INSEE}&mode=clair`, "clair");
  await page.waitForSelector(hook("commune.camera"), { timeout: 30000 });
  const place = () =>
    page.evaluate(() => {
      const c = window.__map.getCenter();
      const now = `#${window.__map.getZoom().toFixed(2)}/${c.lat.toFixed(5)}/${c.lng.toFixed(5)}`;
      return { now, said: location.hash, on: window.__go.current() };
    });
  const on = (name) =>
    page
      .waitForFunction((n) => window.__go.current() === n, name, { timeout: 15000 })
      .catch(() => {});
  /** The map at rest, what it was to do done. */
  const rest = async () => {
    await page.waitForTimeout(900);
    await atRest(page);
  };
  const level = (hash) => Number(hash.slice(1).split("/")[0]);
  await rest();
  const framed = await place();
  // Left in flight by Back: Forward takes the map there again.
  await press(page.locator(hook("commune.camera")).first());
  await on("camera");
  await rest();
  const camera = await place();
  await page.goBack();
  await on("commune");
  await rest();
  await press(page.locator(hook("commune.camera")).first());
  await on("camera");
  await page.goBack();
  await on("commune");
  await rest();
  const before = await place();
  await page.goForward();
  await on("camera");
  await rest();
  const after = await place();
  check(
    "clair: Back at once from a camera, then Forward: the area at its place, the camera framed",
    before.on === "commune" &&
      before.now === framed.now &&
      after.on === "camera" &&
      Math.abs(level(after.now) - level(camera.now)) < 0.05,
    JSON.stringify({ framed, before, camera, after }),
  );
  await page.goBack();
  await on("commune");
  await rest();
  // Out of sight, then the search over it and Back: its place, not its frame.
  await page.evaluate(() => window.__map.jumpTo({ center: [2.19, 48.88], zoom: 15 }));
  await rest();
  const away = await place();
  if (device === "phone") await press(page.locator(hook("shell.menu")).first());
  await press(
    page.locator(hook(device === "phone" ? "shell.menu.search" : "shell.search")).first(),
  );
  await on("recherche");
  await page.goBack();
  await on("commune");
  await rest();
  const back = await place();
  check(
    "clair: an area out of sight, the search over it, Back: where the map was",
    back.on === "commune" && back.now === away.now,
    JSON.stringify({ away, back }),
  );
  await page.reload();
  await on("commune");
  await page.waitForSelector(hook("commune.camera"), { timeout: 30000 });
  await rest();
  const again = await place();
  check(
    "clair: the page loaded again: the same screen, the same place",
    again.on === "commune" && again.now === away.now,
    JSON.stringify({ away, again }),
  );
  const link = await context.newPage();
  await link.goto(page.url());
  // (The bench's answers of the API are the first tab's: the map alone is looked at here.)
  await link.waitForFunction(
    () => window.__map?.queryRenderedFeatures({ layers: ["communes-selected"] }).length,
    null,
    { timeout: 30000 },
  );
  await link.waitForTimeout(900);
  await atRest(link);
  const opened = await link.evaluate(() => location.hash);
  check(
    "clair: its address opened in another tab: the area framed",
    Math.abs(level(opened) - level(framed.now)) < 0.05,
    `${opened} for ${framed.now}`,
  );
  await link.close();
  // Closed while the map zooms: the address says where it has stopped.
  await page.evaluate(() => {
    const canvas = window.__map.getCanvas();
    const at = { clientX: innerWidth / 4, clientY: innerHeight / 4, bubbles: true };
    for (let i = 0; i < 5; i++)
      canvas.dispatchEvent(new WheelEvent("wheel", { ...at, deltaY: 240, cancelable: true }));
  });
  await page.waitForFunction(() => window.__map.isMoving());
  await page.waitForTimeout(60);
  await page.keyboard.press("Escape");
  await rest();
  const stopped = await place();
  check(
    "clair: closed while the wheel turns: the address where the map has stopped",
    stopped.on === null && stopped.said === stopped.now && stopped.now !== away.now,
    JSON.stringify(stopped),
  );
  await context.close();
}

async function visit(path, mode, before = null) {
  const context = await browser.newContext({
    ...(device === "phone" ? PHONE : WIDE),
    colorScheme: mode === "sombre" ? "dark" : "light",
  });
  const page = await context.newPage();
  const errors = [];
  const asked = [];
  pageErrors(page, (e) => errors.push(e));
  const json = (r, status, body) =>
    r.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
  await page.route("**/api/**", async (r) => {
    const u = new URL(r.request().url());
    asked.push(`${u.pathname}${u.search}`);
    if (u.pathname === "/api/area/cameras") return json(r, 200, cameras(u.searchParams));
    if (u.pathname === "/api/area/history") return json(r, 200, history(u.searchParams));
    if (u.pathname === "/api/search") {
      const q = u.searchParams.get("q");
      if (searchState.down) return r.abort();
      if (searchState.wait) await new Promise((done) => setTimeout(done, searchState.wait));
      if (q.startsWith("rue du")) return json(r, 200, PLACE);
      if (q.startsWith("longue")) return json(r, 200, LONG(Number(u.searchParams.get("limit"))));
      return json(r, 200, q.startsWith("cour") || q.startsWith("92") ? SEARCH : NOTHING);
    }
    return json(r, 401, { error: "no_session" });
  });
  if (before) await before(page);
  await page.goto(`${APP}${path}`);
  await page.waitForSelector("[data-go='shell.bar']");
  return { context, page, errors, asked };
}

const hook = (name) => `[data-go='${name}']`;

const gaugeSaid = (page) =>
  page.evaluate(() => {
    const at = (n) => document.querySelector(`[data-go='${n}']`);
    return {
      on: at("area.gauge").querySelectorAll("path.on").length,
      share: at("area.surveyed").innerText.replace(/\s+/g, " ").trim().toLowerCase(),
      label: at("area.gauge").getAttribute("aria-label"),
    };
  });

/** The panel's head (G-Commune): the six informations' gauge, each segment filled to its share
 * with its icon, « 43 % des infos relevées », the name, the count; said in one sentence. */
async function areaHead(page, mode) {
  if (device === "phone") {
    const size = page.viewportSize();
    await page.setViewportSize({ width: 320, height: 640 });
    await page.waitForTimeout(300);
    const narrow = await page.evaluate(() => {
      const panel = document.querySelector("[data-go='shell.panel']").getBoundingClientRect();
      return ["area.gauge", "area.surveyed", "area.listed"].map((n) => {
        const b = document.querySelector(`[data-go='${n}']`).getBoundingClientRect();
        return [Math.round(b.left - panel.left), Math.round(panel.right - b.right)];
      });
    });
    check(
      `${mode}: at 320 px the gauge and its two lines hold in the panel`,
      narrow.every(([l, r]) => l >= 0 && r >= 0),
      JSON.stringify(narrow),
    );
    await page.setViewportSize(size);
    await page.waitForTimeout(300);
  }
  const d = await page.evaluate(() => {
    const panel = document.querySelector("[data-go='shell.panel']");
    const svg = panel.querySelector("[data-go='area.gauge']");
    const chord = (p) => {
      const [a, b] = [p.getPointAtLength(0), p.getPointAtLength(p.getTotalLength())];
      return Math.hypot(a.x - b.x, a.y - b.y);
    };
    const segments = {};
    for (const p of svg.querySelectorAll(":scope > path")) {
      segments[p.dataset.line] ??= { track: 0, filled: 0, ink: null, bed: null };
      const s = segments[p.dataset.line];
      if (p.classList.contains("on")) {
        s.filled = chord(p);
        s.ink = getComputedStyle(p).stroke;
      }
      if (!s.track) s.track = chord(p);
      if (!p.classList.contains("on")) s.bed = getComputedStyle(p).stroke;
    }
    const box = (name) => panel.querySelector(`[data-go='${name}']`).getBoundingClientRect();
    const [gauge, share, name, listed] = [
      "area.gauge",
      "area.surveyed",
      "area.name",
      "area.listed",
    ].map(box);
    const said = (name) =>
      panel.querySelector(`[data-go='${name}']`).innerText.replace(/\s+/g, " ").trim();
    return {
      order: Object.keys(segments),
      parts: Object.values(segments).map((s) => Number((s.filled / s.track).toFixed(2))),
      colours: [
        ...new Set(
          Object.values(segments)
            .flatMap((s) => [s.bed, s.ink])
            .filter(Boolean),
        ),
      ],
      icons: [...svg.querySelectorAll(":scope > svg.k6")].filter(
        (i) => i.getBoundingClientRect().width > 10 && i.querySelector("path, circle"),
      ).length,
      role: svg.getAttribute("role"),
      label: svg.getAttribute("aria-label"),
      pictures: svg.querySelectorAll("[role='img']").length,
      share: said("area.surveyed").toLowerCase(),
      listed: said("area.listed").toLowerCase(),
      stacked: share.top >= gauge.top && name.top >= share.bottom && listed.top >= name.bottom - 1,
      inside:
        gauge.left >= panel.getBoundingClientRect().left - 0.5 &&
        gauge.right <= panel.getBoundingClientRect().right + 0.5,
    };
  });
  check(
    `${mode}: the gauge's six segments, in the sheet's order, each filled to its share, its icon over it`,
    d.order.join() === "position,shape,owner,height,direction,tilt" &&
      d.parts[0] === 1 &&
      Math.abs(d.parts[1] - 12 / 14) < 0.03 &&
      Math.abs(d.parts[2] - 9 / 14) < 0.03 &&
      // One camera in fourteen is seen, none is drawn for none. Under 20 % the small shares are
      // drawn a little long, so that 1 % to 5 % are told apart (go/gauge.ts).
      d.parts[3] > 0.04 &&
      d.parts[3] < 0.16 &&
      d.parts[4] === 0 &&
      d.parts[5] === 0 &&
      d.colours.length === 2 &&
      d.icons === 6 &&
      d.inside,
    JSON.stringify(d),
  );
  check(
    `${mode}: under it « 43 % des infos relevées », then the name, then « 14 caméras répertoriées »`,
    d.share === "43 % des infos relevées" && d.listed === "14 caméras répertoriées" && d.stacked,
    JSON.stringify(d),
  );
  check(
    `${mode}: said in one sentence, not six pictures`,
    d.role === "img" &&
      d.pictures === 0 &&
      d.label ===
        "43\u00a0% des informations relevées\u00a0: position 100\u00a0%, forme 86\u00a0%, propriétaire 64\u00a0%, hauteur 7\u00a0%, direction 0\u00a0%, inclinaison 0\u00a0%",
    JSON.stringify(d.label),
  );
}
const current = (page) => page.evaluate(() => window.__go.current());
const press = (loc) => (device === "phone" ? loc.tap() : loc.click());
/** Whether the page asked the API a path matching `re` (5 s at most). */
async function waitAsked(page, asked, re) {
  for (let i = 0; i < 50 && !asked.some((a) => re.test(a)); i++) await page.waitForTimeout(100);
  return asked.some((a) => re.test(a));
}

async function axe(page, what, sel) {
  await page.addScriptTag({ path: AXE });
  const found = await page.evaluate(async (s) => {
    const r = await window.axe.run(document.querySelector(s), {
      runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] },
    });
    return r.violations.flatMap((v) => v.nodes.map((n) => `${v.id} ${n.target.join(" ")}`));
  }, sel);
  check(`axe WCAG 2.2 A/AA: none in ${what}`, found.length === 0, found.slice(0, 4).join("; "));
}

async function sizes(page, what, sel) {
  if (device !== "phone") return;
  const bad = await page.evaluate((s) => {
    const out = [];
    for (const e of document.querySelector(s).querySelectorAll("a, button, select, summary")) {
      const r = e.getBoundingClientRect();
      // What a finger reaches: a link's own box, or the wider one drawn over it (::after), which
      // takes no room in its line (2026-12-22).
      const over = getComputedStyle(e, "::after");
      const grow = (a, b) =>
        over.position === "absolute"
          ? Math.max(0, -parseFloat(a)) + Math.max(0, -parseFloat(b))
          : 0;
      const w = r.width + grow(over.left, over.right);
      const h = r.height + grow(over.top, over.bottom);
      if (r.height && e.checkVisibility() && Math.min(w, h) < 43.5)
        out.push(
          `${e.dataset.go ?? e.textContent.trim().slice(0, 20)} ${Math.round(r.width)} × ${Math.round(r.height)}`,
        );
    }
    return out;
  }, sel);
  check(`${what}: targets 44 px`, bad.length === 0, bad.join(", "));
}

const server = spawn("npx", preview(PORT), { cwd: WEB, stdio: "ignore" });
await served(APP);
const browser = await (engine === "chromium" ? chromium : webkit).launch(launchOptions(engine));
try {
  for (const mode of ["clair", "sombre"]) {
    // A commune's panel: named, its figures, the list filtered, sorted, paged; its history.
    {
      const { context, page, errors, asked } = await visit(`?insee=${INSEE}&mode=${mode}`, mode);
      const panel = hook("shell.panel");
      await page.waitForSelector(`${panel} ${hook("commune.camera")}`, { timeout: 30000 });
      // Its name comes with the places file; until then « … », never its code.
      const early = await page.textContent(hook("area.name"));
      check(`${mode}: never its code as its name`, !/\d/.test(early ?? ""), early);
      await page.waitForFunction(
        () => document.querySelector("[data-go='area.name']")?.textContent !== "…",
        null,
        { timeout: 30000 },
      );
      const d = await page.evaluate(() => ({
        name: document.querySelector("[data-go='area.name']")?.textContent.trim(),
        figures: Boolean(document.querySelector("[data-go='area.figures']")),
        rows: document.querySelectorAll("[data-go='commune.camera']").length,
        kinds: document.querySelectorAll("[data-go='commune.kind']").length,
        mode: document.documentElement.dataset.mode,
      }));
      check(
        `${mode}: ?insee= opens the commune's panel, named, its figures, 8 cameras, the shapes`,
        d.name === "Courbevoie" && d.figures && d.rows === 8 && d.kinds >= 3,
        JSON.stringify(d),
      );
      await areaHead(page, mode);
      await press(page.locator(`${hook("commune.operators")} > summary`));
      await axe(page, `${mode}: the commune's panel`, panel);
      await sizes(page, `${mode}: the commune's panel`, panel);
      // « les n autres → »: the next page asked, its rows added.
      await press(page.locator(hook("commune.more")));
      const paged = await waitAsked(page, asked, /cameras\?.*page=1/);
      await page.waitForTimeout(300);
      const more = await page.locator(hook("commune.camera")).count();
      check("« les n autres → » asks the next page, its rows added", paged && more === 14, more);
      // A shape pressed: its cameras alone asked; then a sort.
      const shape = page.locator(hook("commune.kind")).nth(1);
      await press(shape);
      const kind = await waitAsked(page, asked, /cameras\?.*kind=/);
      check(
        "a shape pressed asks its cameras alone, pressed",
        kind && (await shape.getAttribute("aria-pressed")) === "true",
        asked.filter((a) => a.includes("kind=")).join(" "),
      );
      await page.locator(hook("commune.sort")).selectOption("rare");
      const sorted = await waitAsked(page, asked, /cameras\?.*sort=rare/);
      check("the sort asks the rarest first", sorted, asked.slice(-1).join(""));
      // « historique »: its entries, then the next page.
      await press(page.locator(hook("area.tab-history")));
      await page
        .waitForSelector(`${hook("area.history")} li`, { timeout: 15000 })
        .catch(() => null);
      const h1 = await page.locator(`${hook("area.history")} li`).count();
      const who = await page.evaluate(() =>
        [...document.querySelectorAll("[data-go='area.history'] li .w > :first-child")].map(
          (e) =>
            `${e.textContent} ${e.hash === undefined ? (getComputedStyle(e).color === getComputedStyle(document.querySelector("[data-go='area.history'] li .w a")).color ? "as a link" : "—") : new URL(e.href).searchParams.get("profil")}`,
        ),
      );
      check(
        `${mode}: the history: a public profile's name a link, a private one's text`,
        JSON.stringify(who) === JSON.stringify(["ivo ivo", "rev —", "anonyme —"]),
        JSON.stringify(who),
      );
      await axe(page, `${mode}: the commune's history`, panel);
      await press(page.locator(hook("area.history-more")));
      const older = await waitAsked(page, asked, /history\?.*before=2026-11-01/);
      check(
        "« historique »: the entries, then the older ones asked",
        h1 > 0 && older,
        `${h1} entries`,
      );
      check(`${mode}: no page error (commune)`, errors.length === 0, errors.join(" | "));
      await context.close();
    }
    // A département's panel: named, its communes.
    {
      const { context, page, errors } = await visit(`?dep=${DEP}&mode=${mode}`, mode);
      const panel = hook("shell.panel");
      const ok = await page
        .waitForSelector(`${panel} ${hook("departement.commune")}`, { timeout: 30000 })
        .then(() => true)
        .catch(() => false);
      const d = await page.evaluate(() => ({
        name: document.querySelector("[data-go='area.name']")?.textContent.trim(),
        communes: document.querySelectorAll("[data-go='departement.commune']").length,
      }));
      check(
        `${mode}: ?dep= opens the département's panel and its communes`,
        ok && Boolean(d.name) && d.communes > 0,
        JSON.stringify(d),
      );
      await axe(page, `${mode}: the département's panel`, panel);
      await sizes(page, `${mode}: the département's panel`, panel);
      check(`${mode}: no page error (département)`, errors.length === 0, errors.join(" | "));
      await context.close();
    }
    // Back from a camera of its list: the panel as it was left, its rows and where it was read;
    // then a street searched from the panel: the map goes there, the panel does not take it back.
    if (mode === "clair") {
      const { context, page } = await visit(`?insee=${INSEE}&mode=${mode}`, mode);
      const rows = page.locator(hook("commune.camera"));
      await rows.first().waitFor({ timeout: 30000 });
      await press(page.locator(hook("commune.more")));
      await page.waitForFunction(
        () => document.querySelectorAll("[data-go='commune.camera']").length === 14,
      );
      const read = () =>
        page.evaluate(() => {
          const all = [...document.querySelectorAll("[data-go='commune.camera']")];
          return {
            n: all.length,
            top: Math.round(all[11]?.getBoundingClientRect().top ?? -1),
            at: all.indexOf(document.activeElement),
          };
        });
      await rows.nth(11).scrollIntoViewIfNeeded();
      await page.waitForTimeout(500);
      const left = await read();
      await press(rows.nth(11));
      await page.waitForFunction(() => window.__go.current() === "camera", null, {
        timeout: 10000,
      });
      await page.waitForTimeout(600);
      // Its sheet read further down, as one does (a long one): the list's place is its own.
      const down = await page.evaluate(() => {
        const body = document.querySelector("[data-go='shell.panel-body']");
        const long = document.createElement("div");
        long.style.height = "2000px";
        body.append(long);
        body.scrollTop = 90;
        return body.scrollTop;
      });
      await page.waitForTimeout(200);
      // Left while the wheel still turns (a trackpad's run on).
      await page.evaluate(() => {
        const body = document.querySelector("[data-go='shell.panel-body']");
        const end = performance.now() + 1500;
        const turn = () => {
          body.dispatchEvent(new WheelEvent("wheel", { bubbles: true, deltaY: 0 }));
          if (performance.now() < end) setTimeout(turn, 2);
        };
        turn();
      });
      await page.goBack();
      await rows.first().waitFor({ timeout: 10000 });
      await page.waitForTimeout(800);
      const back = await read();
      check(
        `${mode}: Back from a camera of the list: as many rows, where it was read, the focus on hers`,
        down > 0 && back.n === 14 && Math.abs(back.top - left.top) <= 2 && back.at === 11,
        JSON.stringify({ left, back, down }),
      );
      // The breadcrumb's addresses, for another tab: each its place, the filters kept, the map
      // where it is now.
      await page.evaluate(() => window.__map.panBy([40, 0], { duration: 0 }));
      await page.waitForTimeout(400);
      const links = page.locator(`${hook("shell.crumbs")} a`);
      const leads = [];
      for (let i = 0; i < (await links.count()); i++) {
        await links.nth(i).focus();
        leads.push(await links.nth(i).getAttribute("href"));
      }
      const hash = await page.evaluate(() => window.location.hash);
      check(
        `${mode}: the breadcrumb's links say where they lead, at the map's place`,
        leads.length === 2 &&
          !/insee|dep/.test(leads[0]) &&
          new RegExp(`^/departement/[a-z-]+-${DEP}\\b`).test(leads[1]) &&
          leads.every((l) => l.endsWith(hash)),
        JSON.stringify({ leads, hash }),
      );
      // An operator of « qui filme ? »: the filters, its cameras alone; the bar's link keeps them.
      const operators = page.locator(`${hook("commune.operators")}`);
      await operators.evaluate((d) => {
        d.open = true;
      });
      const one = operators.locator("ul.who a").first();
      const who = (await one.textContent())?.trim();
      const lead = await one.getAttribute("href");
      await press(one);
      const field = page.locator(hook("filters.operator"));
      await field.waitFor({ timeout: 10000 });
      await page.waitForTimeout(300);
      const q = await page.evaluate(() =>
        new URLSearchParams(window.__go?.search() ?? location.search).get("op"),
      );
      await page.locator(hook("shell.home")).focus();
      const home = await page.locator(hook("shell.home")).getAttribute("href");
      const op = (href) => new URL(href, "http://x/").searchParams.get("op");
      check(
        `${mode}: an operator pressed: the filters with its name, its link and the logo's too`,
        Boolean(who) &&
          (await field.inputValue()) === who &&
          q === who &&
          op(lead) === who &&
          op(home) === who,
        JSON.stringify({ who, q, lead, home }),
      );
      await page.goBack();
      await rows.first().waitFor({ timeout: 10000 });
      await page.waitForFunction(() => window.__map.loaded() && !window.__map.isMoving());
      if (device === "phone") await press(page.locator(hook("shell.menu")));
      await press(
        page.locator(hook(device === "phone" ? "shell.menu.search" : "shell.search")).first(),
      );
      await page.locator(hook("search.input")).fill("rue du banc");
      await page.waitForSelector(hook("search.row"), { timeout: 10000 });
      const href = await page.locator(hook("search.row")).getAttribute("href");
      await press(page.locator(hook("search.row")));
      await page.waitForTimeout(1800);
      const street = await page.evaluate(() => {
        const c = window.__map.getCenter();
        return { zoom: window.__map.getZoom(), at: [c.lng, c.lat], route: window.__go.current() };
      });
      const [lon, lat] = PLACE.places.rows[0].position;
      const there = Math.hypot(street.at[0] - lon, street.at[1] - lat);
      check(
        `${mode}: a street searched from a commune's panel: the map at the street, its link too`,
        Math.abs(street.zoom - 17) < 0.05 &&
          there < 0.003 &&
          street.route === null &&
          (href ?? "").endsWith(`#17/${lat.toFixed(5)}/${lon.toFixed(5)}`),
        JSON.stringify({ street, href }),
      );
      await context.close();
    }
    // The search closed over a camera's sheet, at the keyboard: the focus back on « chercher »,
    // not on the panel that comes back under it (a phone's is in its « ⋯ » menu).
    if (mode === "clair" && device === "wide") {
      const { context, page } = await visit(`?insee=${INSEE}&mode=${mode}`, mode);
      // This bench serves no camera: the sheet it opens says « introuvable », the panel all the same.
      const onSheet = () =>
        page.waitForFunction(() => window.__go.current() === "camera", null, { timeout: 20000 });
      await page.locator(hook("commune.camera")).first().click();
      await onSheet();
      await page.waitForTimeout(500);
      const button = page.locator(hook("shell.search"));
      const focused = () =>
        page.evaluate(() => document.activeElement?.dataset.go ?? document.activeElement?.tagName);
      for (const how of ["Escape", "« échap »"]) {
        await button.focus();
        await page.keyboard.press("Enter");
        await page.waitForSelector(hook("search.input"));
        await page.waitForTimeout(300);
        if (how === "Escape") await page.keyboard.press("Escape");
        else await page.locator(hook("search.close")).press("Enter");
        await onSheet();
        await page.waitForTimeout(500);
        const at = await focused();
        check(
          `the search closed by ${how} over a camera's sheet: the focus back on « chercher »`,
          at === "shell.search",
          at,
        );
      }
      await context.close();
    }
    // « les n autres → » pressed as soon as she is back, the list still being read again: its rows
    // stay once it is.
    if (mode === "clair") {
      let slow = false;
      const { context, page } = await visit(`?insee=${INSEE}&mode=${mode}`, mode, (p) =>
        p.route("**/api/area/cameras*", async (r) => {
          if (slow && !r.request().url().includes("page="))
            await new Promise((done) => setTimeout(done, 2500));
          await r.fallback();
        }),
      );
      const rows = page.locator(hook("commune.camera"));
      await rows.first().waitFor({ timeout: 30000 });
      await press(rows.first());
      await page.waitForFunction(() => window.__go.current() === "camera");
      slow = true;
      await page.goBack();
      await press(page.locator(hook("commune.more")));
      await page.waitForFunction(
        () => document.querySelectorAll("[data-go='commune.camera']").length === 14,
        null,
        { timeout: 10000 },
      );
      await page.waitForTimeout(3000);
      const n = await rows.count();
      check(`${mode}: more rows asked for as the list is read again: they stay`, n === 14, n);
      await context.close();
    }
    // The search: by keyboard on a wide screen, by touch on a phone.
    {
      const { context, page, errors } = await visit(
        `?q=cour&mode=${mode}#14/${AT[1]}/${AT[0]}`,
        mode,
      );
      await page.waitForSelector(hook("search.row"), { timeout: 30000 });
      const rows = await page.locator(hook("search.row")).count();
      await axe(page, `${mode}: the search`, hook("search"));
      await sizes(page, `${mode}: the search`, hook("search"));
      if (device === "wide") {
        await page.locator(hook("search.input")).focus();
        const sel = () =>
          page.evaluate(() =>
            [...document.querySelectorAll("[data-go='search.row']")].findIndex(
              (r) => r.getAttribute("aria-selected") === "true",
            ),
          );
        const first = await sel();
        await page.keyboard.press("ArrowDown");
        const second = await sel();
        await page.keyboard.press("Enter");
        await page.waitForTimeout(800);
        const opened = await current(page);
        const inPanel = await page.evaluate(
          () => document.activeElement?.closest("[data-go='shell.panel']") !== null,
        );
        check(
          `${mode}: the search by keyboard: ↓ moves, entrée opens the commune, the focus in it`,
          rows === 3 && first === 0 && second === 1 && opened === "commune" && inPanel,
          JSON.stringify({ rows, first, second, opened, inPanel }),
        );
        await page.goto(`${APP}?q=cour&mode=${mode}`);
        await page.waitForSelector(hook("search.row"), { timeout: 30000 });
        await page.locator(hook("search.input")).focus();
        await page.keyboard.press("Escape");
        await page.waitForTimeout(500);
        check(
          `${mode}: échap closes the search, the query gone`,
          (await page.locator(hook("search")).count()) === 0 &&
            !(await page.evaluate(() => window.__go?.search() ?? location.search)).includes("q="),
        );
      } else {
        await page.locator(hook("search.row")).nth(1).tap();
        await page.waitForTimeout(800);
        check(
          `${mode}: the search by touch opens the commune`,
          rows === 3 && (await current(page)) === "commune",
          String(await current(page)),
        );
      }
      check(`${mode}: no page error (search)`, errors.length === 0, errors.join(" | "));
      await context.close();
    }
    // The longer lists: the link says how many it opens, and the field keeps the focus; the row the
    // keyboard chose stays in view, a mouse at rest over the list taking nothing back.
    if (mode === "clair" && device === "wide") {
      const { context, page } = await visit(`?q=longue&mode=${mode}#14/${AT[1]}/${AT[0]}`, mode);
      await page.setViewportSize({ width: 1366, height: 657 });
      await page.waitForSelector(hook("search.all"), { timeout: 30000 });
      const said = (await page.locator(hook("search.all")).textContent()).trim();
      await page.locator(hook("search.all")).click();
      await page.waitForFunction(
        () => document.querySelectorAll("[data-go='search.row']").length === 40,
      );
      const at = await page.evaluate(() => document.activeElement?.dataset.go);
      const box = await page.locator(hook("search")).boundingBox();
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      const out = [];
      let last = -1;
      for (let i = 0; i < 24; i++) {
        await page.keyboard.press("ArrowDown");
        const row = await page.evaluate(async () => {
          await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)));
          const e = document.querySelector("[data-go='search.row'][aria-selected='true']");
          const r = e.getBoundingClientRect();
          const under = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
          const ends = [r.top + 2, r.bottom - 2].every((y) =>
            e.contains(document.elementFromPoint(r.left + r.width / 2, y)),
          );
          const field = document.querySelector("[data-go='search.input']");
          const f = field.getBoundingClientRect();
          const lit = [...document.querySelectorAll("[data-go='search.row']")].filter(
            (o) => getComputedStyle(o).boxShadow !== "none",
          ).length;
          return {
            n: Number(e.id.replace("go-search-", "")),
            seen: e.contains(under) && ends,
            field: field === document.elementFromPoint(f.left + 5, f.top + f.height / 2),
            lit,
          };
        });
        if (!row.seen || !row.field || row.lit !== 1 || (i > 0 && row.n !== last + 1))
          out.push(row);
        last = row.n;
      }
      check(
        `${mode}: « n des 90 résultats »: the field keeps the focus, ↓ 24 times, each row chosen in view, alone lit, the field above`,
        said === "40 des 90 résultats →" && at === "search.input" && out.length === 0,
        JSON.stringify({ said, at, out: out.slice(0, 5) }),
      );
      // The wheel over the list: the row that comes under the mouse is the one chosen, in view; back
      // up by the keys to the first one, its group's title shows with it.
      await page.mouse.wheel(0, -400);
      await page.waitForTimeout(500);
      const wheeled = await page.evaluate(
        ([x, y]) => {
          const e = document.querySelector("[data-go='search.row'][aria-selected='true']");
          return e?.contains(document.elementFromPoint(x, y)) ?? false;
        },
        [box.x + box.width / 2, box.y + box.height / 2],
      );
      // One long turn that ends on a group's title: the row after it is chosen, in view.
      const list = await page.locator("#go-search-list").boundingBox();
      await page.mouse.move(list.x + list.width / 2, list.y + 6);
      await page.mouse.wheel(0, 20000);
      await page.waitForTimeout(300);
      await page.mouse.wheel(0, -40000);
      await page.waitForTimeout(500);
      const titled = await page.evaluate(
        ([x, y]) => {
          const box = document.getElementById("go-search-list").getBoundingClientRect();
          const r = document
            .querySelector("[data-go='search.row'][aria-selected='true']")
            .getBoundingClientRect();
          return {
            title: !document.elementFromPoint(x, y)?.closest("[data-go='search.row']"),
            seen: r.top >= box.top && r.bottom <= box.bottom,
          };
        },
        [list.x + list.width / 2, list.y + 6],
      );
      check(
        `${mode}: a turn of the wheel that ends on a group's title: the row chosen is in view`,
        titled.title && titled.seen,
        JSON.stringify(titled),
      );
      await page.keyboard.press("ArrowDown");
      for (let i = 0; i < 40; i++) {
        await page.keyboard.press("ArrowUp");
        const first = await page
          .locator("#go-search-0")
          .getAttribute("aria-selected")
          .catch(() => null);
        if (first === "true") break;
      }
      const top = await page.evaluate(() => document.getElementById("go-search-list").scrollTop);
      check(
        `${mode}: after the wheel the row chosen is the one under the mouse; back to the first, its title shows`,
        wheeled && top === 0,
        JSON.stringify({ wheeled, top }),
      );
      await context.close();
    }
    // Its code is there before its button is pressed: what is typed right after the click is typed
    // in the field, whole, on a slow network too.
    if (mode === "clair" && device === "wide") {
      const { context, page } = await visit(`#14/${AT[1]}/${AT[0]}`, mode, async (page) => {
        await page.addInitScript(() => localStorage.setItem("lacarte.welcome", "1"));
        await page.route("**/assets/recherche-*.js", async (r) => {
          await new Promise((done) => setTimeout(done, 1500));
          await r.continue();
        });
      });
      await page.waitForFunction(() => window.__map?.loaded(), null, { timeout: 60000 });
      const early = await page
        .waitForFunction(
          () =>
            performance
              .getEntriesByType("resource")
              .some((e) => /\/recherche-.*\.js/.test(e.name) && e.responseEnd > 0),
          null,
          { timeout: 15000 },
        )
        .then(
          () => true,
          () => false,
        );
      await page.locator(hook("shell.search")).click();
      await page.waitForTimeout(150);
      await page.keyboard.type("cour");
      const typed = await page.locator(hook("search.input")).inputValue();
      check(
        `${mode}: typed right after the click, whole in the field`,
        early && typed === "cour",
        JSON.stringify({ early, typed }),
      );
      await context.close();
    }
    // The search's answers late, empty, then out of reach: nothing on the screen answers a text
    // that is no longer the one typed.
    if (mode === "clair") {
      const { context, page } = await visit(`?q=cour&mode=${mode}#14/${AT[1]}/${AT[0]}`, mode);
      await page.waitForSelector(hook("search.row"), { timeout: 30000 });
      const lit = await page.evaluate(
        () => getComputedStyle(document.querySelector("[data-go='shell.search']")).backgroundColor,
      );
      const under = await page.locator(`${hook("search.row")} .sb`).allTextContents();
      check(
        "clair: under a result, a number and its unit are not parted at a line's end",
        under.some((s) => /\d\u00a0caméra/.test(s)) &&
          !under.some((s) => /\d (hab\.|caméra)/.test(s)),
        JSON.stringify(under),
      );
      const field = page.locator(hook("search.input"));
      const state = () =>
        page.evaluate(() => ({
          rows: document.querySelectorAll("[data-go='search.row']").length,
          text: document.querySelector("[data-go='search.none']").textContent.trim(),
          keys: document.querySelectorAll("[data-go='search.keys']").length,
          under: Math.round(
            document.querySelector("[data-go='search']").getBoundingClientRect().bottom -
              (document
                .querySelector("[data-go='search.none'] p:last-child")
                ?.getBoundingClientRect().bottom ?? 0),
          ),
          at: document.activeElement?.dataset.go ?? document.activeElement?.tagName,
        }));
      searchState.wait = 1500;
      await field.fill("zzzz");
      await page.waitForTimeout(900);
      const late = await state();
      await page.waitForTimeout(1300);
      const empty = await state();
      searchState.wait = 0;
      searchState.down = true;
      await field.fill("zzz");
      await page.waitForTimeout(700);
      const failed = await state();
      // « réessayer » goes as it is pressed: the keyboard goes back to the field.
      if (device === "wide") {
        await page.locator(hook("search.retry")).focus();
        await page.keyboard.press("Enter");
      } else await page.locator(hook("search.retry")).tap();
      await page.waitForTimeout(700);
      const again = await state();
      searchState.down = false;
      await field.fill("92");
      await page.waitForTimeout(700);
      const back = await state();
      check(
        `${mode}: the search late, empty, out of reach, back: only what answers the text typed`,
        late.rows === 0 &&
          late.text === "recherche…" &&
          empty.text.startsWith("aucun résultat") &&
          failed.rows === 0 &&
          /ne répond pas · réessayer/.test(failed.text) &&
          back.rows === 3 &&
          back.text === "",
        JSON.stringify({ late, empty, failed, back }),
      );
      check(
        `${mode}: no answer: the spelling to check, no key named for an empty list; « réessayer » gives the field back`,
        /orthographe/.test(empty.text) &&
          empty.keys === 0 &&
          empty.under >= 10 &&
          back.keys === 1 &&
          again.at === "search.input" &&
          /réessayer/.test(again.text),
        JSON.stringify({ empty, again }),
      );
      if (device === "wide") {
        check(
          `${mode}: the bar's search button filled while it is open`,
          lit !== "rgba(0, 0, 0, 0)",
          lit,
        );
        // Entrée before the answer: the first row of the answer to come, not of the one shown.
        searchState.wait = 700;
        await field.fill("920");
        await field.press("Enter");
        const early = await current(page);
        await page.waitForTimeout(1500);
        searchState.wait = 0;
        const later = await current(page);
        check(
          `${mode}: entrée pressed before the answer opens its first row when it comes`,
          early === "recherche" && later === "departement",
          JSON.stringify({ early, later }),
        );
      }
      await context.close();
    }
    // The filters: « publiques » pressed, counted on the bar, cleared by « tout effacer ».
    {
      const { context, page, errors } = await visit(
        `?filtres&mode=${mode}#16/${AT[1]}/${AT[0]}`,
        mode,
      );
      await page.waitForSelector(hook("filters.who"), { timeout: 30000 });
      await page.waitForFunction(() => window.__map?.loaded(), null, { timeout: 60000 });
      await axe(page, `${mode}: the filters`, hook("filters"));
      await sizes(page, `${mode}: the filters`, hook("filters"));
      const pub = page.locator(`${hook("filters.who")}[data-id='pub']`);
      await press(pub);
      await page.waitForTimeout(400);
      const pressed = await pub.getAttribute("aria-pressed");
      const label = await page.evaluate(
        () =>
          document.querySelector("[data-go='shell.filters']")?.textContent.trim().toLowerCase() ??
          "",
      );
      await press(page.locator(hook("filters.clear")));
      await page.waitForTimeout(400);
      check(
        `${mode}: « publiques » pressed, « filtres · 1 », « tout effacer » releases it`,
        pressed === "true" &&
          label.includes("1") &&
          (await pub.getAttribute("aria-pressed")) === "false",
        JSON.stringify({ pressed, label }),
      );
      check(`${mode}: no page error (filters)`, errors.length === 0, errors.join(" | "));
      await context.close();
    }
    if (mode === "clair") {
      await underTheFinger(11);
      await underTheFinger(16);
      await footLines();
      await linksOfAnotherHand();
      if (device === "wide") await publicColours();
      await ownFrame();
      await insideAndOut();
      if (device === "wide") await sweptOver();
      await closedInPlace();
      await townToTown();
      await cities();
      await outAndBack();
      await groundOpens();
      await camerasAlone();
      await filesLost();
      await countrySaid();
      await addressTrue();
    }
    // The bare map's legend (V-Accueil's box, go/filtres/legende.ts): below the communes' zoom
    // the départements' colours, the board's title, its classes and its sentence (not the
    // mockup's last one); on a phone at the head of the filters. The classes are the build's five
    // and « 0 ».
    {
      // Not a first visit: the welcome would stand over the button.
      const { context, page, errors } = await visit(`?mode=${mode}#6/46.6/2.4`, mode, (p) =>
        p.addInitScript(() => localStorage.setItem("lacarte.welcome", "1")),
      );
      await page.waitForFunction(() => window.__map?.loaded(), null, { timeout: 60000 });
      {
        if (device === "phone") {
          check(
            `${mode}: no legend nor its button over a phone's map`,
            !(await page.locator(hook("shell.legend")).isVisible()),
          );
          await page.locator(hook("shell.filters")).tap();
        }
        const [box, name, whole] =
          device === "phone"
            ? ["filters.legend-body", "filters.legend-title", "filters.legend"]
            : ["shell.legend-body", "shell.legend-title", "shell.legend"];
        await page.waitForSelector(`${hook(box)} ${hook("map.legend")} .leg li`, {
          timeout: 30000,
        });
        const d = await page.evaluate(
          ([box, name, whole]) => {
            const body = document.querySelector(`[data-go='${box}']`);
            return {
              title: document.querySelector(`[data-go='${name}']`)?.textContent.trim(),
              classes: body.querySelectorAll(".leg li").length,
              swatches: body.querySelectorAll(".leg li .sw").length,
              hint: body.querySelector("[data-go='map.legend-note'] > span")?.textContent.trim(),
              beyond: body.querySelector("[data-go='map.legend-beyond']")?.textContent.trim(),
              info: body.querySelector("details.i > div")?.textContent.trim(),
              shown: document.querySelector(`[data-go='${whole}']`).checkVisibility(),
              finger: matchMedia("(hover: none), (pointer: coarse)").matches,
            };
          },
          [box, name, whole],
        );
        check(
          `${mode}: the bare map's legend at z6: « couleur d’une commune », its classes, what is not there yet, its sentence`,
          d.shown &&
            d.title === "couleur d’une commune" &&
            d.classes === 6 &&
            d.swatches === 6 &&
            d.hint === `${d.finger ? "touchez" : "cliquez sur"} un département pour l’ouvrir` &&
            d.beyond === "outre-mer et pays voisins\u00a0: pas encore" &&
            d.info.startsWith(
              "La part des rues d’une commune dans le champ d’au moins une caméra",
            ) &&
            !/maquette/i.test(d.info),
          JSON.stringify(d),
        );
        await axe(page, `${mode}: the bare map's legend`, hook(whole));
      }
      check(`${mode}: no page error (legend)`, errors.length === 0, errors.join(" | "));
      await context.close();
    }
  }
  // One number per territory: the département's list and its header read the API's counts, as the
  // commune's own panel does.
  {
    const { context, page } = await visit(`?dep=${DEP}`, "clair");
    await page.waitForFunction(
      () => document.querySelector("[data-go='area.count']")?.textContent === "14",
      null,
      { timeout: 30000 },
    );
    const link = page.locator(`${hook("departement.commune")}[href*='${INSEE}']`);
    const row = await link.locator(".c").textContent();
    check("a commune's row in its département says what its own panel says", row === "14", row);
    // Followed by the keyboard, it leaves the keyboard in the panel it opened.
    await link.focus();
    await page.keyboard.press("Enter");
    await page.waitForSelector(hook("commune.camera"), { timeout: 30000 });
    const at = () =>
      page.evaluate(() => {
        const e = document.activeElement;
        return e.dataset.go ?? e.tagName;
      });
    const landed = await at();
    check(
      "a commune opened by the keyboard: the keyboard in its panel",
      landed === "shell.panel",
      landed,
    );
    // The tabs by the arrows, one Tab stop for both.
    await page.locator(hook("area.tab-main")).focus();
    await page.keyboard.press("ArrowRight");
    const on = await at();
    const stops = await page.locator(".go-area [role='tab'][tabindex='0']").count();
    await page.keyboard.press("ArrowLeft");
    check(
      "the tabs: → opens « historique », ← comes back, one Tab stop",
      on === "area.tab-history" && stops === 1 && (await at()) === "area.tab-main",
      `${on} ${stops}`,
    );
    // « carte » of the breadcrumb is the map, not the screen before.
    await press(page.locator(`${hook("shell.crumbs")} a`).first());
    await page.waitForTimeout(500);
    const left = await page.evaluate(() => window.__go?.search() ?? location.search);
    check(
      "the breadcrumb's « carte » after a département: the map",
      (await current(page)) === null && !/insee|dep=/.test(left),
      left,
    );
    await context.close();
  }
  // An API that does not answer: one sentence and « réessayer », never a word repeated in every
  // block; slow, the panel says it is loading; answering again, the blocks come.
  for (const path of [`?insee=${INSEE}`, `?dep=${DEP}`]) {
    let up = false;
    const { context, page } = await visit(path, "sombre", (p) =>
      p.route("**/api/area/cameras*", (r) => (up ? r.fallback() : r.abort())),
    );
    const failed = page.locator(hook("area.failed"));
    await failed.waitFor({ timeout: 30000 });
    const text = (await page.locator(hook("shell.panel")).innerText()).toLowerCase();
    await axe(page, `${path}, no answer`, hook("shell.panel"));
    const lost = await gaugeSaid(page);
    check(
      `${path}: no answer: the gauge empty, no share written, its sentence says it is unknown`,
      lost.on === 0 && lost.share === "" && lost.label === "part des infos relevées inconnue",
      JSON.stringify(lost),
    );
    up = true;
    await press(page.locator(hook("area.retry")));
    await failed.waitFor({ state: "detached", timeout: 10000 }).catch(() => null);
    // The build's count until the API's comes.
    await page
      .waitForFunction((h) => document.querySelector(h)?.textContent === "14", hook("area.count"), {
        timeout: 10000,
      })
      .catch(() => null);
    const count = await page.locator(hook("area.count")).textContent();
    check(
      `${path}: no answer, said once; « réessayer » brings it`,
      !text.includes("non lu") &&
        (text.match(/inconnu/g) ?? []).length <= 1 &&
        (await failed.count()) === 0 &&
        count === "14",
      JSON.stringify({ count, inconnu: text.match(/inconnu/g) }),
    );
    await context.close();
  }
  // The map's tiles that do not come: said over the map once asked for again in vain, whichever
  // archive misses; there again, « réessayer » (or time) brings them and the words go.
  for (const archive of ["admin", "streets"]) {
    let up = false;
    const { context, page } = await visit(`?insee=${INSEE}`, "sombre", (p) =>
      p.route(new RegExp(`/tiles/${archive}\\.pmtiles`), (r) => (up ? r.fallback() : r.abort())),
    );
    const lost = page.locator(hook("shell.map-reload"));
    await lost.waitFor({ timeout: 20000 }).catch(() => null);
    const said = await page.locator(hook("shell.map-lost")).innerText();
    await axe(page, `${archive} missing`, hook("shell.map-lost"));
    up = true;
    if (await lost.count()) await press(lost);
    await lost.waitFor({ state: "detached", timeout: 10000 }).catch(() => null);
    const drawn = await page
      .waitForFunction(
        (id) =>
          window.__map.querySourceFeatures(id, {
            sourceLayer: id === "admin" ? "communes" : "portions",
          }).length,
        archive,
        { timeout: 10000 },
      )
      .then(() => true)
      .catch(() => false);
    check(
      `${archive}'s tiles do not come: said over the map; « réessayer » brings them`,
      /n’arrive pas/.test(said) && (await lost.count()) === 0 && drawn,
      JSON.stringify({ said, drawn }),
    );
    await context.close();
  }
  {
    const { context, page } = await visit(`?insee=${INSEE}`, "clair", (p) =>
      p.route("**/api/area/cameras*", async (r) => {
        await new Promise((ok) => setTimeout(ok, 4000));
        await r.fallback();
      }),
    );
    await page.waitForFunction(
      () => /^[A-ZÀ-Ü]/i.test(document.querySelector("[data-go='area.name']")?.textContent ?? ""),
      null,
      { timeout: 30000 },
    );
    const todo = (await page.locator(hook("commune.todo")).innerText()).toLowerCase();
    const pending = await gaugeSaid(page);
    check(
      "a slow answer: the gauge empty, « … des infos relevées », said « chargement… »",
      pending.on === 0 &&
        pending.share === "… des infos relevées" &&
        pending.label === "chargement…",
      JSON.stringify(pending),
    );
    check(
      "a slow answer: « chargement… », not a failure",
      todo.includes("chargement") && (await page.locator(hook("area.failed")).count()) === 0,
      todo.replace(/\s+/g, " "),
    );
    await context.close();
  }
  // The build's figures against the cameras counted now: a commune whose only cameras were added
  // since (the places file without any), then one whose cameras were all taken off. The panel says
  // one thing: the live count, its owners, its gauge; no rank nor share of the build's.
  for (const since of ["added", "gone"]) {
    const n = since === "added" ? 5 : 0;
    const { context, page, errors } = await visit(`?insee=${INSEE}`, "clair", async (p) => {
      await p.route("**/api/area/cameras*", (r) => {
        const body = cameras(new URL(r.request().url()).searchParams);
        return r.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            ...body,
            total: n,
            matched: n,
            counts: n ? { dome: n } : {},
            units: { [INSEE]: n },
            rows: body.rows.slice(0, n),
            owners: { public: n && 1, private_outdoor: 0, private_indoor: 0, unknown: n && 4 },
            surveyed: {
              n: 3 * n,
              of: 6 * n,
              lines: { position: n, shape: n, owner: n, height: 0, direction: 0, tilt: 0 },
            },
            operators: n ? [["Ville du Banc", 1]] : [],
          }),
        });
      });
      if (since === "added")
        await p.route("**/data/jeu/places/92.json*", async (r) => {
          const file = await (await r.fetch()).json();
          const own = file.communes[INSEE];
          Object.assign(own, { cameras: 0, lines: 0, surveyed: 0, per_1000: 0 });
          own.epci = { kind: "metropole", ...own.epci, rank: 6, of: 36 };
          return r.fulfill({
            status: 200,
            contentType: "application/json",
            body: JSON.stringify(file),
          });
        });
    });
    await page.waitForFunction(
      (n) => document.querySelector("[data-go='area.count']")?.textContent.trim() === String(n),
      n,
      { timeout: 30000 },
    );
    await page.waitForTimeout(2500);
    const d = await page.evaluate(() => {
      const panel = document.querySelector("[data-go='shell.panel']");
      const said = (s) =>
        [...panel.querySelectorAll(s)].map((e) => e.textContent.replace(/\s+/g, " ").trim());
      return {
        figures: said(".g3 b"),
        who: said("[data-go='commune.who'] .lg3 b"),
        gauge: panel.querySelectorAll("path.on").length,
        out: [...panel.querySelectorAll(".g3 > div")].some(
          (e) =>
            e.scrollWidth > e.clientWidth + 1 ||
            e.getBoundingClientRect().right > panel.getBoundingClientRect().right,
        ),
        text: panel.innerText.replace(/\s+/g, " "),
        legend: document.querySelector("[data-go='area.legend-note']")?.textContent ?? "",
        named: said("[data-go='commune.operators'] li"),
        links: [...panel.querySelectorAll(".who a")].map((e) => e.textContent),
      };
    });
    const figures = d.figures.join(" | ").toLowerCase();
    check(
      since === "added"
        ? "a commune of cameras all added since the build: their owners and gauge, « à calculer », « non classée », no rank"
        : "a commune whose cameras were all taken off: zeros, « non classée », « aucune caméra relevée »",
      figures.includes(since === "added" ? "à calculer" : "0 %") &&
        figures.includes("non classée") &&
        !d.out &&
        !/\/ ?36/.test(figures) &&
        (since === "added"
          ? d.who.slice(0, 4).join() === "1,0,0,4" &&
            d.gauge === 3 &&
            d.named.join() === "Ville du Banc1" &&
            !d.links.includes("Ville du Banc")
          : d.who.slice(0, 4).join() === "0,0,0,0" &&
            d.gauge === 0 &&
            /aucune caméra relevée/.test(d.legend)),
      JSON.stringify({ ...d, text: d.text.slice(0, 260) }),
    );
    check("live figures: no page error", errors.length === 0, errors.join(" | "));
    await context.close();
  }
  // « introuvable »: a code absent from the places file (the file read) is the shared screen in
  // the panel, and overseas, which has no file, says that the map does not cover it; the places
  // file not read (offline) is not: the panel stays, « réessayer » in it.
  for (const path of ["?insee=92999", "?dep=92", "?dep=92&down", "?dep=974", "?insee=97411"]) {
    const down = path.includes("down");
    const { context, page, errors } = await visit(path.replace("&down", ""), "clair", (p) =>
      down ? p.route("**/data/jeu/places/**", (r) => r.abort()) : null,
    );
    await page.waitForTimeout(2500);
    const d = await page.evaluate(() => ({
      text: document.querySelector("[data-go='shell.panel'] [data-go='missing.text']")?.textContent,
      panel: Boolean(document.querySelector("[data-go='shell.panel'] [data-go='area.name']")),
      legend: document.querySelector("[data-go='shell.legend']")?.innerText.replace(/\s+/g, " "),
    }));
    const unknown = path === "?insee=92999";
    if (path.includes("=97")) {
      check(
        `${path}: overseas is said not to be on the map`,
        /l’outre-mer n’y est pas/.test(d.text ?? "") && !d.panel,
        JSON.stringify(d),
      );
      await context.close();
      continue;
    }
    check(
      unknown
        ? "an unknown commune: the « introuvable » screen in the panel, « Ce lieu n’est pas sur la carte. »"
        : `a known département${down ? ", its places file unreachable" : ""}: its panel, no « introuvable »`,
      unknown ? d.text === "Ce lieu n’est pas sur la carte." && !d.panel : !d.text && d.panel,
      JSON.stringify(d),
    );
    if (unknown)
      check(
        "an unknown commune: the map's own legend, its code nowhere in it",
        Boolean(d.legend) && !d.legend.includes("92999"),
        d.legend,
      );
    check("introuvable: no page error", errors.length === 0, errors.join(" | "));
    await context.close();
  }
} finally {
  await browser.close();
  server.kill();
}
const failed = checks.filter((c) => !c.ok).length;
console.log(`${checks.length - failed} ok, ${failed} FAIL`);
process.exit(failed ? 1 : 0);

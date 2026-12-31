// Smoke test of the map interactions on the production build (needs the region's tiles and
// basemap in web/public). Exits non-zero if any check failed.
//   node bench/smoke.mjs [--region idf|ci] [--port N]
import { spawn } from "node:child_process";
import { chromium } from "playwright";
import { INDEX, preview, requireTiles, served, WEB } from "./dist.mjs";
import { benchBrowser } from "./ui.mjs";

const args = process.argv.slice(2);
const region = args.includes("--region") ? args[args.indexOf("--region") + 1] : "idf";
requireTiles(region);
const PORT = Number(args.includes("--port") ? args[args.indexOf("--port") + 1] : 4177);
const APP = `http://localhost:${PORT}/`;
// A street with cameras in each region: Châtelet; La Défense for the CI extract.
const STREET = region === "ci" ? [2.2377, 48.8977] : [2.3485, 48.8597];
const checks = [];
// The filters are C-Filtres' panel (go/filtres/, route ?filtres): the bar's « filtres »
// opens it; its choices are buttons pressed (data-go filters.who, filters.kind,
// filters.remain), the operator a field (filters.operator).
const F = {
  who: (id) => `[data-go='filters.who'][data-id='${id}']`,
  remain: (id) => `[data-go='filters.remain'][data-id='${id}']`,
  operator: "[data-go='filters.operator']",
};
/** The filters' panel open (a camera's sheet replaces it), before it is used. */
async function openPanel(page) {
  if (await page.locator("[data-go='filters']").count()) return;
  await page.locator("[data-go='shell.filters']").click();
  await page.waitForSelector(F.who("pub"), { timeout: 15000 });
}

function check(name, ok, detail = "") {
  checks.push({ name, ok, detail });
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
}

// A duration's limit, as smoke-mobile.mjs has it: binding here and in the local gate; with
// BENCH_TIMING=report (CI's shared machines, whose timings vary) measured and printed, over
// the limit a warning in the run's annotations, never a failure. What happened is checked
// either way.
const TIMING_REPORT = process.env.BENCH_TIMING === "report";
function within(name, ms, limit) {
  const ok = ms !== null && ms <= limit;
  if (!TIMING_REPORT) return ok;
  console.log(`time ${name}: ${ms} ms, limit ${limit} ms${ok ? "" : " (over)"}`);
  if (!ok) console.log(`::warning::desktop: ${name} took ${ms} ms (limit ${limit} ms)`);
  return ms !== null;
}

// The estimate the map draws (band index of the style's "bands" filter): 1 Standard, the
// one the map opens on; 2 Prudent.
async function chosenBand(page) {
  const f = JSON.stringify(await page.evaluate(() => window.__map.getFilter("bands")));
  return Number(f.match(/"b"\],(\d)/)?.[1] ?? Number.NaN);
}

// Wait for the map to finish re-rendering (symbol placement is asynchronous).
async function idle(page) {
  await page.evaluate(
    () =>
      new Promise((r) => {
        window.__map.once("idle", r);
        window.__map.triggerRepaint();
        setTimeout(r, 3000);
      }),
  );
  await page.waitForTimeout(400);
}

async function settle(page, view) {
  await page.evaluate(async (v) => {
    const m = window.__map;
    m.jumpTo(v);
    await new Promise((r) => m.once("idle", r));
  }, view);
  await page.waitForTimeout(150);
}

/** Every camera in the loaded tiles, in view and kept by the pictogram layer's filter,
 * against the pictograms actually placed: ids of the missing ones. */
const missingPictos = (page) =>
  page.evaluate(() => {
    const m = window.__map;
    const b = m.getBounds();
    const want = new Set(
      m
        .querySourceFeatures("detail", { sourceLayer: "cameras", filter: m.getFilter("cameras") })
        .filter((f) => b.contains(f.geometry.coordinates))
        .map((f) => f.id),
    );
    const drawn = new Set(m.queryRenderedFeatures({ layers: ["cameras"] }).map((f) => f.id));
    return { want: want.size, missing: [...want].filter((id) => !drawn.has(id)) };
  });

/** The colour of the pictograms other than `focusId` on the uncovered map (one screenshot):
 * the median of the pixels near the theme's colour for them (window.__palette, otherPicto)
 * around each one's centre, and around the middle of each pair of overlapping ones
 * (centres < 14 px apart). */
async function pictoColours(page, focusId) {
  const pts = await page.evaluate((fid) => {
    const m = window.__map;
    const canvas = m.getCanvas();
    const r = canvas.getBoundingClientRect();
    const free = (x, y) =>
      [
        [-8, -8],
        [8, 8],
        [-8, 8],
        [8, -8],
        [0, 0],
      ].every(([dx, dy]) => document.elementFromPoint(x + dx, y + dy) === canvas);
    const seen = new Set();
    return m
      .queryRenderedFeatures({ layers: ["cameras"] })
      .filter((f) => f.id !== fid && !seen.has(f.id) && seen.add(f.id))
      .map((f) => {
        const p = m.project(f.geometry.coordinates);
        return { x: Math.round(p.x + r.left), y: Math.round(p.y + r.top), id: f.id };
      })
      .filter((p) => free(p.x, p.y));
  }, focusId);
  const pairs = [];
  for (let i = 0; i < pts.length; i++)
    for (let j = i + 1; j < pts.length; j++) {
      const d = Math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y);
      if (d > 3 && d < 14)
        pairs.push({
          x: Math.round((pts[i].x + pts[j].x) / 2),
          y: Math.round((pts[i].y + pts[j].y) / 2),
          ids: [pts[i].id, pts[j].id],
        });
    }
  const shot = (await page.screenshot()).toString("base64");
  return page.evaluate(
    async ([png, singles, overlaps, [expected, near]]) => {
      const want = [1, 3, 5].map((i) => Number.parseInt(expected.slice(i, i + 2), 16));
      const bm = await createImageBitmap(
        await (await fetch(`data:image/png;base64,${png}`)).blob(),
      );
      const c = new OffscreenCanvas(bm.width, bm.height);
      const x = c.getContext("2d");
      x.drawImage(bm, 0, 0);
      const img = x.getImageData(0, 0, bm.width, bm.height);
      const colour = (p, half) => {
        const px = [];
        for (let dx = -half; dx <= half; dx++)
          for (let dy = -half; dy <= half; dy++) {
            const i = ((p.y + dy) * img.width + (p.x + dx)) * 4;
            const [r, g, b] = [img.data[i], img.data[i + 1], img.data[i + 2]];
            const d = Math.abs(r - want[0]) + Math.abs(g - want[1]) + Math.abs(b - want[2]);
            if (d < near) px.push([r, g, b]);
          }
        if (!px.length) return null;
        return [0, 1, 2].map((k) => px.map((v) => v[k]).sort((a, b) => a - b)[px.length >> 1]);
      };
      return {
        singles: singles.map((p) => ({ ...p, rgb: colour(p, 4) })).filter((p) => p.rgb),
        overlaps: overlaps.map((p) => ({ ...p, rgb: colour(p, 2) })).filter((p) => p.rgb),
      };
    },
    [shot, pts, pairs, await otherPicto(page)],
  );
}

/** The colour of the other pictograms in focus mode, and how near (sum of the channels'
 * differences) a pixel must be to count: the stickers' dimmed body, 0.45 of the
 * pictogram's colour over the halo (go/stickers.ts goVariantInks), counted closely: around a
 * pair's middle the eyes and lash lines of a sticker blend into its body at their edges
 * (anti-aliasing, not opacity). */
const otherPicto = (page) =>
  page.evaluate(() => {
    const p = window.__palette();
    const rgb = (c) => [1, 3, 5].map((i) => Number.parseInt(c.slice(i, i + 2), 16));
    const [a, b] = [rgb(p.picto), rgb(p.halo)];
    const dim = a.map((v, i) =>
      Math.round(0.45 * v + 0.55 * b[i])
        .toString(16)
        .padStart(2, "0"),
    );
    return [`#${dim.join("")}`, 12];
  });

/** The commune panel's second figure, the share of streets filmed rounded down (G-Commune,
 * go/commune/model.ts streetShare), and the legend's line of the chosen area (« Courbevoie ·
 * 20 % »). */
const AREA_FIGURE = /^(\d+\s%|inconnu)$/;
const AREA_LEGEND = /^.+ · (\d+(,\d)?\s%|aucune caméra relevée)$/;
/** The open area panel holds in its width: nothing scrolls sideways. Run in the page. */
const AREA_FIT = () => {
  const body = document.querySelector("[data-go='area.name']")?.closest(".go-body");
  return {
    sideways: body ? body.scrollWidth - body.clientWidth : -1,
    width: body?.clientWidth ?? 0,
  };
};
/** Whether area `code`'s middle (tiles/areas.json bounds) lies in the map the panels leave
 * free: below the estimate bar, above the sheet on a phone, between the side panels on a
 * wide screen. */
/** The loaded camera nearest the map's centre put at (fx, fy) of the canvas, the map at
 * rest: where it is (page px), and the map's view. The map's moves from then on are kept in
 * window.__moves (smoke-mobile.mjs has its twin). */
async function placeCamera(page, fx, fy) {
  await page.evaluate(
    ([fx, fy]) => {
      const m = window.__map;
      const c = m.getCenter();
      const d = (f) =>
        Math.hypot(f.geometry.coordinates[0] - c.lng, f.geometry.coordinates[1] - c.lat);
      const f = m
        .querySourceFeatures("detail", { sourceLayer: "cameras" })
        .reduce((a, b) => (d(b) < d(a) ? b : a));
      const w = m.getCanvas().clientWidth;
      const h = m.getCanvas().clientHeight;
      m.jumpTo({ center: f.geometry.coordinates });
      m.panBy([w / 2 - w * fx, h / 2 - h * fy], { animate: false });
      window.__placed = f.geometry.coordinates;
    },
    [fx, fy],
  );
  await idle(page);
  await page.evaluate(() => {
    const m = window.__map;
    window.__moves = [];
    if (window.__movesHooked) return;
    window.__movesHooked = true;
    m.on("movestart", () => window.__moves.push(["start", performance.now()]));
    m.on("moveend", () => window.__moves.push(["end", performance.now()]));
  });
  return placedView(page);
}

/** The placed camera's point (page px), the map's view and moves, the sheet's left edge. */
const placedView = (page) =>
  page.evaluate(() => {
    const m = window.__map;
    const r = m.getCanvas().getBoundingClientRect();
    const q = m.project(window.__placed);
    const c = m.getCenter();
    const sheet = document.querySelector("[data-go='shell.panel']");
    const moves = window.__moves ?? [];
    const start = moves.find((e) => e[0] === "start");
    const end = moves.findLast((e) => e[0] === "end");
    return {
      x: q.x + r.left,
      y: q.y + r.top,
      center: [c.lng, c.lat],
      zoom: m.getZoom(),
      starts: moves.filter((e) => e[0] === "start").length,
      ms: start && end ? Math.round(end[1] - start[1]) : null,
      sheetLeft: sheet.hidden ? null : sheet.getBoundingClientRect().left,
      focus: document.body.classList.contains("focus"),
    };
  });

const areaFramed = (page, code) =>
  page.evaluate(async (c) => {
    const m = window.__map;
    const [, , [w, s, e, n]] = (await fetch("/tiles/areas.json").then((r) => r.json()))[c];
    const p = m.project([(w + e) / 2, (s + n) / 2]);
    const r = m.getCanvas().getBoundingClientRect();
    const x = p.x + r.left;
    const y = p.y + r.top;
    const bar = document.querySelector("[data-go='shell.bar']").getBoundingClientRect().bottom;
    const panel = document.querySelector("[data-go='shell.panel']").getBoundingClientRect();
    const phone = panel.width >= r.width - 1;
    const free = phone
      ? y > bar && y < panel.top && x > 0 && x < r.width
      : y > bar && y < r.height && x > 0 && x < panel.left;
    return { free, at: [Math.round(x), Math.round(y)], z: +m.getZoom().toFixed(2) };
  }, code);

const server = spawn("npx", preview(PORT), { cwd: WEB, stdio: "ignore" });
await served(APP);
const browser = benchBrowser(
  await chromium.launch({ args: ["--use-angle=metal", "--ignore-gpu-blocklist"] }),
  true,
);
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(`${APP}#10/48.85/2.35`);
  await page.waitForFunction(() => window.__map?.loaded());

  // Attribution always visible.
  for (const zoom of [8, 14, 18]) {
    await settle(page, { center: STREET, zoom });
    const text = await page.locator("[data-go='shell.attribution']").innerText();
    check(`attribution at z${zoom}`, text.includes("OpenStreetMap") && text.includes("ODbL"));
  }

  // The basemap (self-hosted extract) is drawn under the surveillance layers.
  await settle(page, { center: STREET, zoom: 16 });
  const basemap = await page.evaluate(
    () => window.__map.querySourceFeatures("protomaps", { sourceLayer: "buildings" }).length,
  );
  check("basemap buildings rendered", basemap > 0, `${basemap}`);

  // Who films, below z15: switching to public cameras swaps the aggregate set.
  await settle(page, { center: STREET, zoom: 10 });
  await openPanel(page);
  await page.locator(F.who("pub")).click();
  const filter = await page.evaluate(() => JSON.stringify(window.__map.getFilter("communes")));
  check("public-only switch uses n_pub", filter.includes("n_pub"), filter);
  // Public cameras only is a filter on what is filmed, like the others: at z12 the merged
  // intervals are kept by their filter bits (one shade).
  await settle(page, { center: STREET, zoom: 12 });
  const pubPaint = JSON.stringify(
    await page.evaluate(() => window.__map.getPaintProperty("portions", "line-color")),
  );
  check(
    "public only at z12: a filter on the filmed intervals' bits",
    pubPaint.includes('"fb"') && !pubPaint.includes('"cp'),
    pubPaint.slice(0, 120),
  );
  await page.locator(F.who("pub")).click();

  // Street level: a shape pressed keeps its cameras alone, the panel counts what is in view.
  await settle(page, { center: STREET, zoom: 17 });
  const count = () =>
    page.evaluate(() => window.__map.queryRenderedFeatures({ layers: ["cameras"] }).length);
  const bandsCount = () =>
    page.evaluate(() => window.__map.queryRenderedFeatures({ layers: ["bands"] }).length);
  const bandsBefore = await bandsCount();
  check("observation bands rendered", bandsBefore > 0, `${bandsBefore}`);
  // Only the filmed portions are coloured; segments are grey.
  const portionsDrawn = await page.evaluate(() => ({
    portions: window.__map.queryRenderedFeatures({ layers: ["portions"] }).length,
    grey: window.__map.getPaintProperty("streets", "line-color") === window.__palette().streetNone,
  }));
  check(
    "z17: filmed portions drawn, whole segments grey",
    portionsDrawn.portions > 0 && portionsDrawn.grey,
    JSON.stringify(portionsDrawn),
  );
  // The map's legend at the street level: the three levels, the map's colours (go/filtres/
  // legende.ts; the filters' panel closed, the legend is the map's).
  const levels = await page.evaluate(() =>
    [...document.querySelectorAll("[data-go='map.legend'] .ls")]
      .filter((i) => i.checkVisibility())
      .map((i) => i.parentElement.textContent.trim())
      .join(),
  );
  check(
    "the legend shows the three levels, then the streets no camera films",
    levels === "identifie,reconnaît,détecte,non filmée",
    levels,
  );
  const before = await count();
  // The shape with the fewest cameras in view (a shape with none is greyed, not pressed).
  await openPanel(page);
  const shapes = await page.evaluate(() =>
    [...document.querySelectorAll("[data-go='filters.kind']")]
      .map((b) => ({ id: b.dataset.id, n: Number(b.querySelector("b")?.textContent) || 0 }))
      .filter((k) => k.n > 0)
      .sort((a, b) => a.n - b.n),
  );
  check("panel counts the shapes in view", shapes.length >= 1, JSON.stringify(shapes));
  const name = shapes[0]?.id ?? "";
  const first = page.locator(`[data-go='filters.kind'][data-id='${name}']`);
  await first.click();
  await idle(page);
  const after = await count();
  check(`pressing ${name} keeps its cameras alone`, after < before, `${before} -> ${after}`);
  const bandsAfter = await bandsCount();
  check("…and their bands", bandsAfter < bandsBefore, `${bandsBefore} -> ${bandsAfter}`);
  // Streets follow the filters: a portion is kept iff a camera of another type films it
  // with the chosen estimate or a more certain one (recomputed here from cameras.json).
  await page.waitForFunction(() =>
    JSON.stringify(window.__map.getPaintProperty("portions", "line-color")).includes(
      "feature-state",
    ),
  );
  await idle(page);
  const streetsFiltered = await page.evaluate(
    async ([pressed, est]) => {
      const m = window.__map;
      const t = await fetch("/tiles/cameras.json").then((r) => r.json());
      let kept = 0;
      let out = 0;
      let wrong = 0;
      for (const f of m.queryRenderedFeatures({ layers: ["portions"] })) {
        if (f.id === undefined || !f.properties.cs) continue;
        const want = String(f.properties.cs)
          .split(";")
          .filter(Boolean)
          .map((tok) => Number.parseInt(tok, 36))
          .some((v) => v % 3 <= est && t.kinds[t.k[Math.floor(v / 3)]] === pressed);
        const sel =
          m.getFeatureState({ source: "streets", sourceLayer: f.sourceLayer, id: f.id }).sel ===
          true;
        if (sel !== want) wrong++;
        if (sel) kept++;
        else out++;
      }
      return { kept, out, wrong };
    },
    [name, await chosenBand(page)],
  );
  check(
    "filters mark streets (from z15), as recomputed",
    streetsFiltered.kept > 0 && streetsFiltered.wrong === 0,
    JSON.stringify(streetsFiltered),
  );
  await first.click();
  await idle(page);
  // The panel is patched at each idle (go/dc.ts), never rebuilt: a key keeps the keyboard
  // focus while the map moves and settles again.
  await first.focus();
  const focusKept = await page.evaluate(async () => {
    const before = document.activeElement;
    const m = window.__map;
    for (const dx of [60, -60]) {
      m.panBy([dx, 0], { duration: 0 });
      await new Promise((r) => {
        m.once("idle", r);
        setTimeout(r, 8000);
      });
    }
    return before?.tagName === "BUTTON" && document.activeElement === before;
  });
  check("a key keeps the keyboard focus while the map moves and settles", focusKept);
  const unfiltered = await page.evaluate(() =>
    JSON.stringify(window.__map.getPaintProperty("portions", "line-color")).includes(
      "feature-state",
    ),
  );
  check("no filter: streets as usual", !unfiltered);
  // The panel closed (on the right, it would take the camera clicks below).
  await page.keyboard.press("Escape");
  await page.waitForTimeout(400);
  check("Escape closes the filters", (await page.locator("[data-go='filters']").count()) === 0);

  // Hover highlight, hand cursor and enlarged click target (click 12 px off the icon).
  const target = await page.evaluate(() => {
    const m = window.__map;
    // The camera closest to the centre, away from the filter panel.
    const c = m.project(m.getCenter());
    const pts = m.queryRenderedFeatures({ layers: ["cameras"] }).map((f) => {
      const p = m.project(f.geometry.coordinates);
      return { x: p.x, y: p.y, id: f.id, d: Math.hypot(p.x - c.x, p.y - c.y) };
    });
    return pts.sort((a, b) => a.d - b.d)[0];
  });
  await page.mouse.move(target.x + 12, target.y);
  await page.waitForTimeout(200);
  const state = await page.evaluate(
    (id) => window.__map.getFeatureState({ source: "detail", sourceLayer: "cameras", id }),
    target.id,
  );
  check("hover sets feature-state", state.hover === true);
  const cursor = await page.evaluate(() => window.__map.getCanvas().style.cursor);
  check("hand cursor on hover", cursor === "pointer");
  await page.mouse.click(target.x + 12, target.y);
  await page.waitForTimeout(200);
  check(
    "click opens the sheet",
    await page.locator("[data-go='shell.panel'] [data-go='fiche']").isVisible(),
  );
  await idle(page);
  const fan = await page.evaluate(() => ({
    drawn: window.__map.queryRenderedFeatures({ layers: ["bands-fan"] }).map((f) => f.properties.b),
  }));
  const fanZone = await chosenBand(page);
  check(
    "click outlines the camera for the chosen hypothesis only",
    fan.drawn.length > 0 && fan.drawn.every((b) => b === fanZone),
    JSON.stringify([...new Set(fan.drawn)]),
  );

  // A click on a camera in the part of the map the panels leave free: the map does not move
  // at all; on a camera where the sheet comes: one move, <= 400 ms (DECISIONS 2026-10-06),
  // just enough for its target to be left of the sheet, the zoom kept (DECISIONS
  // 2026-10-18; it used to frame the camera's field).
  await page.keyboard.press("Escape");
  const seen = await placeCamera(page, 0.45, 0.5);
  await page.mouse.click(seen.x, seen.y);
  await page.waitForTimeout(900);
  await idle(page);
  const still = await placedView(page);
  check(
    "click a camera in the free part: the map does not move (no movestart, same centre and zoom)",
    still.focus &&
      still.starts === 0 &&
      still.zoom === seen.zoom &&
      still.center.every((v, i) => Math.abs(v - seen.center[i]) < 1e-9),
    JSON.stringify({ seen, still }),
  );
  await page.keyboard.press("Escape");
  const right = await placeCamera(page, 0.85, 0.5);
  await page.mouse.click(right.x, right.y);
  await page.waitForTimeout(1200);
  await idle(page);
  const freed = await placedView(page);
  check(
    "click a camera where the sheet comes: one move, <= 400 ms, the camera left of the sheet, same zoom",
    freed.focus &&
      freed.starts === 1 &&
      within("click a camera where the sheet comes", freed.ms, 400) &&
      freed.zoom === right.zoom &&
      freed.sheetLeft !== null &&
      freed.x <= freed.sheetLeft - 20 &&
      Math.abs(freed.y - right.y) < 1,
    JSON.stringify({ right, freed }),
  );

  // Focus mode: everything else dimmed, reach written on the outlines, filmed street
  // highlighted; left with Escape and with a click on empty map. No console error.
  const consoleErrors = [];
  // The participation API is not started here (bench/smoke-participate.mjs covers it):
  // its calls fail with the preview proxy's 502, which is not what this test watches.
  const onConsole = (msg) => {
    if (msg.type() === "error" && !msg.location().url.includes("/api/"))
      consoleErrors.push(msg.text());
  };
  page.on("console", onConsole);
  await page.keyboard.press("Escape");
  // A camera filming a street with the standard estimate or a more certain one (portions
  // list ";n:band;" from z15), centred, then clicked on its icon.
  await page.waitForFunction(
    () => window.__map.isSourceLoaded("streets") && window.__map.isSourceLoaded("detail"),
  );
  const focusZone = await chosenBand(page);
  const focusCam = await page.evaluate(() => {
    const m = window.__map;
    const filming = new Set(
      m
        .querySourceFeatures("streets", { sourceLayer: "portions" })
        .flatMap((f) => String(f.properties.cs ?? "").split(";"))
        .filter(Boolean)
        .map((tok) => Number.parseInt(tok, 36))
        .filter((v) => v % 3 <= 1)
        .map((v) => Math.floor(v / 3)),
    );
    const c = m.getCenter();
    const cams = m
      .querySourceFeatures("detail", { sourceLayer: "cameras" })
      .filter((f) => filming.has(f.properties.n))
      .map((f) => {
        const [lng, lat] = f.geometry.coordinates;
        return { lng, lat, n: f.properties.n, d: Math.hypot(lng - c.lng, lat - c.lat) };
      });
    return cams.sort((a, b) => a.d - b.d)[0] ?? null;
  });
  check("a camera filming a street is loaded", focusCam !== null, JSON.stringify(focusCam));
  // At z18, about where framing its field put the map until lot U: a click no longer
  // zooms (DECISIONS 2026-10-18), and at z17 a short reach's label lies on the pictogram.
  await settle(page, { center: [focusCam.lng, focusCam.lat], zoom: 18 });
  const mid = await page.evaluate(() => {
    const r = window.__map.getCanvas().getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  await page.mouse.click(mid.x, mid.y);
  await idle(page);
  // Where the camera is now (the map may have moved since): find it again.
  const clickFocusCam = async () => {
    const p = await page.evaluate((c) => {
      const m = window.__map;
      const r = m.getCanvas().getBoundingClientRect();
      const q = m.project([c.lng, c.lat]);
      return { x: q.x + r.left, y: q.y + r.top };
    }, focusCam);
    await page.mouse.click(p.x, p.y);
  };
  const focusState = () =>
    page.evaluate(() => {
      const m = window.__map;
      const n = (id) => m.queryRenderedFeatures({ layers: [id] }).length;
      return {
        labels: n("focus-labels"),
        points: m.querySourceFeatures("focus-points").length,
        levels: [
          ...new Set(
            m.queryRenderedFeatures({ layers: ["focus-labels"] }).map((f) => f.properties.lv),
          ),
        ],
        streets: n("focus-streets"),
        zoom: m.getZoom(),
        text: m.queryRenderedFeatures({ layers: ["focus-labels"] })[0]?.properties ?? null,
        dim: JSON.stringify(m.getPaintProperty("streets", "line-opacity")).includes("0.15"),
        fan: JSON.stringify(m.getFilter("bands-fan")),
        body: document.body.classList.contains("focus"),
      };
    });
  let fs = await focusState();
  check("focus dims the rest of the map", fs.dim && fs.body);
  // No PTZ zoom outline nor direction cone, focus included (author's decision).
  const gone = await page.evaluate(() =>
    ["ptz-reach", "camera-cones"].filter((id) => window.__map.getLayer(id)),
  );
  check("no PTZ zoom outline nor direction cone, in focus too", gone.length === 0, gone.join(","));
  // Surveillance Go's boards give the focused camera its three reach tags (« IDENTIFIE »,
  // « RECONNAÎT », « DÉTECTE »), not the chosen level's alone (filters.labelFilter).
  check(
    "focus labels: the three levels' reach tags",
    fs.points > 0 && [...fs.levels].sort().join() === "1,2,3",
    JSON.stringify({ points: fs.points, levels: fs.levels }),
  );
  check("focus highlights the filmed street", fs.streets > 0, `${fs.streets}`);
  // The other cameras' pictograms stay visible (only fields and streets are dimmed); the
  // camera in focus is drawn larger on top of every layer, no reach label over it.
  const focusId = fs.fan.match(/"i"\],(\d+)/)?.[1] * 1;
  const view = await page.evaluate(() => ({
    center: window.__map.getCenter(),
    zoom: window.__map.getZoom(),
  }));
  // The other pictograms: one solid lighter colour at opacity 1, so an overlapping pair
  // looks like a single one. Step out (focus stays) until the view holds an overlap.
  let cols = { singles: [], overlaps: [] };
  for (let step = 0; step < 6; step++) {
    cols = await pictoColours(page, focusId);
    const z = await page.evaluate(() => window.__map.getZoom());
    if ((cols.singles.length && cols.overlaps.length) || z < 15.3) break;
    await page.evaluate(() =>
      window.__map.jumpTo({ zoom: Math.max(15.2, window.__map.getZoom() - 0.7) }),
    );
    await idle(page);
  }
  const ref = cols.singles[0]?.rgb;
  const same = (rgb) => ref && rgb.every((v, k) => Math.abs(v - ref[k]) <= 6);
  // The punk stickers carry their colours: the others take their dimmed image (layers.ts
  // stickerImage), the camera in focus its own.
  const paint = await page.evaluate(() => ({
    colour: JSON.stringify(window.__map.getPaintProperty("cameras", "icon-color")),
    opacity: window.__map.getPaintProperty("cameras", "icon-opacity") ?? 1,
    image: JSON.stringify(window.__map.getLayoutProperty("cameras", "icon-image")),
  }));
  const byImage = paint.image.includes(`["==",["id"],${focusId}],"-full","-dim"`);
  check(
    "focus: other pictograms one solid lighter colour, overlaps not darker",
    paint.opacity === 1 &&
      byImage &&
      cols.overlaps.length > 0 &&
      [...cols.singles, ...cols.overlaps].every((p) => same(p.rgb)),
    JSON.stringify({
      ref,
      singles: cols.singles.length,
      overlaps: cols.overlaps.map((p) => p.rgb),
      odd: cols.singles.filter((p) => !same(p.rgb)).map((p) => p.rgb),
      image: paint.image.slice(0, 200),
    }),
  );
  await page.evaluate((v) => window.__map.jumpTo(v), view);
  await idle(page);
  // Surveillance Go: the selected camera's pictogram is the last layer (or its living twin,
  // `~live`, right above it), over the reach tags: they are drawn beneath it, never over it.
  const top = await page.evaluate(() => {
    const ids = window.__map.getStyle().layers.map((l) => l.id);
    const sel = window.__map.queryRenderedFeatures({ layers: ["camera-selected"] })[0];
    return {
      last: ids[ids.length - 1],
      drawn: Boolean(sel),
      labelsBelow: ids.indexOf("focus-labels") < ids.indexOf("camera-selected"),
    };
  });
  check(
    "focus: selected pictogram drawn above every layer, the reach labels beneath it",
    top.last.replace(/~live$/, "") === "camera-selected" && top.drawn && top.labelsBelow,
    JSON.stringify(top),
  );
  // The highlight is the filmed portions listing the camera, for the chosen hypothesis:
  // every highlighted feature is such a portion, and its middle lies in a drawn field.
  const cut = await page.evaluate((est) => {
    const m = window.__map;
    const id = JSON.parse(JSON.stringify(m.getFilter("bands-fan")))[1][2];
    const n = m.querySourceFeatures("detail", { sourceLayer: "cameras" }).find((c) => c.id === id)
      ?.properties.n;
    let mine = 0;
    let inField = 0;
    const hi = m.queryRenderedFeatures({ layers: ["focus-streets"] });
    for (const f of hi) {
      const lists = String(f.properties.cs ?? "")
        .split(";")
        .filter(Boolean)
        .some((tok) => {
          const v = Number.parseInt(tok, 36);
          return v % 3 <= est && Math.floor(v / 3) === Number(n);
        });
      if (f.sourceLayer === "portions" && Number(f.properties.b) === est && lists) mine++;
      const c =
        f.geometry.type === "LineString" ? f.geometry.coordinates : f.geometry.coordinates[0];
      const mid = c[Math.floor(c.length / 2)];
      const q = m.project(mid);
      if (m.queryRenderedFeatures([q.x, q.y], { layers: ["bands"] }).length) inField++;
    }
    return { highlighted: hi.length, mine, inField };
  }, focusZone);
  check(
    "focus: highlighted = filmed portions listing the camera, inside fields",
    cut.highlighted > 0 && cut.mine === cut.highlighted && cut.inField >= cut.highlighted * 0.9,
    JSON.stringify(cut),
  );
  // Hovering the field leaves the three tags as they are.
  const fieldPoint = await page.evaluate((c) => {
    const m = window.__map;
    const r = m.getCanvas().getBoundingClientRect();
    const q = m.project([c.lng, c.lat]);
    return { x: q.x + r.left + 6, y: q.y + r.top + 6 };
  }, focusCam);
  await page.mouse.move(fieldPoint.x, fieldPoint.y);
  await idle(page);
  const hovered = (await focusState()).levels;
  check(
    "focus: hovering the field keeps the three levels' tags",
    [...hovered].sort().join() === "1,2,3",
    JSON.stringify(hovered),
  );
  await page.mouse.move(5, 790);
  await page.mouse.move(5, 790);
  // Switching hypothesis during focus leaves one set of outlines, the new one's.
  const fanBands = () =>
    page.evaluate(() => [
      ...new Set(
        window.__map.queryRenderedFeatures({ layers: ["bands-fan"] }).map((f) => f.properties.b),
      ),
    ]);
  await page.locator("[data-go='shell.estimate']", { hasText: "Prudent" }).click();
  await idle(page);
  const afterHigh = await fanBands();
  await page.locator("[data-go='shell.estimate']", { hasText: "Standard" }).click();
  await idle(page);
  const afterTypical = await fanBands();
  check(
    "focus: switching hypothesis leaves only its outlines",
    afterHigh.length === 1 &&
      afterHigh[0] === 2 &&
      afterTypical.length === 1 &&
      afterTypical[0] === 1,
    JSON.stringify({ afterHigh, afterTypical }),
  );
  await page.keyboard.press("Escape");
  await idle(page);
  fs = await focusState();
  check(
    "Escape leaves focus mode",
    !(await page.locator("[data-go='fiche']").isVisible()) &&
      !fs.dim &&
      !fs.body &&
      fs.fan.includes("-1"),
    fs.fan,
  );
  await clickFocusCam();
  await idle(page);
  check("click enters focus mode again", (await focusState()).dim);
  const empty = await page.evaluate(() => {
    const m = window.__map;
    const r = m.getCanvas().getBoundingClientRect();
    for (let y = r.top + 60; y < r.bottom - 60; y += 25) {
      for (let x = r.left + 60; x < r.right - 60; x += 25) {
        const onMap = document.elementFromPoint(x, y) === m.getCanvas();
        const hit = m.queryRenderedFeatures([x - r.left, y - r.top], { layers: ["camera-hit"] });
        if (onMap && hit.length === 0) return { x, y };
      }
    }
    return null;
  });
  if (empty) await page.mouse.click(empty.x, empty.y);
  await idle(page);
  fs = await focusState();
  check(
    "click on empty map leaves focus mode",
    empty !== null && !(await page.locator("[data-go='fiche']").isVisible()) && !fs.dim,
    JSON.stringify(empty),
  );
  page.off("console", onConsole);
  check("focus mode: no console error", consoleErrors.length === 0, consoleErrors.join(" | "));
  await clickFocusCam();
  await idle(page);

  // Hypotheses: the map opens on "Standard" (no est= in the URL); switching to "Prudent"
  // filters bands and streets, goes in the URL (est=prudent) and is restored on reload.
  await page
    .locator("[data-go='shell.close']:visible, [data-go='shell.close-sheet']:visible")
    .first()
    .click();
  await idle(page);
  const opening = await page.evaluate(() => ({
    bands: JSON.stringify(window.__map.getFilter("bands")),
    url: window.__go?.search() ?? location.search,
    pressed: document.querySelector("[data-go='shell.estimate'][aria-pressed=true]")?.textContent,
  }));
  check(
    "opens on Standard",
    opening.bands.includes('["get","b"],1') &&
      !opening.url.includes("est=") &&
      opening.pressed?.trim().toLowerCase() === "standard",
    JSON.stringify(opening),
  );
  await page.locator("[data-go='shell.estimate']", { hasText: "Prudent" }).click();
  await idle(page);
  const est = await page.evaluate(() => ({
    bands: JSON.stringify(window.__map.getFilter("bands")),
    streets: JSON.stringify(window.__map.getFilter("portions")),
    url: window.__go?.search() ?? location.search,
  }));
  check("estimate filters the bands", est.bands.includes('["get","b"],2'), est.bands);
  check("hypothesis picks its filmed portions", est.streets.includes('["get","b"],2'), est.streets);
  check("estimate is in the URL", est.url.includes("est=prudent"), est.url);
  const bandsPrudent = await bandsCount();
  check("prudent bands rendered", bandsPrudent > 0, `${bandsPrudent}`);
  await page.reload();
  await page.waitForFunction(() => window.__map?.loaded());
  await idle(page);
  check(
    "estimate restored from the URL",
    (await page
      .locator("[data-go='shell.estimate']", { hasText: "Prudent" })
      .getAttribute("aria-pressed")) === "true" &&
      JSON.stringify(await page.evaluate(() => window.__map.getFilter("bands"))).includes(
        '["get","b"],2',
      ),
  );
  // Old links open the estimate that took their place: typical, probable, certain ->
  // Standard; cautious, possible -> Prudent.
  for (const [value, band] of [
    ["typical", 1],
    ["probable", 1],
    ["certain", 1],
    ["cautious", 2],
    ["possible", 2],
    ["prudent", 2],
  ]) {
    const u = new URL(page.url());
    u.searchParams.set("est", value);
    await page.goto(u.toString());
    await page.waitForFunction(() => window.__map?.loaded());
    const bands = JSON.stringify(await page.evaluate(() => window.__map.getFilter("bands")));
    check(`est=${value} opens band ${band}`, bands.includes(`["get","b"],${band}`), bands);
  }
  await idle(page);
  await page.locator("[data-go='shell.estimate']", { hasText: "Standard" }).click();
  await idle(page);
  check(
    "back to Standard: no est= in the URL",
    !(await page.evaluate(() => window.__go?.search() ?? location.search)).includes("est="),
  );

  // « que reste-t-il à savoir ? »: a chip restricts cameras and bands, its state in the URL
  // and restored on reload.
  await settle(page, { center: STREET, zoom: 17 });
  await idle(page);
  await openPanel(page);
  const dirRow = page.locator(F.remain("direction_unknown"));
  const camsBefore = await count();
  await dirRow.click();
  await idle(page);
  const camsAfter = await count();
  const advUrl = await page.evaluate(() => window.__go?.search() ?? location.search);
  check(
    "direction-unknown filter keeps only those",
    camsAfter <= camsBefore && advUrl.includes("f=direction_unknown"),
    `${camsBefore} -> ${camsAfter}, ${advUrl}`,
  );
  const allUnknown = await page.evaluate(() =>
    window.__map
      .queryRenderedFeatures({ layers: ["cameras"] })
      .every((f) => Math.floor(f.properties.fl / 16) % 2 === 1),
  );
  check("…every camera shown has an unknown direction", allUnknown);
  await page.reload();
  await page.waitForFunction(() => window.__map?.loaded());
  await idle(page);
  await openPanel(page);
  check(
    "« que reste-t-il » restored from the URL",
    (await dirRow.getAttribute("aria-pressed")) === "true",
  );
  await dirRow.click();
  await idle(page);
  // Operator search: a name typed in the box restricts to that operator.
  const opName = await page.evaluate(() => {
    const f = window.__map
      .queryRenderedFeatures({ layers: ["cameras"] })
      .find((x) => x.properties.op !== undefined);
    return f ? f.properties.op : null;
  });
  if (opName !== null) {
    const meta = await page.evaluate(() => fetch("/tiles/meta.json").then((r) => r.json()));
    const name = meta.operators[opName];
    await page.locator(F.operator).fill(name);
    await idle(page);
    const ops = await page.evaluate(() =>
      window.__map.queryRenderedFeatures({ layers: ["cameras"] }).map((f) => f.properties.op),
    );
    const ids = meta.operators.map((n, i) =>
      n.toLowerCase().includes(name.toLowerCase()) ? i : -1,
    );
    check(
      "operator search restricts cameras",
      ops.length > 0 && ops.every((o) => ids.includes(o)),
      `${name}: ${ops.length}`,
    );
    await page.locator(F.operator).fill("");
    await idle(page);
  }

  // Pictograms are never pale: "maybe gone" is a grey badge (layer camera-gone).
  const picto = await page.evaluate(() => ({
    opacity: window.__map.getPaintProperty("cameras", "icon-opacity") ?? 1,
    badge: JSON.stringify(window.__map.getFilter("camera-gone")),
  }));
  check(
    "pictograms: opaque; 'maybe gone' shown by a badge",
    picto.opacity === 1 && picto.badge.includes('["get","fl"],4'),
    JSON.stringify(picto),
  );

  // The punk interface's stickers (stickers.ts, mockup 16a): plain images, one per type and
  // state, the selected camera's larger; a proposal's ghost answers to `cam-<kind>`, which
  // no other layer asks for; a change of the phone's mode draws them again, on the map and
  // in the filter panel, exactly as a page opened in that mode.
  const kinds = ["dome", "multidome", "fixed", "ptz", "panorama", "alpr", "doorbell", "unknown"];
  const images = await page.evaluate((ks) => {
    const m = window.__map;
    const names = ks.flatMap((k) => [
      ...["full", "dim", "gone", "full-big", "gone-big"].map((s) => `sticker-${k}-${s}`),
      `cam-${k}`,
    ]);
    return {
      missing: names.filter((n) => !m.hasImage(n)),
      sdf: names.filter((n) => m.style.getImage(n)?.sdf),
      cam: m
        .getStyle()
        .layers.filter((l) => JSON.stringify(l.layout?.["icon-image"] ?? "").includes('"cam-"'))
        .map((l) => l.id),
    };
  }, kinds);
  check(
    "punk: a sticker per type and state, plain images; only the proposals' ghost asks cam-*",
    !images.missing.length &&
      !images.sdf.length &&
      images.cam.every((id) => id === "proposal-ghost"),
    JSON.stringify(images),
  );
  await settle(page, { center: STREET, zoom: 17 });
  // A fingerprint of every sticker image (the panel's stickers are SVG in the mode's tokens).
  const prints = (p) =>
    p.evaluate((ks) => {
      const m = window.__map;
      const hash = (bytes) => {
        let h = 2166136261;
        for (let i = 0; i < bytes.length; i += 3) h = Math.imul(h ^ bytes[i], 16777619);
        return (h >>> 0).toString(16);
      };
      const names = ks.flatMap((k) => [`sticker-${k}-full`, `sticker-${k}-dim`, `cam-${k}`]);
      return {
        map: names.map((n) => hash(m.style.getImage(n).data.data)).join(" "),
        water: JSON.stringify(
          ["water-over-fields", "water-shore"].map(
            (id) => m.getStyle().layers.find((l) => l.id === id)?.paint,
          ),
        ),
      };
    }, kinds);
  const light = await prints(page);
  await page.emulateMedia({ colorScheme: "dark" });
  await page.waitForFunction(() => document.documentElement.dataset.mode === "dark");
  await idle(page);
  const switched = await prints(page);
  // The same page (its query and position in the URL) opened in dark.
  const fresh = await browser.newPage({
    viewport: { width: 1280, height: 800 },
    colorScheme: "dark",
  });
  await fresh.goto(page.url());
  await fresh.waitForFunction(() => window.__map?.loaded());
  await idle(fresh);
  const opened = await prints(fresh);
  await fresh.close();
  await page.emulateMedia({ colorScheme: "light" });
  await page.waitForFunction(() => document.documentElement.dataset.mode === "light");
  await idle(page);
  const back = await prints(page);
  check(
    "punk: a change of mode draws the map's stickers again, as a page opened in it",
    switched.map !== light.map && switched.map === opened.map && back.map === light.map,
    JSON.stringify({
      darkEqual: switched.map === opened.map,
      lightEqual: back.map === light.map,
    }),
  );
  check(
    "punk: a change of mode paints the water over the fields and its shore as a page opened in it",
    light.water !== switched.water &&
      switched.water === opened.water &&
      back.water === light.water &&
      !light.water.includes("null"),
    JSON.stringify({ light: light.water, dark: switched.water, opened: opened.water }),
  );

  // Filters act on the merged axes too (z11-13): « direction inconnue » keeps axes whose bit
  // is set in fb<zone> (recomputed here from the tiles' bit layout).
  await settle(page, { center: STREET, zoom: 12.5 });
  await idle(page);
  await openPanel(page);
  await page.locator(F.remain("direction_unknown")).click();
  await idle(page);
  const low = await page.evaluate(
    async (zone) => {
      const m = window.__map;
      const key = "fb";
      const meta = await fetch("/tiles/meta.json").then((r) => r.json());
      const bit = meta.segment_bits.direction_unknown;
      const color = JSON.stringify(m.getPaintProperty("portions", "line-color"));
      let kept = 0;
      let dimmed = 0;
      for (const f of m.queryRenderedFeatures({ layers: ["portions"] })) {
        if (f.properties[key] === undefined || Number(f.properties.b) !== zone) continue;
        if (Math.floor(f.properties[key] / 2 ** bit) % 2 === 1) kept++;
        else dimmed++;
      }
      return {
        usesBits: color.includes(`"${key}"`) && color.includes(String(2 ** bit)),
        kept,
        dimmed,
      };
    },
    await chosenBand(page),
  );
  check(
    "z12: filters act on the merged filmed intervals through their bits",
    low.usesBits && low.kept > 0 && low.dimmed > 0,
    JSON.stringify(low),
  );
  await page.locator(F.remain("direction_unknown")).click();
  await idle(page);

  // Every camera in view has its pictogram drawn (no symbol placement hides one), with or
  // without a filter.
  for (const zoom of [16, 17, 18]) {
    await settle(page, { center: STREET, zoom });
    await idle(page);
    const r = await missingPictos(page);
    check(
      `z${zoom}: every camera in view has its pictogram`,
      r.want > 0 && !r.missing.length,
      JSON.stringify(r),
    );
  }
  await openPanel(page);
  const domeRow = page.locator("[data-go='filters.kind'][data-id='dome']");
  if (await domeRow.count()) {
    await domeRow.click();
    await idle(page);
    const filtered = await missingPictos(page);
    check(
      "z18, one shape pressed: every kept camera has its pictogram",
      !filtered.missing.length,
      JSON.stringify(filtered),
    );
    await domeRow.click();
    await idle(page);
  }

  // City view: communes (and départements) under the basemap's labels, a click opens the
  // commune's sheet, the IGN attribution shows while they are drawn.
  await settle(page, { center: STREET, zoom: 10 });
  await idle(page);
  const city = await page.evaluate((at) => {
    const m = window.__map;
    const p = m.project(at);
    const f = m.queryRenderedFeatures([p.x, p.y], {
      layers: ["communes", "communes-none"],
    })[0];
    return {
      communes: m.queryRenderedFeatures({ layers: ["communes", "communes-none"] }).length,
      code: f?.properties.c ?? null,
      name: f?.properties.nm ?? null,
      point: [p.x, p.y],
    };
  }, STREET);
  check("z10: communes drawn", city.communes > 0 && city.code !== null, JSON.stringify(city));
  // The credit is one line: beside a panel its sources are behind the line's « i » (DECISIONS
  // 2026-12-22), OpenStreetMap always read.
  const credited = async () => {
    const line = page.locator("[data-go='shell.attribution']");
    const more = line.locator("details summary");
    const always = (await line.innerText()).includes("OpenStreetMap");
    const fits = !(await more.isVisible());
    if (!fits) await more.click();
    const ign = (await line.innerText()).includes("IGN");
    if (!fits) await more.click();
    return { ok: always && ign, always, fits, ign };
  };
  const at10 = await credited();
  check(
    "z10: IGN credited, on the line or behind its « i »; OpenStreetMap on the line",
    at10.ok,
    JSON.stringify(at10),
  );
  await page.mouse.click(city.point[0], city.point[1]);
  await page
    .waitForSelector("[data-go='commune'] [data-go='area.name']", { timeout: 10000 })
    .catch(() => {});
  await page.waitForTimeout(800);
  const areaSheet = await page.evaluate(() => ({
    name: document.querySelector("[data-go='area.name']")?.textContent.trim() ?? "",
    figures: [...document.querySelectorAll("[data-go='area.figures'] > div > b")].map((b) =>
      b.textContent.trim(),
    ),
    address: window.__go?.search() ?? location.search,
    selected: JSON.stringify(window.__map.getFilter("communes-selected")),
  }));
  check(
    "click on a commune opens its panel (?insee=) and outlines it",
    areaSheet.name.toLowerCase() === String(city.name).toLowerCase() &&
      areaSheet.address.includes(`insee=${city.code}`) &&
      AREA_FIGURE.test(areaSheet.figures[1] ?? "") &&
      areaSheet.selected.includes(`"${city.code}"`),
    JSON.stringify(areaSheet),
  );
  // Its colour on the map in words: the legend's line of the chosen commune (G-Commune).
  // (the line alone, without the « i » help folded in it)
  const legend = await page
    .waitForSelector("[data-go='area.legend'] .selp2", { timeout: 10000 })
    .then((e) =>
      e.evaluate((n) => {
        const c = n.cloneNode(true);
        c.querySelector("details")?.remove();
        return c.textContent;
      }),
    )
    .then((s) => s.replace(/\s+/g, " ").trim())
    .catch(() => "");
  check("commune panel: the legend says its colour's class", AREA_LEGEND.test(legend), legend);
  const fit = await page.evaluate(AREA_FIT);
  check(
    "commune panel: no sideways scroll",
    fit.sideways === 0 && fit.width > 0,
    JSON.stringify(fit),
  );
  // « Combien en manque-t-il ? » (board 12, punk at the panel's end): in a build with the index
  // only (SITE_INDEX, bench/dist.mjs INDEX); without it the panel holds neither the block nor the
  // doors nor a link to the register (the gate's build: public).
  const gap = await page.evaluate(() => ({
    label: document.querySelector(".go-registre .gap")?.getAttribute("aria-label") ?? "",
    aut: [...document.querySelectorAll(".go-registre .gap-split > div:nth-child(2) li b")].map(
      (b) => b.textContent,
    ),
    doors: document.querySelectorAll(".go-registre :is(.doors, .rdoor)").length,
    links: [...document.querySelectorAll('.go-area a[href*="registre"]')].map((a) => a.href),
  }));
  if (INDEX)
    check(
      "commune panel: « Combien en manque-t-il ? », unread counts « non lu », never 0",
      gap.label.length > 0 && gap.aut.length === 3 && gap.aut.every((x) => x === "non lu"),
      JSON.stringify(gap),
    );
  else
    check(
      "commune panel without the index: no « Combien en manque-t-il ? », no door, no register link",
      gap.label === "" && gap.doors === 0 && gap.links.length === 0,
      JSON.stringify(gap),
    );
  // « qui filme ? »: the four owner classes add up to the cameras the tile counts; « les
  // exploitants » folded, open on a click.
  const shut = await page.evaluate(
    () => document.querySelector("[data-go='commune.operators']")?.open ?? null,
  );
  await page.click("[data-go='commune.operators'] > summary");
  const who = await page.evaluate(() => ({
    open: document.querySelector("[data-go='commune.operators']")?.open ?? null,
    classes: [...document.querySelectorAll("[data-go='commune.who'] .lg3 b")].map((b) =>
      Number(b.textContent.replace(/\D/g, "")),
    ),
  }));
  check(
    "commune panel: « qui filme ? » four classes, « les exploitants » folded then open",
    shut === false && who.open === true && who.classes.length === 4,
    JSON.stringify({ shut, ...who }),
  );
  await page.waitForTimeout(900);
  await idle(page);
  const framedC = await areaFramed(page, city.code);
  check("clicked commune framed between the panels", framedC.free, JSON.stringify(framedC));
  await page.keyboard.press("Escape");
  await settle(page, { center: STREET, zoom: 6 });
  await idle(page);
  const depHit = await page.evaluate((at) => {
    const m = window.__map;
    const p = m.project(at);
    const f = m.queryRenderedFeatures([p.x, p.y], { layers: ["france-land"] })[0];
    return {
      drawn: m.queryRenderedFeatures({ layers: ["france-land"] }).length,
      code: f?.properties.c ?? null,
      point: [p.x, p.y],
    };
  }, STREET);
  check("z6: départements drawn", depHit.drawn > 0 && depHit.code !== null, JSON.stringify(depHit));
  await page.mouse.click(depHit.point[0], depHit.point[1]);
  await page.waitForTimeout(1200);
  await idle(page);
  const framedD = await areaFramed(page, depHit.code);
  check(
    "clicked département: its panel, framed between the panels",
    framedD.free &&
      (await page.locator("[data-go='departement'] [data-go='area.name']").isVisible()),
    JSON.stringify(framedD),
  );
  await page.keyboard.press("Escape");
  await settle(page, { center: STREET, zoom: 16 });
  // The shell's credit is the board's fixed line (go/shell.html): IGN stays credited at the
  // street level, where no commune is drawn (the old per-source attribution is gone).
  const at16 = await credited();
  check("z16: the shell's credit is the same, IGN included", at16.ok, JSON.stringify(at16));

  // Our surfaces and lines are under the names of places, the streets and what is filmed there under
  // the roads' names too, which the areas' colours cover; pictograms and reach labels above all.
  const order = await page.evaluate(() => {
    const layers = window.__map.getStyle().layers;
    const ours = new Set(["admin", "admin7", "streets", "detail", "focus-points"]);
    const labels = layers.flatMap((l, i) =>
      l.source === "protomaps" && l.type === "symbol" ? [i] : [],
    );
    const places = labels.filter((i) => /^places_\w+$/.test(layers[i].id));
    const above = ["focus-labels", "camera-hit", "cameras", "camera-gone", "camera-selected"];
    const below = layers.flatMap((l, i) =>
      ours.has(l.source) && !above.includes(l.id) ? [i] : [],
    );
    const aboveIdx = layers.flatMap((l, i) => (above.includes(l.id) ? [i] : []));
    const streets = below.filter((i) => ["streets", "detail"].includes(layers[i].source));
    return {
      labels: labels.length,
      below:
        places.length > 0 &&
        Math.max(...below) < Math.min(...places) &&
        Math.max(...streets) < Math.min(...labels),
      above: Math.min(...aboveIdx) > Math.max(...labels),
    };
  });
  check(
    "layer order: surfaces under the labels, pictograms above",
    order.labels > 0 && order.below && order.above,
    JSON.stringify(order),
  );

  // Punk (product owner, 2026-10-15): the basemap's roads, paths, piers, ramps and bridges
  // drawn again above the fields from where our streets are drawn (z14, layers.ts STREETS_FROM),
  // fill and outline, after the buildings, in the flavour's order and its paint, under what is
  // filmed of our streets and every label; the flavour's own stop there; railways stay below.
  // DECISIONS 2026-12-31: a tunnel is our street's line dashed, over our full line (its tiles do
  // not tell it) on a band of the ground's colour, and under the open roads.
  const roads = await page.evaluate(() => {
    const layers = window.__map.getStyle().layers;
    const at = (id) => layers.findIndex((l) => l.id === id);
    const where = (p) => layers.flatMap((l, i) => (p(l) ? [i] : []));
    const ground = layers.filter(
      (l) => l.source === "protomaps" && l["source-layer"] === "roads" && l.type === "line",
    );
    const tunnel = (l) => l.id.startsWith("roads_tunnels_");
    const lifted = layers.filter((l) => l.id.endsWith("-lifted") && !tunnel(l));
    const dashed = where((l) => l.id.endsWith("-lifted") && tunnel(l));
    const bands = where((l) => l.id.endsWith("-ground") && tunnel(l));
    const own = (l) => ground.find((g) => `${g.id}-lifted` === l.id);
    // Where a copy shows: its opacity's step (it is in the two parent zooms' tiles too,
    // invisible there, lot P), else its minzoom.
    const shows = (l) => {
      const o = l.paint?.["line-opacity"];
      return Array.isArray(o) && o[0] === "step" ? o[3] : l.minzoom;
    };
    const rest = (paint) => JSON.stringify({ ...paint, "line-opacity": undefined });
    const fields = where((l) => /^(field-|focus-zone-|bands-fan$|focus-field$)/.test(l.id));
    const up = where((l) => l.id.endsWith("-lifted") && !tunnel(l));
    return {
      lifted: lifted.length,
      tunnels:
        dashed.length > 0 &&
        dashed.length === bands.length &&
        dashed.every((i) => Array.isArray(layers[i].paint["line-dasharray"])) &&
        Math.min(...bands) > at("streets") &&
        Math.max(...bands) < Math.min(...dashed) &&
        Math.max(...dashed) < Math.min(...up),
      ids: lifted.map((l) => l.id.replace(/-lifted$/, "")),
      flavourOrder: lifted.every(
        (l, i) => i === 0 || ground.indexOf(own(l)) > ground.indexOf(own(lifted[i - 1])),
      ),
      samePaint: lifted.every(
        (l) =>
          own(l) &&
          rest(l.paint) === rest(own(l).paint) &&
          JSON.stringify(l.paint["line-opacity"]) ===
            JSON.stringify(["step", ["zoom"], 0, shows(l), own(l).paint["line-opacity"] ?? 1]),
      ),
      fromOurStreets: lifted.every((l) => shows(l) >= 14 && !(l.maxzoom <= 14)),
      // In the tiles of the two zooms below (a loading zoom draws its parent's tiles), or from
      // where the flavour itself has it (the casings of service roads and slip roads: z13).
      inParents: lifted.every((l) => l.minzoom === Math.max(own(l)?.minzoom ?? 0, shows(l) - 2)),
      // The paths' lines (the flavour's `other`) from z16, where their portions start.
      pathsFrom16: lifted.every(
        (l) => /^roads_(bridges_)?other(_casing)?-lifted$/.test(l.id) === (shows(l) === 16),
      ),
      groundStops: ground
        .filter((g) => lifted.some((l) => own(l) === g))
        // Each flavour layer stops where its copy shows.
        .every((g) => g.maxzoom === shows(lifted.find((l) => own(l) === g))),
      // The others keep the flavour's own stop (its `_casing_early`, z12) or none.
      othersKept: ground
        .filter((g) => !lifted.some((l) => own(l) === g))
        .every((g) => ![14, 15, 16].includes(g.maxzoom)),
      aboveFields: up.length > 0 && Math.min(...up) > Math.max(...fields, at("buildings")),
      underFilmed: Math.max(...up) < Math.min(at("portions"), at("focus-streets")),
      underLabels:
        Math.max(...up) < layers.findIndex((l) => l.source === "protomaps" && l.type === "symbol"),
    };
  });
  const LIFTS = ["roads_other", "roads_pier", "roads_link", "roads_minor", "roads_bridges_other"];
  check(
    "punk: the basemap's roads, paths and piers drawn again above the fields (fill and outline) and the buildings from z14 (the paths' lines from z16, with their portions), in their own style, under the filmed streets and the labels; the tunnels dashed over our streets, under the open roads",
    LIFTS.every((id) => roads.ids.includes(id)) &&
      !roads.ids.some((id) => /^roads_rail/.test(id)) &&
      roads.tunnels &&
      roads.flavourOrder &&
      roads.samePaint &&
      roads.fromOurStreets &&
      roads.inParents &&
      roads.pathsFrom16 &&
      roads.groundStops &&
      roads.othersKept &&
      roads.aboveFields &&
      roads.underFilmed &&
      roads.underLabels,
    JSON.stringify(roads),
  );

  // Punk (product owner, 2026-10-15): the basemap's water drawn again over every camera's
  // fields from z15, see through, with its shore line, under the focused camera's zone (its
  // outline stays clear) and the lifted roads; the flavour's water kept under the fields at
  // every zoom (the copy over it the same colour: nothing changes where there is no field).
  const water = await page.evaluate(() => {
    const layers = window.__map.getStyle().layers;
    const at = (id) => layers.findIndex((l) => l.id === id);
    const get = (id) => layers.find((l) => l.id === id);
    const [ground, over, shore] = ["water", "water-over-fields", "water-shore"].map(get);
    const ups = layers.flatMap((l, i) => (l.id.endsWith("-lifted") ? [i] : []));
    return {
      over: !!over,
      shore: !!shore,
      groundKept: !!ground && ground.maxzoom === undefined,
      // Shown from z15, in the two parent zooms' tiles too (lot P).
      fromStreetLevel:
        over?.minzoom === 13 &&
        shore?.minzoom === 13 &&
        JSON.stringify(over.paint["fill-opacity"].slice(0, 4)) === '["step",["zoom"],0,15]',
      sameWater:
        !!over &&
        over.source === ground.source &&
        over["source-layer"] === ground["source-layer"] &&
        JSON.stringify(over.filter) === JSON.stringify(ground.filter) &&
        over.paint["fill-color"] === ground.paint["fill-color"],
      seeThrough: over?.paint["fill-opacity"][4] > 0 && over?.paint["fill-opacity"][4] < 1,
      shoreLine:
        shore?.type === "line" &&
        shore["source-layer"] === "water" &&
        shore.paint["line-width"] === 1 &&
        shore.paint["line-color"] !== ground.paint["fill-color"],
      aboveFields: at("water-over-fields") > Math.max(at("field-3"), at("field-3-line")),
      shoreAbove: at("water-shore") === at("water-over-fields") + 1,
      underFocus:
        at("water-shore") < Math.min(at("focus-zone-1-line"), at("bands-fan"), at("focus-field")),
      underRoads: ups.length > 0 && at("water-shore") < Math.min(...ups, at("buildings")),
    };
  });
  check(
    "punk: the water drawn again over the fields from z15, see through, its shore above, under the focused zone, the buildings and the lifted roads; the flavour's own kept",
    Object.values(water).every(Boolean),
    JSON.stringify(water),
  );

  // The panel's numbers, at every zoom, are the cameras of the free part of the map counted one
  // by one: counted again here from the build's own files (tiles/cameras.json, places/
  // positions.json), without a filter, with one, with two, with an operator. The whole region
  // without a filter is the build's own number (tables.json). At z16 the page counts the tiles'
  // cameras, not these files: the two ways agree.
  {
    const wrong = [];
    let whole = null;
    for (const [q, spec] of [
      ["", {}],
      ["qui=pub", { ops: ["pub"] }],
      ["qui=pro,pri&forme=dome", { ops: ["pro", "pri"], kinds: ["dome"] }],
      ["f=direction_unknown", { flag: "direction_unknown" }],
      ["op=courbevoie", { operator: "courbevoie" }],
      ["op=zzzz", { operator: "zzzz" }],
    ])
      for (const zoom of [8, 10.5, 13, 14.6, 16]) {
        await page.goto(`${APP}?filtres${q && `&${q}`}#${zoom}/${STREET[1]}/${STREET[0]}`);
        await page.reload();
        await page.waitForFunction(() => window.__map?.loaded());
        await idle(page);
        await page
          .waitForFunction(
            () =>
              /\d/.test(document.querySelector("[data-go='filters.count'] b")?.textContent ?? ""),
            null,
            { timeout: 15000 },
          )
          .catch(() => {});
        const r = await page.evaluate(async (spec) => {
          const read = (u) => fetch(u).then((x) => x.json());
          const [t, at, meta, tables] = await Promise.all([
            read("/tiles/cameras.json"),
            read("/data/jeu/places/positions.json"),
            read("/tiles/meta.json"),
            read("/data/jeu/tables.json"),
          ]);
          const m = window.__map;
          const off = new Set([...at.skip, ...at.gone]);
          const right = document.querySelector(".go-panel").getBoundingClientRect().left;
          const bar = document.querySelector("[data-go='shell.bar']").offsetHeight;
          const credit = document.querySelector("[data-go='shell.attribution']").offsetHeight;
          const bottom = m.getContainer().clientHeight - credit;
          let [x, y, total, kept] = [0, 0, 0, 0];
          for (let n = 0; n < t.o.length; n++) {
            x += at.x[n];
            y += at.y[n];
            if (off.has(n)) continue;
            const p = m.project([x / at.scale, y / at.scale]);
            if (p.x < 0 || p.x > right || p.y < bar || p.y > bottom) continue;
            total++;
            const flag = (name) => Math.floor(t.fl[n] / 2 ** meta.flag_bits[name]) % 2 === 1;
            if (spec.ops && !spec.ops.includes(t.ops[t.o[n]])) continue;
            if (spec.kinds && !spec.kinds.includes(t.kinds[t.k[n]])) continue;
            if (spec.flag && !flag(spec.flag)) continue;
            const name = t.op[n] < 0 ? "" : meta.operators[t.op[n]].toLowerCase();
            if (spec.operator && !name.includes(spec.operator)) continue;
            kept++;
          }
          const text = (h) => document.querySelector(`[data-go='${h}']`)?.textContent ?? "";
          const digits = (s) => (/\d/.test(s) ? Number(s.replace(/\D/g, "")) : null);
          return {
            build: tables.cameras,
            total,
            kept,
            shown: digits(text("filters.count").split("à l’écran")[0]),
            hidden: digits(text("filters.reshow")) ?? 0,
            see: digits(text("filters.see")),
            seeText: text("filters.see"),
            unknown: text("filters.operator-unknown"),
            dots: m.getLayer("kept-cameras")
              ? new Set(
                  m
                    .queryRenderedFeatures(
                      [
                        [0, 0],
                        [right, m.getContainer().clientHeight],
                      ],
                      {
                        layers: ["kept-cameras"],
                      },
                    )
                    .map((f) => f.layer.id),
                ).size > 0
              : false,
          };
        }, spec);
        if (!q && zoom === 8) whole = r;
        // A camera on the very edge of the view: the files' positions are rounded (1.4 m).
        const near = (a, b) => a === b || (zoom === 16 && a !== null && Math.abs(a - b) <= 1);
        const right =
          near(r.shown, r.kept) &&
          near(r.hidden, q ? r.total - r.kept : 0) &&
          (r.kept > 1 ? near(r.see, r.kept) : /la carte|la caméra/.test(r.seeText)) &&
          r.dots === (zoom < 15 && r.kept > 0 && q !== "" && !(q === "qui=pub" && zoom < 11.5)) &&
          (r.unknown !== "") === (spec.operator === "zzzz");
        if (!right) wrong.push({ q, zoom, ...r });
      }
    check(
      "the filters' numbers are the cameras in view, counted one by one, at every zoom; a dot for each below the street level",
      wrong.length === 0,
      JSON.stringify(wrong.slice(0, 4)),
    );
    check(
      "the whole region, unfiltered: the build's own number",
      whole?.shown === whole?.build,
      JSON.stringify(whole),
    );
  }

  // Streets under every simple filter (and two combined), at each half zoom from 12 to 16,
  // in both hypotheses: the portions a filter keeps are drawn wherever the data hold some,
  // and none it excludes. "Drawn" is the portions layer's own opacity expression evaluated
  // on each rendered feature with its feature-state. Then a zoom animated across z14 is
  // sampled frame by frame: the kept streets vanished there on an iPhone while zooming
  // (unmarked portions hidden until the map was idle).
  {
    const OPS = ["pub", "pro", "pri", "unk"]; // the address's codes, one at a time
    const KINDS = ["dome", "multidome", "fixed", "ptz", "panorama", "alpr", "doorbell", "unknown"];
    const ROWS = [
      "fresh_lt1",
      "fresh_1to3",
      "fresh_gt3",
      "fresh_never",
      "maybe_gone",
      "gone",
      "legacy_import",
      "direction_unknown",
      "type_unknown",
      "height_unknown",
      "in_building",
      "plate_reading",
      "ptz",
      "night_vision",
      "analytics",
      "identifies_far",
    ]; // prettier-ignore
    const specs = [
      ...OPS.map((v) => ({ name: `who=${v}`, op: v })),
      ...KINDS.map((v) => ({ name: `type=${v}`, kind: v })),
      ...ROWS.map((v) => ({ name: v, row: v })),
      { name: "who=pub + direction_unknown", op: "pub", row: "direction_unknown" },
      { name: "type=dome + fresh_never", kind: "dome", row: "fresh_never" },
    ];
    // In the page: portions of the chosen estimate rendered now, kept (by their bits when
    // merged, by their cameras otherwise) and drawn.
    const measure = (spec) =>
      page.evaluate(async (spec) => {
        const m = window.__map;
        window.__streetTable ??= await fetch("/tiles/cameras.json").then((r) => r.json());
        window.__streetMeta ??= await fetch("/tiles/meta.json").then((r) => r.json());
        const t = window.__streetTable;
        const meta = window.__streetMeta;
        const est = Number(JSON.parse(JSON.stringify(m.getFilter("portions")))[2]);
        const flag = (fl, name) => Math.floor(fl / 2 ** meta.flag_bits[name]) % 2 === 1;
        const rowOk = (row, fl) => {
          if (!row) return true;
          if (row === "gone") return false; // a camera verified gone films nothing
          if (row.startsWith("fresh_"))
            return fl % 4 === ["fresh_lt1", "fresh_1to3", "fresh_gt3", "fresh_never"].indexOf(row);
          return flag(fl, row === "identifies_far" ? `identifies_far_${est}` : row);
        };
        const camOk = (n) =>
          (!spec.ops || spec.ops.includes(t.ops[t.o[n]])) &&
          (!spec.kinds || spec.kinds.includes(t.kinds[t.k[n]])) &&
          rowOk(spec.row, t.fl[n]);
        const bit = (fb, name) => {
          const b = meta.segment_bits[name];
          return b !== undefined && Math.floor(fb / 2 ** b) % 2 === 1;
        };
        // Below the street level a portion's bits answer for one choice only: with two, a
        // camera may answer the first and another the second, none is drawn (filters.ts).
        const one = [spec.ops, spec.kinds, spec.row].filter(Boolean).length === 1;
        const mergedOk = (fb) =>
          one &&
          (!spec.ops || spec.ops.some((o) => bit(fb, `op:${o}`))) &&
          (!spec.kinds || spec.kinds.some((k) => bit(fb, `kind:${k}`))) &&
          (!spec.row ||
            bit(fb, spec.row === "identifies_far" ? `identifies_far_${est}` : spec.row));
        const opacity = m.style.getLayer("portions").paint.get("line-opacity");
        const out = { z: Number(m.getZoom().toFixed(2)), kept: 0, drawn: 0, excludedDrawn: 0 };
        for (const f of m.queryRenderedFeatures({ layers: ["portions"] })) {
          const p = f.properties;
          const ok =
            f.id === undefined
              ? mergedOk(Number(p.fb ?? 0))
              : String(p.cs ?? "")
                  .split(";")
                  .filter(Boolean)
                  .map((tok) => Number.parseInt(tok, 36))
                  .some((v) => v % 3 <= est && camOk(Math.floor(v / 3)));
          const state =
            f.id === undefined
              ? {}
              : m.getFeatureState({ source: "streets", sourceLayer: "portions", id: f.id });
          const drawn = opacity.evaluate({ type: 2, properties: p, id: f.id }, state, null, []) > 0;
          if (ok) out.kept++;
          if (ok && drawn) out.drawn++;
          if (!ok && drawn) out.excludedDrawn++;
        }
        return out;
      }, spec);
    // Every filter in Standard; in Prudent "publique" and a combination (CI time).
    for (const est of ["", "prudent"]) {
      const bad = [];
      let tested = 0;
      for (const spec of est ? [specs[0], specs.at(-2)] : specs) {
        const q = [
          est && "est=prudent",
          spec.op && `qui=${spec.op}`,
          spec.kind && `forme=${spec.kind}`,
          spec.row && `f=${spec.row}`,
        ]
          .filter(Boolean)
          .join("&");
        // A fresh page each time: goto alone keeps the document when only the hash changes.
        await page.goto(`${APP}?${q}#15/${STREET[1]}/${STREET[0]}`);
        await page.reload();
        await page.waitForFunction(() => window.__map?.loaded());
        await idle(page);
        const kept = {
          ...spec,
          ops: spec.op ? [spec.op] : undefined,
          kinds: spec.kind ? [spec.kind] : undefined,
        };
        await page
          .waitForFunction(
            () =>
              JSON.stringify(window.__map.getPaintProperty("portions", "line-opacity")).includes(
                "feature-state",
              ),
            null,
            { timeout: 8000 },
          )
          .catch(async () => {
            bad.push(
              `${spec.name} (${est || "standard"}): streets not marked ${await page.evaluate(() => `${window.__go?.search() ?? location.search} ${JSON.stringify(window.__map.getPaintProperty("portions", "line-opacity")).slice(0, 80)}`)}`,
            );
          });
        // The streets are drawn from z11.5 (layers.CITY_FADE).
        for (const z of [12.5, 13, 14, 15, 16]) {
          await settle(page, { center: STREET, zoom: z });
          const r = await measure(kept);
          if (r.kept) tested++;
          if ((r.kept && !r.drawn) || r.excludedDrawn) bad.push({ filter: spec.name, ...r });
        }
      }
      check(
        `${est || "standard"}: filters draw the streets they keep at z12-16, none they exclude`,
        // The two choices of the last spec draw no merged portion: 5 zooms, then the 2 from z15.
        bad.length === 0 && tested >= (est ? 7 : 60),
        JSON.stringify({ tested, bad: bad.slice(0, 6) }),
      );
      // Across z15 while zooming (the merged portions end at z14, lot P): some kept street
      // drawn at every frame.
      const spec = specs[0];
      await page.goto(
        `${APP}?qui=${spec.op}${est ? "&est=prudent" : ""}#15/${STREET[1]}/${STREET[0]}`,
      );
      await page.reload();
      await page.waitForFunction(() => window.__map?.loaded());
      await idle(page);
      const kept = { ...spec, ops: [spec.op] };
      await settle(page, { center: STREET, zoom: 14.2 });
      await idle(page);
      // Streets tiles answer 600 ms late, as on a phone: the z14 tiles stay drawn past z15
      // while the z15 ones load.
      const slow = (route) => setTimeout(() => route.continue().catch(() => {}), 600);
      await page.route("**/tiles/streets.pmtiles", slow);
      // A first measure before the zoom: it fetches the tables the next ones reuse, so the
      // frames below fall during the zoom, not after it.
      await measure(kept);
      let frames = [];
      // On a loaded machine a measure can outlast the zoom, and no frame falls during it:
      // the zoom is then played again, slower.
      const during = () => frames.filter((r) => r.z > 15 && r.z < 15.85 && r.drawn).length;
      for (const duration of [2500, 6000, 15000]) {
        frames = [];
        await page.evaluate((ms) => {
          window.__map.jumpTo({ zoom: 14.2 });
          window.__map.easeTo({ zoom: 15.9, duration: ms, easing: (x) => x });
        }, duration);
        const until = Date.now() + duration + 300;
        while (Date.now() < until || frames.length < 14) {
          frames.push(await measure(kept));
          await page.waitForTimeout(150);
        }
        if (during() >= 2) break;
      }
      await page.unroute("**/tiles/streets.pmtiles", slow);
      const short = frames.filter((r) => r.kept && r.drawn < 0.9 * r.kept);
      check(
        `${est || "standard"}: "publique" streets drawn at every sampled frame zooming across z15`,
        // Not a pass by default: some frames were taken past z15 while the map still zoomed.
        short.length === 0 && during() >= 2,
        JSON.stringify(frames.map((r) => [r.z, r.kept, r.drawn])),
      );
    }
  }

  // An old link's row (?f=ptz, a filter C-Filtres does not draw) still applies, is counted
  // on the bar's « filtres · 1 », and « tout effacer » clears it from the address.
  {
    const bar = async () =>
      (await page.locator("[data-go='shell.filters']").innerText()).trim().toLowerCase();
    await page.goto(`${APP}?f=ptz#16.5/${STREET[1]}/${STREET[0]}`);
    await page.waitForFunction(() => window.__map?.loaded());
    await idle(page);
    const counted = await bar();
    await openPanel(page);
    await page.locator("[data-go='filters.clear']").click();
    await idle(page);
    const search = await page.evaluate(() => window.__go?.search() ?? location.search);
    const cleared = await bar();
    check(
      "an old link's ?f= row counted on « filtres · 1 »; « tout effacer » clears it",
      counted === "filtres · 1" && cleared === "filtres" && !search.includes("f="),
      JSON.stringify({ counted, cleared, search }),
    );
    await page.keyboard.press("Escape");
  }

  // A pending add (the participation API mocked: this preview has none) answers as a
  // camera from the stickers' zoom: its ghost has a camera's target (22 px) and a hover
  // ring (the iPhone test's « caméra anormale », 2026-10-09); below it nothing is drawn,
  // nothing answers (DECISIONS 2026-10-09, « Pending proposals… »).
  const at = [STREET[0] + 0.0004, STREET[1] + 0.0003];
  const add = {
    type: "Feature",
    geometry: { type: "Point", coordinates: at },
    properties: {
      ...{ u: "11111111-2222-4333-8444-555555555555", c: "c111111112222", k: "add" },
      ...{ ck: "dome", s: "pending", month: "2026-10", n: 0, d: 0, m: false, o: null },
    },
  };
  const ghost = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  ghost.on("pageerror", (e) => errors.push(String(e)));
  // The pending camera's sheet reads GET /api/camera (fictitious: a bench camera).
  const pending = {
    camera: add.properties.c,
    kind: "dome",
    name: "Banc en attente",
    lines: {
      position: { value: at, status: "surveyed", changed: false },
      shape: { value: "dome", status: "surveyed", changed: false },
      owner: { value: "public", status: "surveyed", changed: false, name: null },
      height: { value: 4, status: "assumed", changed: false },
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
    rarity: null,
    commune: null,
    points: {},
    rights: null,
    pending_points: null,
    history: [],
    participants: { signed: [], anonymous: 0, osm: false },
  };
  await ghost.route("**/api/**", (r) => {
    const url = r.request().url();
    if (url.includes("/api/proposals"))
      return r.fulfill({ json: { type: "FeatureCollection", features: [add] } });
    if (url.includes("/api/camera?")) return r.fulfill({ json: pending });
    if (url.includes("/api/area/")) return r.fulfill({ status: 503, body: "" });
    return r.fulfill({ json: { name: "smoke", review: false } });
  });
  const answers = [];
  for (const [z, dx] of [
    [14.2, 0],
    [16, 17],
  ]) {
    await ghost.goto(`${APP}?r=${z}#${z}/${at[1]}/${at[0]}`);
    await ghost.waitForFunction(() => window.__map?.loaded() && window.__map.areTilesLoaded());
    await ghost.waitForTimeout(1200);
    const p = await ghost.evaluate((a) => window.__map.project(a), at);
    const box = await ghost.locator("#map canvas").boundingBox();
    await ghost.mouse.move(box.x + p.x + dx, box.y + p.y);
    await ghost.waitForTimeout(300);
    const cursor = await ghost.evaluate(() => window.__map.getCanvas().style.cursor);
    await ghost.mouse.click(box.x + p.x + dx, box.y + p.y);
    // The camera's sheet is the shell's panel (go/fiche).
    const opened = () =>
      document.querySelector("[data-go='shell.panel']:not([hidden]) [data-go='fiche']") !== null;
    await ghost.waitForFunction(opened, null, { timeout: 5000 }).catch(() => {});
    const commune = await ghost.evaluate(() =>
      /[?&]insee=/.test(window.__go?.search() ?? location.search),
    );
    answers.push({ z, dx, cursor, sheet: await ghost.evaluate(opened), commune });
  }
  await ghost.close();
  check(
    "a pending add takes the hand and opens its sheet from z15, its ghost 17 px off; below, the ground's commune",
    !answers[0].sheet &&
      answers[0].commune &&
      !answers[1].commune &&
      answers[1].cursor === "pointer" &&
      answers[1].sheet,
    JSON.stringify(answers),
  );

  // Without the index (the public build), a register address is the map's: « / » in its
  // place, the map drawn, nothing of the register asked nor linked (the site file serves the
  // map's page for /registre/…; vite preview's fallback does the same here).
  if (!INDEX) {
    const lost = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    const lostErrors = [];
    const asked = [];
    lost.on("pageerror", (e) => lostErrors.push(String(e)));
    lost.on("request", (r) => {
      if (/\/registre/.test(new URL(r.url()).pathname) && r.resourceType() !== "document")
        asked.push(r.url());
    });
    await lost.goto(new URL("/registre/commune/92026", APP).href);
    const drawn = await lost
      .waitForFunction(() => window.__map?.loaded(), null, { timeout: 20000 })
      .then(() => true)
      .catch(() => false);
    await lost.waitForTimeout(800);
    const seen = await lost.evaluate(() => ({
      path: location.pathname,
      registre: Boolean(document.getElementById("registre")),
      links: [...document.querySelectorAll('a[href*="registre"]')].map((a) => a.href),
    }));
    await lost.close();
    check(
      "without the index: /registre/… opens the map at « / », no register asked nor linked",
      drawn &&
        seen.path === "/" &&
        !seen.registre &&
        seen.links.length === 0 &&
        asked.length === 0 &&
        lostErrors.length === 0,
      JSON.stringify({ drawn, ...seen, asked, lostErrors }),
    );
  }

  // The account's screens, the sign-in and the camera sheet's editing are checked by
  // smoke-compte.mjs, smoke-connexion.mjs and smoke-fiche.mjs (accountSmoke, bench/account.mjs,
  // drove the old punk sheet: `#sheet #part-modify`).

  // Narrow screen: the filters behind « ⋯ » (the phone itself is covered by
  // smoke-mobile.mjs).
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto(`${APP}#16/${STREET[1]}/${STREET[0]}`);
  await page.waitForFunction(() => window.__map?.loaded());
  await page.waitForTimeout(500);
  check(
    "narrow: the filters closed, « ⋯ » shown",
    (await page.locator("[data-go='filters']").count()) === 0 &&
      (await page.locator("[data-go='shell.menu']").isVisible()),
  );

  check("no page errors", errors.length === 0, errors.join(" | "));
} finally {
  await browser.close();
  server.kill();
}
process.exit(checks.every((c) => c.ok) ? 0 : 1);

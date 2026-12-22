// Where things stand (src/theme/go/, src/go/): the other benches check that a thing exists and
// answers; this one measures that it is in its place, at its size and told apart, on the
// production build of the CI extract, the API simulated. Each check is a fault once shipped
// (2026-12-22):
//   the logo's ball in the middle of the bar, on the name's line, on nothing (no white square),
//   and the tab's icon see-through at its corners;
//   an empty coat of arms in the middle of the gauge, and in its row;
//   a camera's sticker at its size and in the middle of its dashed frame;
//   « zoomez pour ajouter », which cannot be clicked to add, not drawn as the main action;
//   the breadcrumb on a phone, on the commune's sheet and on the camera's;
//   the credit on one line with OpenStreetMap read, the rest behind its « i »; the legend on an
//   opaque ground, folded into a button where it has no room (a phone, a tablet with its panel),
//   which leaves half the screen to the map and « + ajouter » uncovered;
//   the filters' shapes: a whole country's number, the drawing and the longest name each in its
//   place inside its box, on a wide panel, a tablet's and a phone;
//   an open area whole, in the middle of the part of the map left free, as close as its size
//   allows, its outline over the colours at every zoom, and kept when another area opened before
//   it is only then taken down.
// Exits non-zero if a check failed.
//   node bench/smoke-pose.mjs [--browser webkit|chromium] [--port N]
// The gate runs it twice: WebKit on a phone, Chromium on a wide screen.
import { spawn } from "node:child_process";
import { chromium, devices, webkit } from "playwright";
import { preview, requireTiles, WEB } from "./dist.mjs";
import { launchOptions } from "./ui.mjs";

const args = process.argv.slice(2);
const arg = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
const engine = arg("--browser", "webkit");
const PORT = Number(arg("--port", "4642"));
requireTiles("ci");
const APP = `http://localhost:${PORT}/`;
const PHONE = { ...devices["iPhone 14"], viewport: { width: 390, height: 844 } };
const WIDE = { viewport: { width: 1440, height: 900 } };
const device = engine === "chromium" ? "wide" : "phone";
const INSEE = "92026";
const DEP = "92";
const hook = (name) => `[data-go='${name}']`;

const checks = [];
function check(name, ok, detail = "") {
  checks.push({ name, ok, detail });
  console.log(
    `${ok ? "ok  " : "FAIL"} [${engine} ${device}] ${name}${detail ? ` — ${detail}` : ""}`,
  );
}

// The simulated API: a commune's « à faire ici », one row per shape (no real camera).
const KINDS = ["dome", "multidome", "fixed"];
const row = (kind, i) => ({
  camera: `n9${String(i).padStart(8, "0")}`,
  name: `Banc ${i}`,
  kind,
  surveyed: { n: 1, of: 6 },
  street: "rue du Banc",
  position: [2.2377, 48.8977],
  day: null,
  rarity: null,
  added: false,
});
const AREA = {
  area: { insee: INSEE, dep: DEP, units: [INSEE] },
  total: 3,
  counts: { dome: 1, multidome: 1, fixed: 1 },
  kind: null,
  sort: "recent",
  matched: 3,
  page: 0,
  per_page: 8,
  rows: KINDS.map(row),
  todo: { total: 3, rows: KINDS.map((k, i) => ({ ...row(k, i), task: "complete", points: 100 })) },
};

async function visit(path, mode, { lateFrame = 0, motion = false } = {}) {
  const context = await browser.newContext({
    ...(device === "phone" ? PHONE : WIDE),
    locale: "fr-FR",
    colorScheme: mode === "sombre" ? "dark" : "light",
    reducedMotion: motion ? "no-preference" : "reduce",
  });
  await context.addInitScript(() => {
    try {
      localStorage.setItem("lacarte.welcome", "1");
    } catch {}
  });
  // The first frame late, as a page opened in a hidden tab has it.
  if (lateFrame)
    await context.addInitScript((ms) => {
      const real = window.requestAnimationFrame.bind(window);
      window.requestAnimationFrame = (cb) =>
        performance.now() > ms ? real(cb) : setTimeout(() => real(cb), ms - performance.now());
    }, lateFrame);
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.route("**/api/**", (r) => {
    const p = new URL(r.request().url()).pathname;
    const [status, body] = p === "/api/area/cameras" ? [200, AREA] : [401, { error: "no_session" }];
    return r.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
  });
  // No coat of arms: every shield is the empty one, whatever the build carries.
  await page.route("**/data/blasons/**", (r) => r.fulfill({ status: 404, body: "" }));
  await page.goto(`${APP}${path}`);
  await page.waitForSelector(hook("shell.bar"));
  await page.evaluate(() => document.fonts.ready);
  return { context, page, errors };
}

/** In the page: what an SVG draws (its painted shapes, not its box), in CSS px. */
const DRAWN = `(svg) => {
  let [l, t, r, b] = [1e9, 1e9, -1e9, -1e9];
  for (const s of svg.querySelectorAll("path, circle, rect, polygon")) {
    if (s.closest("defs")) continue;
    const q = s.getBoundingClientRect();
    if (!q.width || !q.height) continue;
    [l, t, r, b] = [Math.min(l, q.left), Math.min(t, q.top), Math.max(r, q.right), Math.max(b, q.bottom)];
  }
  return { x: (l + r) / 2, y: (t + b) / 2, w: r - l, h: b - t };
}`;

const server = spawn("npx", preview(PORT), { cwd: WEB, stdio: "ignore" });
for (let i = 0; i < 100; i++) {
  if (
    await fetch(APP).then(
      (r) => r.ok,
      () => false,
    )
  )
    break;
  await new Promise((r) => setTimeout(r, 200));
}
const browser = await { webkit, chromium }[engine].launch(launchOptions(engine));
try {
  for (const mode of ["clair", "sombre"]) {
    // --- a commune's panel -------------------------------------------------------------------
    const { context, page, errors } = await visit(`?insee=${INSEE}&mode=${mode}`, mode);
    await page.waitForSelector(`${hook("commune.todo-row")} svg`);
    const logo = await page.evaluate(async () => {
      const home = document.querySelector("[data-go='shell.home']");
      const bar = document.querySelector("[data-go='shell.bar']").getBoundingClientRect();
      const img = home.querySelector("img");
      await img.decode();
      const walk = document.createTreeWalker(home, NodeFilter.SHOW_TEXT);
      let n = walk.nextNode();
      while (n && !n.textContent.trim()) n = walk.nextNode();
      const range = document.createRange();
      range.selectNode(n);
      const text = range.getBoundingClientRect();
      const box = img.getBoundingClientRect();
      // Its pixels: the first and last painted rows of the ball (the widest part), and a corner.
      const c = document.createElement("canvas");
      [c.width, c.height] = [box.width * 10, box.height * 10];
      const g = c.getContext("2d");
      g.drawImage(img, 0, 0, c.width, c.height);
      const px = g.getImageData(0, 0, c.width, c.height).data;
      const wide = [];
      for (let y = 0; y < c.height; y++) {
        let n = 0;
        for (let x = 0; x < c.width; x++) if (px[(y * c.width + x) * 4 + 3] > 128) n++;
        if (n > c.width * 0.9) wide.push(y);
      }
      return {
        ball: box.top + (wide[0] + wide.at(-1)) / 20,
        text: text.top + text.height / 2,
        bar: bar.top + bar.height / 2,
        rod: box.top - bar.top,
        corner: px[(Math.round(c.height * 0.3) * c.width + 5) * 4 + 3],
      };
    });
    check(
      `${mode}: the logo hangs from the bar's top, its ball in the middle of the bar, on the name's line, on nothing`,
      Math.abs(logo.ball - logo.text) <= 1.5 &&
        Math.abs(logo.ball - logo.bar) <= 1 &&
        Math.abs(logo.rod) <= 0.5 &&
        logo.corner === 0,
      JSON.stringify(logo),
    );
    const area = await page.evaluate((drawn) => {
      const paint = new Function(`return ${drawn}`)();
      const mid = (e) => {
        const r = e.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height };
      };
      const panel = document.querySelector("[data-go='shell.panel']");
      const shield = panel.querySelector(".bzw");
      const gauge = panel.querySelector("svg.seg6");
      return {
        shield: mid(shield),
        frame: mid(shield.querySelector("svg")),
        gauge: mid(gauge),
        todo: [...panel.querySelectorAll("[data-go='commune.todo-row']")].map((a) => {
          const box = a.querySelector(".ib");
          const svg = box.querySelector("svg");
          const [b, s, d] = [mid(box), mid(svg), paint(svg)];
          return { size: s.w, dx: d.x - b.x, dy: d.y - b.y };
        }),
        crumbs: document.querySelector("[data-go='shell.crumbs']")?.checkVisibility() ?? false,
      };
    }, DRAWN);
    check(
      `${mode}: an empty coat of arms: its frame in the middle of the gauge`,
      area.shield.w > 40 &&
        Math.abs(area.frame.x - area.gauge.x) <= 1 &&
        Math.abs(area.frame.x - area.shield.x) <= 0.5,
      JSON.stringify([area.shield, area.frame.x, area.gauge.x]),
    );
    check(
      `${mode}: « à faire ici »: each shape's sticker 30 px, in the middle of its dashed frame`,
      area.todo.length === KINDS.length &&
        area.todo.every((s) => s.size === 30 && Math.abs(s.dx) <= 1 && Math.abs(s.dy) <= 1),
      area.todo.map((s) => `${s.size} px, ${s.dx.toFixed(1)} ${s.dy.toFixed(1)}`).join("; "),
    );
    check(`${mode}: the commune's breadcrumb is seen`, area.crumbs);
    check(`${mode}: no page error`, errors.length === 0, errors.join(" | "));
    await context.close();

    // --- a département's rows, and the add that cannot be done yet ------------------------------
    const dep = await visit(`?dep=${DEP}&mode=${mode}#11/48.8977/2.2377`, mode);
    await dep.page.waitForSelector(hook("departement.commune"));
    const rows = await dep.page.evaluate(() =>
      [...document.querySelectorAll("[data-go='departement.commune']")].map((a) => {
        const [r, s] = [a, a.querySelector(".bzw svg")].map((e) => e.getBoundingClientRect());
        return s.top + s.height / 2 - r.top - r.height / 2;
      }),
    );
    check(
      `${mode}: each commune's coat of arms in the middle of its row`,
      rows.length > 0 && rows.every((dy) => Math.abs(dy) <= 1.5),
      rows.map((v) => v.toFixed(1)).join(" "),
    );
    await dep.context.close();
    const far = await visit(`?mode=${mode}#11/48.8977/2.2377`, mode);
    await far.page.waitForSelector("#fab-add[aria-disabled='true']");
    const fab = await far.page.evaluate(() => {
      const root = getComputedStyle(document.querySelector("#go"));
      const probe = document.createElement("i");
      probe.style.color = root.getPropertyValue("--action");
      document.querySelector("#go").append(probe);
      const action = getComputedStyle(probe).color;
      probe.remove();
      return {
        ground: getComputedStyle(document.querySelector("#fab-add")).backgroundColor,
        action,
      };
    });
    check(
      `${mode}: « zoomez pour ajouter », inactive, is not on the action's ground`,
      fab.ground !== fab.action,
      JSON.stringify(fab),
    );
    await far.context.close();
  }

  // --- the map's foot: the credit, the legend -------------------------------------------------
  const foot = () => {
    const at = (n) => document.querySelector(`[data-go='${n}']`).getBoundingClientRect();
    const [attr, legend, madd, panel] = [
      "shell.attribution",
      "shell.legend",
      "shell.madd",
      "shell.panel",
    ].map(at);
    const ground = getComputedStyle(document.querySelector("[data-go='shell.legend']"));
    return {
      credit: document.querySelector("[data-go='shell.attribution']").innerText,
      line: Math.round(attr.height),
      map: Math.round(attr.width),
      fold: document.querySelector("[data-go='shell.legend']").dataset.fold ?? null,
      ground: ground.backgroundColor,
      over: !(
        madd.width === 0 ||
        legend.right <= madd.left ||
        legend.left >= madd.right ||
        legend.bottom <= madd.top ||
        legend.top >= madd.bottom
      ),
      inside:
        legend.left >= 0 && legend.right <= Math.max(attr.right, 0) && legend.bottom <= attr.top,
      panel: Math.round(panel.width),
    };
  };
  for (const [w, h] of device === "phone"
    ? [
        [390, 844],
        [360, 640],
      ]
    : [
        [1440, 900],
        [1024, 768],
        [768, 1024],
      ]) {
    const { context, page } = await visit(`?insee=${INSEE}&mode=sombre`, "sombre");
    await page.setViewportSize({ width: w, height: h });
    await page.waitForSelector(hook("area.name"));
    await page.waitForTimeout(400);
    const f = await page.evaluate(foot);
    check(
      `${w} × ${h}, a commune open: the credit on one line, OpenStreetMap read; the legend over neither the buttons nor the credit`,
      f.line <= 30 &&
        /OpenStreetMap, ODbL/.test(f.credit) &&
        !f.over &&
        f.inside &&
        (device === "phone" || f.panel <= w * 0.5 + 1) &&
        f.fold === (w === 1440 ? null : "closed"),
      JSON.stringify(f),
    );
    if (f.fold) await page.locator(hook("shell.legend-fold")).click();
    const open = await page.evaluate(foot);
    check(
      `${w} × ${h}: the legend's box on an opaque ground, inside the map`,
      /^rgb\(/.test(open.ground) && open.inside && open.fold === (w === 1440 ? null : "open"),
      JSON.stringify(open),
    );
    if (open.fold) await page.locator(hook("shell.legend-fold")).click();
    await page.locator(`${hook("shell.credit-more")} summary`).click();
    const said = await page.locator(`${hook("shell.credit-more")} > div`);
    const box = await said.boundingBox();
    check(
      `${w} × ${h}: the credit's « i » says the sources, on the screen`,
      /IGN/.test(await said.innerText()) && box.x >= 0 && box.x + box.width <= w && box.y > 0,
      JSON.stringify(box),
    );
    await context.close();
  }

  const still = async (page) => {
    // Settled for 600 ms from now on, whatever it was before.
    await page.evaluate(() => {
      window.__since = performance.now();
    });
    await page.waitForFunction(
      () => {
        const m = window.__map;
        if (!m || m.isMoving() || !m.areTilesLoaded()) window.__since = performance.now();
        return performance.now() - window.__since > 600;
      },
      null,
      { timeout: 30000 },
    );
  };

  // --- the places' names clear of the page's boxes (labelroom.ts) ------------------------------------
  for (const at of ["#11/48.9/2.25", "#12.5/48.89/2.27", "#15.5/48.892/2.24"]) {
    const { context, page } = await visit(`?mode=clair${at}`, "clair");
    await still(page);
    const hidden = () =>
      page.evaluate(() => {
        const m = window.__map;
        const layers = m
          .getStyle()
          .layers.filter((l) => l.type === "symbol" && l.source === "protomaps")
          .map((l) => l.id);
        const o = m.getContainer().getBoundingClientRect();
        const boxes = [...document.querySelectorAll("[data-go-obstacle], #fabs > *")];
        const names = (r, d) =>
          m
            .queryRenderedFeatures(
              [
                [r.left + d - o.left, r.top + d - o.top],
                [r.right - d - o.left, r.bottom - d - o.top],
              ],
              { layers },
            )
            .map((f) => f.properties.name);
        return {
          drawn: m.queryRenderedFeatures({ layers }).length,
          // Under an edge of a box: half a name shows. Wholly under it, none does.
          under: boxes.flatMap((e) => {
            const r = e.getBoundingClientRect();
            if (!r.width || !r.height) return [];
            const inner = new Set(r.width > 64 && r.height > 64 ? names(r, 32) : []);
            return names(r, 4).filter((n) => !inner.has(n));
          }),
        };
      });
    const before = await hidden();
    await page.evaluate(() => window.__map.panBy([-140, 60], { duration: 0 }));
    await still(page);
    const after = await hidden();
    check(
      `${at}: no name cut by a button, the legend or the credit, the map moved or not`,
      before.drawn > 0 && !before.under.length && !after.under.length,
      JSON.stringify([before, after]),
    );
    await context.close();
  }

  // --- the communes' colours, then the streets: never neither, never both (handover.ts) -------------
  {
    const { context, page } = await visit("?mode=clair#10.6/48.892/2.24", "clair", {
      motion: true,
    });
    await still(page);
    await page.route(/\/tiles\/streets\.pmtiles/, async (r) => {
      await new Promise((ok) => setTimeout(ok, 700));
      await r.continue().catch(() => null);
    });
    const go = (zoom) =>
      page.evaluate(async (z) => {
        const m = window.__map;
        const seen = [];
        const look = () => {
          const v = m.style.getLayer("communes").paint.get("fill-opacity");
          seen.push({
            z: m.getZoom(),
            colours: v.constantOr ? v.constantOr(-1) : v,
            streets: m.isSourceLoaded("streets"),
            legend: document.querySelectorAll("[data-go='map.legend'] .leg .sw").length > 0,
          });
        };
        m.on("render", look);
        m.easeTo({ zoom: z, duration: 500 });
        await new Promise((ok) => m.once("idle", ok));
        m.off("render", look);
        return {
          seen,
          end: seen.at(-1),
          // MapLibre finds the features of a layer it does not draw at this zoom.
          drawn: m.getLayer("portions").isHidden(m.getZoom())
            ? 0
            : m.queryRenderedFeatures({ layers: ["portions"] }).length,
        };
      }, zoom);
    const into = await go(12.6);
    const waited = into.seen.filter((f) => f.z >= 11.5 && !f.streets);
    check(
      "zooming in on streets that are late: the communes' colours stay, and the legend's classes, until they are there; then the streets alone",
      waited.length > 2 &&
        waited.every((f) => f.colours > 0.99 && f.legend) &&
        into.end.colours === 0 &&
        !into.end.legend &&
        into.drawn > 0,
      JSON.stringify({
        waited: waited.length,
        least: Math.min(...waited.map((f) => f.colours)),
        end: into.end,
        drawn: into.drawn,
      }),
    );
    const back = await go(11.3);
    check(
      "back out to z11.3: the colours alone, whole, and the legend's classes",
      back.end.colours > 0.99 && back.end.legend && back.drawn === 0,
      JSON.stringify({ end: back.end, drawn: back.drawn }),
    );
    await context.close();
  }

  // --- an open area on the map ----------------------------------------------------------------------
  // The free part, read from the screen's own boxes: under the bar, beside the panel (over the
  // sheet and the credit on a phone).
  const place = (box) => {
    const at = (n) => document.querySelector(`[data-go='${n}']`).getBoundingClientRect();
    const [bar, panel, credit] = ["shell.bar", "shell.panel", "shell.attribution"].map(at);
    const beside = panel.width < innerWidth * 0.8;
    const free = {
      l: 0,
      t: bar.bottom,
      r: beside ? panel.left : innerWidth,
      b: Math.min(credit.top, beside ? innerHeight : panel.top),
    };
    if (panel.width < 200) return { dx: null, dy: null, fills: 0, panel: "closed" };
    const m = window.__map;
    const [a, b] = [m.project([box[0], box[3]]), m.project([box[2], box[1]])];
    const legend = document.querySelector("[data-go='shell.legend']:not([data-fold])");
    const top = legend?.getBoundingClientRect().top ?? innerHeight;
    return {
      dx: Math.round((a.x + b.x - free.l - free.r) / 2),
      dy: Math.round((a.y + b.y - free.t - free.b) / 2),
      off: Math.max(
        Math.abs(a.x + b.x - free.l - free.r) / 2 / (free.r - free.l),
        Math.abs(a.y + b.y - free.t - free.b) / 2 / (free.b - free.t),
      ),
      // How much of its height the legend hides (a wide screen; folded into a button elsewhere).
      hidden: Math.max(0, b.y - top) / (b.y - a.y),
      fills: Math.max((b.x - a.x) / (free.r - free.l), (b.y - a.y) / (free.b - free.t)),
    };
  };
  const outlined = () => {
    const m = window.__map;
    const order = m.getStyle().layers.map((l) => l.id);
    return {
      drawn: ["communes-selected", "deps-selected"].flatMap((id) =>
        m.queryRenderedFeatures({ layers: [id] }).map((f) => f.properties.c),
      ),
      over: ["communes-selected-edge", "deps-selected-edge"].every((id) =>
        ["communes", "communes-none", "deps", "streets"].every(
          (under) => order.indexOf(id) > order.indexOf(under),
        ),
      ),
    };
  };
  const bounds = await fetch(`${APP}tiles/areas.json`).then((r) => r.json());
  for (const [path, code] of [
    [`?insee=${INSEE}`, INSEE],
    [`?dep=${DEP}`, DEP],
  ]) {
    const { context, page } = await visit(`${path}&mode=clair`, "clair");
    await page.waitForSelector(hook("area.name"));
    await still(page);
    const p = await page.evaluate(place, bounds[code][2]);
    check(
      // 4 % off the middle at most: what a tall area moves by to come out from behind the legend.
      `${path}: whole, in the middle of the free part, as close as its size allows, its south out from behind the legend`,
      p.off <= 0.04 && p.fills >= 0.75 && p.fills <= 1 && p.hidden <= 0.04,
      JSON.stringify(p),
    );
    const seen = [];
    for (const zoom of [9, 11, 13, 15]) {
      const at = bounds[INSEE][2];
      await page.evaluate((o) => window.__map.jumpTo(o), {
        zoom,
        center: [at[0], (at[1] + at[3]) / 2],
      });
      await still(page);
      seen.push([zoom, await page.evaluate(outlined)]);
    }
    // A département's edge is not in view from close: its layer's place in the order is.
    check(
      `${path}: its outline over the colours and the streets, from z9 to z15`,
      seen.every(
        ([z, o]) =>
          o.over && (code === DEP ? z > 11 || o.drawn.includes(code) : o.drawn.includes(code)),
      ),
      seen.map(([z, o]) => `z${z} ${o.over ? "over" : "under"} ${o.drawn.length}`).join("; "),
    );
    await context.close();
  }
  {
    // An open département told apart from its neighbours, its communes drawn below their own zoom
    // (a phone frames most of them there).
    const { context, page } = await visit(`?dep=${DEP}&mode=clair`, "clair");
    await page.waitForSelector(hook("area.name"));
    await still(page);
    const read = (zoom, layers) =>
      page.evaluate(
        async ([z, ids]) => {
          const m = window.__map;
          m.jumpTo({ zoom: z });
          await new Promise((ok) => m.once("idle", ok));
          return ids.map((id) =>
            m.queryRenderedFeatures({ layers: [id] }).map((f) => f.properties),
          );
        },
        [zoom, layers],
      );
    const [near, none, veiled] = await read(7.2, ["near", "near-none", "deps-outside"]);
    const [outside] = await read(9, ["communes-outside"]);
    // The CI's extract has no neighbour to see veiled: the veil is there, over all but this one.
    const veil = await page.evaluate(() =>
      ["deps-outside", "communes-outside"].map((id) => [
        window.__map.getLayoutProperty(id, "visibility"),
        JSON.stringify(window.__map.getFilter(id)),
      ]),
    );
    check(
      "a département from far: its communes, its neighbours under the veil and never itself",
      near.length + none.length > 3 &&
        veiled.every((p) => p.c !== DEP) &&
        outside.every((p) => p.d !== DEP) &&
        veil.every(([shown, filter]) => shown === "visible" && filter.includes(`"${DEP}"`)),
      JSON.stringify([near.length, none.length, veiled.length, outside.length, veil]),
    );
    await context.close();
  }
  {
    // The framing holds against what the hand had left to give (a wheel's last turns), leaves the
    // map to whoever takes it, and follows the window while nobody has.
    const { context, page } = await visit("?mode=clair#10/48.8/2.6", "clair", { motion: true });
    await still(page);
    const open = (code) =>
      page.evaluate((c) => {
        history.pushState({}, "", `?insee=${c}&mode=clair${location.hash}`);
        dispatchEvent(new PopStateEvent("popstate", { state: {} }));
      }, code);
    const turn = () =>
      page.evaluate(async () => {
        const box = window.__map.getCanvasContainer();
        await new Promise((ok) => window.__map.once("movestart", ok));
        for (let i = 0; i < 12; i++) {
          box.dispatchEvent(
            new WheelEvent("wheel", {
              deltaY: 40,
              clientX: 300,
              clientY: 200,
              bubbles: true,
              cancelable: true,
            }),
          );
          await new Promise((ok) => setTimeout(ok, 40));
        }
      });
    await Promise.all([turn(), open(INSEE)]);
    await page.waitForSelector(hook("area.name"));
    await still(page);
    const held = await page.evaluate(place, bounds[INSEE][2]);
    check(
      "a wheel still turning when an area opens: framed all the same",
      held.off <= 0.04 && held.fills >= 0.75,
      JSON.stringify(held),
    );
    const size = page.viewportSize();
    await page.setViewportSize(
      device === "phone" ? { width: 430, height: 760 } : { width: 1180, height: 760 },
    );
    await page.waitForTimeout(700);
    await still(page);
    const again = await page.evaluate(place, bounds[INSEE][2]);
    check(
      "the window another size: framed again",
      again.off <= 0.04 && again.fills >= 0.75 && again.fills <= 1,
      JSON.stringify(again),
    );
    // Somebody moves the map: it is theirs.
    const box = await page.locator("canvas.maplibregl-canvas").boundingBox();
    const [x, y] = [box.x + 200, box.y + 160];
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 60, y + 40, { steps: 6 });
    await page.mouse.up();
    await still(page);
    const mine = await page.evaluate(() => window.__map.getCenter().toArray());
    await page.setViewportSize(size);
    await page.waitForTimeout(700);
    await still(page);
    const kept = await page.evaluate(place, bounds[INSEE][2]);
    check(
      "the map moved by hand: left there when the window changes size",
      Math.hypot(kept.dx, kept.dy) > 30,
      JSON.stringify([kept, mine]),
    );
    await context.close();
  }
  if (device === "wide") {
    // The area under the mouse: outlined, named in the legend with its class; gone with the mouse.
    const { context, page } = await visit("?mode=clair#10.5/48.8977/2.2377", "clair");
    await still(page);
    const p = await page.evaluate(() => {
      const q = window.__map.project([2.2377, 48.8977]);
      return [q.x, q.y];
    });
    const high = () =>
      page.evaluate(() => document.querySelector("[data-go='shell.legend']").offsetHeight);
    const before = await high();
    await page.mouse.move(p[0] - 3, p[1]);
    await page.mouse.move(p[0], p[1]);
    await page.waitForTimeout(400);
    const over =
      (await page
        .locator(hook("map.legend-over"))
        .textContent()
        .catch(() => "")) ?? "";
    const drawn = await page.evaluate(() =>
      window.__map.queryRenderedFeatures({ layers: ["communes-hover"] }).map((f) => f.properties.c),
    );
    const after = await high();
    await page.mouse.move(60, 10);
    await page.waitForTimeout(300);
    check(
      "the commune under the mouse: outlined, named with its class, the legend's box no taller",
      /^\S.* · (entre|moins|\d|aucune)/.test(over.trim()) &&
        drawn.length > 0 &&
        before === after &&
        (await page.locator(hook("map.legend-over")).count()) === 0,
      JSON.stringify({ over, drawn: drawn.length, before, after }),
    );
    await context.close();
  }
  {
    const { context, page } = await visit(`?insee=${INSEE}&mode=clair`, "clair", {
      lateFrame: 4000,
    });
    await page.waitForSelector(hook("area.name"));
    await page.waitForTimeout(4200);
    await still(page);
    const o = await page.evaluate(outlined);
    check("the map drawn after the panel (a hidden tab): outlined", o.drawn.includes(INSEE));
    await context.close();
  }
  {
    const { context, page } = await visit("?mode=clair#12/48.8977/2.2377", "clair");
    await still(page);
    // Two areas in a row, the first one still asking for the areas' index.
    await page.evaluate(
      ([first, then]) => {
        for (const code of [first, then]) {
          history.pushState({}, "", `?insee=${code}&mode=clair`);
          dispatchEvent(new PopStateEvent("popstate", { state: {} }));
        }
      },
      ["92050", INSEE],
    );
    await page.waitForSelector(hook("area.name"));
    await still(page);
    const [o, p] = [await page.evaluate(outlined), await page.evaluate(place, bounds[INSEE][2])];
    check(
      "an area opened over one still opening: its panel open, outlined, framed, the first one's end undoes nothing",
      o.drawn.includes(INSEE) && !o.drawn.includes("92050") && p.fills >= 0.75 && p.off <= 0.04,
      JSON.stringify([o, p]),
    );
    await context.close();
  }

  {
    // A commune without a camera has no rank among its neighbours (« 0 caméra », « 1er / 15 »).
    const { context, page } = await visit("?mode=clair#12/48.8977/2.2377", "clair");
    await page.route("**/data/jeu/places/92.json*", async (r) => {
      const body = await (await r.fetch()).json();
      const c = body.communes[INSEE];
      Object.assign(c, { cameras: 0, epci: { ...c.epci, kind: "metropole", rank: 1, of: 15 } });
      await r.fulfill({ json: body });
    });
    // The count read is the API's, one for the whole panel: none there either.
    await page.route("**/api/area/cameras*", (r) =>
      r.fulfill({
        json: {
          ...AREA,
          total: 0,
          matched: 0,
          counts: {},
          rows: [],
          todo: { total: 0, rows: [] },
        },
      }),
    );
    await page.goto(`${APP}?insee=${INSEE}&mode=clair`);
    await page.waitForFunction(
      () => document.querySelector("[data-go='area.name']")?.textContent === "Courbevoie",
    );
    const figures = await page.textContent(hook("area.figures"));
    check(
      "no camera, no rank",
      figures.includes("non classée") && !figures.includes("/ 15"),
      figures.replace(/\s+/g, " ").trim(),
    );
    await context.close();
  }

  // --- a camera's sheet: its breadcrumb, on every screen ------------------------------------------
  {
    const { context, page } = await visit("?mode=clair#17/48.8977/2.2377", "clair");
    const held = await page.waitForFunction(
      () =>
        window.__map?.getSource("detail") &&
        window.__map.querySourceFeatures("detail", { sourceLayer: "cameras" })[0]?.properties.id,
      null,
      { timeout: 30000 },
    );
    const id = await held.jsonValue();
    await page.goto(`${APP}?cam=${id}&mode=clair#17/48.8977/2.2377`);
    await page.waitForSelector(hook("fiche.name"));
    const crumbs = page.locator(hook("shell.crumbs"));
    check(
      "a camera's sheet: its breadcrumb is seen, on a phone too",
      (await crumbs.isVisible()) && /carte/i.test((await crumbs.textContent()) ?? ""),
      String(await crumbs.textContent()),
    );
    await context.close();
  }

  // --- a long name in the breadcrumb: one line, cut, « carte » whole ------------------------------
  {
    const { context, page } = await visit("?mode=clair#12/48.8977/2.2377", "clair");
    await page.route("**/data/jeu/places/92.json*", async (r) => {
      const body = await (await r.fetch()).json();
      body.communes[INSEE].name = "Saint-Germain-de-Tallevende-la-Lande-Vaumont";
      body.departement.name = "Alpes-de-Haute-Provence";
      await r.fulfill({ json: body });
    });
    await page.goto(`${APP}?insee=${INSEE}&mode=clair`);
    await page.waitForFunction(() =>
      /Tallevende/.test(document.querySelector("[data-go='shell.crumbs']")?.textContent ?? ""),
    );
    const c = await page.evaluate(() => {
      const nav = document.querySelector("[data-go='shell.crumbs']");
      const box = (e) => e.getBoundingClientRect();
      const [map, dep] = nav.querySelectorAll("a");
      const close = [...document.querySelectorAll(".go-panel .x")].find((e) => e.checkVisibility());
      return {
        height: Math.round(box(nav).height),
        whole: map.scrollWidth <= map.clientWidth + 1,
        dep: Math.round(box(dep).width),
        inside: box(nav).right <= box(close).left,
      };
    });
    check(
      "a long name: the breadcrumb on one line, before the ✕, « carte » whole",
      c.height <= 45 && c.whole && c.dep >= 44 && c.inside,
      JSON.stringify(c),
    );
    if (device === "phone") {
      await page.goto(`${APP}?projet&mode=clair`);
      await page.waitForSelector(`${hook("projet.legal")} a`);
      const low = await page.evaluate(
        () =>
          [...document.querySelectorAll("[data-go='projet.legal'] a")]
            .map((e) => e.getBoundingClientRect())
            .filter((r) => r.width < 43.5 || r.height < 43.5).length,
      );
      check("« le projet »: its legal links 44 px to touch", low === 0, String(low));
    }
    await context.close();
  }

  // --- the tab's icon ---------------------------------------------------------------------------
  {
    const { context, page } = await visit("?mode=clair", "clair");
    const corners = await page.evaluate(async () => {
      const out = [];
      for (const l of document.querySelectorAll("link[rel='icon']")) {
        const img = new Image();
        img.src = l.href;
        await img.decode();
        const c = document.createElement("canvas");
        [c.width, c.height] = [img.width, img.height];
        const g = c.getContext("2d");
        g.drawImage(img, 0, 0);
        out.push(g.getImageData(0, img.height - 1, 1, 1).data[3]);
      }
      return out;
    });
    check(
      "the tab's icons are see-through at their corners",
      corners.length >= 4 && corners.every((a) => a === 0),
      corners.join(" "),
    );
    await context.close();
  }

  // --- the filters' shapes ---------------------------------------------------------------------
  for (const width of device === "wide" ? [1440, 900, 768] : [390, 320]) {
    const { context, page } = await visit(`?filtres&mode=clair`, "clair");
    await page.setViewportSize({ width, height: 844 });
    await page.waitForSelector(`${hook("filters.kind")} svg`);
    const out = await page.evaluate(() => {
      const bad = [];
      for (const b of document.querySelectorAll("[data-go='filters.kind']")) {
        const box = b.getBoundingClientRect();
        // The extract counts tens; the country, tens of thousands.
        const number = b.querySelector("b");
        number.textContent = "24\u00a0388";
        const range = document.createRange();
        range.selectNodeContents(number);
        const n = range.getBoundingClientRect();
        const g = b.querySelector(".gs svg").getBoundingClientRect();
        range.selectNode(b.lastChild);
        const name = range.getBoundingClientRect();
        const inside = [n, g, name].every(
          (r) =>
            r.left >= box.left - 0.5 &&
            r.right <= box.right + 0.5 &&
            r.top >= box.top - 0.5 &&
            r.bottom <= box.bottom + 0.5,
        );
        const apart = n.bottom <= g.top + 1 && g.bottom <= name.top + 1;
        if (!inside || !apart) bad.push([b.dataset.id, Math.round(box.width), inside, apart]);
      }
      return { n: document.querySelectorAll("[data-go='filters.kind']").length, bad };
    });
    check(
      `${width} px: the filters' shapes, their number, drawing and name apart and inside their box`,
      out.n >= 6 && out.bad.length === 0,
      JSON.stringify(out),
    );
    await context.close();
  }
} finally {
  await browser.close();
  server.kill();
}
const failed = checks.filter((c) => !c.ok).length;
console.log(`${checks.length - failed} ok, ${failed} FAIL`);
process.exit(failed ? 1 : 0);

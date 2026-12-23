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
//   just over a phone's width, the welcome whole in the window and the folded legend beside no
//   button it would cover; a phone lying down, the sign-in window whole;
//   an open area whole, in the middle of the part of the map left free, as close as its size
//   allows, its outline over the colours at every zoom, and kept when another area opened before
//   it is only then taken down.
// Exits non-zero if a check failed.
//   node bench/smoke-pose.mjs [--browser webkit|chromium] [--port N]
// The gate runs it twice: WebKit on a phone, Chromium on a wide screen.
import { spawn } from "node:child_process";
import { chromium, devices, webkit } from "playwright";
import { preview, requireTiles, WEB } from "./dist.mjs";
import { launchOptions, pageErrors } from "./ui.mjs";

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

const visibleHint = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll("[data-go='map.legend-note'] .nt > span:not(.off)")]
      .map((e) => e.innerText)
      .join(" "),
  );

async function visit(
  path,
  mode,
  { lateFrame = 0, motion = false, size, waiting = 0, before } = {},
) {
  const context = await browser.newContext({
    ...(device === "phone" ? PHONE : WIDE),
    ...(size && { viewport: size }),
    locale: "fr-FR",
    colorScheme: mode === "sombre" ? "dark" : "light",
    reducedMotion: motion ? "no-preference" : "reduce",
  });
  // What waits on the device (participate/queue.ts): stored before the page reads it.
  if (waiting)
    await context.addInitScript((n) => {
      const req = indexedDB.open("participation", 1);
      req.onupgradeneeded = () => {
        const store = req.result.createObjectStore("outbox", { keyPath: "uuid" });
        for (let i = 0; i < n; i++)
          store.put({
            uuid: `5eed${String(i).padStart(4, "0")}-0000-4000-8000-000000000000`,
            n: i,
            tries: 0,
            body: { kind: "verify", camera: "n998633844", answer: "present" },
          });
      };
      req.onsuccess = () => req.result.close();
    }, waiting);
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
  await before?.(page);
  const errors = [];
  pageErrors(page, (e) => errors.push(e));
  await page.route("**/api/**", (r) => {
    const p = new URL(r.request().url()).pathname;
    // Offline for a send: it stays on the device.
    if (waiting && p === "/api/contributions") return r.abort();
    if (waiting && p === "/api/config") return r.fulfill({ json: { contributions: true } });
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
        // Each to-do's points against the middle of its row.
        points: [...panel.querySelectorAll("[data-go='commune.todo-row']")].map((a) => {
          const [row, p] = [a, a.querySelector(".p")].map((e) => e.getBoundingClientRect());
          return p.top + p.height / 2 - row.top - row.height / 2;
        }),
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
    check(
      `${mode}: « à faire ici »: each « +100 » in the middle of its row`,
      area.points.length > 0 && area.points.every((dy) => Math.abs(dy) <= 1.5),
      area.points.map((dy) => dy.toFixed(1)).join(" "),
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

  // --- the narrowest phones, a send waiting: its counter beside the « légende » button --------
  if (device === "phone")
    for (const [width, waiting] of [
      [320, 1],
      [320, 12],
      [360, 12],
      [390, 1],
    ]) {
      const { context, page } = await visit("#17.6/48.8977/2.2377", "clair", {
        size: { width, height: 568 },
        waiting,
      });
      await page.waitForFunction(() => document.getElementById("queue-count")?.hidden === false);
      await page.waitForFunction(
        (h) => document.querySelector(h)?.dataset.fold === "closed",
        hook("shell.legend"),
      );
      const seen = await page.evaluate(() => {
        const buttons = [
          ...document.querySelectorAll(".madd > button:not([hidden])"),
          document.querySelector("[data-go='shell.legend-fold']"),
        ];
        return buttons.map((b) => {
          const r = b.getBoundingClientRect();
          const y = r.top + r.height / 2;
          const taps = [r.left + 3, r.left + r.width / 2, r.right - 3].filter(
            (x) => !b.contains(document.elementFromPoint(x, y)),
          );
          return {
            text: b.innerText.trim(),
            at: [r.left, r.top, r.right, r.bottom].map(Math.round),
            covered: taps.length,
          };
        });
      });
      check(
        `${width} px, ${waiting} waiting to be sent: no button of the map over another`,
        seen.some((b) => /attente/i.test(b.text)) &&
          seen.every((b) => !b.covered && b.at[0] >= 0 && b.at[2] <= width),
        JSON.stringify(seen),
      );
      await context.close();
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
    const middle = (s) => {
      const r = document.querySelector(s).getBoundingClientRect();
      return (r.top + r.bottom) / 2;
    };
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
      below: legend.top >= attr.bottom && legend.bottom <= innerHeight,
      title: middle("[data-go='shell.legend'] .fh > span:first-child"),
      button: middle("[data-go='shell.legend-fold']"),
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
    // On a phone's half sheet it hangs below the map, which it hid for the most part (2026-12-22).
    check(
      `${w} × ${h}: the legend's box on an opaque ground, ${device === "phone" ? "below the map, on the screen" : "inside the map"}`,
      /^rgb\(/.test(open.ground) &&
        (device === "phone" ? open.below : open.inside) &&
        open.fold === (w === 1440 ? null : "open"),
      JSON.stringify(open),
    );
    if (open.fold)
      check(
        `${w} × ${h}: the legend unfolded, « [−] » on its title's middle line`,
        Math.abs(open.title - open.button) <= 1,
        `${open.title} ${open.button}`,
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

  // --- the communes' colours, then the streets: never an empty map, never a flash (handover.ts) -----
  for (const motion of [true, false]) {
    const way = motion ? "" : ", under reduced motion";
    const { context, page } = await visit("?mode=clair#10.6/48.892/2.24", "clair", { motion });
    await still(page);
    await page.route(/\/tiles\/streets\.pmtiles/, async (r) => {
      await new Promise((ok) => setTimeout(ok, 700));
      await r.continue().catch(() => null);
    });
    // Each frame of a zoom: how much of the communes' colours is left, what the legend says.
    const go = (zoom, how = "easeTo") =>
      page.evaluate(
        async ([z, by]) => {
          const m = window.__map;
          const seen = [];
          const look = () => {
            const v = m.style.getLayer("communes").paint.get("fill-opacity");
            seen.push({
              t: performance.now(),
              z: m.getZoom(),
              part: v.constantOr ? v.constantOr(-1) : v,
              streets: m.isSourceLoaded("streets"),
              legend: document.querySelectorAll("[data-go='map.legend'] .leg .sw").length > 0,
            });
          };
          m.on("render", look);
          m[by]({ zoom: z, duration: 500 });
          await new Promise((ok) => m.once("idle", ok));
          // The tint's own time, then its leaving.
          await new Promise((ok) => setTimeout(ok, 1700));
          m.off("render", look);
          let least = 1;
          let jump = 0;
          for (let i = 0; i < seen.length; i++) {
            if (!seen[i].streets) least = Math.min(least, seen[i].part);
            for (let j = i + 1; j < seen.length && seen[j].t - seen[i].t <= 100; j++)
              jump = Math.max(jump, Math.abs(seen[j].part - seen[i].part));
          }
          return {
            // The least colour left while the streets were not there; the most lost in 0.1 s.
            least,
            jump: Math.round(jump * 100) / 100,
            waited: seen.filter((f) => f.z >= 11.5 && !f.streets).length,
            // The legend says the classes as long as the colours are whole, no longer.
            said: seen.filter((f) => f.legend !== f.part > 0.99 && f.t - seen[0].t > 600).length,
            end: seen.at(-1),
            // MapLibre finds the features of a layer it does not draw at this zoom.
            drawn: m.getLayer("portions").isHidden(m.getZoom())
              ? 0
              : m.queryRenderedFeatures({ layers: ["portions"] }).length,
          };
        },
        [zoom, how],
      );
    // The z8 tile a zoom out will show around the view (fararound.ts): at rest, not on the way in.
    await page.evaluate(() => {
      window.__far = [];
      window.__map.on("sourcedataloading", (e) => {
        if (e.sourceId === "admin-far" && e.tile)
          window.__far.push(window.__map.isMoving() ? "moving" : "rest");
      });
    });
    const into = await go(12.6);
    const rest = await page.evaluate(async () => {
      for (let i = 0; i < 80 && !window.__far.length; i++)
        await new Promise((ok) => setTimeout(ok, 100));
      return window.__far;
    });
    check(
      `what a zoom out will uncover is asked for once the map rests, never on the way in${way}`,
      rest.length > 0 && rest.every((w) => w === "rest"),
      rest.join(" "),
    );
    check(
      `zooming in on streets that are late${way}: a tint of the communes' colours stays until they are there, then the streets alone; no flash`,
      into.waited > 2 &&
        into.least > 0.17 &&
        into.jump <= 0.55 &&
        into.end.part === 0 &&
        !into.end.legend &&
        into.drawn > 0,
      JSON.stringify(into),
    );
    const back = await go(11.3);
    check(
      `back out to z11.3${way}: the colours whole again, and the legend's classes`,
      back.end.part > 0.99 && back.end.legend && back.drawn === 0,
      JSON.stringify(back),
    );
    const over = await go(15.5, "jumpTo");
    check(
      `from the communes straight to the street${way}: never their whole colour over it`,
      over.end.part <= 0.18 && !over.end.legend && over.jump <= 0.18,
      JSON.stringify(over),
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
      over: Math.round(a.y - free.t),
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
  if (device === "wide") {
    // An area whose south would stand behind the legend: a tall commune in a common low window,
    // where it goes up further than the 4 % above, under the bar without touching it; a département
    // whose legend grows while the map flies there, as a filter's does, written late (the extract is
    // small: all of it is framed at the streets, where the filters' legend has no second line).
    const low = { width: 1280, height: 720 };
    for (const [what, code, options, fills = 0.75] of [
      ["1280 × 720", "92050", { size: low }],
      ["1366 × 657, a laptop's", "92050", { size: { width: 1366, height: 657 } }, 0.62],
      ["1280 × 720, its legend grown while it flies", DEP, { size: low, motion: true }],
    ]) {
      const link = `?${code === DEP ? "dep" : "insee"}=${code}&mode=clair`;
      // Opened on the map for the one that flies: a page opened by its link goes straight there.
      const { context, page } = await visit(
        options.motion ? "?mode=clair#10/48.8/2.6" : link,
        "clair",
        options,
      );
      if (options.motion) {
        await still(page);
        await page.evaluate((to) => {
          history.pushState({}, "", `${to}${location.hash}`);
          dispatchEvent(new PopStateEvent("popstate", { state: {} }));
        }, link);
        await page.waitForFunction(() => window.__map.isMoving());
        await page.evaluate(() => {
          document.querySelector("[data-go='shell.legend-body']").style.paddingBottom = "44px";
        });
      }
      await page.waitForSelector(hook("area.name"));
      await still(page);
      const p = await page.evaluate(place, bounds[code][2]);
      check(
        `${what}: the area whole above the legend, a little ground under the bar, still close`,
        p.hidden === 0 && p.over >= 12 && p.off <= 0.12 && p.fills >= fills,
        JSON.stringify(p),
      );
      await context.close();
    }
  }
  {
    // « accueil › le projet »: its link, as tall as a finger on a phone, and its page on one line.
    const { context, page } = await visit("?projet&mode=clair", "clair");
    await page.waitForSelector(`${hook("projet.accueil")}`);
    const [link, here] = await page.evaluate(() =>
      ["a", "b"].map((tag) => {
        const words = document.querySelector(`.go-projet .crb ${tag}`);
        const range = document.createRange();
        range.selectNodeContents(words);
        const r = range.getBoundingClientRect();
        return (r.top + r.bottom) / 2;
      }),
    );
    check(
      "« le projet »: « accueil » on the line of the page's name",
      Math.abs(link - here) <= 1,
      `${link} against ${here}`,
    );
    await context.close();
  }
  {
    // The legend says what is drawn: an open département shows its communes at every zoom, under a
    // filter too (it said « ses rues… touchez-le », the départements' sentence, below z8).
    const { context, page } = await visit(`?dep=${DEP}&qui=pub&mode=clair`, "clair");
    await page.waitForSelector(hook("area.name"));
    await still(page);
    if (device === "phone") await page.locator(hook("shell.legend-fold")).click();
    const said = () =>
      page.evaluate(async () => {
        const m = window.__map;
        m.jumpTo({ zoom: 7.2 });
        await new Promise((ok) => m.once("idle", ok));
        return document.querySelector("[data-go='shell.legend']").innerText.replace(/\s+/g, " ");
      });
    const open = await said();
    check(
      "a département open under a filter, seen from far: the legend speaks of its communes",
      /une commune pour l’ouvrir/.test(open),
      open,
    );
    await context.close();
  }
  {
    // « publiques » alone keeps the areas' colours: over an open commune the legend says its own
    // class, not « une commune pour l’ouvrir ».
    const { context, page } = await visit("?insee=92026&qui=pub&mode=clair", "clair");
    await page.waitForSelector(hook("area.name"));
    await still(page);
    await page.evaluate(() => window.__map.jumpTo({ zoom: 10.5 }));
    if (device === "phone") await page.locator(hook("shell.legend-fold")).click();
    const over = await page
      .waitForSelector(hook("map.legend-open"), { timeout: 5000 })
      .then((e) => e.textContent())
      .catch(() => "");
    const legend = await page.locator(hook("shell.legend")).innerText();
    check(
      "a commune open under « publiques »: the legend says its class",
      /^courbevoie · /i.test(over.trim()) && !/pour l’ouvrir/.test(await visibleHint(page)),
      legend.replace(/\s+/g, " "),
    );
    await context.close();
  }
  {
    // A long name there is read whole, on two lines if need be, and its accents with it.
    const { context, page } = await visit("?insee=92035&qui=pub&mode=clair", "clair");
    await page.waitForSelector(hook("area.name"));
    await still(page);
    await page.evaluate(() => window.__map.easeTo({ zoom: 10.5, duration: 200 }));
    if (device === "phone") await page.setViewportSize({ width: 320, height: 568 });
    if (device === "phone") await page.locator(hook("shell.legend-fold")).click();
    const said = `:is(${hook("map.legend-open")}, ${hook("map.legend-over")})`;
    await page.waitForSelector(said, { timeout: 5000 });
    const whole = await page.evaluate((sel) => {
      const e = document.querySelector(sel);
      const name = e.querySelector("b");
      const box = document.querySelector("[data-go='shell.legend']").getBoundingClientRect();
      const info = document
        .querySelector("[data-go='map.legend-note'] summary")
        .getBoundingClientRect();
      const words = document.createRange();
      words.selectNodeContents(e);
      const rects = [...words.getClientRects()];
      return {
        text: e.textContent.replace(/\s+/g, " "),
        clipped:
          getComputedStyle(name).overflowY !== "visible" || name.scrollWidth > name.offsetWidth,
        inside: rects.every((r) => r.left >= box.left && r.right <= box.right),
        clear: rects.every((r) => r.right <= info.left || r.left >= info.right),
        tall: e.getBoundingClientRect().height,
      };
    }, said);
    check(
      "the open commune's long name in the legend: whole, off the « i »",
      /garenne-colombes · \S/i.test(whole.text) && !whole.clipped && whole.inside && whole.clear,
      JSON.stringify(whole),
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
    const [near, none, ground] = await read(7.2, ["near", "near-none", "around"]);
    const [closer] = await read(9, ["around"]);
    // The CI's extract has no neighbour to see under it: the ground is there, whole, over all but
    // this one, and the borders above it.
    const around = await page.evaluate(() => {
      const m = window.__map;
      const order = m.getStyle().layers.map((l) => l.id);
      return {
        shown: ["around", "around-line"].map((id) => m.getLayoutProperty(id, "visibility")),
        filter: JSON.stringify(m.getFilter("around")),
        opacity: m.getPaintProperty("around", "fill-opacity"),
        over: ["communes", "communes-none", "near", "deps"].every(
          (id) => order.indexOf(id) < order.indexOf("around"),
        ),
      };
    });
    check(
      "a département from far: its communes, its neighbours without their colours and never itself",
      near.length + none.length > 3 &&
        [...ground, ...closer].every((p) => p.c !== DEP) &&
        around.shown.every((v) => v === "visible") &&
        around.filter.includes(`"${DEP}"`) &&
        around.opacity === 1 &&
        around.over,
      JSON.stringify([near.length, none.length, ground.length, around]),
    );
    await context.close();
  }
  if (device === "wide") {
    // The area under the mouse, a long name: the legend's box neither grows nor jumps, the class whole.
    const { context, page } = await visit("?mode=clair#10/48.8977/2.2377", "clair");
    await still(page);
    const said = await page.evaluate(async () => {
      const m = window.__map;
      const box = document.querySelector("[data-go='shell.legend']");
      const before = box.getBoundingClientRect().height;
      const real = m.queryRenderedFeatures.bind(m);
      m.queryRenderedFeatures = (...a) =>
        real(...a).map((f) => {
          if (f.properties.nm)
            f.properties.nm = "Saint-Germain-de-Tallevende-la-Lande-Vaumont-sur-l’Arbresle";
          return f;
        });
      const f = real({ layers: ["communes"] })[0];
      const flat = f.geometry.coordinates.flat(9);
      const mean = (axis) => {
        const v = flat.filter((_, k) => k % 2 === axis);
        return v.reduce((a, b) => a + b, 0) / v.length;
      };
      const p = m.project([mean(0), mean(1)]);
      return { before, x: p.x, y: p.y };
    });
    const map = await page.locator("#map").boundingBox();
    await page.mouse.move(map.x + said.x - 3, map.y + said.y);
    await page.mouse.move(map.x + said.x, map.y + said.y, { steps: 3 });
    await page.waitForSelector(hook("map.legend-over"), { timeout: 5000 });
    const over = await page.evaluate(() => {
      const e = document.querySelector("[data-go='map.legend-over']");
      const [name, range] = e.children;
      const cs = getComputedStyle(name);
      return {
        after: document.querySelector("[data-go='shell.legend']").getBoundingClientRect().height,
        cut: name.scrollWidth > name.clientWidth,
        // Cut at its end only: its accents rise over the line's 20 px.
        accents: cs.overflowY === "visible" && cs.overflowX !== "visible",
        range: range.scrollWidth <= range.clientWidth + 1 && range.textContent,
        inside:
          range.getBoundingClientRect().right <=
          document.querySelector("[data-go='shell.legend']").getBoundingClientRect().right,
      };
    });
    check(
      "a commune with a long name under the mouse: its name cut, its class whole, the box as tall",
      Math.abs(over.after - said.before) < 0.5 &&
        over.cut &&
        over.accents &&
        over.range &&
        over.inside,
      JSON.stringify([said.before, over]),
    );
    await context.close();
  }
  {
    // The mode changed with the map open: the map as it was, whole, until the new one is ready
    // (light parks and communes stood on the dark ground for half a second).
    const { context, page } = await visit("?mode=clair#10/48.8977/2.2377", "clair", {
      motion: true,
    });
    await still(page);
    const seen = await page.evaluate(async () => {
      const m = window.__map;
      const mixed = [];
      let held = 0;
      const look = () => {
        const over = document.querySelector(".map-held");
        if (over) held++;
        else if (held && !m.areTilesLoaded()) mixed.push(Math.round(performance.now()));
      };
      m.on("render", look);
      const shown = (name) =>
        [...document.querySelectorAll(`[data-go='${name}']`)].find((e) => e.checkVisibility());
      if (!shown("shell.mode")) shown("shell.menu").click();
      await new Promise((ok) => setTimeout(ok, 100));
      (shown("shell.mode") ?? shown("shell.menu.theme")).click();
      await new Promise((ok) => setTimeout(ok, 3000));
      return { held, mixed: mixed.length, left: document.querySelectorAll(".map-held").length };
    });
    check(
      "the mode changed on an open map: the old one held whole until the new one is drawn, then gone",
      seen.held > 0 && seen.mixed === 0 && seen.left === 0,
      JSON.stringify(seen),
    );
    await context.close();
  }
  {
    // From the whole country to a département: its own z8 tiles alone are asked for on the way (the
    // z8 tiles of every view the flight crossed came first, 2026-12-22), and « admin »'s are not read
    // again.
    const { context, page } = await visit("?mode=clair#6/46.6/2.4", "clair", { motion: true });
    await still(page);
    const asked = await page.evaluate(async (dep) => {
      const m = window.__map;
      const near = new Set();
      const again = [];
      const before = new Set();
      const squares = { moving: 0, rest: 0 };
      m.on("sourcedataloading", (e) => {
        if (!e.tile) return;
        if (e.sourceId === "admin-near") near.add(e.tile.tileID.key);
        if (e.sourceId === "admin") before.add(e.tile.uid);
        if (e.sourceId === "label-room") squares[m.isMoving() ? "moving" : "rest"]++;
      });
      m.on("sourcedata", (e) => {
        if (!e.tile || e.sourceId !== "admin") return;
        if (!before.has(e.tile.uid)) again.push(e.tile.tileID.key);
      });
      history.pushState({}, "", `?dep=${dep}&mode=clair${location.hash}`);
      dispatchEvent(new PopStateEvent("popstate", { state: {} }));
      await new Promise((ok) => m.once("moveend", ok));
      await new Promise((ok) => m.once("idle", ok));
      return { near: near.size, again: again.length, squares, zoom: m.getZoom() };
    }, DEP);
    check(
      "from the country to a département: its own tiles alone asked for on the way, none read again",
      asked.near > 0 && asked.near <= 4 && asked.again === 0 && asked.zoom > 8,
      JSON.stringify(asked),
    );
    // The names' blank squares (labelroom.ts) are placed again at rest: none in the communes' way.
    check(
      "on that way the names' blank squares ask for no tile, then for theirs at rest",
      asked.squares.moving === 0 && asked.squares.rest > 0,
      JSON.stringify(asked.squares),
    );
    await context.close();
  }
  // A page opened on an area by its link goes straight there, behind « Chargement »: it flew from
  // Paris unseen, 3 to 5 s, reading the tiles of all it crossed (2026-12-23). First the basemap
  // late, so that the first load is not over when the area's frame is known; then the frames
  // late (a slow network), read once the map is shown.
  for (const [what, late] of [
    ["behind « Chargement »", "**/basemap.pmtiles"],
    ["once the areas' frames are read, late", "**/tiles/areas.json"],
  ]) {
    const before = async (page) => {
      await page.route(late, async (r) => {
        if (late.endsWith("areas.json"))
          await page.waitForFunction(() => !("loading" in document.documentElement.dataset));
        await new Promise((ok) => setTimeout(ok, 400));
        await r.continue().catch(() => {});
      });
      await page.addInitScript(() => {
        window.__zooms = [];
        const wait = () => {
          if (!window.__map) return requestAnimationFrame(wait);
          window.__map.on("zoom", () => window.__zooms.push(window.__map.getZoom()));
          window.__map.on("moveend", (e) => {
            if (e.framing) window.__framed = window.__map.getZoom();
          });
        };
        wait();
      });
    };
    const { context, page } = await visit(`?dep=${DEP}&mode=clair`, "clair", {
      motion: true,
      before,
    });
    await page.waitForFunction(() => window.__framed !== undefined, null, { timeout: 15000 });
    const way = await page.evaluate(() => ({ zooms: window.__zooms.length, at: window.__framed }));
    check(
      `a link to a département: the map straight at its place, no flight, ${what}`,
      way.zooms <= 1 && way.at > 8 && way.at < 12.5,
      JSON.stringify(way),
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
      window.__map
        .queryRenderedFeatures({ layers: ["communes-hover"] })
        .filter((f) => f.state.over)
        .map((f) => f.properties.c),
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
    // The mouse across the map, then a click: no tile is read again for the areas crossed (they
    // held back the open commune's outline and streets, 2026-12-22).
    await still(page);
    await page.evaluate(() => {
      const m = window.__map;
      window.__crossed = [];
      window.__read = [];
      m.on("mousemove", (e) => {
        const f = m.queryRenderedFeatures(e.point, { layers: ["communes", "communes-none"] })[0];
        const code = f?.properties.c;
        if (code && code !== window.__crossed.at(-1)) window.__crossed.push(code);
      });
      m.on("sourcedata", (e) => {
        if (e.tile) window.__read.push(e.sourceId);
      });
    });
    // The extract's four communes, one after the other, eight times.
    const middles = await page.evaluate(
      (boxes) =>
        boxes.map(([w, s, e, n]) => {
          const q = window.__map.project([(w + e) / 2, (s + n) / 2]);
          return [q.x, q.y];
        }),
      ["92026", "92035", "92050", "92062"].map((c) => bounds[c][2]),
    );
    for (let i = 0; i < 32; i++) {
      await page.mouse.move(...middles[i % 4]);
      await page.waitForTimeout(40);
    }
    const swept = await page.evaluate(() => ({
      crossed: window.__crossed.length,
      read: window.__read.length,
    }));
    await page.mouse.click(p[0], p[1]);
    await page
      .waitForFunction(
        () =>
          !window.__map.isMoving() &&
          window.__map.queryRenderedFeatures({ layers: ["communes-selected"] }).length > 0,
        null,
        { timeout: 20000 },
      )
      .catch(() => null);
    check(
      "thirty communes crossed by the mouse: not one tile read again, and a click opens its commune",
      swept.crossed >= 30 && swept.read === 0 && /[?&]insee=/.test(page.url()),
      JSON.stringify({ ...swept, url: page.url().split("?")[1] }),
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

  // --- long names in the breadcrumb: one line, the middle cut first, as much on each side of « › » --
  {
    const { context, page } = await visit("?mode=clair#12/48.8977/2.2377", "clair");
    const crumbs = async (commune) => {
      await page.unroute("**/data/jeu/places/92.json*");
      await page.route("**/data/jeu/places/92.json*", async (r) => {
        const body = await (await r.fetch()).json();
        body.communes[INSEE].name = commune;
        body.departement.name = "Alpes-de-Haute-Provence et Bouches-du-Rhône";
        await r.fulfill({ json: body });
      });
      await page.goto(`${APP}?insee=${INSEE}&mode=clair`);
      await page.waitForFunction(
        (name) =>
          document.querySelector("[data-go='shell.crumbs']")?.textContent?.endsWith(name) &&
          /Alpes/.test(document.querySelector("[data-go='shell.crumbs']").textContent),
        commune,
      );
      return page.evaluate(() => {
        const nav = document.querySelector("[data-go='shell.crumbs']");
        const box = (e) => e.getBoundingClientRect();
        const cut = (e) => e.firstElementChild.scrollWidth > e.firstElementChild.clientWidth + 1;
        const [map, dep] = nav.querySelectorAll("a");
        const close = [...document.querySelectorAll(".go-panel .x")].find((e) =>
          e.checkVisibility(),
        );
        // What is read of a name: its letters, without the blank a cut leaves in its box.
        const drawn = (e) => {
          const r = box(e);
          const letter = box(map.firstElementChild).width / map.textContent.length;
          return [r.left, r.left + Math.floor(r.width / letter + 0.05) * letter];
        };
        const steps = [...nav.children].map((e) =>
          e.matches("span") ? Object.values({ l: box(e).left, r: box(e).right }) : drawn(e),
        );
        const gaps = steps.slice(1).map((s, i) => s[0] - steps[i][1]);
        const touched = [...nav.querySelectorAll("a")].every((a) => {
          const r = box(a);
          const [x, y] = [(r.left + r.right) / 2, (r.top + r.bottom) / 2];
          return [-21, 21].every((d) => document.elementFromPoint(x + d, y)?.closest("a") === a);
        });
        return {
          height: Math.round(box(nav).height),
          whole: !cut(map),
          middle: cut(dep),
          last: cut(nav.querySelector("b")),
          gaps: [Math.min(...gaps), Math.max(...gaps)].map((g) => Math.round(g * 10) / 10),
          touched,
          inside: box(nav.lastElementChild).right <= box(close).left,
        };
      });
    };
    const short = await crumbs("Courbevoie-sur-Seine");
    check(
      "a long département: it is cut, not the place one is in; as much blank on each side of each « › »",
      short.height <= 45 &&
        short.whole &&
        short.middle &&
        !short.last &&
        short.gaps[1] - short.gaps[0] <= 1 &&
        (device === "wide" || short.touched) &&
        short.inside,
      JSON.stringify(short),
    );
    const long = await crumbs("Saint-Germain-de-Tallevende-la-Lande-Vaumont-et-Isson-sur-Marne");
    check(
      "a name too long for the line alone: one line, before the ✕, « carte » whole",
      long.height <= 45 && long.whole && long.last && long.inside,
      JSON.stringify(long),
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

  // --- the widths between two layouts ------------------------------------------------------------
  if (device === "wide") {
    const small = async (path, width) => {
      const { context, page } = await visit(path, "clair");
      await page.setViewportSize({ width, height: 844 });
      await page.waitForTimeout(500);
      return { context, page };
    };
    for (const [path, open] of [
      ["?filtres", "filters.see"],
      [`?insee=${INSEE}`, "area.count"],
    ]) {
      const { context, page } = await small(path, 601);
      await page.waitForSelector(hook(open), { timeout: 30000 });
      const out = await page.evaluate(() => {
        const free = document.querySelector(".go-panel").getBoundingClientRect().left;
        const boxes = [
          ...document.querySelectorAll("[data-go='shell.legend'], .madd > button"),
        ].filter((e) => e.checkVisibility() && e.getClientRects().length);
        const at = boxes.map((e) => e.getBoundingClientRect());
        return {
          boxes: boxes.length,
          out: at.filter((r) => r.left < 0 || r.right > free).length,
          over: at.some((a, i) =>
            at.some(
              (b, j) =>
                i < j &&
                a.left < b.right - 1 &&
                b.left < a.right - 1 &&
                a.top < b.bottom - 1 &&
                b.top < a.bottom - 1,
            ),
          ),
        };
      });
      check(
        `601 px, ${path}: the folded legend and the map's buttons, none over another`,
        out.boxes >= 2 && !out.out && !out.over,
        JSON.stringify(out),
      );
      await context.close();
    }
    const { context, page } = await small("?accueil", 601);
    const out = await page.evaluate(() =>
      [".go-accueil .wlp", ".go-accueil .x"].map((s) => {
        const r = document.querySelector(s).getBoundingClientRect();
        return [Math.round(r.left), Math.round(window.innerWidth - r.right)];
      }),
    );
    check(
      "601 px: the welcome and its × whole in the window",
      out.flat().every((px) => px >= 8),
      JSON.stringify(out),
    );
    await context.close();
  } else {
    const { context, page } = await visit("?compte=connexion", "clair");
    await page.waitForSelector(hook("connexion.dialog"));
    await page.setViewportSize({ width: 844, height: 390 });
    await page.waitForTimeout(400);
    const lying = await page.evaluate(() => {
      const box = document.querySelector("[data-go='connexion.dialog']").getBoundingClientRect();
      const last = document.querySelector("[data-go='connexion.data']").getBoundingClientRect();
      const bar = document.querySelector("[data-go='shell.bar']").getBoundingClientRect();
      return [box.top - bar.bottom, box.bottom - last.bottom, window.innerHeight - box.bottom].map(
        Math.round,
      );
    });
    check(
      "a phone lying down: the sign-in window whole, its last line inside",
      lying.every((px) => px >= 0),
      JSON.stringify(lying),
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

// Smoke test of the interface and its theme, on the production build: one interface
// (Surveillance Go, html[data-ui="go"], theme/go/) whatever ?ui= says: the classique's old
// links (?ui=classic, ?ui=classique, ?ui=punk) and a choice kept on the device change nothing,
// nothing is written for them; its tokens (read from theme/go/tokens.css, never held here) are
// the page's ground and ink in light and dark; the map's names are in the mode's ink on its
// ground in both modes, opened or switched; its fonts (VT323, JetBrains Mono) are the site's
// own, no request leaves its host; its mode follows the phone, or ?mode=; the mode button (the
// bar's on a wide screen, « ⋯ »'s menu entry on a phone) names the other mode, a tap keeps the
// choice; a change of the phone's mode mid-session, either way, repaints the map exactly as a
// page opened in that mode (every layer's paint, filter and order, with a camera in focus); a
// focused camera zoomed out below the street level is marked, the map's own pixels as without
// focus but for the marker; a gesture leaving the marker under the bar brings it back into
// view, our own moves never; less motion stops every transition and animation of the shell;
// the focus is an outline in the action colour. Exits non-zero if a check failed.
//   node bench/smoke-theme.mjs [--region idf|ci] [--browser chromium|webkit] [--port N]
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { chromium, devices, webkit } from "playwright";
import { served } from "./dist.mjs";
import { launchOptions, returning } from "./ui.mjs";

const args = process.argv.slice(2);
const arg = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
const region = arg("--region", "idf");
const engine = arg("--browser", "chromium");
const PORT = Number(arg("--port", "4186"));
const APP = `http://localhost:${PORT}/`;
// A camera with a field in each region, and its street.
const CAMERA =
  region === "ci"
    ? { id: "n9622344410", hash: "#18/48.897761/2.239972" } // on it: a phone opens it
    : { id: "n13205053278", hash: "#18/48.857247/2.361873" };

// The tokens the page must wear, read from the sources: theme/go/tokens.css (the dark block
// over the light one) and the French words from locales/fr.json.
const SRC = new URL("../src/", import.meta.url);
const read = (path) => readFileSync(new URL(path, SRC), "utf8");
const FR = JSON.parse(read("locales/fr.json"));
/** `#abc` as `#aabbcc`, lower case (the build's minifier writes #111111 as #111). */
const hex = (c) => {
  const v = c.trim().toLowerCase();
  return /^#[0-9a-f]{3}$/.test(v) ? `#${[...v.slice(1)].map((d) => d + d).join("")}` : v;
};
/** `#aabbcc` as the computed `rgb(170, 187, 204)`. */
const rgb = (c) => {
  const h = hex(c);
  return `rgb(${[1, 3, 5].map((i) => Number.parseInt(h.slice(i, i + 2), 16)).join(", ")})`;
};
const declared = (css) =>
  Object.fromEntries(
    [...css.matchAll(/--([a-z0-9_-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]),
  );
const TOKENS = (() => {
  const css = read("theme/go/tokens.css").replace(/\/\*[\s\S]*?\*\//g, "");
  const light = declared(css.match(/:root\[data-ui="go"\]\s*\{([^}]*)\}/)[1]);
  const dark = declared(css.match(/:root\[data-ui="go"\]\[data-mode="dark"\]\s*\{([^}]*)\}/)[1]);
  return { light, dark: { ...light, ...dark } };
})();
const tokens = (mode) => TOKENS[mode === "dark" ? "dark" : "light"];
// The basemap's label colours and halos the map theme names (theme/go/map.css).
const LABEL_TOKENS = [
  "basemap-water",
  ...new Set(
    [...read("theme/go/map.css").matchAll(/--(basemap-[a-z_]*label[a-z_]*):/g)].map((m) => m[1]),
  ),
];
const checks = [];

function check(name, ok, detail = "") {
  checks.push({ name, ok, detail });
  console.log(`${ok ? "ok  " : "FAIL"} [${engine}] ${name}${detail ? ` — ${detail}` : ""}`);
}

async function idle(page) {
  await page.waitForFunction(() => window.__map?.loaded(), null, { timeout: 30000 });
  await page.evaluate(
    () =>
      new Promise((r) => {
        window.__map.once("idle", r);
        window.__map.triggerRepaint();
        setTimeout(r, 4000);
      }),
  );
  await page.waitForTimeout(300);
}

/** The map's text as styled: every text layer of the basemap (its colour and halo colour) and
 * the label tokens the page wears, as normalised hex colours. */
const labelStyle = (page) =>
  page.evaluate((names) => {
    const s = getComputedStyle(document.documentElement);
    const norm = (v) => {
      const c = String(v ?? "")
        .trim()
        .toLowerCase();
      return /^#[0-9a-f]{3}$/.test(c) ? `#${[...c.slice(1)].map((d) => d + d).join("")}` : c;
    };
    const texts = window.__map
      .getStyle()
      .layers.filter(
        (l) => l.source === "protomaps" && l.type === "symbol" && l.layout?.["text-field"],
      );
    return {
      tokens: Object.fromEntries(names.map((n) => [n, norm(s.getPropertyValue(`--${n}`))])),
      layers: texts.map((l) => ({
        id: l.id,
        color: norm(l.paint?.["text-color"]),
        halo: norm(l.paint?.["text-halo-color"]),
      })),
    };
  }, LABEL_TOKENS);
/** Every name of the basemap in the mode's ink (--text, or --text-2 for the streets' and
 * numbers') on the ground's halo (--bg, or the water's), the tokens of theme/go/map.css as tokens.css gives
 * them; what is off, as a list. */
const offLabels = (l, mode) => {
  const t = tokens(mode);
  const inks = [hex(t.text), hex(t["text-2"])];
  // The water's names sit on the water: its colour (--basemap-water) is their halo.
  const halos = [hex(t.bg), l.tokens["basemap-water"]];
  const off = l.layers.filter(
    (x) => !inks.includes(x.color) || (x.halo && !halos.includes(x.halo)),
  );
  return { n: l.layers.length, off: off.slice(0, 4), inks, halos };
};

/** What a theme changes on the map: the sprite, then by layer in order its paint, filter
 * and visibility. */
const mapPaint = (page) =>
  page.evaluate(() => {
    const style = window.__map.getStyle();
    return [
      { id: "sprite", sprite: style.sprite },
      ...style.layers.map((l) => ({
        id: l.id,
        paint: l.paint ?? {},
        filter: l.filter ?? null,
        visibility: l.layout?.visibility ?? "visible",
      })),
    ];
  });

const server = spawn("npx", ["vite", "preview", "--port", String(PORT), "--strictPort"], {
  stdio: "ignore",
});
await served(APP);
const browser = returning(
  await (engine === "webkit" ? webkit : chromium).launch(launchOptions(engine)),
);
const device =
  engine === "webkit" ? devices["iPhone 14"] : { viewport: { width: 1280, height: 800 } };

try {
  // --- one interface: ?ui= and a choice kept on the device change nothing ---------------
  // The classique is gone (2026-10-23): its old links (?ui=classic, ?ui=classique), ?ui=punk
  // and a « classique » kept on the device (lacarte.ui) load the site as a plain visit does,
  // with no error, and nothing is written for them.
  for (const [query, kept] of [
    ["", null],
    ["?ui=classic", null],
    ["?ui=classique", null],
    ["?ui=punk", null],
    ["", "classique"],
  ]) {
    const context = await browser.newContext({ ...device, colorScheme: "light" });
    if (kept)
      await context.addInitScript((k) => {
        try {
          if (!sessionStorage.getItem("seeded")) localStorage.setItem("lacarte.ui", k);
          sessionStorage.setItem("seeded", "1");
        } catch {
          // about:blank has no storage.
        }
      }, kept);
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    const urls = [];
    page.on("request", (r) => urls.push(r.url()));
    await page.goto(`${APP}${query}${CAMERA.hash}`);
    await idle(page);
    const state = await page.evaluate(() => ({
      ui: document.documentElement.dataset.ui,
      mode: document.documentElement.dataset.mode,
      bg: getComputedStyle(document.documentElement).getPropertyValue("--bg").trim(),
      kept: localStorage.getItem("lacarte.ui"),
      bar: Boolean(document.querySelector("[data-go='shell.bar']")),
    }));
    const goCss = urls.some((u) => /\/assets\/go-.*\.css$/.test(new URL(u).pathname));
    check(
      `${query || "no ?ui="}${kept ? `, « ${kept} » kept on the device` : ""}: the site as any visit, no error`,
      state.ui === "go" &&
        state.mode === "light" &&
        hex(state.bg) === hex(tokens("light").bg) &&
        state.bar &&
        goCss &&
        state.kept === kept &&
        errors.length === 0,
      JSON.stringify({ ...state, goCss, errors }),
    );
    await context.close();
  }

  // --- go: tokens, fonts, mode from the phone or ?mode= -------------------------------
  {
    const context = await browser.newContext({ ...device, colorScheme: "light" });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    const urls = [];
    page.on("request", (r) => urls.push(r.url()));
    await page.goto(`${APP}${CAMERA.hash}`);
    await idle(page);
    // The faces load as the page uses them.
    await page
      .waitForFunction(
        () => document.fonts.check('16px "VT323"') && document.fonts.check('16px "JetBrains Mono"'),
        null,
        { timeout: 20000 },
      )
      .catch(() => undefined);
    const s = await page.evaluate(async () => {
      await document.fonts.ready;
      const root = getComputedStyle(document.documentElement);
      const body = getComputedStyle(document.body);
      const shell = getComputedStyle(document.getElementById("go"));
      return {
        ui: document.documentElement.dataset.ui,
        mode: document.documentElement.dataset.mode,
        bg: root.getPropertyValue("--bg").trim(),
        ink: root.getPropertyValue("--text").trim(),
        ground:
          body.backgroundColor === "rgba(0, 0, 0, 0)" ? root.backgroundColor : body.backgroundColor,
        color: shell.color,
        vt323: document.fonts.check('16px "VT323"'),
        mono: document.fonts.check('16px "JetBrains Mono"'),
      };
    });
    const faces = urls.filter((u) => u.endsWith(".woff2")).map((u) => new URL(u).pathname);
    const t = tokens("light");
    check(
      "go tokens, light: the page's ground and the shell's ink are the tokens', VT323 and JetBrains Mono " +
        "the site's own and the only faces asked, nothing from another host",
      s.ui === "go" &&
        s.mode === "light" &&
        hex(s.bg) === hex(t.bg) &&
        hex(s.ink) === hex(t.text) &&
        s.ground === rgb(t.bg) &&
        s.color === rgb(t.text) &&
        s.vt323 &&
        s.mono &&
        faces.some((f) => /vt323/i.test(f)) &&
        faces.some((f) => /jetbrains-mono/i.test(f)) &&
        // The old theme's faces (Archivo, Special Elite) are the register's: the public map page
        // never asks for them (this bench serves the public build, as the gate does; a build with
        // the index loads them, for the register).
        !faces.some((f) => /archivo|special-elite/i.test(f)) &&
        urls.every((u) => u.startsWith(APP) || u.startsWith("data:") || u.startsWith("blob:")),
      JSON.stringify({ ...s, faces, want: [t.bg, t.text] }),
    );
    check("no page error", errors.length === 0, errors.join(" | "));
    await context.close();
  }
  {
    const context = await browser.newContext({ ...device, colorScheme: "dark" });
    const page = await context.newPage();
    await page.goto(`${APP}?mode=auto${CAMERA.hash}`);
    await idle(page);
    const auto = await page.evaluate(() => document.documentElement.dataset.mode);
    await page.goto(`${APP}?mode=clair${CAMERA.hash}`);
    await idle(page);
    const forced = await page.evaluate(() => document.documentElement.dataset.mode);
    await page.goto(`${APP}${CAMERA.hash}`);
    await idle(page);
    const keptMode = await page.evaluate(() => document.documentElement.dataset.mode);
    check(
      "the phone's dark mode followed; ?mode=clair wins and is kept",
      auto === "dark" && forced === "light" && keptMode === "light",
      JSON.stringify({ auto, forced, keptMode }),
    );
    await context.close();
  }
  // The mode button (DECISIONS 2026-10-09): a first visit follows the phone, the button names
  // the other mode, a tap switches and keeps it on the device. A wide screen has it in the
  // bar; a phone, as an entry of the « ⋯ » menu.
  {
    const wide = engine !== "webkit";
    const hook = (name) => `[data-go='${name}']`;
    const context = await browser.newContext({ ...device, colorScheme: "dark" });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    await page.goto(`${APP}${CAMERA.hash}`);
    await idle(page);
    const press = async (target) => (wide ? target.click() : target.tap());
    const openMenu = async () => {
      // A switch leaves the menu open.
      if (wide || (await page.locator(hook("shell.menu.theme")).isVisible())) return;
      await press(page.locator(hook("shell.menu")));
    };
    const state = async () => {
      await openMenu();
      const out = await page.evaluate(
        (name) => {
          const b = document.querySelector(`[data-go='${name}']`);
          const r = b?.getBoundingClientRect();
          return {
            mode: document.documentElement.dataset.mode,
            name: b?.getAttribute("aria-label") ?? b?.getAttribute("aria-checked"),
            size: r ? [Math.round(r.width), Math.round(r.height)] : null,
            stored: localStorage.getItem("lacarte.mode"),
          };
        },
        wide ? "shell.mode" : "shell.menu.theme",
      );
      if (!wide) await page.keyboard.press("Escape");
      return out;
    };
    const first = await state();
    await openMenu();
    await press(page.locator(hook(wide ? "shell.mode" : "shell.menu.theme")));
    await page.waitForTimeout(600);
    const after = await state();
    await page.reload();
    await idle(page);
    const reloaded = await state();
    check(
      `the mode button${wide ? "" : " (« ⋯ »'s switch)"}: the phone's dark first, a tap keeps light, ${wide ? "named for the other mode" : "« thème sombre » off"}`,
      first.mode === "dark" &&
        first.name === (wide ? FR["go.shell.to_light"] : "true") &&
        first.stored === null &&
        (wide || first.size?.every((v) => v >= 44)) &&
        after.mode === "light" &&
        after.name === (wide ? FR["go.shell.to_dark"] : "false") &&
        after.stored === "clair" &&
        reloaded.mode === "light" &&
        reloaded.name === (wide ? FR["go.shell.to_dark"] : "false") &&
        errors.length === 0,
      JSON.stringify({ first, after, reloaded, errors }),
    );
    await context.close();
  }

  // --- the phone's mode changes mid-session: the map as if opened in that mode, in both
  // directions (the evening switch of a phone on "Automatic", and the morning one) -------
  for (const [first, then] of [
    ["light", "dark"],
    ["dark", "light"],
  ]) {
    const url = `${APP}?mode=auto&cam=${CAMERA.id}${CAMERA.hash}`;
    const live = await browser.newContext({ ...device, colorScheme: first });
    const page = await live.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    page.on("console", (m) => m.type() === "warning" && errors.push(m.text()));
    await page.goto(url);
    await idle(page);
    await page.waitForTimeout(1500);
    await idle(page);
    const before = await page.evaluate(() => document.documentElement.dataset.mode);
    // The switch is checked with a camera in focus (its layers, marker and sheet).
    const focused = await page.evaluate(() => document.body.classList.contains("focus"));
    check(`${first} to ${then}: the linked camera is in focus before the switch`, focused);
    await page.emulateMedia({ colorScheme: then });
    await page.waitForFunction((m) => document.documentElement.dataset.mode === m, then);
    await idle(page);
    const switched = await mapPaint(page);
    const view = await page.evaluate(() => ({
      center: window.__map.getCenter(),
      zoom: window.__map.getZoom(),
    }));
    const fresh = await browser.newContext({ ...device, colorScheme: then });
    const other = await fresh.newPage();
    await other.goto(url);
    await idle(other);
    await other.waitForTimeout(1500);
    await other.evaluate((v) => window.__map.jumpTo(v), view);
    await idle(other);
    const opened = await mapPaint(other);
    // Names: every text of the basemap in the mode's ink on its ground's halo (tokens.css),
    // on the page opened in that mode and on the switched one.
    const labels = { opened: await labelStyle(other), switched: await labelStyle(page) };
    const offs = {
      opened: offLabels(labels.opened, then),
      switched: offLabels(labels.switched, then),
    };
    check(
      `${then}, opened or switched: every name of the map in the mode's ink (${offs.opened.inks.join(", ")}) on the ground's or the water's halo (${offs.opened.halos.join(", ")})`,
      offs.opened.n >= 10 &&
        offs.opened.off.length === 0 &&
        offs.switched.n === offs.opened.n &&
        offs.switched.off.length === 0,
      JSON.stringify(offs).slice(0, 900),
    );
    const differ = opened
      .map((l, i) => [l, switched[i]])
      .filter(([a, b]) => JSON.stringify(a) !== JSON.stringify(b))
      .map(([a, b]) => ({ id: a.id, opened: a, switched: b?.id === a.id ? b : b?.id }));
    check(
      `${first} to ${then} mid-session: every layer as on a page opened in ${then}`,
      before === first && opened.length === switched.length && differ.length === 0,
      differ.length ? JSON.stringify(differ.slice(0, 3)).slice(0, 900) : `${opened.length} layers`,
    );
    const missing = errors.filter((e) => /missing image|becomes both/.test(e));
    check(
      `${first} to ${then}: no missing image, no ambiguous colour`,
      missing.length === 0,
      missing.join(" | "),
    );
    // Below the street level the switched page marks the focused camera, in the new colours.
    await page.evaluate(() => window.__map.zoomTo(13, { duration: 0 }));
    await idle(page);
    const marker = await page.evaluate(() => {
      // The build's minifier writes #111111 as #111 (theme.normalHex reads it back).
      const token = (name) => {
        const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
        return v.length === 4 ? `#${[...v.slice(1)].map((d) => d + d).join("")}` : v;
      };
      return {
        n: window.__map.queryRenderedFeatures({ layers: ["focus-marker"] }).length,
        ring: window.__map.getPaintProperty("focus-marker-ring", "circle-color"),
        edge: window.__map.getPaintProperty("focus-marker-edge", "circle-stroke-color"),
        halo: token("--map-halo"),
        ink: token("--map-ink"),
      };
    });
    check(
      `after the live switch to ${then}, zoomed out: the focused camera's marker, on the ` +
        `${then} halo, edged in its ink`,
      marker.n === 1 && marker.ring === marker.halo && marker.edge === marker.ink,
      JSON.stringify(marker),
    );
    await live.close();
    await fresh.close();
  }

  // --- changes of mode while tiles load, three in a row: the map ends exactly as a page
  // opened in the last mode (a change met while the style was busy waits for the next
  // idle, and the swap starts from what is painted: main.ts restyle) -------------------
  {
    const url = `${APP}?mode=auto&cam=${CAMERA.id}${CAMERA.hash}`;
    const busy = await browser.newContext({ ...device, colorScheme: "light" });
    const page = await busy.newPage();
    await page.goto(url);
    await idle(page);
    // Far enough for new tiles; their requests start at the next frame.
    const loading = await page.evaluate(
      () =>
        new Promise((r) => {
          const m = window.__map;
          const c = m.getCenter();
          m.jumpTo({ center: [c.lng + 0.03, c.lat + 0.02], zoom: m.getZoom() - 1 });
          requestAnimationFrame(() => r(!m.isStyleLoaded()));
        }),
    );
    for (const scheme of ["dark", "light", "dark"])
      await page.emulateMedia({ colorScheme: scheme });
    await page.waitForFunction(() => document.documentElement.dataset.mode === "dark");
    await idle(page);
    await idle(page);
    const switched = await mapPaint(page);
    const view = await page.evaluate(() => ({
      center: window.__map.getCenter(),
      zoom: window.__map.getZoom(),
    }));
    const fresh = await browser.newContext({ ...device, colorScheme: "dark" });
    const other = await fresh.newPage();
    await other.goto(url);
    await idle(other);
    await other.waitForTimeout(1500);
    await other.evaluate((v) => window.__map.jumpTo(v), view);
    await idle(other);
    const opened = await mapPaint(other);
    const differ = opened
      .map((l, i) => [l, switched[i]])
      .filter(([a, b]) => JSON.stringify(a) !== JSON.stringify(b))
      .map(([a]) => a.id);
    check(
      "three changes of mode while tiles load: the map as a page opened in the last one",
      opened.length === switched.length && differ.length === 0,
      `tiles loading at the first change: ${loading}; ${differ.length ? `differ: ${differ.slice(0, 5).join(", ")}` : `${opened.length} layers`}`,
    );
    await busy.close();
    await fresh.close();
  }

  // --- the review page follows too (it reloads: nothing unsent there) -------------------
  {
    const context = await browser.newContext({ ...device, colorScheme: "light" });
    const page = await context.newPage();
    await page.goto(`${APP}revue.html?mode=auto`);
    await page.waitForFunction(() => document.documentElement.dataset.mode === "light");
    await page.emulateMedia({ colorScheme: "dark" });
    // The page reloads: read it once the new document has its tokens.
    let bg = "";
    // The suivi wears Surveillance Go: its dark page is go's.
    for (let i = 0; i < 30 && bg !== "#050506"; i++) {
      await page.waitForTimeout(500);
      bg = await page
        .evaluate(() =>
          document.documentElement.dataset.mode === "dark"
            ? getComputedStyle(document.documentElement).getPropertyValue("--bg").trim()
            : "",
        )
        .catch(() => "");
    }
    const followed = bg !== "";
    check("/revue: dark mid-session, its tokens too", followed && bg === "#050506", bg);
    await context.close();
  }

  // --- a camera in focus, then zooming out: below the street level the camera is
  // marked and the rest of the map is drawn as without focus; a tap on the marker goes
  // back to its field; Escape still leaves the focus ------------------------------------
  {
    const context = await browser.newContext({
      ...device,
      colorScheme: "light",
      reducedMotion: "reduce",
    });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    await page.goto(`${APP}?mode=clair&cam=${CAMERA.id}${CAMERA.hash}`);
    await idle(page);
    await page.waitForFunction(() => document.body.classList.contains("focus"), null, {
      timeout: 20000,
    });
    await idle(page);
    const at = await page.evaluate(
      (id) =>
        window.__map
          .querySourceFeatures("detail", { sourceLayer: "cameras" })
          .find((c) => c.properties.id === id)?.geometry.coordinates,
      CAMERA.id,
    );
    /** Zoom as a pinch on the camera (it keeps its place on screen), then what is drawn:
     * the opacity the streets and portions have at this zoom (MapLibre's evaluated paint),
     * and the focused camera's marker and pictogram rendered. */
    const state = async (z) => {
      await page.evaluate(
        ([zz, around]) => window.__map.zoomTo(zz, { around, duration: 0 }),
        [z, at],
      );
      await idle(page);
      return page.evaluate(() => {
        const m = window.__map;
        const opacity = (id, prop) =>
          m.getLayer(id).paint.get(prop).evaluate({ type: 2, properties: {} }, {});
        const n = (id) => m.queryRenderedFeatures({ layers: [id] }).length;
        const hex = (v) =>
          Math.round(v * 255)
            .toString(16)
            .padStart(2, "0");
        // The colour of a portion of level `lv` (1 to 3) as the layer paints it now.
        const colour = (lv) => {
          const c = m
            .getLayer("portions")
            .paint.get("line-color")
            .evaluate({ type: 2, properties: { lv } }, {});
          return `#${hex(c.r)}${hex(c.g)}${hex(c.b)}`;
        };
        return {
          focus: document.body.classList.contains("focus"),
          portions: opacity("portions", "line-opacity"),
          portionColour: colour(3),
          level: window.__palette().level,
          streets: opacity("streets", "line-opacity"),
          marker: n("focus-marker"),
          selected: n("camera-selected"),
        };
      });
    };
    /** The map's own pixels at zoom `z` centred on the camera: its WebGL canvas, read in the
     * frame that drew it (no overlay, the sheet's included), kept in the page as `name`. */
    // Without the basemap's names: they keep clear of the camera's panel (labelroom.ts), so they
    // are not in the same places once it is closed.
    const names = (visibility) =>
      page.evaluate((v) => {
        const m = window.__map;
        for (const l of m.getStyle().layers)
          if (l.source === "protomaps" && l.type === "symbol")
            m.setLayoutProperty(l.id, "visibility", v);
      }, visibility);
    const shoot = async (z, name) => {
      await names("none");
      await page.evaluate(([zz, c]) => window.__map.jumpTo({ center: c, zoom: zz }), [z, at]);
      await idle(page);
      await page.evaluate(
        (n) =>
          new Promise((resolve) => {
            const m = window.__map;
            m.once("render", () => {
              window.__shots ??= {};
              window.__shots[n] = m.getCanvas().toDataURL("image/png");
              resolve();
            });
            m.triggerRepaint();
          }),
        name,
      );
      await names("visible");
    };
    /** Pixels of two shots that differ outside a disc of `r` CSS px on the camera (its
     * marker: 23.5 px with its edge), and inside it. */
    const differing = (a, b, r) =>
      page.evaluate(
        async ([a, b, c, r]) => {
          const load = async (url) => {
            const image = await createImageBitmap(await (await fetch(url)).blob());
            const canvas = new OffscreenCanvas(image.width, image.height);
            const ctx = canvas.getContext("2d");
            ctx.drawImage(image, 0, 0);
            return ctx.getImageData(0, 0, image.width, image.height);
          };
          const [x, y] = [await load(window.__shots[a]), await load(window.__shots[b])];
          const m = window.__map;
          const ratio = x.width / m.getCanvas().clientWidth;
          const p = m.project(c);
          let n = 0;
          let inside = 0;
          for (let j = 0; j < x.height; j++)
            for (let i = 0; i < x.width; i++) {
              const k = (j * x.width + i) * 4;
              if (Math.hypot(i / ratio - p.x, j / ratio - p.y) < r) {
                // The marker's own pixels: they differ, or the shots are blank.
                if (x.data[k] !== y.data[k] || x.data[k + 1] !== y.data[k + 1]) inside++;
                continue;
              }
              if (
                x.data[k] !== y.data[k] ||
                x.data[k + 1] !== y.data[k + 1] ||
                x.data[k + 2] !== y.data[k + 2]
              )
                n++;
            }
          return { differing: n, of: x.width * x.height, same: x.width === y.width, inside };
        },
        [a, b, at, r],
      );
    const focused = {};
    for (const z of [16, 14.6, 13, 11]) focused[z] = await state(z);
    // A tap (a click on a wide screen) on the marker: back to the field, still in focus
    // (the camera where the sheet leaves it in view, as the zoom around it kept it).
    const point = await page.evaluate((p) => window.__map.project(p), at);
    const box = await page.locator("#map canvas").boundingBox();
    const [x, y] = [box.x + point.x, box.y + point.y];
    if (engine === "webkit") await page.touchscreen.tap(x, y);
    else await page.mouse.click(x, y);
    await page.waitForTimeout(1500);
    await idle(page);
    const back = await page.evaluate(() => ({
      zoom: window.__map.getZoom(),
      focus: document.body.classList.contains("focus"),
    }));
    check(
      "focus, zoomed out: a tap on the marker goes back to the field, still in focus",
      back.focus && back.zoom >= 15,
      JSON.stringify(back),
    );
    for (const z of [13, 11]) await shoot(z, `focus-${z}`);
    await page.keyboard.press("Escape");
    const free = {};
    for (const z of [11, 13, 14.6, 16]) free[z] = await state(z);
    for (const z of [13, 11]) await shoot(z, `free-${z}`);
    // Between the portions' fade-in and the fields (z12-15) the focus dims nothing: the
    // portions at 13 and 14.6, the grey streets at 14.6 (they start at 14), each drawn
    // (not a 0 = 0) and as without focus. Dimmed at every zoom, they were 0.15 and 0.12.
    for (const z of [14.6, 13]) {
      const [f, o] = [focused[z], free[z]];
      check(
        `focus, zoomed out to ${z}: portions${z > 14 ? " and streets" : ""} drawn as without focus`,
        f.focus &&
          f.portions === 1 &&
          o.portions === 1 &&
          (z < 14 || (f.streets === o.streets && f.streets >= 0.8)),
        JSON.stringify({ focus: f, without: o }),
      );
    }
    // The map itself: the same pixels as without focus but for the marker's disc (with the
    // old dimming, every filmed street at 13 differed).
    for (const z of [13, 11]) {
      const d = await differing(`focus-${z}`, `free-${z}`, 28);
      check(
        `focus, zoomed out to ${z}: the camera's marker drawn, the map's pixels as without ` +
          "focus outside it",
        focused[z].marker === 1 && d.same && d.differing === 0 && d.inside > 0,
        JSON.stringify({ marker: focused[z].marker, ...d }),
      );
    }
    const [f16, o16] = [focused[16], free[16]];
    // The other cameras' streets as the boards draw them (« dans le champ d'une autre »): every
    // portion in the first level's colour (--map-level-1), opaque, where without focus a
    // third-level portion has the third's; the grey streets dimmed.
    check(
      "focus at the street level: the camera's own pictogram, no marker, the rest dimmed, " +
        "the portions in the first level's opaque colour",
      f16.marker === 0 &&
        f16.selected === 1 &&
        f16.portions === o16.portions &&
        f16.portionColour === f16.level[0] &&
        o16.portionColour === o16.level[2] &&
        f16.level[0] !== f16.level[2] &&
        f16.streets < o16.streets,
      JSON.stringify({ focus: f16, without: o16 }),
    );
    check(
      "Escape below the street level leaves the focus, the marker goes",
      !free[11].focus && free[11].marker === 0 && free[13].marker === 0,
      JSON.stringify(free[11]),
    );
    check("focus and zoom: no page error", errors.length === 0, errors.join(" | "));
    await context.close();
  }

  // --- the focused camera's marker kept clear of the panels after a gesture : a zoom
  // out that leaves it under the bar brings it just back under it, at once under
  // reduced motion; our own moves never do, nor a marker off the screen ----------------------
  {
    const context = await browser.newContext({
      ...device,
      colorScheme: "light",
      reducedMotion: "reduce",
    });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    await page.goto(`${APP}?mode=clair&cam=${CAMERA.id}${CAMERA.hash}`);
    await idle(page);
    await page.waitForFunction(() => document.body.classList.contains("focus"), null, {
      timeout: 20000,
    });
    await idle(page);
    const at = await page.evaluate(
      (id) =>
        window.__map
          .querySourceFeatures("detail", { sourceLayer: "cameras" })
          .find((c) => c.properties.id === id)?.geometry.coordinates,
      CAMERA.id,
    );
    // Gestures are faked engine-independently: MapLibre's handlers end a pinch, a drag, the
    // wheel or a zoom button with a moveend carrying the DOM event (handler_manager.ts,
    // navigation_control.ts); a zoom with that event data ends the same way.
    const gesture = { originalEvent: "wheel" };
    const run = (steps) =>
      page.evaluate(
        async ([at, steps, gesture]) => {
          const m = window.__map;
          // The map's answer to a gesture starts at the next frame (main.ts keepMarkerFree).
          const frames = () =>
            new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
          // The header: the shell's top bar (main.ts freePadding, shell.barBottom).
          const bar = {
            bottom: document.querySelector("[data-go='shell.bar']").getBoundingClientRect().bottom,
          };
          const out = { bar: bar.bottom, steps: [] };
          let moves = [];
          const onEnd = (e) => moves.push(e.originalEvent ? "gesture" : "ours");
          m.on("moveend", onEnd);
          for (const s of steps) {
            const data = s.gesture ? { originalEvent: new Event(gesture.originalEvent) } : {};
            moves = [];
            let under = null;
            m.once("zoomend", () => {
              under = m.project(at).y;
            });
            if (s.place !== undefined) {
              // Our own move: the camera `place` px under the bar.
              m.jumpTo({ zoom: s.zoom });
              m.panBy([0, m.project(at).y - (bar.bottom + s.place)], { duration: 0 });
            } else if (s.zoom !== undefined) {
              // A zoom around the map's top edge, above the camera (as a pinch near it).
              const q = m.project(at);
              m.zoomTo(s.zoom, { around: m.unproject([q.x, 0]), duration: 0 }, data);
            } else {
              m.panBy([s.panX ?? 0, s.pan ?? 0], { duration: 0 }, data);
            }
            await frames();
            const p = m.project(at);
            out.steps.push({ under, x: p.x, y: p.y, zoom: m.getZoom(), moves: moves.join() });
          }
          m.off("moveend", onEnd);
          return out;
        },
        [at, steps, gesture],
      );
    // The marker's top edge 12 px under the bar (the header's bottom), its radius 23.5 px
    // (layers.ts).
    const free = (r) => r.bar + 12 + 23.5;
    // Our own moves: the camera 30 px under the bar (the marker across its lower edge), then
    // our own zoom out around the top: left where they put it.
    const ours = await run([{ place: 30, zoom: 13 }, { zoom: 12 }]);
    const [placed, zoomed] = ours.steps;
    check(
      "focus marker: our own moves leave it where they put it, under the bar included",
      Math.abs(placed.y - (ours.bar + 30)) < 1 &&
        zoomed.y < ours.bar &&
        zoomed.zoom === 12 &&
        zoomed.moves === "ours",
      JSON.stringify(ours),
    );
    // The gesture: from the same place, a zoom out to 12 around the top edge leaves the
    // marker under the bar; one move of ours (no loop) brings it to the free part's top.
    const g = await run([
      { place: 30, zoom: 13 },
      { zoom: 12, gesture: true },
    ]);
    const [before, after] = g.steps;
    await idle(page);
    const settled = await page.evaluate((at) => window.__map.project(at), at);
    check(
      "focus marker: a gesture leaving it under the bar brings it just under it " +
        "(at once under reduced motion), the zoom kept, one move of ours, then no more",
      after.under < g.bar &&
        Math.abs(after.y - free(g)) < 1 &&
        Math.abs(after.x - before.x) < 1 &&
        after.zoom === 12 &&
        after.moves === "gesture,ours" &&
        Math.abs(settled.y - after.y) < 1,
      JSON.stringify({ ...g, settled }),
    );
    // A pinch released with a slight twist: MapLibre ends it, then eases back to north with
    // a move of its own (no DOM event, still running at the next frame); the marker is
    // brought in once the map is still (main.ts nudgePending).
    const snap = await page.evaluate(async (at) => {
      const m = window.__map;
      // The header: the shell's top bar (main.ts freePadding).
      const bar = {
        bottom: document.querySelector("[data-go='shell.bar']").getBoundingClientRect().bottom,
      };
      m.jumpTo({ zoom: 13, bearing: 0 });
      m.panBy([0, m.project(at).y - (bar.bottom + 30)], { duration: 0 });
      m.jumpTo({ bearing: 5 });
      const q = m.project(at);
      m.zoomTo(
        12,
        { around: m.unproject([q.x, 0]), duration: 0 },
        { originalEvent: new Event("touchend") },
      );
      m.resetNorth({ duration: 300, essential: true });
      await new Promise((r) => setTimeout(r, 1200));
      const p = m.project(at);
      return { bar: bar.bottom, y: p.y, bearing: m.getBearing(), moving: m.isMoving() };
    }, at);
    check(
      "focus marker: a pinch ending with MapLibre's ease back to north still brings it in",
      Math.abs(snap.y - free(snap)) < 1.5 && snap.bearing === 0 && !snap.moving,
      JSON.stringify(snap),
    );
    // A gesture that takes the marker off the screen: the user moved away, left alone. Kept
    // within the region (bounds.ts brings back a view taken outside it, a move of its own):
    // the CI extract is 8.5 km wide, the camera 4.8 km from its west edge; 1000 px west at
    // z14.5, below the street level where the marker stands in, is 2.2 km.
    const width = page.viewportSize().width;
    const away = await run([
      { zoom: 14.5, place: 30 },
      { panX: -1000, gesture: true },
    ]);
    check(
      "focus marker: a gesture taking it off the screen leaves it there",
      away.steps[1].x > width + 100 &&
        Math.abs(away.steps[1].x - away.steps[0].x - 1000) < 1.5 &&
        away.steps[1].moves === "gesture",
      JSON.stringify({ width, ...away }),
    );
    check("focus marker kept in view: no page error", errors.length === 0, errors.join(" | "));
    await context.close();
  }

  // --- less motion, and the focus ---------------------------------------------------------
  // The shell's transitions and animations stop under prefers-reduced-motion (the logo's blink
  // has its own check in smoke-shell.mjs); the focus is an outline in the action colour.
  {
    const context = await browser.newContext({ ...device, reducedMotion: "reduce" });
    const page = await context.newPage();
    await page.goto(`${APP}${CAMERA.hash}`);
    await idle(page);
    const moving = await page.evaluate(() => {
      const seconds = (d) =>
        d.endsWith("ms") ? Number.parseFloat(d) / 1000 : Number.parseFloat(d);
      return [...document.querySelectorAll("#go, #go *")]
        .filter((e) => e.checkVisibility?.({ visibilityProperty: true }))
        .map((e) => {
          const c = getComputedStyle(e);
          const t = Math.max(...c.transitionDuration.split(",").map((d) => seconds(d.trim())));
          const a =
            c.animationName === "none"
              ? 0
              : Math.max(...c.animationDuration.split(",").map((d) => seconds(d.trim())));
          return { e: e.dataset.go ?? `${e.tagName.toLowerCase()}.${e.className}`, t, a };
        })
        .filter((x) => x.t > 0 || x.a > 0)
        .slice(0, 6);
    });
    check(
      "less motion: no transition or animation left in the shell",
      moving.length === 0,
      JSON.stringify(moving),
    );
    let outline = null;
    for (let i = 0; i < 6 && !outline; i++) {
      // Safari (WebKit) moves the focus to buttons with Option+Tab, as macOS by default.
      await page.keyboard.press(engine === "webkit" ? "Alt+Tab" : "Tab");
      outline = await page.evaluate(() => {
        const el = document.activeElement;
        if (!el || el === document.body || el.tagName === "CANVAS") return null;
        const s = getComputedStyle(el);
        return {
          el: el.dataset.go ?? el.tagName,
          style: s.outlineStyle,
          width: s.outlineWidth,
          colour: s.outlineColor,
        };
      });
    }
    const action = rgb(tokens("light").action);
    check(
      "keyboard focus: a solid outline in the action colour, 2 px at least",
      outline?.style === "solid" &&
        Number.parseFloat(outline.width) >= 2 &&
        outline.colour === action,
      JSON.stringify({ outline, action }),
    );
    await context.close();
  }
} catch (e) {
  check("the run", false, String(e).split("\n")[0]);
} finally {
  await browser.close();
  server.kill();
}
const failed = checks.filter((c) => !c.ok);
console.log(`${checks.length - failed.length}/${checks.length} checks passed`);
process.exit(failed.length ? 1 : 0);

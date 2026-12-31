// Smoke test of a phone's keyboard over the panels' fields (the author's request of
// 2026-10-11, point 4; src/keyboard.ts, bottomsheet.ts), in WebKit at a phone's size
// (390 × 845, punk), on the production build of the CI extract, the API answered by the
// page (bench/account.mjs mockApi, bench/compte-mock.mjs mockCompte). WebKit headless has
// no software keyboard: each field is focused, then the keyboard is played two ways —
//   resize  the viewport shrinks to 509 px (what an iPhone's 336 px keyboard leaves), as a
//           browser that resizes its layout viewport does;
//   overlay the layout viewport stays 845 px and `visualViewport` says 509 px (its
//           `height` redefined, its `resize` dispatched), as iOS Safari does;
// and in both the field and its form's submit button must lie whole in the visible part
// (under the phone sheet's pinned head), and the sheet must end above the keyboard; by
// overlay, the keyboard coming, then the field let go (a tap outside) and the keyboard
// leaving after it, the sheet's top, read at every frame, goes straight from where it was to
// where it ends, never past either (the author's point 3 of 2026-10-15). Only a
// real iPhone shows the real keyboard (its height, the accessory bar, Safari's own scroll).
// Fields: the sign-in's password form (?compte=motdepasse), the pseudonym's choice after a first
// OSM sign-in, « réglages »' « Changer le mot de passe », « Supprimer mon compte »,
// « Relier à OpenStreetMap », « Publier aussi sur OpenStreetMap en mon nom » (passwords),
// (the dialog or the page that holds each stands above the keyboard: --kb-cover, keyboard.ts)
// and the filters' operator (C-Filtres; no submit button). Then no pinch-zoom of the
// interface (point 7; src/gestures.ts, theme/punk/base.css): every panel, sheet, ticket and
// button container says `touch-action: pan-x pan-y` (or less: `pan-y`, `none`), the map's
// canvas MapLibre's `none`; a `gesturestart` / `gesturechange` (WebKit's own) is cancelled on
// them and not on the map; Safari's text size stays free (no `maximum-scale`, no
// `user-scalable`, `-webkit-text-size-adjust` not `none`). Headless WebKit has no pinch:
// only a real iPhone shows that two fingers on a panel no longer zoom the page. Then the page
// left shifted (keyboard.ts `adrift`): headless WebKit does not shift it by itself, so it is
// made tall and scrolled: left there under the keyboard, put back once the field is let go and
// on coming back to the tab; `?debug=1` says so.
// Exits non-zero if a check failed.
//   node bench/smoke-keyboard.mjs [--port N]
import { spawn } from "node:child_process";
import { webkit } from "playwright";
import { mockApi } from "./account.mjs";
import { preview, requireTiles, served, WEB } from "./dist.mjs";
import { fieldCases } from "./fields.mjs";
import { pageErrors, returning } from "./ui.mjs";

const args = process.argv.slice(2);
const arg = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
requireTiles("ci");
const PORT = Number(arg("--port", "4195"));
const APP = `http://localhost:${PORT}/`;
const AT = "#17.6/48.8977/2.2377";
const PHONE = {
  viewport: { width: 390, height: 845 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
  locale: "fr-FR",
};
const KEYBOARD = 336; // an iPhone 14's keyboard with its suggestions bar, in CSS px
const LEFT = PHONE.viewport.height - KEYBOARD;

const checks = [];
function check(name, ok, detail = "") {
  checks.push({ name, ok, detail });
  console.log(`${ok ? "ok  " : "FAIL"} [webkit] ${name}${detail ? ` — ${detail}` : ""}`);
}

// The fields (bench/fields.mjs, shared with smoke-formats); « Modifier »'s panel is not a
// sheet: no keyboard played over it here.
const CASES = fieldCases(APP, AT).filter((c) => c.keyboard !== false);

/** The sheet's top at every frame from now on (null while hidden), until `seen` reads it. */
const watch = (page, box = "#sheet") =>
  page.evaluate((sel) => {
    const tops = [];
    window.__tops = tops;
    const tick = () => {
      if (window.__tops !== tops) return;
      const sheet = document.querySelector(sel);
      tops.push(!sheet || sheet.hidden ? null : Math.round(sheet.getBoundingClientRect().top));
      requestAnimationFrame(tick);
    };
    tick();
  }, box);
const seen = (page) =>
  page.evaluate(() => {
    const tops = window.__tops;
    window.__tops = null;
    return tops;
  });

/** The sheet's top went from where it was to where it ends without passing either: a lift
 * set at once under a height that eases throws it off the screen and back (the author's
 * point 3 of 2026-10-15), a lift dropped while the keyboard is still there sinks it
 * behind the keyboard. */
const straight = (tops) => {
  const t = tops.filter((v) => v !== null);
  if (t.length < 2) return true;
  const lo = Math.min(t[0], t.at(-1)) - 2;
  const hi = Math.max(t[0], t.at(-1)) + 2;
  return t.every((v) => v >= lo && v <= hi);
};
const span = (tops) => {
  const t = tops.filter((v) => v !== null);
  return t.length
    ? `from ${t[0]} to ${t.at(-1)}, between ${Math.min(...t)} and ${Math.max(...t)} (${t.length} frames)`
    : "sheet hidden";
};

/** Where the field, its key, the sheet and the visible part are, after the keyboard. */
const measure = (page, c) =>
  page.evaluate(
    ([field, submit, boxSel]) => {
      const box = (el) => {
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { top: Math.round(r.top), bottom: Math.round(r.bottom) };
      };
      const vv = window.visualViewport;
      const head = document.querySelector("#sheet .sheet-head");
      const pinned = head && getComputedStyle(head).position === "absolute";
      const sheet = document.querySelector(boxSel);
      // Where what a page holds ends: its ground goes on to the bottom of the screen.
      const pad = sheet ? Number.parseFloat(getComputedStyle(sheet).paddingBottom) : 0;
      const page = sheet?.dataset.go === "shell.page";
      return {
        band: [Math.round(vv.offsetTop), Math.round(vv.offsetTop + vv.height)],
        head: pinned && sheet?.contains(document.querySelector(field)) ? box(head) : null,
        field: box(document.querySelector(field)),
        submit: box(submit ? document.querySelector(submit) : null),
        sheet: !sheet || sheet.hidden ? null : box(sheet),
        ends: !sheet || sheet.hidden ? null : box(sheet).bottom - (page ? pad : 0),
        ground: page ? box(sheet).bottom === window.innerHeight : null,
        focused: document.activeElement === document.querySelector(field),
        keyboard: document.documentElement.dataset.keyboard ?? null,
      };
    },
    [c.field, c.submit, c.box ?? "#sheet"],
  );

const inside = (m) => {
  const top = Math.max(m.band[0], m.head?.bottom ?? -Infinity);
  const whole = (b) => b && b.top >= top - 1 && b.bottom <= m.band[1] + 1;
  return (
    m.focused &&
    whole(m.field) &&
    (m.submit === null || whole(m.submit)) &&
    (m.ends === null || m.ends <= m.band[1] + 1) &&
    m.ground !== false
  );
};

/** Point 7, on a camera sheet then the filters open. */
async function gestures() {
  const context = await browser.newContext(PHONE);
  try {
    await mockApi(context, {});
    const page = await context.newPage();
    pageErrors(page, (e) => errors.push(e));
    await page.goto(`${APP}${AT}`);
    await page.waitForFunction(() => window.__map?.loaded(), null, { timeout: 60_000 });
    const id = await page.evaluate(
      () =>
        window.__map
          .querySourceFeatures("detail", { sourceLayer: "cameras" })
          .map((c) => String(c.properties.id))
          .find((c) => /^[nwr]\d+$/.test(c)) ?? null,
    );
    await page.goto(`${APP}?cam=${id}${AT}`);
    await page.waitForSelector("[data-go='fiche.name']", { timeout: 30_000 });
    const read = () =>
      page.evaluate(() => {
        const ta = (sel) => {
          const el = document.querySelector(sel);
          return el ? getComputedStyle(el).touchAction : null;
        };
        const cancelled = (sel) => {
          const el = document.querySelector(sel);
          if (!el) return null;
          return ["gesturestart", "gesturechange"].map((type) => {
            const e = new Event(type, { bubbles: true, cancelable: true });
            el.dispatchEvent(e);
            return e.defaultPrevented;
          });
        };
        const panels = [
          "[data-go='shell.estimate']",
          "[data-go='shell.bar']",
          "[data-go='shell.madd']",
          "[data-go='shell.panel']",
          "[data-go='shell.controls']",
        ];
        const meta = document.querySelector('meta[name="viewport"]')?.getAttribute("content");
        const html = getComputedStyle(document.documentElement);
        return {
          panels: Object.fromEntries(panels.map((p) => [p, ta(p)])),
          canvas: ta(".maplibregl-canvas-container"),
          onPanels: Object.fromEntries(
            [
              "[data-go='fiche.name']",
              "[data-go='shell.bar']",
              "[data-go='shell.zoom-in']",
              "[data-go='shell.panel']",
            ].map((p) => [p, cancelled(p)]),
          ),
          onMap: cancelled(".maplibregl-canvas"),
          meta,
          adjust: html.webkitTextSizeAdjust ?? html.textSizeAdjust ?? "",
        };
      });
    const m = await read();
    const allowed = new Set(["pan-x pan-y", "pan-y", "none"]);
    check(
      "pinch: every panel, sheet, ticket and button container pan-x pan-y (or less), the map's canvas MapLibre's none",
      Object.values(m.panels).every((v) => allowed.has(v)) && m.canvas === "none",
      JSON.stringify({ panels: m.panels, canvas: m.canvas }),
    );
    check(
      "pinch: gesturestart / gesturechange cancelled on the sheet, the ticket, a button; not on the map",
      Object.values(m.onPanels).every((v) => v?.every(Boolean)) &&
        m.onMap?.every((v) => v === false),
      JSON.stringify({ onPanels: m.onPanels, onMap: m.onMap }),
    );
    check(
      "Safari's text size stays free: no maximum-scale nor user-scalable, -webkit-text-size-adjust not none",
      m.meta && !/maximum-scale|user-scalable/.test(m.meta) && m.adjust !== "none",
      JSON.stringify({ meta: m.meta, adjust: m.adjust }),
    );
    // The filters open (?filtres, go/filtres/): their panel, and the map still free beside it.
    await page.goto(`${APP}${AT}`);
    await page.waitForSelector("[data-go='shell.filters']", { timeout: 30_000 });
    await page.locator("[data-go='shell.filters']").tap();
    await page.waitForSelector("[data-go='filters.kind']", { state: "visible", timeout: 15_000 });
    const open = await page.evaluate(() => {
      const el = document.querySelector("[data-go='filters']");
      const e = new Event("gesturestart", { bubbles: true, cancelable: true });
      el.querySelector("button, label, input")?.dispatchEvent(e);
      return { ta: getComputedStyle(el).touchAction, cancelled: e.defaultPrevented };
    });
    check(
      "pinch: the filters open, pan-x pan-y and its gestures cancelled",
      open.ta === "pan-x pan-y" && open.cancelled,
      JSON.stringify(open),
    );
  } catch (e) {
    check("pinch", false, String(e).split("\n")[0]);
  } finally {
    await context.close();
  }
}

/** Under the keyboard, which iOS 26 draws see-through, the map never shows: painted red here, not a
 * red point is left on the screen but over it, where a sheet leaves it seen. */
async function grounds() {
  for (const [name, open, field] of [
    ["the search", `${APP}?q=${AT}`, "[data-go='search.input']"],
    ["the filters", `${APP}?filtres&op=V${AT}`, "[data-go='filters.operator']"],
    ["the welcome's search", `${APP}?accueil${AT}`, "[data-go='accueil.search-field']"],
    ["the sign-in", `${APP}?compte=motdepasse${AT}`, "[data-go='connexion.secret']"],
    ["the « hors ligne » page", `${APP}?horsligne${AT}`, "[data-go='horsligne.search']"],
  ])
    for (const mode of ["sombre", "clair"]) {
      const context = await browser.newContext(PHONE);
      try {
        await mockApi(context, { osm: { login: true, server: "dev" } });
        const page = await context.newPage();
        pageErrors(page, (e) => errors.push(e));
        await page.goto(open.replace("?", `?mode=${mode}&`));
        await page.waitForSelector(field, { timeout: 30_000 });
        await page.waitForTimeout(800);
        await page.locator(field).focus();
        await page.evaluate((left) => {
          const map = document.querySelector("#map");
          map.style.background = "#ff0000";
          map.querySelector("canvas").style.visibility = "hidden";
          const vv = window.visualViewport;
          Object.defineProperty(vv, "height", { configurable: true, get: () => left });
          vv.dispatchEvent(new Event("resize"));
        }, LEFT);
        await page.waitForTimeout(700);
        const shot = await page.screenshot();
        const red = await page.evaluate(
          async ([png, left]) => {
            const bm = await createImageBitmap(
              await (await fetch(`data:image/png;base64,${png}`)).blob(),
            );
            const c = Object.assign(document.createElement("canvas"), {
              width: bm.width,
              height: bm.height,
            });
            const g = c.getContext("2d");
            g.drawImage(bm, 0, 0);
            const px = g.getImageData(0, 0, bm.width, bm.height).data;
            const rows = { over: 0, under: 0 };
            for (let i = 0; i < px.length; i += 4)
              if (px[i] - Math.max(px[i + 1], px[i + 2]) > 40 && px[i + 1] < 90 && px[i + 2] < 90)
                rows[Math.floor(i / 4 / bm.width) / 2 < left ? "over" : "under"]++;
            return rows;
          },
          [shot.toString("base64"), LEFT],
        );
        check(
          `${mode}: ${name}, a keyboard open: no map beneath it, nor around the field`,
          red.under === 0 && red.over === 0,
          JSON.stringify(red),
        );
      } catch (e) {
        check(`${mode}: ${name}, the ground under the keyboard`, false, String(e).split("\n")[0]);
      } finally {
        await context.close();
      }
    }
}

/** The page shifted as iOS may leave it once a keyboard has gone: put back, never under one. */
async function shifted() {
  const context = await browser.newContext(PHONE);
  try {
    await mockApi(context, { osm: { login: true, server: "dev" } });
    const page = await context.newPage();
    pageErrors(page, (e) => errors.push(e));
    await page.goto(`${APP}?debug=1&compte=motdepasse${AT}`);
    await page.waitForSelector("[data-go='connexion.password-form']", { timeout: 30_000 });
    const shift = () =>
      page.evaluate(() => {
        document.documentElement.style.height = "200%";
        window.scrollTo(0, 300);
        return window.scrollY;
      });
    const keyboard = (height) =>
      page.evaluate((h) => {
        const vv = window.visualViewport;
        Object.defineProperty(vv, "height", { configurable: true, get: () => h });
        vv.dispatchEvent(new Event("resize"));
      }, height);
    const top = () =>
      page.evaluate(() => Math.round(document.documentElement.getBoundingClientRect().top));
    await page.locator("[data-go='connexion.secret']").focus();
    await keyboard(LEFT);
    await page.waitForTimeout(300);
    const moved = await shift();
    await page.waitForTimeout(1300);
    check(
      "a page scrolled under the keyboard, its field focused: left where it is",
      moved === 300 && (await top()) === -300,
      `${moved} ${await top()}`,
    );
    await page.evaluate(() => document.activeElement?.blur());
    await keyboard(PHONE.viewport.height);
    await page.waitForTimeout(1300);
    check("the field let go, the keyboard gone: the page's top at 0", (await top()) === 0);
    for (const [on, type] of [
      ["document", "visibilitychange"],
      ["window", "pageshow"],
    ]) {
      await shift();
      await page.evaluate(
        ([on, type]) => (on === "window" ? window : document).dispatchEvent(new Event(type)),
        [on, type],
      );
      await page.waitForTimeout(1300);
      check(`back to the tab (${type}): the page's top at 0`, (await top()) === 0);
    }
    const band = (await page.locator("#debug").textContent()) ?? "";
    check(
      "?debug=1 says the page's top, the visual viewport's and that it was put back",
      /page top: 0/.test(band) &&
        /offsetTop 0/.test(band) &&
        /page put back from top -300/.test(band),
      band.slice(0, 400),
    );
  } catch (e) {
    check("the page shifted", false, String(e).split("\n")[0]);
  } finally {
    await context.close();
  }
}

const server = spawn("npx", preview(PORT), { cwd: WEB, stdio: "ignore" });
await served(APP);
const browser = returning(await webkit.launch());
const errors = [];
try {
  for (const c of CASES) {
    for (const how of ["resize", "overlay"]) {
      const context = await browser.newContext(PHONE);
      try {
        const page = await c.open(context);
        pageErrors(page, (e) => errors.push(e));
        const field = page.locator(c.field);
        await field.focus();
        // The page scrolled to the top of its form, as when the person taps the field.
        await page.waitForTimeout(300);
        if (how === "resize") {
          await page.setViewportSize({ width: PHONE.viewport.width, height: LEFT });
        } else {
          await watch(page, c.box);
          await page.evaluate((left) => {
            const vv = window.visualViewport;
            Object.defineProperty(vv, "height", { configurable: true, get: () => left });
            vv.dispatchEvent(new Event("resize"));
          }, LEFT);
        }
        await page.waitForTimeout(700);
        const m = await measure(page, c);
        check(
          `${c.name}, keyboard by ${how}: the field${c.submit ? " and its key" : ""} whole above the keyboard${how === "overlay" ? ", the sheet standing on it" : ""}`,
          inside(m) && (how === "resize" || m.keyboard === "open"),
          JSON.stringify(m),
        );
        if (how === "overlay") {
          const up = await seen(page);
          check(
            `${c.name}: the keyboard coming, the sheet's top straight to its place, never thrown past it`,
            straight(up),
            span(up),
          );
          // The keyboard goes as on a phone: a tap outside lets the field go first, the
          // keyboard leaves after; the sheet back down, nothing left scrolled.
          await watch(page, c.box);
          await page.evaluate(() => document.activeElement?.blur());
          await page.waitForTimeout(150);
          await page.evaluate((h) => {
            const vv = window.visualViewport;
            Object.defineProperty(vv, "height", { configurable: true, get: () => h });
            vv.dispatchEvent(new Event("resize"));
          }, PHONE.viewport.height);
          await page.waitForTimeout(500);
          const down = await seen(page);
          check(
            `${c.name}: the field let go, then the keyboard gone, the sheet's top straight to its place, never sunk behind the keyboard`,
            straight(down),
            span(down),
          );
          const after = await page.evaluate(() => ({
            keyboard: document.documentElement.dataset.keyboard ?? null,
            margin: document.getElementById("sheet").style.marginBottom,
            scroll: window.scrollY,
          }));
          check(
            `${c.name}: the keyboard gone, the sheet down again, the page not scrolled`,
            after.keyboard === null && after.margin === "" && after.scroll === 0,
            JSON.stringify(after),
          );
        }
      } catch (e) {
        check(`${c.name}, keyboard by ${how}`, false, String(e).split("\n")[0]);
      } finally {
        await context.close();
      }
    }
  }
  await grounds();
  await shifted();
  await gestures();
  check("keyboard and gestures: no page errors", errors.length === 0, errors.join(" | "));
} finally {
  await browser.close();
  server.kill();
}
const failed = checks.filter((c) => !c.ok).length;
console.log(`${checks.length - failed} ok, ${failed} FAIL`);
process.exit(failed ? 1 : 0);

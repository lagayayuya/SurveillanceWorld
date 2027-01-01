// Smoke test of Surveillance Go's shell (src/go/shell.ts, shell.html, shell.css; the router
// src/go/router.ts and the registry src/go/views.ts), on the production build of the CI
// extract, the API answering « signed out »: the page is go's (html[data-ui="go"]), the old
// screens punk islands; the top bar 40 px high on a wide screen (48 on a phone), the name from
// one key, the logo's two images; on a wide screen search (disabled until its screen),
// « filtres », « ? », the mode, the account; on a phone the logo and « ⋯ » alone, whose menu
// opens, lists six entries, closes by Escape with the focus back on « ⋯ »; every shell button
// 44 px on a phone; « + », « − » zoom; no gesture tilts or turns the map, no « 3D »; the mode button repaints and
// swaps the logo; « filtres » opens the filters' panel through ?filtres and Back closes it; the
// attribution's « pages légales → » opens ?page=mentions-legales, Escape closes it; a deep
// link mounts its screen (?page=, ?cam=), a camera's × closes its route; no page error;
// axe-core WCAG 2.2 A/AA in the shell. Exits non-zero if a check failed.
//   node bench/smoke-shell.mjs [--browser webkit|chromium] [--port N]
// The gate runs it twice: WebKit on a phone, Chromium on a wide screen (--browser chromium).
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { chromium, devices, webkit } from "playwright";
import { preview, requireTiles, served, WEB } from "./dist.mjs";
import { launchOptions, pageErrors } from "./ui.mjs";

const args = process.argv.slice(2);
const arg = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
requireTiles("ci");
const engine = arg("--browser", "webkit");
const PORT = Number(arg("--port", "4618"));
const APP = `http://localhost:${PORT}/`;
const AT = "#16.5/48.8963/2.2382";
const AXE = createRequire(import.meta.url).resolve("axe-core/axe.min.js");
const PHONE = { ...devices["iPhone 14"], viewport: { width: 390, height: 844 } };
const WIDE = { viewport: { width: 1440, height: 900 } };
const device = engine === "chromium" ? "wide" : "phone";

const arc = (x, y, r, deg) => [
  x + r * Math.cos((deg * Math.PI) / 180),
  y + r * Math.sin((deg * Math.PI) / 180),
];
/** Touches on the map's canvas, each finger from one point to another (Playwright only taps). */
const fingers = (page, paths) =>
  page.evaluate(async (list) => {
    const canvas = window.__map.getCanvas();
    const frame = () => new Promise((r) => requestAnimationFrame(() => r()));
    const send = async (type, part) => {
      const all = list.map(([a, b], identifier) => {
        const clientX = a[0] + (b[0] - a[0]) * part;
        const clientY = a[1] + (b[1] - a[1]) * part;
        return { identifier, target: canvas, clientX, clientY, pageX: clientX, pageY: clientY };
      });
      const down = type === "touchend" ? [] : all;
      const e = new Event(type, { bubbles: true, cancelable: true });
      for (const [k, value] of Object.entries({
        touches: down,
        targetTouches: down,
        changedTouches: all,
      }))
        Object.defineProperty(e, k, { value });
      canvas.dispatchEvent(e);
      await frame();
    };
    await send("touchstart", 0);
    for (let i = 1; i <= 12; i++) await send("touchmove", i / 12);
    await send("touchend", 1);
  }, paths);

const checks = [];
function check(name, ok, detail = "") {
  checks.push({ name, ok, detail });
  console.log(
    `${ok ? "ok  " : "FAIL"} [${engine} ${device}] ${name}${detail ? ` — ${detail}` : ""}`,
  );
}

let browser;
async function visit(url = `${APP}${AT}`, { reduced = false } = {}) {
  const context = await browser.newContext({
    ...(device === "phone" ? PHONE : WIDE),
    locale: "fr-FR",
    colorScheme: "light",
    reducedMotion: reduced ? "reduce" : "no-preference",
  });
  // A seen welcome: the first visit's panel stays closed.
  await context.addInitScript(() => {
    try {
      localStorage.setItem("lacarte.welcome", "1");
    } catch {}
  });
  const page = await context.newPage();
  const errors = [];
  pageErrors(page, (e) => errors.push(e));
  await page.route("**/api/**", (r) =>
    r.fulfill({ status: 401, contentType: "application/json", body: '{"error":"no_session"}' }),
  );
  await page.goto(url);
  await page.waitForSelector("[data-go='shell.bar']");
  await page.waitForFunction(() => window.__map?.loaded());
  return { context, page, errors };
}

const hook = (name) => `[data-go='${name}']`;
const tap = async (page, selector) => {
  const box = await page.locator(selector).first().boundingBox();
  if (!box) throw new Error(`nothing to tap: ${selector}`);
  if (device === "phone") await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  else await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
};
const current = (page) => page.evaluate(() => window.__go.current());
const search = (page) => page.evaluate(() => window.__go?.search() ?? location.search);
const settle = (page, ms = 400) => page.waitForTimeout(ms);

async function axe(page) {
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
    `axe WCAG 2.2 A/AA: none in the shell (${found.passes} passes)`,
    found.violations.length === 0,
    found.violations.slice(0, 4).join("; "),
  );
}

const server = spawn("npx", preview(PORT), { cwd: WEB, stdio: "ignore" });
await served(APP);
browser = await (engine === "chromium" ? chromium : webkit).launch(launchOptions(engine));
try {
  {
    const { context, page, errors } = await visit();
    const bar = await page.evaluate(() => {
      const r = (s) => document.querySelector(s)?.getBoundingClientRect();
      const shown = (s) => {
        const e = document.querySelector(s);
        return Boolean(
          e && e.getClientRects().length && getComputedStyle(e).visibility !== "hidden",
        );
      };
      const imgs = [...document.querySelectorAll("[data-go='shell.home'] img")];
      return {
        ui: document.documentElement.dataset.ui,
        islands: ["sheet"].every((id) => document.getElementById(id)?.dataset.ui === "punk"),
        shellPunk: Boolean(document.querySelector("#go[data-ui], #go [data-ui='punk'] .osd3")),
        height: Math.round(r("[data-go='shell.bar']")?.height ?? 0),
        name: document
          .querySelector("[data-go='shell.home']")
          ?.textContent.trim()
          .replace(/\s+/g, " "),
        logos: imgs.length,
        logoLoaded: imgs.every((i) => i.complete && i.naturalWidth > 0),
        blink: imgs[1] ? getComputedStyle(imgs[1]).animationName : "",
        parts: Object.fromEntries(
          [
            "search",
            "filters",
            "about",
            "mode",
            "account",
            "menu",
            "zoom-in",
            "zoom-out",
            "attribution",
          ].map((k) => [k, shown(`[data-go='shell.${k}']`)]),
        ),
        small: [...document.querySelectorAll("#go button, #go a[href]")]
          .filter((b) => b.getClientRects().length)
          .map((b) => [b.dataset.go ?? b.textContent.trim(), b.getBoundingClientRect()])
          .filter(([, x]) => x.width < 44 || x.height < 44)
          .map(([n, x]) => `${n} ${Math.round(x.width)}×${Math.round(x.height)}`),
        nativeControls: document.querySelectorAll(
          ".maplibregl-ctrl-zoom-in, .maplibregl-ctrl-attrib",
        ).length,
      };
    });
    check(
      "the page is go's, the old screens punk islands",
      bar.ui === "go" && bar.islands && !bar.shellPunk,
    );
    check(
      `the top bar ${device === "phone" ? 48 : 40} px high`,
      bar.height === (device === "phone" ? 48 : 40),
      `${bar.height} px`,
    );
    check(
      "the name from app.name, the logo's two images loaded, the second blinking",
      /^surveillance go$/i.test(bar.name ?? "") &&
        bar.logos === 2 &&
        bar.logoLoaded &&
        bar.blink !== "none",
      `${bar.name}, ${bar.logos} images, ${bar.blink}`,
    );
    const p = bar.parts;
    if (device === "phone")
      check(
        "phone: the logo, « filtres », « mon compte » and « ⋯ » in the bar, no button on the map's right, the attribution at the bottom",
        p.menu &&
          !p.search &&
          p.filters &&
          !p.about &&
          !p.mode &&
          p.account &&
          !p["zoom-in"] &&
          p.attribution,
        JSON.stringify(p),
      );
    else
      check(
        "wide: search, filtres, ?, mode, account, + − and the attribution; no « ⋯ »",
        p.search &&
          p.filters &&
          p.about &&
          p.mode &&
          p.account &&
          !p.menu &&
          p["zoom-in"] &&
          p["zoom-out"] &&
          p.attribution,
        JSON.stringify(p),
      );
    if (device === "phone")
      check(
        "phone: every shell button or link at least 44 × 44",
        bar.small.length === 0,
        bar.small.join(", "),
      );
    check("MapLibre's zoom buttons and attribution control gone", bar.nativeControls === 0);

    // Flat whatever the hand does, and turned by it: its compass is there meanwhile, and brings
    // the north back up. Then the zoom buttons (wide).
    check(
      "no « 3D » button",
      (await page.locator("#go button").filter({ hasText: /3D/i }).count()) === 0,
    );
    const lying = () =>
      page.evaluate(() => {
        const m = window.__map;
        return [m.getPitch(), m.getBearing()].map((n) => Math.round(n * 10) / 10).join("/");
      });
    const compass = page.locator(hook("shell.north"));
    /** `gesture`, then how the map lies: flat, and turned if `turns`. */
    const lies = async (name, gesture, turns = false) => {
      await gesture();
      await settle(page, 700);
      const now = await lying();
      const [pitch, bearing] = now.split("/").map(Number);
      const shown = await compass.isVisible();
      check(
        `${name}: the map stays flat, ${turns ? "turned, its compass there" : "north up, no compass"}`,
        pitch === 0 && Math.abs(bearing) > 7 === turns && shown === turns,
        `pitch/bearing ${now}, compass ${shown}`,
      );
      if (!turns) return;
      const box = await compass.boundingBox();
      check(
        `${name}: the compass, ${device === "phone" ? "alone at the top right, 44 × 44" : "under « − »"}`,
        device === "phone"
          ? box.width >= 44 &&
              box.height >= 44 &&
              (await page.locator(`${hook("shell.controls")} button:visible`).count()) === 1
          : box.y > (await page.locator(hook("shell.zoom-out")).boundingBox()).y + 40,
        JSON.stringify(box),
      );
      if (device === "phone") await compass.tap();
      else {
        await compass.focus();
        await page.keyboard.press("Enter");
      }
      await settle(page, 900);
      check(
        `${name}: the compass pressed, the north is back up and it goes`,
        (await lying()) === "0/0" && !(await compass.isVisible()),
        await lying(),
      );
      if (device === "wide")
        check(
          `${name}: the keyboard goes on from the map`,
          await page.evaluate(() => document.activeElement === window.__map.getCanvas()),
        );
    };
    const [cx, cy] = device === "wide" ? [600, 450] : [195, 420];
    if (device === "wide") {
      const drag = async (button) => {
        await page.mouse.move(cx, cy);
        await page.mouse.down({ button });
        await page.mouse.move(cx + 160, cy - 140, { steps: 8 });
        await page.mouse.up({ button });
      };
      await lies("a drag with the right button", () => drag("right"), true);
      await lies(
        "a drag with ctrl held",
        async () => {
          await page.keyboard.down("Control");
          await drag("left");
          await page.keyboard.up("Control");
        },
        true,
      );
      await lies(
        "shift and the arrows",
        async () => {
          await page.locator(".maplibregl-canvas").focus();
          for (const k of ["ArrowUp", "ArrowUp", "ArrowRight", "ArrowRight"])
            await page.keyboard.press(`Shift+${k}`);
        },
        true,
      );
    } else {
      await lies(
        "two fingers turned",
        () =>
          fingers(page, [
            [arc(cx, cy, 90, 0), arc(cx, cy, 90, 60)],
            [arc(cx, cy, 90, 180), arc(cx, cy, 90, 240)],
          ]),
        true,
      );
      await lies("two fingers slid up side by side", () =>
        fingers(page, [
          [
            [cx - 40, cy + 60],
            [cx - 40, cy - 90],
          ],
          [
            [cx + 40, cy + 60],
            [cx + 40, cy - 90],
          ],
        ]),
      );
    }
    await lies("an old link's bearing and tilt", async () => {
      await page.goto("about:blank");
      await page.goto(`${APP}${AT}/30/60`);
      await page.waitForFunction(() => window.__map?.loaded());
    });
    if (device === "wide") {
      await page.evaluate(() => window.__map.jumpTo({ bearing: 40 }));
      await tap(page, hook("shell.account"));
      await page.waitForFunction(() =>
        (window.__go?.search() ?? location.search).includes("compte="),
      );
      await page.goBack();
      await settle(page, 700);
      check("back from a page, the north is up", (await lying()) === "0/0", await lying());
      const z0 = await page.evaluate(() => window.__map.getZoom());
      await tap(page, hook("shell.zoom-in"));
      await settle(page, 900);
      const z1 = await page.evaluate(() => window.__map.getZoom());
      await tap(page, hook("shell.zoom-out"));
      await settle(page, 900);
      const z2 = await page.evaluate(() => window.__map.getZoom());
      check(
        "« + » and « − » zoom in and out",
        z1 > z0 + 0.5 && z2 < z1 - 0.5,
        `${z0} → ${z1} → ${z2}`,
      );
    }

    // The mode: the page repainted, the logo swapped.
    const before = await page.evaluate(() => ({
      mode: document.documentElement.dataset.mode,
      logo: document.querySelector("[data-go='shell.home'] img").getAttribute("src"),
    }));
    if (device === "phone") {
      await tap(page, hook("shell.menu"));
      await tap(page, hook("shell.menu.theme"));
      const kept = await page.evaluate(() =>
        document.querySelector("[data-go='shell.menu.theme']").checkVisibility(),
      );
      check("phone: a switch of « ⋯ » leaves its menu open, to be read", kept);
      await page.keyboard.press("Escape");
    } else await tap(page, hook("shell.mode"));
    await settle(page);
    const after = await page.evaluate(() => ({
      mode: document.documentElement.dataset.mode,
      logo: document.querySelector("[data-go='shell.home'] img").getAttribute("src"),
    }));
    check(
      "the mode button changes the mode and the logo",
      after.mode !== before.mode && after.logo !== before.logo,
      `${JSON.stringify(before)} → ${JSON.stringify(after)}`,
    );

    // An iPhone's band behind the hour takes the page's ground, in the mode chosen (T57).
    const band = await page.evaluate(() => [
      document.querySelector("meta[name='theme-color']")?.content,
      getComputedStyle(document.querySelector("[data-go='shell.bar']")).backgroundColor,
    ]);
    check(
      "the browser's own band has the bar's ground after a change of mode",
      band[0] === band[1],
      band.join(" / "),
    );

    // The phone's menu.
    if (device === "phone") {
      await tap(page, hook("shell.menu"));
      await settle(page, 200);
      const menu = await page.evaluate(() => {
        const m = document.querySelector("[data-go='shell.menu-list']");
        return {
          open: Boolean(m && !m.hidden && m.getClientRects().length),
          entries: m ? m.querySelectorAll("li").length : 0,
          expanded: document.querySelector("[data-go='shell.menu']").getAttribute("aria-expanded"),
        };
      });
      check(
        "phone: « ⋯ » opens its menu, six entries, expanded",
        menu.open && menu.entries >= 6 && menu.expanded === "true",
        JSON.stringify(menu),
      );
      await page.keyboard.press("Escape");
      await settle(page, 200);
      const closed = await page.evaluate(() => ({
        hidden: document.querySelector("[data-go='shell.menu-list']").hidden,
        focus: document.activeElement?.dataset.go ?? "",
      }));
      check(
        "phone: Escape closes the menu, the focus back on « ⋯ »",
        closed.hidden && closed.focus === "shell.menu",
        JSON.stringify(closed),
      );
    }

    // « filtres »: ?filtres, the filters' panel (go/filtres/); Back closes it.
    await tap(page, hook("shell.filters"));
    await settle(page, 700);
    const open = { route: await current(page), search: await search(page) };
    const drawn = await page.evaluate(
      () =>
        (document.querySelector("[data-go='filters']")?.getBoundingClientRect().height ?? 0) > 0,
    );
    check(
      "« filtres » opens the filters' panel through ?filtres",
      open.route === "filtres" && /[?&]filtres(&|$)/.test(open.search) && drawn,
      JSON.stringify(open),
    );
    // The bar's button filled, no « + ajouter » beside the panel's own action; on a phone the
    // sheet touches the bar.
    const look = await page.evaluate(() => {
      const box = (h) => document.querySelector(`[data-go='${h}']`).getBoundingClientRect();
      const button = getComputedStyle(document.querySelector("[data-go='shell.filters']"));
      return {
        filled: button.backgroundColor === button.borderTopColor || button.backgroundColor,
        action: getComputedStyle(document.documentElement).getPropertyValue("--action").trim(),
        add: Boolean(document.getElementById("fab-add")?.checkVisibility()),
        gap: Math.round(box("shell.panel").top - box("shell.bar").bottom),
      };
    });
    check(
      device === "phone"
        ? "the filters' sheet touches the bar"
        : "the bar's « filtres » filled while its panel is open, no « + ajouter »",
      device === "phone"
        ? Math.abs(look.gap) <= 1
        : look.filled !== "rgba(0, 0, 0, 0)" && !look.add,
      JSON.stringify(look),
    );
    // A choice made, the panel closed: its number on the bar, a badge on a phone.
    await tap(page, `${hook("filters.who")}[data-id='pub']`);
    await page.goBack();
    await settle(page, 700);
    const told = async () =>
      page.evaluate(() => {
        const text = (h) =>
          document.querySelector(`[data-go='${h}']`)?.textContent.trim().toLowerCase();
        return {
          bar: text("shell.filters"),
          count: document.querySelector("#fab-filters b")?.innerText ?? null,
          seen: document.querySelector("#fab-filters b")?.checkVisibility() ?? false,
          kept: window.__go?.search() ?? location.search,
        };
      });
    const said = await told();
    await page.reload();
    await page.waitForSelector(hook("shell.bar"));
    await settle(page, 700);
    const again = await told();
    check(
      "an active filter said with its panel closed, after a reload too",
      [said, again].every(
        (x) =>
          /[?&]qui=pub(&|$)/.test(x.kept) &&
          (device === "phone"
            ? x.seen && x.count === "1" && /légende et filtres, 1 posé/.test(x.bar)
            : /^filtres · 1/.test(x.bar) && !x.seen),
      ),
      JSON.stringify({ said, again }),
    );
    await tap(page, hook("shell.filters"));
    await settle(page, 700);
    await tap(page, hook("filters.clear"));
    await page.goBack();
    await settle(page, 700);
    const back = { route: await current(page), search: await search(page) };
    check(
      "Back closes it, ?filtres gone",
      back.route === null && !back.search.includes("filtres"),
      JSON.stringify(back),
    );

    // A link to another place, followed in the page itself: the map goes there, back from there
    // with Back; Back over a screen leaves it where it is (url.ts onArrival).
    const place = () =>
      page.evaluate(() => {
        const c = window.__map.getCenter();
        return [window.__map.getZoom(), c.lat, c.lng].map((n) => n.toFixed(2)).join("/");
      });
    const start = await place();
    await page.evaluate(() => {
      const a = document.createElement("a");
      a.href = "#13.5/48.9/2.25";
      document.body.append(a);
      a.click();
      a.remove();
    });
    await settle(page, 700);
    const there = await place();
    await page.evaluate(() => window.__map.jumpTo({ zoom: 14 }));
    await tap(page, hook("shell.filters"));
    await settle(page, 700);
    await page.goBack();
    await settle(page, 700);
    const stays = await place();
    await page.goBack();
    await settle(page, 700);
    const home = await place();
    check(
      "a link to another place followed in the page moves the map, Back over it brings it back",
      there === "13.50/48.90/2.25" && stays === "14.00/48.90/2.25" && home === start,
      JSON.stringify({ start, there, stays, home }),
    );

    // The attribution's legal pages.
    if (device === "wide") {
      await tap(page, hook("shell.legal"));
      await settle(page, 700);
      const legal = { route: await current(page), search: await search(page) };
      check(
        "« pages légales → » opens ?page=mentions-legales",
        legal.route === "legal" && legal.search.includes("page=mentions-legales"),
        JSON.stringify(legal),
      );
      await page.keyboard.press("Escape");
      await settle(page, 700);
      const gone = { route: await current(page), search: await search(page) };
      check(
        "Escape closes it, the route with it",
        gone.route === null && !gone.search.includes("page="),
        JSON.stringify(gone),
      );
    }
    await axe(page);
    check("no page error", errors.length === 0, errors.slice(0, 2).join(" | "));
    await context.close();
  }

  // Deep links: every route the registry gives an example for mounts at start.
  {
    const { context, page, errors } = await visit(`${APP}?page=sources${AT}`);
    await settle(page, 800);
    check("a deep link ?page=sources mounts the legal route", (await current(page)) === "legal");
    await context.close();
    // A screen whose code does not come (no network): said, with a way to try again; a tap did
    // nothing, then nothing more until the page was loaded again.
    const cut = await visit(APP);
    await cut.context.setOffline(true);
    await cut.page.evaluate(() => {
      history.pushState(null, "", "?classement");
      dispatchEvent(new PopStateEvent("popstate"));
    });
    const retry = cut.page.locator(hook("missing.retry"));
    const said = await retry.waitFor({ timeout: 8000 }).then(
      () => true,
      () => false,
    );
    check("a screen that did not load says so, with « réessayer »", said);
    if (said) {
      await retry.click();
      const still = cut.page.locator(hook("missing.still"));
      check(
        "« réessayer » without a network: said, the page still there",
        await still
          .filter({ hasText: "réseau" })
          .waitFor({ timeout: 5000 })
          .then(
            () => true,
            () => false,
          ),
      );
      await cut.context.setOffline(false);
      await Promise.all([cut.page.waitForEvent("load"), retry.click()]);
      check(
        "« réessayer », the network back: the screen itself",
        await cut.page.waitForSelector(hook("classement.dialog"), { timeout: 15000 }).then(
          () => true,
          () => false,
        ),
      );
    }
    await cut.context.close();
    const cam = await visit(`${APP}?cam=n998633844#18/48.897281/2.238582`);
    await cam.page.waitForSelector("[data-go='fiche.name']", { timeout: 15000 }).catch(() => {});
    const opened = await cam.page.evaluate(() => ({
      route: window.__go.current(),
      sheet: Boolean(document.querySelector("[data-go='shell.panel'] [data-go='fiche']")),
    }));
    check(
      "a deep link ?cam= mounts the camera route, its sheet open",
      opened.route === "camera" && opened.sheet,
      JSON.stringify(opened),
    );
    // The breadcrumb's row holds the ✕, on a phone too.
    await tap(cam.page, hook("shell.close"));
    await settle(cam.page, 800);
    const closed = await cam.page.evaluate(() => ({
      route: window.__go.current(),
      search: window.__go?.search() ?? location.search,
      sheet: Boolean(document.querySelector("[data-go='fiche']")),
    }));
    check(
      "its × closes the route and the sheet",
      closed.route === null && !closed.search.includes("cam=") && !closed.sheet,
      JSON.stringify(closed),
    );
    check(
      "no page error on the deep links",
      errors.length === 0 && cam.errors.length === 0,
      [...errors, ...cam.errors].slice(0, 2).join(" | "),
    );
    await cam.context.close();
  }

  // Reduced motion: the logo does not blink.
  {
    const { context, page } = await visit(`${APP}${AT}`, { reduced: true });
    const blink = await page.evaluate(() => {
      const off = document.querySelector("[data-go='shell.home'] img.off");
      return off ? getComputedStyle(off).animationName : "";
    });
    check("reduced motion: the logo still", blink === "none", blink);
    await context.close();
  }
} catch (e) {
  check("the run", false, String(e).split("\n")[0]);
} finally {
  await browser.close();
  server.kill();
}
const failed = checks.filter((c) => !c.ok);
console.log(`${checks.length - failed.length} ok, ${failed.length} FAIL`);
process.exit(failed.length ? 1 : 0);

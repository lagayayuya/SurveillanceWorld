// Smoke test of the welcome (boards V-Accueil, V-Accueil-tel: src/go/accueil/, the shell's modal
// host at ?accueil), on the production build of the CI extract, the API answering « signed out »:
// on a first visit the dialog over the map (named, aria-modal, the focus inside), the logo, the
// name, « Surveillez-les tous ! », the search, « autour de moi », the cameras' count, « + ajouter
// une caméra », « créer un compte », « kesako ? »; on a phone the whole screen, nothing sideways
// at 390 × 845 and 320 × 568 (there, its end reached by scrolling it), the field's text 16 px at least, every target 44 px; it closes by
// ✕, Escape and a click beside it (a click inside does not), the visit kept on the device under
// one key holding « 1 », not back after a reload; without storage it still shows and closes; not
// over a return from OpenStreetMap; the search goes to ?q=, « kesako ? » to ?projet; no
// person's name in it; axe-core WCAG 2.2 A/AA in the dialog. Selectors: data-go hooks only.
// Exits non-zero if a check failed.
//   node bench/smoke-welcome.mjs [--browser webkit|chromium] [--port N]

import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { chromium, devices, webkit } from "playwright";
import { asked } from "./address.mjs";
import { preview, requireTiles, served, WEB } from "./dist.mjs";
import { launchOptions, pageErrors } from "./ui.mjs";

const args = process.argv.slice(2);
const arg = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
requireTiles("ci");
const engine = arg("--browser", "webkit");
const PORT = Number(arg("--port", "4612"));
const APP = `http://localhost:${PORT}/`;
const AT = "#17/48.8963/2.2382";
const AXE = createRequire(import.meta.url).resolve("axe-core/axe.min.js");
const PHONE = { ...devices["iPhone 14"], viewport: { width: 390, height: 845 } };
const NARROW = { ...devices["iPhone 14"], viewport: { width: 320, height: 568 } };
const WIDE = { viewport: { width: 1440, height: 900 } };
const DIALOG = '[data-go="accueil.dialog"]';

const checks = [];
function check(name, ok, detail = "") {
  checks.push({ name, ok, detail });
  console.log(`${ok ? "ok  " : "FAIL"} [${engine}] ${name}${detail ? ` — ${detail}` : ""}`);
}

let browser;
async function visit(
  options,
  { query = "", storage = true, seen = false, api = true, at = AT } = {},
) {
  const context = await browser.newContext({ ...options, locale: "fr-FR" });
  await context.addInitScript(
    ([storage, seen]) => {
      if (!storage)
        Object.defineProperty(window, "localStorage", {
          get() {
            throw new Error("no storage");
          },
        });
      else if (seen && !sessionStorage.getItem("bench.seen")) {
        localStorage.setItem("lacarte.welcome", "1");
        sessionStorage.setItem("bench.seen", "1");
      }
    },
    [storage, seen],
  );
  const page = await context.newPage();
  const errors = [];
  pageErrors(page, (e) => errors.push(e));
  await page.route("**/api/**", (r) =>
    api
      ? r.fulfill({ status: 401, contentType: "application/json", body: '{"error":"no_session"}' })
      : r.abort(),
  );
  await page.goto(`${APP}${query}${at}`);
  return { context, page, errors };
}

const shown = (page) => page.evaluate((sel) => Boolean(document.querySelector(sel)), DIALOG);
const search = (page) => asked(page.url());

const server = spawn("npx", preview(PORT), { cwd: WEB, stdio: "ignore" });
await served(APP);
browser = await (engine === "chromium" ? chromium : webkit).launch(launchOptions(engine));
try {
  for (const [name, options] of [
    ["phone", PHONE],
    ["narrow", NARROW],
    ["wide", WIDE],
  ]) {
    const { context, page, errors } = await visit(options);
    await page.waitForSelector(DIALOG, { timeout: 30000 });
    await page.waitForFunction(
      () => /\d/.test(document.querySelector('[data-go="accueil.count"]')?.textContent ?? ""),
      null,
      { timeout: 30000 },
    );
    const s = await page.evaluate((sel) => {
      const d = document.querySelector(sel);
      const q = (h) => d.querySelector(`[data-go="${h}"]`);
      const field = q("accueil.search-field");
      const inView = (e) => {
        const r = e?.getBoundingClientRect();
        return Boolean(r && r.width > 0 && r.top >= 0 && r.bottom <= innerHeight + 1);
      };
      const targets = [...d.querySelectorAll("a[href], button, input")].map((e) => {
        const r = e.getBoundingClientRect();
        return [e.dataset.go ?? e.tagName, Math.round(r.height)];
      });
      return {
        role: d.getAttribute("role"),
        modal: d.getAttribute("aria-modal"),
        label: d.getAttribute("aria-label"),
        focus: d.contains(document.activeElement),
        logo: Boolean(d.querySelector('[data-go="logo"]')),
        title: d.querySelector("h1")?.textContent.trim(),
        text: d.textContent.replace(/\s+/g, " "),
        fieldSize: Number.parseFloat(getComputedStyle(field).fontSize),
        count: q("accueil.count")?.textContent.trim(),
        all: [
          "accueil.close",
          "accueil.search-go",
          "accueil.near",
          "accueil.map",
          "accueil.add",
          "accueil.signup",
          "accueil.projet",
        ].filter((h) => !inView(q(h))),
        targets,
        sideways: document.documentElement.scrollWidth > innerWidth,
      };
    }, DIALOG);
    check(
      `${name}: a named modal dialog, the focus inside, the logo and the name`,
      s.role === "dialog" &&
        s.modal === "true" &&
        /Bienvenue/.test(s.label ?? "") &&
        s.focus &&
        s.logo &&
        /surveillance\s*go/i.test(s.title ?? ""),
      JSON.stringify({ ...s, text: undefined, targets: undefined }),
    );
    check(
      `${name}: the boards' texts, the cameras' count, no person's name`,
      /Surveillez-les tous/.test(s.text) &&
        /autour de moi/.test(s.text) &&
        /caméras référencées/i.test(s.text) &&
        /ajouter une caméra/i.test(s.text) &&
        /créer un compte/i.test(s.text) &&
        /kesako/.test(s.text) &&
        /^\d[\d\s  ]*$/.test(s.count ?? "") &&
        !/imaginé par/i.test(s.text),
      s.text,
    );
    // 320 × 568: the dialog scrolls (the board's phone is 844 high); its end reached in it.
    const reach =
      name !== "narrow" ||
      (await page.evaluate((sel) => {
        const end = document.querySelector(`${sel} [data-go="accueil.projet"]`);
        end.scrollIntoView({ block: "end" });
        const r = end.getBoundingClientRect();
        return r.bottom <= innerHeight + 1 && document.documentElement.scrollTop === 0;
      }, DIALOG));
    check(
      `${name}: everything in view (on a 320 × 568 phone, by scrolling the dialog), nothing sideways`,
      (name === "narrow" ? reach : s.all.length === 0) && !s.sideways,
      s.all.join(","),
    );
    if (name !== "wide") {
      check(`${name}: the field's text 16 px at least`, s.fieldSize >= 16, String(s.fieldSize));
      const small = s.targets.filter(([, h]) => h < 44);
      check(`${name}: every target 44 px high at least`, small.length === 0, JSON.stringify(small));
    }
    await page.addScriptTag({ path: AXE });
    const found = await page.evaluate(async (sel) => {
      const r = await window.axe.run(document.querySelector(sel), {
        runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] },
      });
      return r.violations.flatMap((v) => v.nodes.map((n) => `${v.id} ${n.target.join(" ")}`));
    }, DIALOG);
    check(`${name}: axe WCAG 2.2 A/AA none in the welcome`, found.length === 0, found.join(" | "));
    check(`${name}: no page errors`, errors.length === 0, errors.join(" | "));
    await context.close();
  }

  // « la carte → » shown without a mouse over it (a finger has none).
  {
    const { context, page } = await visit(PHONE);
    await page.waitForSelector(DIALOG, { timeout: 30000 });
    const seen = await page.evaluate(() =>
      document
        .querySelector("[data-go='accueil.map'] .go")
        .checkVisibility({ opacityProperty: true }),
    );
    check("phone: « la carte → » shown on the cameras' frame", seen);
    await context.close();
  }

  // Zoomed out, the map's add is greyed; pressed from the welcome, signed out as signed in, the map
  // is there with that button, which says to zoom and has the focus (go/addbutton.ts). Nobody is
  // asked to sign in to add (DECISIONS 2026-12-31).
  {
    const { context, page } = await visit(WIDE, { at: "#9/48.9/2.3" });
    await page.waitForSelector(DIALOG, { timeout: 30000 });
    await page.waitForSelector("#fab-add[aria-disabled='true']", {
      state: "attached",
      timeout: 30000,
    });
    await page.click('[data-go="accueil.add"]');
    await page.waitForSelector(DIALOG, { state: "detached", timeout: 10000 });
    await page.waitForTimeout(1500);
    const then = await page.evaluate(() => {
      const fab = document.getElementById("fab-add");
      return {
        said: fab.checkVisibility() ? fab.textContent : null,
        focus: document.activeElement === fab,
        asked: document.querySelector('[data-go="connexion.dialog"]') !== null,
      };
    });
    check(
      "wide, zoomed out: « + ajouter une caméra » leads a visitor to the map's button, which says to zoom; no sign-in asked",
      then.said === "Zoomez pour ajouter" && then.focus && !then.asked,
      JSON.stringify(then),
    );
    await context.close();
  }

  // The API out of reach: the map withdraws its add, the welcome too.
  {
    const { context, page } = await visit(WIDE, { api: false });
    await page.waitForSelector(DIALOG, { timeout: 30000 });
    const gone = await page
      .waitForSelector('[data-go="accueil.add"]', { state: "detached", timeout: 15000 })
      .then(
        () => true,
        () => false,
      );
    check(
      "the API out of reach: neither « + ajouter une caméra » nor « créer un compte »",
      gone && !(await page.$('[data-go="accueil.signup"]')),
    );
    await context.close();
  }

  // The first load failed: the site's bar, « pas de réponse », « réessayer » that says it still
  // does not answer, then loads the page once it does.
  {
    const { context, page } = await visit(PHONE, { seen: true });
    await page.route("**/tiles/meta.json", (r) => r.abort());
    await page.reload();
    await page.waitForSelector('[data-go="loading.fail"]', { timeout: 30000 });
    const s = await page.evaluate(() => {
      const box = document.querySelector('[data-go="loading.fail"]');
      return {
        logo: (box.querySelector(".brand img")?.naturalWidth ?? 0) > 0,
        title: box.querySelector("h1")?.textContent,
        height: box.querySelector("button").getBoundingClientRect().height,
        line: box.querySelector("h1").getClientRects()[0].height < 70,
        face: getComputedStyle(box.querySelector("button")).fontFamily,
      };
    });
    await page.locator('[data-go="loading.retry"]').tap();
    const still = await page
      .waitForFunction(
        () => /Toujours pas/.test(document.querySelector('[data-go="loading.fail"]').textContent),
        null,
        { timeout: 5000 },
      )
      .then(
        () => true,
        () => false,
      );
    await page.unroute("**/tiles/meta.json");
    await page.locator('[data-go="loading.retry"]').tap();
    await page.waitForFunction(() => Boolean(window.__map), null, { timeout: 30000 });
    check(
      "the first load failed: the bar, « pas de réponse », « réessayer » loads the page when it can",
      s.logo &&
        s.title === "pas de réponse" &&
        s.line &&
        s.height >= 44 &&
        /VT323/.test(s.face) &&
        still,
      JSON.stringify({ ...s, still }),
    );
    await context.close();
  }

  // « autour de moi » refused: why, and what to do; closed, it is gone.
  {
    const { context, page } = await visit(WIDE);
    await page.waitForSelector(DIALOG, { timeout: 30000 });
    await page.click('[data-go="accueil.near"]');
    const box = page.locator('[data-go="shell.locate-refused"]');
    await box.waitFor({ timeout: 15000 }).catch(() => {});
    const text = (await box.count()) ? await box.innerText() : "";
    // Kept while the shell is drawn again (another mode).
    await page.click('[data-go="shell.mode"]');
    await page.waitForTimeout(400);
    const kept = await box.count();
    if (kept) await box.locator("button").click();
    check(
      "the position refused: why, and what to do, until it is closed",
      /réglages/.test(text) && kept === 1 && (await box.count()) === 0,
      text.replace(/\s+/g, " "),
    );
    await context.close();
  }

  // Closed with the mouse: the focus on the bar, no ring round the logo (B18).
  {
    const { context, page } = await visit(WIDE);
    await page.waitForSelector(DIALOG, { timeout: 30000 });
    await page.click('[data-go="accueil.close"]');
    await page
      .waitForFunction(() => document.activeElement?.dataset.go === "shell.bar")
      .catch(() => {});
    const at = await page.evaluate(() => ({
      focus: document.activeElement?.dataset.go,
      ring: getComputedStyle(document.activeElement).outlineStyle,
    }));
    await page.keyboard.press("Tab");
    const next = await page.evaluate(() => document.activeElement?.dataset.go);
    check(
      "closed: the focus on the bar, no ring; Tab goes to its first link",
      at.focus === "shell.bar" &&
        at.ring === "none" &&
        (next === "shell.home" || engine !== "chromium"),
      JSON.stringify({ ...at, next }),
    );
    await context.close();
  }

  // Closing: a click inside keeps it; ✕, Escape and a click beside it close it.
  for (const how of ["close", "escape", "outside"]) {
    const { context, page } = await visit(WIDE);
    await page.waitForSelector(DIALOG, { timeout: 30000 });
    await page.click(`${DIALOG} h1`);
    const kept = await shown(page);
    if (how === "close") await page.click('[data-go="accueil.close"]');
    else if (how === "escape") await page.keyboard.press("Escape");
    else await page.mouse.click(40, 600);
    await page.waitForTimeout(400);
    const after = await page.evaluate(() => ({
      kept: Object.keys(localStorage)
        .filter((k) => k.startsWith("lacarte.welcome"))
        .map((k) => [k, localStorage[k]]),
      route: new URLSearchParams(window.__go?.search() ?? location.search).has("accueil"),
    }));
    check(
      `${how}: a click inside keeps it; it closes, the visit kept under one key`,
      kept &&
        !(await shown(page)) &&
        !after.route &&
        JSON.stringify(after.kept) === '[["lacarte.welcome","1"]]',
      JSON.stringify(after),
    );
    if (how === "close") {
      await page.reload();
      await page.waitForFunction(() => window.__map?.loaded(), null, { timeout: 60000 });
      check("after a reload: not back", !(await shown(page)));
    }
    await context.close();
  }

  // Without storage: shown, and it closes.
  {
    const { context, page } = await visit(PHONE, { storage: false });
    await page.waitForSelector(DIALOG, { timeout: 30000 });
    await page.click('[data-go="accueil.close"]');
    await page.waitForTimeout(400);
    check("without storage: shown, then closed", !(await shown(page)));
    await context.close();
  }

  // Not over a return from OpenStreetMap.
  {
    const { context, page } = await visit(PHONE, { query: "?osm=denied" });
    await page.waitForFunction(() => window.__map?.loaded(), null, { timeout: 60000 });
    await page.waitForTimeout(500);
    check("?osm=: no welcome", !(await shown(page)));
    await context.close();
  }

  // The search to ?q=, « kesako ? » to ?projet.
  {
    const { context, page } = await visit(WIDE);
    await page.waitForSelector(DIALOG, { timeout: 30000 });
    await page.fill('[data-go="accueil.search-field"]', "Lyon");
    await page.click('[data-go="accueil.search-go"]');
    await page.waitForTimeout(400);
    const q = search(page);
    check("search: to ?q=", q.get("q") === "Lyon" && !q.has("accueil"), page.url());
    await context.close();
  }
  {
    // What is typed stays when the page draws itself again (the count come late, the mode changed).
    const { context, page } = await visit(WIDE);
    await page.waitForSelector(DIALOG, { timeout: 30000 });
    const field = page.locator('[data-go="accueil.search-field"]');
    await field.fill("Lyon");
    await page.locator('[data-go="accueil.search-go"]').focus();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(400);
    const kept = await field.inputValue();
    check("search: what is typed stays when the welcome is drawn again", kept === "Lyon", kept);
    await context.close();
  }
  {
    const { context, page } = await visit(WIDE);
    await page.waitForSelector(DIALOG, { timeout: 30000 });
    await page.click('[data-go="accueil.projet"]');
    await page.waitForTimeout(400);
    const q = search(page);
    check("« kesako ? »: to ?projet", q.has("projet") && !q.has("accueil"), page.url());
    await context.close();
  }

  // Asked by its address, on a device that has seen it.
  {
    const { context, page } = await visit(WIDE, { query: "?accueil", seen: true });
    await page.waitForSelector(DIALOG, { timeout: 30000 });
    check("?accueil: shown on a device that has seen it", await shown(page));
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

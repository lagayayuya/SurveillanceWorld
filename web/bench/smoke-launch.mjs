// Smoke test of what GET /api/config changes in Surveillance Go (src/config.ts, the launch lot),
// on the production build of the CI extract, the API simulated as the lot's contract says.
// Contributions open: « ＋ Ajouter », the camera sheet's lines to edit and its « toujours là ? »
// foot, the shell's account opening a screen, the welcome's « + ajouter » and « créer un compte ».
// Closed: no « ＋ Ajouter », no send counter, no « toujours là ? », the account opening nothing,
// signed out or signed in, the welcome without them; the way back from OpenStreetMap and the
// password form's address dropped unread. An API that fails leaves contributions open.
// Publishing to OpenStreetMap (the settings' « publier sur OSM ») only when the API offers it
// (GET /api/config `sync` and GET /api/osm/sync `offered`), in the privacy page and the terms
// only when `publish` is true. The legal pages (`?page=`, go/pages/legal.ts): a named page in
// place of a first visit's welcome, the four pages linked at its top (the one shown marked), one
// replacing the other with the address and the document's title; opened from the shell's legal
// link (signed out and in) and from the pseudonym screen's « En validant, vous acceptez les
// conditions… » (the pseudonym typed kept); closed contributions leave no account part in
// them but the contact; the publisher's identity only when the API gives one; an unknown page
// is « introuvable »; axe-core WCAG 2.2 A/AA none in the page. The map's corner credit.
// Exits non-zero if a check failed.
//   node bench/smoke-launch.mjs [--browser webkit|chromium] [--port N]
// WebKit runs a phone (390 × 845), Chromium a wide screen (960 × 581).
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { chromium, devices, webkit } from "playwright";
import { ME } from "./account.mjs";
import { preview, requireTiles, served, WEB } from "./dist.mjs";
import { launchOptions, pageErrors } from "./ui.mjs";

const args = process.argv.slice(2);
const arg = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
requireTiles("ci");
const engine = arg("--browser", "webkit");
const PORT = Number(arg("--port", "4614"));
const APP = `http://localhost:${PORT}/`;
const STREET = [2.2377, 48.8977];
const AXE = createRequire(import.meta.url).resolve("axe-core/axe.min.js");
const phone = engine === "webkit";
const DEVICE = phone
  ? { ...devices["iPhone 14"], viewport: { width: 390, height: 845 } }
  : { viewport: { width: 960, height: 581 } };

const checks = [];
function check(name, ok, detail = "") {
  checks.push({ name, ok, detail });
  console.log(`${ok ? "ok  " : "FAIL"} [${engine}] ${name}${detail ? ` — ${detail}` : ""}`);
}

/** The account's dashboard, as little as its page needs to draw (the settings open over it). */
const DASH = {
  pseudonym: "rev",
  since: "2026-03",
  points: { total: 0, month: 0, legacy: 0, pending: 0 },
  rank: { month: null, all: null, period: "2026-09", listed: false },
  tier: { tier: "repereur", points: 0, rights: [], all_rights: [], next: null },
  cameras: 0,
  communes: [],
  towns: [],
  pending: [],
  badges: { earned: 0, of: 7, families: {}, shapes: [] },
  inventory: {
    counts: { all: 0, created: 0, modified: 0 },
    which: "all",
    offset: 0,
    limit: 100,
    cameras: [],
  },
};

let browser;
/** A device: `config` is GET /api/config's answer (null: a 500), `signed` the session;
 * `seen` skips the welcome; `proposal`, a pending proposal's properties, given to the
 * camera whose sheet cameraSheet opens (`aim`). Returns the page and what the API was asked. */
async function visit({ config, signed = false, seen = true, url = "", me = ME, proposal = null }) {
  const context = await browser.newContext({ ...DEVICE, locale: "fr-FR", colorScheme: "light" });
  if (seen)
    await context.addInitScript(() => {
      try {
        localStorage.setItem("lacarte.welcome", "1");
      } catch {}
    });
  const page = await context.newPage();
  const errors = [];
  pageErrors(page, (e) => errors.push(e));
  const asked = [];
  const aim = { cam: null };
  await context.route("**/api/**", (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    asked.push(`${req.method()} ${path}`);
    const json = (status, body) =>
      route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    if (path === "/api/config") return config ? json(200, config) : json(500, { error: "x" });
    if (path === "/api/me") return signed ? json(200, me) : json(401, { error: "session" });
    if (path === "/api/me/dashboard" && signed) return json(200, DASH);
    if (path === "/api/me/settings" && signed)
      return json(200, {
        pseudonym: "rev",
        public: true,
        history_pseudonym: true,
        leaderboard: true,
      });
    if (path === "/api/osm/status")
      return json(200, { login: true, server: "live", write: true, write_server: "live" });
    if (path === "/api/osm/sync")
      return json(
        200,
        config?.sync
          ? {
              offered: true,
              server: "live",
              url: "https://www.openstreetmap.org",
              suspended: false,
              on: false,
              since: null,
              last_error: null,
              history: [],
            }
          : { offered: false, history: [] },
      );
    if (path === "/api/osm/signup")
      return json(200, { suggestion: "Jean_Dupont", osm_name: "Jean Dupont" });
    if (path === "/api/proposals") {
      const features =
        proposal && aim.cam
          ? [
              {
                type: "Feature",
                geometry: { type: "Point", coordinates: aim.cam.at },
                properties: { ...proposal, c: aim.cam.id },
              },
            ]
          : [];
      return json(200, { type: "FeatureCollection", features });
    }
    return json(signed ? 404 : 401, { error: "x" });
  });
  await page.goto(url || `${APP}#18/${STREET[1]}/${STREET[0]}`);
  await page.waitForFunction(() => window.__map?.loaded(), null, { timeout: 60000 });
  return { context, page, errors, asked, aim };
}

/** The first camera of the street's tiles, its sheet opened by its link (the camera's route,
 * go/fiche/); `aim` (visit's) told which. */
async function cameraSheet(page, aim = null) {
  await page.waitForFunction(
    () => window.__map.querySourceFeatures("detail", { sourceLayer: "cameras" }).length > 0,
    null,
    { timeout: 20000 },
  );
  const cam = await page.evaluate(() => {
    const f = window.__map
      .querySourceFeatures("detail", { sourceLayer: "cameras" })
      .find((c) => /^[nwr]\d+$/.test(String(c.properties.id)));
    return { id: String(f.properties.id), at: f.geometry.coordinates };
  });
  if (aim) aim.cam = cam;
  await page.goto(`${APP}?cam=${cam.id}#18/${cam.at[1]}/${cam.at[0]}`);
  await page.waitForSelector("[data-go='fiche.name']", { timeout: 30000 });
  // The participation is built at the map's load: its buttons, when any, come with it.
  await page.waitForFunction(() => window.__map?.loaded(), null, { timeout: 60000 });
  await page.waitForTimeout(800);
}

/** What the page offers of accounts and contributions: the map's « ＋ Ajouter » and send
 * counter (participate/), the shell's account button and what it opens, the camera's sheet
 * (its lines' pencils, its « toujours là ? » foot). */
const offered = async (page) => {
  const seen = await page.evaluate(() => {
    const shown = (s) => {
      const e = document.querySelector(s);
      return Boolean(e?.getClientRects().length);
    };
    return {
      add: Boolean(document.getElementById("fab-add")),
      queue: Boolean(document.getElementById("queue-count")),
      sheet: Boolean(document.querySelector("[data-go='fiche']")),
      modify: shown("[data-go='fiche.edit']"),
      verify: shown("[data-go='fiche.still']"),
      about: Boolean(
        document.querySelector("[data-go='shell.about'], [data-go='shell.menu.about']"),
      ),
    };
  });
  return seen;
};

/** The shell's account (the bar's button): the route it opens,
 * null when it opens nothing (contributions closed: no account at all). */
async function accountRoute(page) {
  const button = page.locator("[data-go='shell.account']");
  await (phone ? button.tap() : button.click());
  await page.waitForTimeout(700);
  return page.evaluate(() => window.__go.current());
}

/** The welcome (V-Accueil, go/accueil/) as the page shows it: its calls to contribute. */
const welcome = (page) =>
  page.evaluate(() => {
    const d = document.querySelector("[data-go='accueil']");
    return {
      open: Boolean(d),
      add: Boolean(d?.querySelector("[data-go='accueil.add']")),
      signup: Boolean(d?.querySelector("[data-go='accueil.signup']")),
      text: d?.textContent ?? "",
    };
  });

/** The legal page (go/pages/legal.ts) as the page shows it. */
const legal = (page) =>
  page.evaluate(() => {
    const d = document.querySelector("[data-go='pages']");
    return {
      open: Boolean(d),
      name: d?.querySelector("[data-go='pages.title']")?.textContent ?? "",
      focusInside: Boolean(d?.contains(document.activeElement)),
      current: d?.querySelector("[data-go='pages.link'][aria-current=page]")?.textContent ?? "",
      links: d?.querySelectorAll("[data-go='pages.link']").length ?? 0,
      headings: [...(d?.querySelectorAll("[data-go='pages.section'] h2") ?? [])].map((h) =>
        h.textContent.trim(),
      ),
      text: d?.textContent ?? "",
      // The deploy gives the build its address; the gate's build has none: the page then says
      // « l'adresse de contact du site ».
      mailto: Boolean(
        d?.querySelector('a[href^="mailto:"]') ||
          d?.textContent.includes("l'adresse de contact du site"),
      ),
      search: window.__go?.search() ?? location.search,
      doc: document.title,
      welcome: Boolean(document.querySelector("[data-go='accueil']")),
      sideways: document.documentElement.scrollWidth > innerWidth,
    };
  });

async function axe(page, where) {
  await page.addScriptTag({ path: AXE });
  const found = await page.evaluate(async () => {
    const body = document.querySelector("[data-go='shell.page']");
    const out = new Set();
    const steps = Math.ceil(body.scrollHeight / body.clientHeight) + 1;
    for (let i = 0; i < steps; i++) {
      body.scrollTop = i * body.clientHeight;
      await new Promise((r) => setTimeout(r, 50));
      const r = await window.axe.run(document.querySelector("[data-go='pages']"), {
        runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] },
      });
      for (const v of r.violations)
        for (const n of v.nodes) out.add(`${v.id} ${n.target.join(" ")}`);
    }
    body.scrollTop = 0;
    return [...out];
  });
  check(`${where}: axe WCAG 2.2 A/AA none in the page`, found.length === 0, found.join(" | "));
}

const server = spawn("npx", preview(PORT), { cwd: WEB, stdio: "ignore" });
await served(APP);
browser = await (engine === "chromium" ? chromium : webkit).launch(launchOptions(engine));
const OPEN = { contributions: true, publish: false, publisher: null };
const CLOSED = { contributions: false, publish: false, publisher: null };
try {
  // --- open: what the page offered before ------------------------------------------------
  {
    const { context, page, errors, asked } = await visit({ config: OPEN });
    const once = asked.filter((a) => a === "GET /api/config").length === 1;
    await cameraSheet(page);
    const o = await offered(page);
    check(
      "open, signed out: « ＋ Ajouter », the sheet's lines to edit and its « toujours là ? » foot",
      o.sheet && o.add && o.modify && o.verify,
      JSON.stringify(o),
    );
    const route = await accountRoute(page);
    check("open, signed out: the shell's account opens a screen", route !== null, String(route));
    check("GET /api/config asked once by a page load", once);
    check("open: no page error", errors.length === 0, errors.join(" | "));
    await context.close();
  }
  {
    const { context, page } = await visit({ config: OPEN, seen: false });
    await page.waitForSelector("[data-go='accueil']");
    const w = await welcome(page);
    check(
      "open: the welcome (V-Accueil) offers « + ajouter une caméra » and « créer un compte »",
      w.add && w.signup,
      JSON.stringify({ add: w.add, signup: w.signup }),
    );
    await context.close();
  }
  // --- closed: none of it, signed out or in ---------------------------------------------
  for (const signed of [false, true]) {
    const who = signed ? "signed in" : "signed out";
    const { context, page, errors } = await visit({ config: CLOSED, signed });
    await cameraSheet(page);
    const o = await offered(page);
    check(
      `closed, ${who}: no « ＋ Ajouter », no send counter, no « toujours là ? » in the sheet (absent, not greyed); the bar's « ? » stays`,
      o.sheet && !o.add && !o.queue && !o.verify && o.about,
      JSON.stringify(o),
    );
    const route = await accountRoute(page);
    check(`closed, ${who}: the shell's account opens nothing`, route === "camera", String(route));
    check(`closed, ${who}: no page error`, errors.length === 0, errors.join(" | "));
    await context.close();
  }
  {
    const { context, page } = await visit({ config: CLOSED, seen: false });
    await page.waitForSelector("[data-go='accueil']");
    const w = await welcome(page);
    check(
      "closed: the welcome without « + ajouter une caméra » nor « créer un compte », « Surveillez-les tous ! » kept",
      !w.add && !w.signup && w.text.includes("Surveillez-les tous"),
      JSON.stringify({ add: w.add, signup: w.signup }),
    );
    await context.close();
  }
  {
    const { context, page } = await visit({
      config: CLOSED,
      url: `${APP}?osm=signup&compte=motdepasse#18/${STREET[1]}/${STREET[0]}`,
    });
    await page.waitForTimeout(500);
    const left = await page.evaluate(() => ({
      search: window.__go?.search() ?? location.search,
      route: window.__go.current(),
    }));
    check(
      "closed: ?osm= and ?compte= dropped from the address unread, no screen opened",
      left.search === "" && left.route === null,
      JSON.stringify(left),
    );
    await context.close();
  }
  // --- publishing: offered by the API or not ---------------------------------------------
  for (const publish of [true, false]) {
    const { context, page } = await visit({
      config: { ...OPEN, publish, sync: publish },
      signed: true,
      me: { ...ME, osm: true, password: false, sync: false, publish: false },
      url: `${APP}?compte=reglages#18/${STREET[1]}/${STREET[0]}`,
    });
    await page.waitForSelector("[data-go='reglages.list']", { timeout: 20000 });
    await page.waitForTimeout(800);
    const section = await page.evaluate(
      () => document.querySelector("[data-go='reglages.publish']")?.textContent ?? "absent",
    );
    check(
      publish
        ? "publish offered: « publier sur OSM » (its button) in the settings"
        : "publish not offered: no « publier sur OSM » in the settings, though OSM's write server answers",
      publish ? section !== "absent" : section === "absent",
      section.slice(0, 80),
    );
    await context.close();
    // The privacy page and the terms say publishing only when it is offered.
    const said = [];
    for (const slug of ["confidentialite", "conditions"]) {
      const v = await visit({
        config: { ...OPEN, publish },
        seen: true,
        url: `${APP}?page=${slug}#18/${STREET[1]}/${STREET[0]}`,
      });
      await v.page.waitForSelector("[data-go='pages.section']");
      said.push((await legal(v.page)).text);
      await v.context.close();
    }
    const [privacy, terms] = said;
    const speaks = {
      token: privacy.includes("chiffrée"),
      public: privacy.includes("publiée sous votre nom OSM"),
      section: /Publier sur OpenStreetMap/.test(terms),
    };
    check(
      publish
        ? "publish offered: the privacy page (the encrypted authorisation, what becomes public) and the terms (« Publier sur OpenStreetMap ») say it"
        : "publish not offered: neither the privacy page nor the terms speak of publishing to OpenStreetMap",
      Object.values(speaks).every((x) => x === publish),
      JSON.stringify(speaks),
    );
  }
  // --- the head: share tags and the logo's icons (G-Logo) -------------------------------------
  {
    const html = await (await fetch(APP)).text();
    const meta = (attr, name) =>
      html.match(new RegExp(`<meta ${attr}="${name}" content="([^"]*)"`))?.[1] ?? null;
    const served = async (path) => {
      const r = await fetch(`${APP}${path.slice(1)}`);
      return { status: r.status, type: r.headers.get("content-type"), body: await r.text() };
    };
    const apple = await served("/apple-touch-icon.png");
    const og = await fetch(`${APP}og.jpg`);
    const ogBytes = (await og.arrayBuffer()).byteLength;
    const manifest = await served("/manifest.webmanifest");
    let app = null;
    try {
      app = JSON.parse(manifest.body);
    } catch {}
    // The PNG icons of a page's head: each size in light and dark (variant C, 2026-10-15),
    // served as a PNG of that size (its IHDR).
    const pngIcons = async (page) =>
      Promise.all(
        [...page.matchAll(/<link rel="icon" href="([^"]+\.png[^"]*)"[^>]*>/g)].map(async (m) => {
          const r = await fetch(`${APP}${m[1].slice(1)}`);
          const bytes = new DataView(await r.arrayBuffer());
          const side = r.ok && bytes.byteLength > 24 ? bytes.getUint32(16) : 0;
          return {
            href: m[1],
            sizes: m[0].match(/sizes="(\d+)x\d+"/)?.[1] ?? null,
            mode: m[0].match(/prefers-color-scheme: (light|dark)/)?.[1] ?? null,
            png: /^image\/png/.test(r.headers.get("content-type") ?? "") ? side : 0,
          };
        }),
      );
    const pairs = (icons, sizes) =>
      sizes.every((s) =>
        ["light", "dark"].every(
          (mode) =>
            icons.filter((i) => i.sizes === s && i.mode === mode && i.png === Number(s)).length ===
            1,
        ),
      ) && icons.length === sizes.length * 2;
    const icons = await pngIcons(html);
    const review = await pngIcons(await (await fetch(`${APP}revue.html`)).text());
    // Each icon's address says what it holds, the manifest's too: a browser that keeps the old
    // drawing by its name asks for the new one. And /favicon.ico, asked for without being named.
    const reviewPage = await (await fetch(`${APP}revue.html`)).text();
    const named = [html, reviewPage].flatMap((page) =>
      [
        ...page.matchAll(/(?:<link rel="(?:icon|apple-touch-icon)" href|data-manifest)="([^"]+)"/g),
      ].map((m) => m[1]),
    );
    const stale = [];
    for (const href of [...named, ...(app?.icons ?? []).map((i) => i.src)]) {
      const r = await fetch(`${APP}${href.slice(1)}`);
      const held = createHash("sha256").update(Buffer.from(await r.arrayBuffer()));
      if (!r.ok || !href.endsWith(`?v=${held.digest("hex").slice(0, 8)}`)) stale.push(href);
    }
    const ico = await fetch(`${APP}favicon.ico`);
    const icoBytes = Buffer.from(await ico.arrayBuffer());
    check(
      "the icons' and the manifest's addresses carry the print of what they serve; /favicon.ico served alone, 16 and 32 px",
      named.length === 8 &&
        app?.icons?.length === 2 &&
        stale.length === 0 &&
        ico.ok &&
        /icon/.test(ico.headers.get("content-type") ?? "") &&
        icoBytes.readUInt32LE(0) === 0x00010000 &&
        icoBytes.readUInt16LE(4) === 2,
      JSON.stringify({ named: named.length, stale, ico: [ico.status, icoBytes.length] }),
    );
    const head = {
      title: meta("property", "og:title"),
      card: meta("name", "twitter:card"),
      locale: meta("property", "og:locale"),
      url: meta("property", "og:url"),
      leftover: /%site%|%t:/.test(html),
      apple: [apple.status, apple.type],
      og: [og.status, og.headers.get("content-type"), ogBytes],
      manifest: [manifest.status, app?.name, app?.icons?.length],
      icons: icons.map((i) => `${i.href} ${i.sizes} ${i.mode} ${i.png}`),
      review: review.map((i) => `${i.href} ${i.sizes} ${i.mode} ${i.png}`),
    };
    check(
      "the head: the PNG icons 16 and 32 px in light and dark (the review page's 32 px), each served at its size",
      pairs(icons, ["16", "32"]) && pairs(review, ["32"]),
      JSON.stringify({ icons: head.icons, review: head.review }),
    );
    check(
      "the head: og:title and description from the catalogue, twitter:card summary_large_image, fr_FR; no og:url nor og:image without a host (the gate's build); the G-Logo icons (PNG, light and dark), the manifest and the A2 preview (/og.jpg, under 300 KB) served",
      head.title === "Surveillance Go — la carte des caméras en France" &&
        head.card === "summary_large_image" &&
        head.locale === "fr_FR" &&
        head.url === null &&
        !head.leftover &&
        apple.status === 200 &&
        /^image\/png/.test(apple.type ?? "") &&
        og.status === 200 &&
        /^image\/jpeg/.test(og.headers.get("content-type") ?? "") &&
        ogBytes < 300_000 &&
        manifest.status === 200 &&
        app?.name === "Surveillance Go" &&
        app?.icons?.length === 2,
      JSON.stringify(head),
    );
  }
  // --- the legal pages (the `legal` route in the shell's page host, go/pages/legal.ts) -----
  {
    const { context, page, errors } = await visit({
      config: OPEN,
      seen: false,
      url: `${APP}?page=conditions#18/${STREET[1]}/${STREET[0]}`,
    });
    await page.waitForSelector("[data-go='pages']");
    const first = await legal(page);
    check(
      "?page=conditions: the page at once, in place of the first visit's welcome, the focus on its title, the document titled",
      first.open &&
        first.name === "Conditions d'utilisation et de contribution" &&
        first.focusInside &&
        !first.welcome &&
        first.doc.startsWith("Conditions d'utilisation et de contribution"),
      JSON.stringify({ ...first, text: first.text.length }),
    );
    check(
      "the four pages linked at its top, the one shown marked; open contributions: the contribution's parts and CC0",
      first.links === 4 &&
        first.current === "Conditions" &&
        first.headings.includes("Contribuer") &&
        first.text.includes("CC0") &&
        !first.sideways,
      JSON.stringify(first.headings),
    );
    await axe(page, "conditions");
    await page.locator("[data-go='pages.link']", { hasText: "Sources et licences" }).click();
    await page.waitForFunction(() =>
      (window.__go?.search() ?? location.search).includes("page=sources"),
    );
    await page.waitForSelector("[data-go='pages.credits'] li");
    const sources = await legal(page);
    const credits = await page.locator("[data-go='pages.credits'] li").count();
    check(
      "a page's link opens it: address, title, the link marked, ODbL, IGN, AGPL; the coats of arms' credits, a hundred first",
      sources.name === "Sources et licences" &&
        sources.current === "Sources et licences" &&
        /ODbL/.test(sources.text) &&
        /Admin Express/.test(sources.text) &&
        /AGPL/.test(sources.text) &&
        sources.headings.includes("Les blasons") &&
        credits === 100,
      JSON.stringify({ search: sources.search, credits }),
    );
    // The third-party licence notices: linked from « Le code », served by the site.
    const notices = await page.evaluate(async () => {
      const a = document.querySelector('[data-go="pages"] a[href$="licences.txt"]');
      if (!a) return null;
      const r = await fetch(a.href);
      const text = await r.text();
      return {
        href: a.getAttribute("href"),
        status: r.status,
        type: r.headers.get("content-type"),
        protomaps: text.includes("Copyright 2019-2023 Protomaps LLC, Kelso Cartography"),
        pmtiles: text.includes("Copyright 2021 Protomaps LLC"),
        maplibre: text.includes("Copyright (c) 2023, MapLibre contributors"),
        bsd3: (text.match(/Neither the name of/g) ?? []).length,
      };
    });
    check(
      "Sources links /licences.txt, served as text: Protomaps' (basemaps, PMTiles) and MapLibre's BSD-3 in full",
      notices?.href === "/licences.txt" &&
        notices.status === 200 &&
        /^text\/plain/.test(notices.type ?? "") &&
        notices.protomaps &&
        notices.pmtiles &&
        notices.maplibre &&
        notices.bsd3 >= 3,
      JSON.stringify(notices),
    );
    {
      // Opened as a page: read as UTF-8 (its byte order mark), whatever the header says.
      const tab = await context.newPage();
      await tab.goto(`${APP}licences.txt`);
      const head = await tab.evaluate(() => document.body.innerText.split("\n")[0]);
      check(
        "/licences.txt opened in a tab: its French intact",
        head.startsWith("Surveillance Go — les avis de licence") &&
          head.includes("« Sources et licences »"),
        head,
      );
      await tab.close();
    }
    check("legal pages: no page error", errors.length === 0, errors.join(" | "));
    await context.close();
  }
  {
    const { context, page } = await visit({
      config: OPEN,
      url: `${APP}?page=mentions-legales#18/${STREET[1]}/${STREET[0]}`,
    });
    await page.waitForSelector("[data-go='pages']");
    const m = await legal(page);
    check(
      "no publisher given: no « Éditeur » in the mentions légales, the hoster and the contact there",
      !m.headings.includes("Éditeur") &&
        m.headings.includes("Hébergeur") &&
        m.headings.includes("Contact") &&
        m.mailto,
      JSON.stringify(m.headings),
    );
    await context.close();
  }
  {
    const { context, page } = await visit({
      config: { ...OPEN, publisher: "Jo Exemple, 1 rue de l'Exemple" },
      url: `${APP}?page=mentions-legales#18/${STREET[1]}/${STREET[0]}`,
    });
    await page.waitForSelector("[data-go='pages']");
    const m = await legal(page);
    await page.locator("[data-go='pages.link']", { hasText: "Confidentialité" }).click();
    await page.waitForFunction(() =>
      (window.__go?.search() ?? location.search).includes("page=confidentialite"),
    );
    await page.waitForSelector("[data-go='pages.section']");
    const c = await legal(page);
    check(
      "a publisher given: « Éditeur » in the mentions légales, « Qui est responsable » in « Vos données »",
      m.headings[0] === "Éditeur" &&
        m.text.includes("Jo Exemple, 1 rue de l'Exemple") &&
        c.headings.includes("Qui est responsable") &&
        c.text.includes("Jo Exemple"),
      JSON.stringify([m.headings, c.headings]),
    );
    await context.close();
  }
  for (const slug of ["confidentialite", "conditions"]) {
    const { context, page } = await visit({
      config: CLOSED,
      url: `${APP}?page=${slug}#18/${STREET[1]}/${STREET[0]}`,
    });
    await page.waitForSelector("[data-go='pages']");
    const l = await legal(page);
    check(
      `closed: « ${l.name} » without a word of an account, the contact address kept`,
      // « le site compte » and « pas de compte » are said in every state.
      !/compte|pseudonyme|cookie|classement|session/i.test(
        l.text
          .replace(l.name, "")
          .replace(/[Ll]e site compte|Il compte|(demande pas de|sans) compte/g, ""),
      ) && l.mailto,
      JSON.stringify(l.headings),
    );
    await context.close();
  }
  {
    // An unknown page: « introuvable », one sentence, the way back to the map.
    const { context, page } = await visit({
      config: OPEN,
      url: `${APP}?page=inconnue#18/${STREET[1]}/${STREET[0]}`,
    });
    await page.waitForSelector("[data-go='missing']");
    const said = await page.evaluate(
      () => document.querySelector("[data-go='missing.text']")?.textContent ?? null,
    );
    console.log("missing:", said);
    await page.locator("[data-go='missing.map']").click();
    await page.waitForFunction(() => !document.querySelector("[data-go='missing']"));
    const left = await page.evaluate(() => window.__go?.search() ?? location.search);
    check(
      "?page=inconnue: « Cette page n’existe pas. », « la carte → » back to the bare map",
      said === "Cette page n’existe pas." && left === "",
      JSON.stringify({ said, left }),
    );
    await context.close();
  }
  // The shell's legal link (the attribution's, the phone menu's entry), signed in and out.
  for (const signed of [true, false]) {
    const { context, page } = await visit({ config: OPEN, signed });
    if (phone) {
      await page.locator("[data-go='shell.menu']").tap();
      await page.locator("[data-go='shell.menu.legal']").tap();
    } else await page.locator("[data-go='shell.legal']").click();
    await page.waitForSelector("[data-go='pages']");
    const l = await legal(page);
    check(
      `the shell's legal link, ${signed ? "signed in" : "signed out"}, opens the mentions légales`,
      l.open && l.name === "Mentions légales" && l.links === 4,
      JSON.stringify({ name: l.name, links: l.links }),
    );
    await context.close();
  }
  {
    // The pseudonym screen: the acceptance line and its link; Back returns to it, the pseudonym kept.
    const { context, page } = await visit({
      config: OPEN,
      url: `${APP}?osm=signup#18/${STREET[1]}/${STREET[0]}`,
    });
    await page.waitForSelector("[data-go='connexion.pseudonym']", { timeout: 30000 });
    await page.locator("[data-go='connexion.pseudonym']").fill("mon_pseudo");
    const line = await page.locator("#go-connexion-accept").textContent();
    const described = await page
      .locator("[data-go='connexion.go']")
      .getAttribute("aria-describedby");
    await page.locator("#go-connexion-accept a").click();
    await page.waitForSelector("[data-go='pages']");
    const l = await legal(page);
    await page.goBack();
    await page.waitForFunction(() => !document.querySelector("[data-go='pages']"));
    const back = await page.evaluate(() => ({
      value: document.querySelector("[data-go='connexion.pseudonym']")?.value,
    }));
    check(
      "the pseudonym screen: « En validant, vous acceptez les conditions d'utilisation et de contribution. », its link opens the page, Back returns to it, the pseudonym kept",
      line === "En validant, vous acceptez les conditions d'utilisation et de contribution." &&
        described === "go-connexion-accept" &&
        l.name === "Conditions d'utilisation et de contribution" &&
        back.value === "mon_pseudo",
      JSON.stringify({ line, described, back }),
    );
    await context.close();
  }
  // --- the map's corner credit, as its Sources page --------------------------------------
  {
    const { context, page } = await visit({
      config: OPEN,
      url: `${APP}#18/${STREET[1]}/${STREET[0]}`,
    });
    const text = await page.locator("[data-go='shell.attribution']").textContent();
    check(
      "the corner credit: Protomaps, « © les contributeurs d’OpenStreetMap, ODbL », « pages légales → »",
      text.includes("Protomaps") &&
        text.includes("© les contributeurs d’OpenStreetMap, ODbL") &&
        text.includes("pages légales"),
      text,
    );
    await context.close();
  }
  // --- an API that fails: open, as before ------------------------------------------------
  {
    const { context, page } = await visit({ config: null });
    const route = await accountRoute(page);
    check(
      "GET /api/config failing: contributions open (the account opens)",
      route !== null,
      String(route),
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
console.log(`${checks.length - failed.length} ok, ${failed.length} FAIL`);
process.exit(failed.length ? 1 : 0);

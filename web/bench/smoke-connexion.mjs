// Smoke test of signing in (boards C-Connexion, C-Pseudo: src/go/connexion/), on the
// production build of the CI extract, the API simulated as the OpenStreetMap sign-in's contract
// says (openstreetmap.org never called): ?compte=connexion signed out is a dialog in the shell's
// modal host (role dialog, aria-modal, named), its key a link to /api/osm/login?then=<this page>,
// which, followed, says « Chargement de votre compte »; « continuer sans compte » and Escape
// close it, the focus kept inside meanwhile; signed in, the address opens the account. The way
// back from OpenStreetMap, read once (go/connexion/land.ts) and removed from the address:
// ?osm=signed lands on the account (not the window); ?osm=signed&cam= on that camera, signed in;
// ?osm=denied signed out on the window with its line (role alert); ?osm=failed&osm_why= its
// reason under ?debug=1 only; ?osm=signup the pseudonym (the API's suggestion, « ↻ un autre »,
// private by default, public chosen), a pseudonym taken said (role alert, the field marked),
// then the account made (POST /api/osm/signup), public set (POST /api/me/settings) and the
// account's screen; a signup expired brings the window back with its line; the password form
// (?compte=motdepasse) and its refusal. Targets 44 px on a phone, fields ≥ 16 px, axe-core on
// the dialog, no page error. Exits non-zero if a check failed.
//   node bench/smoke-connexion.mjs [--browser webkit|chromium] [--port N] [--url http://…/]
// WebKit on a phone, Chromium on a wide screen; --url uses a running server (make try's) with
// the API still simulated here.
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { chromium, devices, webkit } from "playwright";
import { preview, requireTiles, served, WEB } from "./dist.mjs";
import { launchOptions, pageErrors } from "./ui.mjs";

const args = process.argv.slice(2);
const arg = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
const engine = arg("--browser", "webkit");
const PORT = Number(arg("--port", "4626"));
const given = arg("--url", null);
if (!given) requireTiles("ci");
const APP = given ?? `http://localhost:${PORT}/`;
const AXE = createRequire(import.meta.url).resolve("axe-core/axe.min.js");
const PHONE = { ...devices["iPhone 14"], viewport: { width: 390, height: 844 } };
const WIDE = { viewport: { width: 1440, height: 900 } };
const device = engine === "chromium" ? "wide" : "phone";
const CAM = "n998633844";

const checks = [];
function check(name, ok, detail = "") {
  checks.push({ name, ok, detail });
  console.log(
    `${ok ? "ok  " : "FAIL"} [${engine} ${device}] ${name}${detail ? ` — ${detail}` : ""}`,
  );
}

const ME = {
  author: "ivo",
  pseudonym: "ivo",
  reviewer: false,
  role: "contributor",
  since: "2026-03",
  leaderboard: false,
  validation: "live",
  osm: true,
  password: false,
};

/** A page with the API simulated: `api.signed` says whether GET /api/me answers 200; `api.sent`
 * keeps every POST (path and body); `api.signup` is GET /api/osm/signup's answer (null: 401);
 * `api.taken` the pseudonyms POST /api/osm/signup refuses. */
async function visit(path, opts = {}) {
  const api = {
    signed: false,
    signup: { suggestion: "ivo_osm", osm_name: "ivo osm" },
    taken: new Set(),
    sent: [],
    ...opts,
  };
  const context = await browser.newContext({
    ...(device === "phone" ? PHONE : WIDE),
    ...(api.view ? { viewport: api.view } : {}),
    locale: "fr-FR",
    colorScheme: "light",
    reducedMotion: "reduce",
  });
  await context.addInitScript(() => {
    try {
      localStorage.setItem("lacarte.welcome", "1");
    } catch {}
  });
  const page = await context.newPage();
  const errors = [];
  pageErrors(page, (e) => errors.push(e));
  const json = (r, status, body) =>
    r.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
  await page.route("**/api/**", async (r) => {
    const req = r.request();
    const url = new URL(req.url());
    const p = url.pathname;
    const m = req.method();
    if (m !== "GET") api.sent.push({ path: p, body: req.postDataJSON?.() ?? null });
    if (p === "/api/me")
      return api.signed ? json(r, 200, ME) : json(r, 401, { error: "no_session" });
    if (p === "/api/osm/status") return json(r, 200, { login: true, server: "live" });
    if (p === "/api/osm/login")
      return r.fulfill({ status: 200, contentType: "text/html", body: "<p>OSM</p>" });
    if (p === "/api/osm/signup" && m === "GET")
      return api.signup ? json(r, 200, api.signup) : json(r, 401, { error: "signup_expired" });
    if (p === "/api/osm/signup") {
      const { pseudonym } = req.postDataJSON();
      if (api.taken.has(pseudonym)) return json(r, 409, { error: "pseudonym_taken" });
      api.signed = true;
      return r.fulfill({ status: 204 });
    }
    if (p === "/api/session" && m === "POST") return json(r, 401, { error: "credentials" });
    if (p === "/api/me/settings") return json(r, 200, { pseudonym: "ivo", public: true });
    return json(r, 404, { error: "not_here" });
  });
  await page.goto(`${APP}${path}`);
  await page.waitForSelector("[data-go='shell.bar']");
  return { context, page, errors, api };
}

const hook = (name) => `[data-go='${name}']`;
const current = (page) => page.evaluate(() => window.__go.current());
const search = (page) => page.evaluate(() => window.location.search);
const settle = (page, ms = 500) => page.waitForTimeout(ms);
/** What is read, a hard space as a space. */
const text = async (page, sel) =>
  (await page.locator(sel).first().innerText()).replaceAll("\u00a0", " ");

async function axe(page, what) {
  await page.addScriptTag({ path: AXE });
  const found = await page.evaluate(async () => {
    const r = await window.axe.run(document.querySelector("[data-go='connexion.dialog']"), {
      runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] },
    });
    return r.violations.flatMap((v) => v.nodes.map((n) => `${v.id} ${n.target.join(" ")}`));
  });
  check(`axe WCAG 2.2 A/AA: none in ${what}`, found.length === 0, found.slice(0, 4).join("; "));
}

/** On a phone: every control of the dialog 44 px high or more, every field ≥ 16 px. */
async function sizes(page, what) {
  if (device !== "phone") return;
  const bad = await page.evaluate(() => {
    const box = document.querySelector("[data-go='connexion.dialog']");
    const out = [];
    for (const e of box.querySelectorAll("a, button, input, label")) {
      // A link inside its sentence (WCAG 2.5.8 exception); a field name.
      if (e.closest(".acc") || e.classList.contains("lab3")) continue;
      const r = e.getBoundingClientRect();
      if (e.tagName === "INPUT" && e.type === "radio") continue;
      if (r.height && r.height < 44)
        out.push(`${e.dataset.go ?? e.tagName} ${Math.round(r.height)}`);
      if (e.tagName === "INPUT" && parseFloat(getComputedStyle(e).fontSize) < 16)
        out.push(`${e.dataset.go} font ${getComputedStyle(e).fontSize}`);
    }
    return out;
  });
  check(`${what}: targets 44 px, fields 16 px`, bad.length === 0, bad.join(", "));
}

const server = given ? null : spawn("npx", preview(PORT), { cwd: WEB, stdio: "ignore" });
if (server) await served(APP);
const browser = await (engine === "chromium" ? chromium : webkit).launch(launchOptions(engine));
try {
  // --- signed out, the window --------------------------------------------------------------
  {
    const { context, page, errors } = await visit("?compte=connexion");
    await page.waitForSelector(hook("connexion.osm"));
    const d = await page.evaluate(() => {
      const box = document.querySelector("[data-go='connexion.dialog']");
      return {
        inModal: Boolean(box?.closest("[data-go='shell.modal']")),
        role: box?.getAttribute("role"),
        modal: box?.getAttribute("aria-modal"),
        named: document.getElementById(box?.getAttribute("aria-labelledby") ?? "")?.textContent,
        href: document.querySelector("[data-go='connexion.osm']")?.getAttribute("href"),
        dim: !document.querySelector("[data-go='shell.dim']")?.hidden,
      };
    });
    const starts = await page.evaluate(() => {
      const bad = [];
      const walk = document.createTreeWalker(
        document.querySelector("[data-go='connexion.dialog']"),
        NodeFilter.SHOW_TEXT,
      );
      for (let n = walk.nextNode(); n; n = walk.nextNode()) {
        const top = (i) => {
          const r = document.createRange();
          r.setStart(n, i);
          r.setEnd(n, i + 1);
          return r.getBoundingClientRect().top;
        };
        for (const m of n.data.matchAll(/\S\s+([?!:;↗→])/g))
          if (top(m.index + m[0].length - 1) > top(m.index) + 4) bad.push(n.data);
      }
      return bad;
    });
    check(
      "no line of the window starts by a sign (« ? », « ↗ », « → »)",
      starts.length === 0,
      JSON.stringify(starts),
    );
    check(
      "?compte=connexion: a dialog in the modal host, over the dimmed map",
      d.inModal && d.role === "dialog" && d.modal === "true" && d.named === "Se connecter" && d.dim,
      JSON.stringify(d),
    );
    check(
      "the key leads to /api/osm/login, back to this page",
      d.href === `/api/osm/login?then=${encodeURIComponent("/?compte=connexion")}`,
      d.href,
    );
    const lines = await text(page, hook("connexion.dialog"));
    check(
      "the board's words: the lead, « continuer sans compte », the promise, « vos données → »",
      /Un compte OpenStreetMap suffit/.test(lines) &&
        /continuer sans compte/i.test(lines) &&
        /rien n’est publié sur OpenStreetMap sans votre accord/.test(lines) &&
        /vos données →/i.test(lines),
      lines.replace(/\n/g, " | "),
    );
    await axe(page, "the sign-in window");
    await sizes(page, "the sign-in window");
    // The focus stays inside: Tab from the last control comes back to the first.
    for (let i = 0; i < 8; i++) await page.keyboard.press("Tab");
    const inside = await page.evaluate(() =>
      Boolean(document.activeElement?.closest("[data-go='connexion.dialog']")),
    );
    check("Tab keeps the focus inside the window", inside);
    // As the board and the other windows: no ring around the title that takes the focus, the
    // text's × on the key.
    const look = await page.evaluate(() => {
      const title = document.querySelector(".go-connexion h2");
      title.focus();
      const key = document.querySelector(".go-connexion .o3x");
      return {
        on: document.activeElement === title,
        ring: getComputedStyle(title).outlineStyle,
        key: getComputedStyle(key).fontFamily === getComputedStyle(title).fontFamily,
      };
    });
    check(
      "the title without a ring, the close key in the text's font",
      look.on && look.ring === "none" && !look.key,
      JSON.stringify(look),
    );
    await page.keyboard.press("Escape");
    await settle(page);
    check("Escape closes it", (await current(page)) === null, String(await current(page)));
    await page.goto(`${APP}?compte=connexion`);
    await page.waitForSelector(hook("connexion.without"));
    await page.locator(hook("connexion.without")).click();
    await settle(page);
    check("« continuer sans compte » closes it", (await current(page)) === null);
    await page.goto(`${APP}?compte=connexion`);
    await page.waitForSelector(hook("connexion.osm"));
    await page.locator(hook("connexion.osm")).click();
    await page.waitForURL(/\/api\/osm\/login/, { timeout: 8000 }).catch(() => {});
    check(
      "following the key goes to the API's flow",
      /\/api\/osm\/login\?then=/.test(page.url()),
      page.url(),
    );
    check("no page error", errors.length === 0, errors.join(" | "));
    await context.close();
  }
  // --- the returns from OpenStreetMap -----------------------------------------------------
  // The API comes back to `then` with `osm=` (and `osm_why=`) appended (pipeline/lacarte/api/
  // osm.py): the window's key sends `then=/?compte=connexion`, a camera's sheet `?cam=`.
  // Signed in, each lands on the account with its line, the link's refusals among them.
  for (const [outcome, line] of [
    ["signed", "Connexion réussie avec OpenStreetMap."],
    ["linked", "Votre compte est relié à OpenStreetMap."],
    [
      "link_taken",
      "Ce compte OpenStreetMap est déjà relié à un autre compte\u00a0: rien n'a changé.",
    ],
    [
      "link_other",
      "Votre compte est déjà relié à un autre compte OpenStreetMap\u00a0: rien n'a changé.",
    ],
  ]) {
    const { context, page, errors } = await visit(`?compte=connexion&osm=${outcome}`, {
      signed: true,
    });
    await page
      .waitForFunction((l) => document.body.innerText.includes(l), line, { timeout: 10000 })
      .catch(() => {});
    const said = await page.evaluate((l) => document.body.innerText.includes(l), line);
    check(
      `?compte=connexion&osm=${outcome}, signed in: the account, its line said, the parameters gone`,
      (await current(page)) === "compte" && said && !/osm=|connexion/.test(await search(page)),
      `${await current(page)} ${await search(page)} said=${said}`,
    );
    // Said to a screen reader once, in a region there before its words; good news goes away by
    // itself, a refusal stays (P6).
    const region = await page
      .waitForFunction(
        (l) => document.querySelector("[data-go='compte.said']")?.textContent === l,
        line,
        {
          timeout: 3000,
        },
      )
      .then(() => true)
      .catch(() => false);
    const alert = await page.locator(`${hook("compte.notice")}[role=alert]`).count();
    const good = outcome === "signed" || outcome === "linked";
    await page.waitForTimeout(good ? 7600 : 9000);
    const stays = await page.locator(hook("compte.notice")).count();
    const empty = (await text(page, hook("compte.said"))) === "";
    check(
      `${outcome}: ${good ? "read as a status, then gone by itself" : "read as an alert, and stays"}`,
      good ? region && !alert && !stays && empty : !region && alert === 1 && stays === 1,
      `region=${region} alert=${alert} stays=${stays}`,
    );
    check("no page error", errors.length === 0, errors.join(" | "));
    await context.close();
  }
  {
    const { context, page } = await visit("?compte=connexion&osm=denied");
    await page.waitForSelector(hook("connexion.notice"));
    const n = await text(page, hook("connexion.notice"));
    check(
      "?compte=connexion&osm=denied signed out: the window, its line",
      /Refusé sur OpenStreetMap/.test(n) && (await current(page)) === "connexion",
      n,
    );
    await context.close();
  }
  {
    const { context, page } = await visit(`?cam=${CAM}&osm=denied#18/48.897281/2.238582`);
    await page.waitForSelector(hook("connexion.notice"));
    const n = await text(page, hook("connexion.notice"));
    check(
      "?cam=&osm=denied signed out (from a camera's sheet): the window, its line",
      /Refusé sur OpenStreetMap/.test(n) && !/osm=/.test(await search(page)),
      `${n} ${await search(page)}`,
    );
    await context.close();
  }
  {
    const { context, page } = await visit("?compte=connexion&osm=signup");
    await page.waitForSelector(hook("connexion.pseudonym"));
    check(
      "?compte=connexion&osm=signup: the pseudonym's window",
      (await page.locator(hook("connexion.pseudonym")).inputValue()) === "ivo_osm",
    );
    await context.close();
  }
  {
    const { context, page, errors } = await visit("?osm=signed", { signed: true });
    await settle(page, 1500);
    check(
      "?osm=signed, signed in: the account, the parameter gone",
      (await current(page)) === "compte" && !/osm=/.test(await search(page)),
      `${await current(page)} ${await search(page)}`,
    );
    check("no page error", errors.length === 0, errors.join(" | "));
    await context.close();
  }
  {
    const { context, page } = await visit(`?osm=signed&cam=${CAM}#18/48.897281/2.238582`, {
      signed: true,
    });
    await settle(page, 2500);
    check(
      "?osm=signed&cam=: that camera, signed in, not the account",
      (await current(page)) === "camera" && (await search(page)).includes(`cam=${CAM}`),
      `${await current(page)} ${await search(page)}`,
    );
    await context.close();
  }
  {
    // The browser refused the cookie: through on OpenStreetMap, no session (R9).
    const { context, page } = await visit("?osm=signed");
    await page.waitForSelector(hook("connexion.notice"));
    const n = await page.evaluate(() => {
      const e = document.querySelector("[data-go='connexion.notice']");
      return [e?.getAttribute("role"), e?.textContent];
    });
    check(
      "?osm=signed without a session: not « Connexion réussie », the browser did not keep it",
      n[0] === "alert" && /pas gardé la connexion/.test(n[1] ?? "") && !/réussie/.test(n[1]),
      JSON.stringify(n),
    );
    await context.close();
  }
  {
    const { context, page } = await visit("?osm=denied");
    await page.waitForSelector(hook("connexion.notice"));
    const n = await page.evaluate(() => {
      const e = document.querySelector("[data-go='connexion.notice']");
      return { role: e?.getAttribute("role"), text: e?.textContent };
    });
    check(
      "?osm=denied signed out: the window, its line said (role alert)",
      n.role === "alert" &&
        /Refusé sur OpenStreetMap/.test(n.text ?? "") &&
        !/osm=/.test(await search(page)),
      JSON.stringify(n),
    );
    check("no reason without ?debug=1", (await page.locator(hook("connexion.why")).count()) === 0);
    await context.close();
  }
  {
    const { context, page } = await visit("?osm=failed&osm_why=reseau&debug=1");
    await page.waitForSelector(hook("connexion.why"));
    const why = await text(page, hook("connexion.why"));
    check("?osm=failed&osm_why= under ?debug=1: its reason", /reseau/.test(why), why);
    await context.close();
  }
  {
    const { context, page } = await visit("?osm=signup", { signup: null });
    await page.waitForSelector(hook("connexion.notice"));
    const n = await text(page, hook("connexion.notice"));
    check(
      "?osm=signup expired: the window again, its line",
      /délai pour choisir un pseudonyme est passé/.test(n) &&
        (await page.locator(hook("connexion.osm")).count()) === 1,
      n,
    );
    await context.close();
  }
  // --- a first sign-in --------------------------------------------------------------------
  if (device === "phone")
    // A short screen, a phone lying down: the window opens at its top, its title whole though
    // the page puts the cursor in the field (no keyboard comes up for it).
    for (const [width, height] of [
      [320, 568],
      [844, 390],
    ]) {
      const { context, page } = await visit("?osm=signup", { view: { width, height } });
      await page.waitForSelector(hook("connexion.pseudonym"));
      await settle(page);
      await page.waitForTimeout(500);
      const at = await page.evaluate(() => {
        const box = document.querySelector(".go-connexion");
        const title = box.querySelector("h2").getBoundingClientRect();
        return {
          scrolled: Math.round(box.scrollTop),
          over: Math.round(box.getBoundingClientRect().top - title.top),
          field: document.activeElement?.getAttribute("data-go"),
        };
      });
      check(
        `the pseudonym's window at ${width} × ${height}: opens at its top`,
        at.scrolled === 0 && at.over <= 0 && at.field === "connexion.pseudonym",
        JSON.stringify(at),
      );
      await context.close();
    }
  {
    const { context, page, errors, api } = await visit("?osm=signup", {
      taken: new Set(["ivo_osm"]),
    });
    await page.waitForSelector(hook("connexion.pseudonym"));
    await settle(page);
    const first = await page.locator(hook("connexion.pseudonym")).inputValue();
    check("the pseudonym: the API's suggestion in the field", first === "ivo_osm", first);
    const priv = await page.locator(hook("connexion.private")).isChecked();
    check("private by default", priv);
    check(
      "the pseudonym's window has no ✕ (the end of a way in)",
      (await page.locator(hook("connexion.close")).count()) === 0,
    );
    await axe(page, "the pseudonym's window");
    await sizes(page, "the pseudonym's window");
    await page.locator(hook("connexion.go")).click();
    await page.waitForSelector(hook("connexion.pseudo-error"));
    const err = await page.evaluate(() => {
      const e = document.querySelector("[data-go='connexion.pseudo-error']");
      return {
        role: e?.getAttribute("role"),
        text: e?.textContent,
        invalid: document
          .querySelector("[data-go='connexion.pseudonym']")
          ?.getAttribute("aria-invalid"),
      };
    });
    check(
      "a pseudonym taken: said (role alert), the field marked",
      err.role === "alert" && /déjà pris/.test(err.text ?? "") && err.invalid === "true",
      JSON.stringify(err),
    );
    await page.locator(hook("connexion.another")).click();
    const next = await page.locator(hook("connexion.pseudonym")).inputValue();
    check("« ↻ un autre »: the next number, as the API numbers one", next === "ivo_osm_2", next);
    const said = await page
      .locator(`label:has(${hook("connexion.public")}) span`)
      .evaluate((e) => e.textContent.trim());
    check(
      "under « public », before it is chosen: the list, each camera at its place, and the plan",
      said ===
        "votre profil montrera vos badges\u00a0; chaque caméra s'y ouvrira à son endroit, et un plan les situera",
      said,
    );
    await page.locator(hook("connexion.public")).check();
    await page.locator(hook("connexion.go")).click();
    await page
      .waitForFunction(() => window.__go.current() === "compte", null, { timeout: 8000 })
      .catch(() => {});
    const made = api.sent.find(
      (s) => s.path === "/api/osm/signup" && s.body?.pseudonym === "ivo_osm_2",
    );
    const pub = api.sent.find((s) => s.path === "/api/me/settings");
    check("« c'est parti »: the account made with that pseudonym", Boolean(made));
    check(
      "public chosen: POST /api/me/settings {public: true}, its sentence said (places_said)",
      pub?.body?.public === true && pub.body.places_said === true,
      JSON.stringify(pub),
    );
    check(
      "then the account's screen",
      (await current(page)) === "compte",
      String(await current(page)),
    );
    check("no page error", errors.length === 0, errors.join(" | "));
    await context.close();
  }
  // --- the password form; signed in -------------------------------------------------------
  {
    const { context, page } = await visit("?compte=motdepasse");
    await page.waitForSelector(hook("connexion.user"));
    check(
      "?compte=motdepasse: the password form, the parameter gone",
      !/motdepasse/.test(await search(page)),
    );
    await page.locator(hook("connexion.user")).fill("ivo");
    await page.locator(hook("connexion.secret")).fill("faux");
    await page.locator(hook("connexion.enter")).click();
    await page.waitForSelector(hook("connexion.password-error"));
    const e = await text(page, hook("connexion.password-error"));
    check(
      "a refusal said, the password emptied",
      /faux/.test(e) && (await page.locator(hook("connexion.secret")).inputValue()) === "",
      e,
    );
    await axe(page, "the password form");
    await sizes(page, "the password form");
    await context.close();
  }
  {
    const { context, page } = await visit("?compte=connexion", { signed: true });
    await settle(page, 1500);
    check(
      "signed in, ?compte=connexion opens the account",
      (await current(page)) === "compte",
      String(await current(page)),
    );
    await context.close();
  }
} finally {
  await browser.close();
  server?.kill();
}
const failed = checks.filter((c) => !c.ok).length;
console.log(`${checks.length - failed} ok, ${failed} FAIL`);
process.exit(failed ? 1 : 0);

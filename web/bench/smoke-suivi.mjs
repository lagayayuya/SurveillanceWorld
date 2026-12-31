// /revue, the suivi (boards V-Suivi-*): a list, and the sheet of the line chosen beside it, on
// the real API (states/harness.mjs: the throwaway API on the CI build, run as the site runs it,
// STATES_VALIDATION=live: a change is published on receipt). Checks:
//   - each tab and each kind of sheet, light and dark, on a wide screen (Chromium 1440 × 900) and
//     a phone (WebKit, iPhone 14): drawn, nothing wider than the screen, one filled button at
//     most, no button in a list's row, axe-core (WCAG 2.2 A/AA) silent;
//   - the map: one canvas for every row, a sheet's field drawn, a late answer never drawn over
//     the row chosen since, two cameras side by side when they are 2 m apart;
//   - ‹ › and the arrows go through the rows, over a page of the list, never from a field; on a
//     phone the sheet covers the list, « ← à trancher » and Back return to the same row;
//   - every gesture that takes something away says what it will do and waits; each is undone
//     from « changements »: a removal, a name, a merge, an account's day;
//   - « supprimer la caméra » asks nothing, « remettre la caméra » gives it back whole; its reason
//     is changed in one press, both ways, and one someone asked to take off comes back only once
//     confirmed; the password's window opens for each grave gesture, says it, and keeps it when it is wrong;
//     the four files are taken away, as many lines as the map has cameras;
//   - a double press, the mouse's or a finger's, never acts on the row that opens in the place of
//     the first, nor on the way back just opened under it, and leaves the focus on what opened;
//     an export stops no other gesture; a file leaves the server whole, its length said;
//   - what comes while a question is open is left alone, and said; a line someone else decided,
//     a session that ended, the API down: said, nothing lost;
//   - a reviewer sees two tabs, an administrator five; a setting asks the password;
//   - « statistiques », on counters seeded over 13 months: each period's openings recounted in
//     SQL, the bubble under the pointer and the arrows, the table, nothing counted, one day.
// Elements are found by their hooks only (data-go, data-row, data-arm, data-setting). Captures
// in build/shots/suivi (never committed).
//   node bench/smoke-suivi.mjs [--out DIR] [--axe PATH] [--gestes]   (--gestes: not the states)
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { connect } from "node:net";
import { join, resolve } from "node:path";

process.env.STATES_VALIDATION = "live";
const { chromium, webkit } = await import("playwright");
const { BENCH_PASSWORD, COOKIE } = await import("./session.mjs");
const h = await import("./states/harness.mjs");
const { ADD, CAM } = await import("./states/seed.mjs");
const { launchOptions } = await import("./ui.mjs");
const { requireIndex } = await import("./dist.mjs");

const args = process.argv.slice(2);
const arg = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
const OUT = resolve(arg("--out", resolve(h.ROOT, "build/shots/suivi")));
const AXE = arg(
  "--axe",
  process.env.LACARTE_AXE ?? createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
);
mkdirSync(OUT, { recursive: true });
requireIndex(false);

const taken = await h.takenPorts();
if (taken.length) {
  console.log(`FAIL ports taken: ${taken.join(", ")}`);
  process.exit(2);
}
let failed = 0;
const done = (name, ok, why = "") => {
  if (!ok) failed++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${why ? ` — ${why}` : ""}`);
};
const hook = (name, extra = "") => `[data-go="${name}"]${extra}`;
const arm = (id) => `[data-arm="${id}"]`;
const rowOf = (key) => `[data-row="${key}"]`;
const today = new Date().toISOString().slice(0, 10);
const UUID = {
  add: "5eed5001-0000-4000-8000-000000000001",
  shape: "5eed5002-0000-4000-8000-000000000002",
  gone: "5eed5003-0000-4000-8000-000000000003",
  twin: "5eed5004-0000-4000-8000-000000000004",
};
/** The camera an add made. */
const added = (uuid) => `c${uuid.replaceAll("-", "").slice(0, 12)}`;
// « statistiques »: what rules and migration 036 count, over 13 months — by the day, but the
// last week of the map's and the welcome's by the hour, as the retention leaves them.
const COUNTED = [
  "map",
  "welcome",
  "phone",
  "computer",
  "sheet",
  "add",
  "from:direct",
  "from:search",
  "from:mastodon.social",
  "from:other",
  "dep:75",
  "dep:69",
  "dep:13",
  "dep:27",
];
const names = (list) =>
  `unnest(ARRAY[${list.map((c) => `'${c}'`).join()}]) WITH ORDINALITY u(c, i)`;
const HOURLY = ["map", "welcome"];
const NOW_HOUR = "date_trunc('hour', now(), 'UTC')";
const PARIS_TODAY = "(now() AT TIME ZONE 'Europe/Paris')::date";
const NO_COUNTS = "TRUNCATE site_counters_hour, site_counters, site_counters_month;";
const seedCounters = () =>
  h.sql(
    `${NO_COUNTS} INSERT INTO site_counters SELECT d::date, c,` +
      ` 1 + (extract(doy FROM d)::int * (i + 3)) % 17` +
      ` FROM generate_series(current_date - 400, current_date - 8, interval '1 day') d,` +
      ` ${names(COUNTED)};` +
      ` INSERT INTO site_counters_hour SELECT t, c, 1 + (extract(hour FROM t)::int + i) % 3` +
      ` FROM generate_series(${NOW_HOUR} - interval '7 days', ${NOW_HOUR}, interval '1 hour') t,` +
      ` ${names(HOURLY)};` +
      // The others by the day up to today: no hour of theirs.
      ` INSERT INTO site_counters SELECT d::date, c, 1 + (extract(doy FROM d)::int * (i + 3)) % 17` +
      ` FROM generate_series(current_date - 7, ${PARIS_TODAY}, interval '1 day') d,` +
      ` ${names(COUNTED.filter((c) => !HOURLY.includes(c)))} ON CONFLICT DO NOTHING;`,
  );
/** The map's openings since `from` (SQL), recounted in the database. */
function recount(period) {
  const days = `(SELECT day AS d, n FROM site_counters WHERE counter = 'map' UNION ALL
    SELECT (at AT TIME ZONE 'Europe/Paris')::date, n FROM site_counters_hour WHERE counter = 'map') t`;
  const from = {
    "7d": `d > ${PARIS_TODAY} - 7`,
    "30d": `d > ${PARIS_TODAY} - 30`,
    "13m": `d >= date_trunc('month', ${PARIS_TODAY}) - interval '12 months'`,
  }[period];
  const query = from
    ? `SELECT 'R=' || coalesce(sum(n), 0) FROM ${days} WHERE ${from}`
    : `SELECT 'R=' || coalesce(sum(n), 0) FROM site_counters_hour` +
      ` WHERE counter = 'map' AND at > ${NOW_HOUR} - interval '24 hours'`;
  return Number(String(h.sql(query)).match(/R=(\d+)/)[1]);
}
/** The openings split over `period` (« carte ouverte »): the loads whose device was counted,
 * by the day; over 24 h, today's. */
function opened(period) {
  const from = {
    "24h": `day = ${PARIS_TODAY}`,
    "7d": `day > ${PARIS_TODAY} - 7`,
    "30d": `day > ${PARIS_TODAY} - 30`,
    "13m": `day >= date_trunc('month', ${PARIS_TODAY}) - interval '12 months'`,
  }[period];
  const query = `SELECT 'R=' || coalesce(sum(n), 0) FROM site_counters
    WHERE counter IN ('phone', 'computer') AND ${from}`;
  return Number(String(h.sql(query)).match(/R=(\d+)/)[1]);
}
const digits = (s) => Number(s.replace(/\D/g, ""));

/** Held for the team (rules/names.yaml): a first name and more. */
const NAME = "Jean Essai";

const send = (who, body) =>
  h.api(who, "POST", "/api/contributions", {
    build_id: h.BUILD,
    day: today,
    uuid: crypto.randomUUID(),
    ...body,
  });
/** Today's data, published on receipt: ana adds a camera (its name held) and changes a shape;
 * bob asks a camera removed and adds a camera 2 m from ana's; bob and cara do not agree on
 * another camera's shape; cara moves one, and says one is still there. */
async function seed() {
  h.resetContributions();
  // First: it stands on a past day, and publication numbers grow with the days.
  h.givePoints("cara", 400);
  await send("ana", {
    uuid: UUID.add,
    kind: "add",
    lat: ADD.a1.at[0],
    lon: ADD.a1.at[1],
    placement: "facade",
    on_site: true,
    name: NAME,
  });
  await send("ana", { uuid: UUID.shape, kind: "shape", camera: CAM.op.id, answer: "dome" });
  await send("ana", { kind: "height", camera: CAM.op.id, answer: "first" });
  await send("bob", { uuid: UUID.gone, kind: "verify", camera: CAM.n1.id, answer: "not_found" });
  await send("bob", {
    uuid: UUID.twin,
    kind: "add",
    lat: ADD.a1.at[0] + 0.000018,
    lon: ADD.a1.at[1],
    placement: "facade",
    on_site: false,
  });
  for (const [who, answer] of [
    ["ana", "dome"],
    ["bob", "bullet"],
    ["cara", "ptz"],
  ])
    await send(who, { kind: "shape", camera: CAM.dir.id, answer });
  await send("cara", { kind: "verify", camera: CAM.rj.id, answer: "present" });
  await send("cara", {
    kind: "move",
    camera: CAM.m1.id,
    lat: CAM.m1.at[0] + 0.0001,
    lon: CAM.m1.at[1],
    placement: "facade",
  });
}

async function axe(page) {
  if (!(await page.evaluate(() => Boolean(window.axe)))) await page.addScriptTag({ path: AXE });
  return page.evaluate(async () => {
    const r = await window.axe.run(document, {
      runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] },
    });
    return r.violations.flatMap((v) => v.nodes.map((n) => `${v.id} ${n.target.join(" ")}`));
  });
}
const overflow = (page) =>
  page.evaluate(() => {
    const w = window.innerWidth;
    if (document.documentElement.scrollWidth <= w) return "";
    const e = [...document.querySelectorAll("body *")].find(
      (x) => x.getBoundingClientRect().right > w + 1,
    );
    return `${document.documentElement.scrollWidth} px: ${e?.outerHTML.slice(0, 80) ?? "?"}`;
  });
/** Words cut in two, and texts of the sheet that meet: nothing sits on anything. */
const crushed = (page) =>
  page.evaluate(() => {
    const out = [];
    const range = document.createRange();
    const shown = (e) => e.checkVisibility({ visibilityProperty: true });
    const texts = [];
    const walk = document.createTreeWalker(document.querySelector('[data-go="suivi.root"]'), 4);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      const p = n.parentElement;
      if (!n.textContent.trim() || !shown(p) || p.closest(".sv-sr, .mp9, option, svg")) continue;
      for (const m of n.textContent.matchAll(/[\p{L}’]{2,}/gu)) {
        range.setStart(n, m.index);
        range.setEnd(n, m.index + m[0].length);
        if (range.getClientRects().length > 1 && m[0].length < 14) out.push(`cut: ${m[0]}`);
      }
      if (p.closest(".cmp")) {
        range.selectNodeContents(n);
        const cell = p.closest("th, td");
        for (const r of range.getClientRects()) texts.push({ r, cell, t: n.textContent.trim() });
      }
    }
    for (let i = 0; i < texts.length; i++)
      for (let j = i + 1; j < texts.length; j++) {
        const [a, b] = [texts[i].r, texts[j].r];
        // Two columns are told apart by a space between them.
        const room = texts[i].cell === texts[j].cell ? -1 : 4;
        if (
          a.left < b.right + room &&
          b.left < a.right + room &&
          a.top < b.bottom - 4 &&
          b.top < a.bottom - 4 &&
          texts[i].t !== texts[j].t
        )
          out.push(`« ${texts[i].t} » over « ${texts[j].t} »`);
      }
    return out.slice(0, 4);
  });

// What a page says went wrong: an exception, a message missing from the catalogue (i18n.ts
// warns « missing message <key> »: the dynamic keys, error.<code>, team.<action>…).
const troubles = [];
async function open(browsers, device, mode, who, query = "", ready = hook("suivi.h1")) {
  const context = await h.newContext(browsers, { device, mode }, { who });
  const page = await context.newPage();
  page.on("pageerror", (e) => troubles.push(`${device} ${mode}: ${String(e).split("\n")[0]}`));
  page.on("console", (m) => {
    if (/missing message/.test(m.text())) troubles.push(`${device} ${mode}: ${m.text()}`);
  });
  await page.goto(`${h.APP}revue${query}`);
  await page.waitForSelector(ready, { timeout: 20000 });
  return { context, page };
}
/** Wait until `fn` (in the page) is true; false after `ms`. */
const until = (page, fn, arg, ms = 10000) =>
  page.waitForFunction(fn, arg, { timeout: ms }).then(
    () => true,
    () => false,
  );
const there = (page, sel, ms) => until(page, (s) => document.querySelector(s) !== null, sel, ms);
/** Gone from the list: the list read first (`waitForSelector(rowOf(…))` after a page opened). */
const away = (page, sel, ms) => until(page, (s) => document.querySelector(s) === null, sel, ms);
/** The map of `key` drawn (any, when null). */
const drawn = (page, key = null) =>
  until(
    page,
    ([s, k]) => {
      const d = document.querySelector(s)?.dataset.drawn;
      return k ? d === k : Boolean(d);
    },
    [hook("suivi.map-box"), key],
    20000,
  );
const tabs = (page) =>
  page.$$eval('[data-go^="suivi.tab."]', (b) => b.map((x) => x.dataset.go.slice(10)).join());
const text = (page, sel) => page.$eval(sel, (e) => e.textContent.trim().replace(/\s+/g, " "));
const saidWhat = (page) => text(page, hook("suivi.say"));
/** Until the status line says something `re` knows. */
const says = async (page, re) => {
  const ok = await until(
    page,
    ([s, x]) => {
      const said = document.querySelector(s)?.textContent ?? "";
      return !said.endsWith("en cours…") && new RegExp(x).test(said);
    },
    [hook("suivi.say"), re.source],
  );
  // What a gesture shows rests (src/go/suivi/suivi.ts quiet): the next press is a person's.
  await page.waitForFunction(() => !document.querySelector("[data-rests]"), null, {
    timeout: 20000,
  });
  return ok ? "" : `« ${await saidWhat(page)} »`;
};
const focus = (page) =>
  page.evaluate(() => {
    const e = document.activeElement;
    return e?.dataset.row ?? e?.dataset.arm ?? e?.dataset.go ?? e?.tagName ?? "";
  });
/** Confirms, and gives back what the question said. */
const confirm = async (page) => {
  const asked = await text(page, `${hook("suivi.confirm")} p`);
  await page.click(hook("suivi.confirm.yes"));
  return asked;
};
/** The password given in its window for the gesture it names: its title and what it does. */
const prove = async (page) => {
  await page.waitForSelector(`${hook("suivi.reauth")}[open]`);
  const says = `${await text(page, "#review-reauth-title")} | ${await text(page, "#review-reauth-what")}`;
  await page.fill("#review-reauth-password", BENCH_PASSWORD);
  await page.keyboard.press("Enter");
  await page.waitForSelector(hook("suivi.reauth"), { state: "hidden" });
  return says;
};
const q = encodeURIComponent;
const watch = async (who = "rev") => (await h.api(who, "GET", "/api/review/suivi/watch")).items;
const itemOf = async (type) => (await watch()).find((i) => i.type === type);
/** The team's last gesture of this kind: its line in « changements », its sheet opened. */
async function openGesture(page, action) {
  const p = await h.api("rev", "GET", "/api/review/suivi/changes?what=team&part=all");
  const { key } = p.entries.find((e) => e.action === action && !e.reversed);
  await page.goto(`${h.APP}revue?vue=changements&quoi=team`);
  await page.click(rowOf(key));
  await page.waitForSelector('[data-arm="reverse"], [data-arm="put-back"]');
}
/** The line of `who` on `camera`, wherever « changements » has it. */
async function lineOf(who, camera) {
  for (const part of ["new", "seen"]) {
    const p = await h.api("rev", "GET", `/api/review/suivi/changes?what=all&part=${part}`);
    const e = p.entries.find((x) => x.camera === camera && x.account?.pseudonym === who);
    if (e) return e;
  }
  return null;
}
/** What the API answers for a file, read at the socket: the length it announces (it is written
 * whole before it leaves: tests/test_export_held.py), what came, in how many lines. */
async function answered(file) {
  const path = `/api/review/suivi/export?file=${file}`;
  const cookie = `${COOKIE}=${await h.login("rev")}`;
  const origin = h.APP.slice(0, -1);
  const r = await fetch(`http://127.0.0.1:${h.API_PORT}/api/review/reauth`, {
    method: "POST",
    headers: { cookie, origin, "content-type": "application/json" },
    body: JSON.stringify({ password: BENCH_PASSWORD, for: `export:${file}` }),
  });
  const { proof } = await r.json();
  const raw = await new Promise((ok, no) => {
    const got = [];
    const s = connect(h.API_PORT, "127.0.0.1", () =>
      s.write(
        `GET ${path} HTTP/1.1\r\nHost: 127.0.0.1\r\nCookie: ${cookie}\r\nX-Proof: ${proof}\r\nConnection: close\r\n\r\n`,
      ),
    );
    s.on("data", (d) => got.push(d))
      .on("end", () => ok(Buffer.concat(got)))
      .on("error", no);
  });
  const at = raw.indexOf("\r\n\r\n") + 4;
  const body = raw.subarray(at);
  const said = Number(/content-length: (\d+)/i.exec(raw.toString("latin1", 0, at))?.[1]);
  return { said, bytes: body.length, lines: body.filter((b) => b === 10).length };
}
const onMap = (camera) =>
  h.api("ana", "GET", `/api/camera?camera=${camera}`).then(
    () => true,
    () => false,
  );

let browsers;
try {
  await h.startServers();
  await seed();
  browsers = {
    chromium: await chromium.launch(launchOptions("chromium")),
    webkit: await webkit.launch(launchOptions("webkit")),
  };
  const items = await watch();
  const types = [...new Set(items.map((i) => i.type))].sort().join();
  done(
    "the seed: a duplicate, a removal, a disagreement, a name",
    types === "disagreement,duplicate,name,removal",
    types,
  );
  const line = (key) => `?vue=changements&ligne=${q(key)}`;
  const VIEWS = [
    ["liste", ""],
    ...items.map((i) => [i.type, `?ligne=${q(i.key)}`]),
    ["changements", "?vue=changements"],
    ["modification", line((await lineOf("ana", CAM.op.id)).key)],
    ["ajout", line((await lineOf("ana", added(UUID.add))).key)],
    ["deplacement", line((await lineOf("cara", CAM.m1.id)).key)],
    ["toujours-la", line((await lineOf("cara", CAM.rj.id)).key)],
    ["comptes", "?vue=comptes"],
    ["statistiques", "?vue=statistiques"],
    ["reglages", "?vue=reglages"],
  ];
  seedCounters();
  /** What says a view is there. */
  const readyOf = (view) =>
    view === "reglages"
      ? "[data-setting]"
      : view === "statistiques"
        ? hook("suivi.stats.kpis")
        : ".rw";

  // --- every state, both modes, both sizes ------------------------------------------------
  const looks = args.includes("--gestes") ? [] : ["wide", "phone"];
  for (const device of looks)
    for (const mode of ["clair", "sombre"]) {
      const { context, page } = await open(browsers, device, mode, "rev");
      for (const [view, query] of VIEWS) {
        const name = `${view} ${device} ${mode}`;
        try {
          await page.goto(`${h.APP}revue${query}`);
          const list = view === "liste" || view === "changements" || view === "comptes";
          const whole = view === "reglages" || view === "statistiques";
          // (on a phone the sheet of the address covers the list)
          await page.waitForSelector(readyOf(view), { state: "attached", timeout: 15000 });
          const map = whole || (list && device === "phone") ? true : await drawn(page);
          const dark = await page.evaluate(() => document.documentElement.dataset.mode);
          done(`${name}: drawn`, map && dark === (mode === "sombre" ? "dark" : "light"), dark);
          const wide = await overflow(page);
          done(`${name}: no sideways scroll`, wide === "", wide);
          const bad = await crushed(page);
          done(`${name}: nothing crushed, no word cut`, bad.length === 0, bad.join("; "));
          const filled = await page.$$eval(".b9.pri", (b) =>
            b
              .filter((e) => e.checkVisibility({ visibilityProperty: true }))
              .map((e) => e.textContent),
          );
          done(`${name}: one filled button at most`, filled.length <= 1, filled.join());
          const v = await axe(page);
          done(`${name}: axe`, v.length === 0, v.slice(0, 4).join("; "));
          await page.screenshot({ path: join(OUT, `${view}-${device}-${mode}.png`) });
        } catch (e) {
          done(name, false, String(e).split("\n")[0]);
        }
      }
      await context.close();
    }

  // --- between the phone and the board, and a page zoomed --------------------------------
  {
    const { context, page } = await open(browsers, "wide", "clair", "rev");
    for (const [width, height] of [
      [320, 568],
      [720, 450],
      [768, 1024],
      [1024, 768],
    ]) {
      await page.setViewportSize({ width, height });
      for (const [view, query] of VIEWS.filter(([v]) =>
        ["duplicate", "name", "modification", "comptes", "statistiques", "reglages"].includes(v),
      )) {
        await page.goto(`${h.APP}revue${query}`);
        await page.waitForSelector(readyOf(view), { state: "attached" });
        // Measured in the page's own type, not in the one it waits with.
        await page.evaluate(() => document.fonts.ready.then(() => {}));
        await page.waitForTimeout(300);
        // The longest line's name there is, and what most cameras say of it.
        if (view === "modification")
          await page.evaluate(() => {
            document.querySelector(".cmp tbody .ti").firstChild.textContent = "inclinaison";
            document.querySelector(".cmp tbody td .vl").textContent = "non relevée";
          });
        const why = [await overflow(page), ...(await crushed(page))].filter(Boolean).join("; ");
        done(`${view} at ${width}: nothing off the screen or crushed`, why === "", why);
      }
    }
    await context.close();
  }

  const { context, page } = await open(browsers, "wide", "clair", "rev");

  // --- who sees what, and the keyboard ----------------------------------------------------
  {
    const t = await tabs(page);
    done("administrator: five tabs", t === "watch,changes,accounts,stats,settings", t);
    // The counters leave the team's visits out: its device says so from her page on.
    const mark = await page.evaluate(() => localStorage.getItem("lacarte.uncounted"));
    done("the team's device is marked at its page", mark === "1", `${mark}`);
    const r = await open(browsers, "wide", "clair", "rvw", "?vue=comptes");
    const own = await tabs(r.page);
    done("reviewer: two tabs", own === "watch,changes", own);
    const why = await says(r.page, /réservé/);
    done("reviewer: told « comptes » is not theirs, « à trancher » shown", why === "", why);
    await r.context.close();
    await page.reload();
    await page.waitForSelector(".rw");
    const seen = [];
    for (let i = 0; i < 10 && seen.length < 5; i++) {
      await page.keyboard.press("Tab");
      const at = await focus(page);
      if (at.startsWith("suivi.tab.")) seen.push(at.slice(10));
    }
    done("keyboard: the tabs in order", seen.join() === t, seen.join());
  }

  // --- the rows and the one map -----------------------------------------------------------
  {
    await page.goto(`${h.APP}revue`);
    await page.waitForSelector(".rw");
    await drawn(page);
    const keys = await page.$$eval(".rw", (r) => r.map((x) => x.dataset.row));
    const inRow = await page.$$eval(".rw", (r) => r.some((x) => x.querySelector("a, button")));
    done("à trancher: no button in a row", !inRow && keys.length >= 4, String(keys.length));
    await page.evaluate(() => {
      window.__one = document.querySelector('[data-go="suivi.map-box"] canvas');
    });
    await page.click(rowOf(keys[1]));
    await page.keyboard.press("ArrowDown");
    await drawn(page, keys[2]);
    done("arrows: ↓ opens the next row, the focus on it", (await focus(page)) === keys[2]);
    await page.focus(hook("suivi.next"));
    await page.keyboard.press("ArrowRight");
    const ok = await drawn(page, keys[3]);
    const at = await focus(page);
    done("arrows: → from the sheet, the focus stays on it", ok && at === "suivi.next", at);
    const place = await text(page, `${hook("suivi.sheet")} nav span`);
    done("the sheet says its place", place === `4 / ${keys.length}`, place);
    const one = await page.evaluate(
      () =>
        window.__one === document.querySelector('[data-go="suivi.map-box"] canvas') &&
        document.querySelectorAll(".maplibregl-canvas").length === 1,
    );
    done("one map, the same from row to row", one);
    const field = await page.evaluate(
      () => window.__suiviMap.queryRenderedFeatures({ layers: ["field-fill"] }).length,
    );
    done("the camera's field is on the map", field > 0, String(field));

    // The answer of a row left comes after the next one's: it is not drawn.
    const slow = await itemOf("removal");
    const fast = await itemOf("duplicate");
    await page.goto(`${h.APP}revue?ligne=${q((await itemOf("name")).key)}`);
    await drawn(page);
    let release;
    const held = new Promise((r) => {
      release = r;
    });
    await page.route("**/api/review/suivi/item?*", async (r) => {
      if (decodeURIComponent(r.request().url()).includes(slow.key)) await held;
      await r.continue();
    });
    await page.click(rowOf(slow.key));
    await page.click(rowOf(fast.key));
    await drawn(page, fast.key);
    release();
    await page.waitForTimeout(800);
    const now = await page.$eval(hook("suivi.map-box"), (b) => b.dataset.drawn);
    const h2 = await text(page, hook("suivi.sheet.h2"));
    done(
      "a late answer is neither drawn nor written",
      now === fast.key && h2 === "doublon",
      `${now} ${h2}`,
    );
    await page.unroute("**/api/review/suivi/item?*");
    // Two cameras 2 m apart: their stickers do not cover each other, each tied to its point.
    const marks = await page.$$eval(`${hook("suivi.map-box")} .cm`, (m) =>
      m.map((e) => e.getBoundingClientRect()).map((r) => [r.x + r.width / 2, r.y + r.height / 2]),
    );
    const gap = Math.hypot(marks[0][0] - marks[1][0], marks[0][1] - marks[1][1]);
    const ties = await page.$$eval(`${hook("suivi.map-box")} .ld`, (l) => l.length);
    done(
      "doublon: the two stickers apart, tied to their points",
      gap >= 58 && ties === 2,
      `${Math.round(gap)} px, ${ties} lines`,
    );
    const signs = await page.$$eval(".cmp tbody tr", (r) =>
      r.map((x) =>
        [x.querySelector(".sg9").textContent, x.querySelector(".sv-sr")?.textContent.trim()].join(
          " ",
        ),
      ),
    );
    done(
      "doublon: each line has its sign and its word",
      signs.length > 0 && signs.every((s) => s === "≠ différent"),
      signs.join(),
    );
  }

  // --- a list longer than its page: › goes over its edge --------------------------------
  {
    const entries = (part, from) => ({
      entries: Array.from({ length: 3 }, (_, i) => ({
        ...sample,
        key: `${sample.key}#${from + i}`,
        name: `Page ${from + i}`,
      })),
      total: part === "new" ? 6 : 0,
      gestures: 0,
      next: from ? null : "c2",
      mark: "m",
    });
    const sample = await lineOf("ana", CAM.op.id);
    const { mark: _m, ...whole } = await h.api(
      "rev",
      "GET",
      `/api/review/suivi/change?key=${q(sample.key)}`,
    );
    await page.route("**/api/review/suivi/changes?*", (r) => {
      const u = new URL(r.request().url());
      const part = u.searchParams.get("part");
      r.fulfill({
        json:
          part === "new"
            ? entries(part, u.searchParams.get("cursor") ? 3 : 0)
            : { entries: [], total: 0, gestures: 0, next: null, mark: "m" },
      });
    });
    await page.route("**/api/review/suivi/change?*", (r) =>
      r.fulfill({ json: { ...whole, key: new URL(r.request().url()).searchParams.get("key") } }),
    );
    await page.route("**/api/review/suivi/seen", (r) => r.fulfill({ json: { seen: 1 } }));
    await page.goto(`${h.APP}revue?vue=changements`);
    await page.waitForSelector(rowOf(`${sample.key}#2`));
    await page.click(rowOf(`${sample.key}#2`));
    await page.click(hook("suivi.next"));
    const over = await until(
      page,
      (s) => document.querySelector(s)?.getAttribute("aria-current"),
      rowOf(`${sample.key}#3`),
    );
    const place = await text(page, `${hook("suivi.sheet")} nav span`);
    done("changements: › reads the list's next page and goes on", over && place === "4 / 6", place);
    // Typing in a field moves nothing.
    await page.focus(hook("suivi.filter.quoi"));
    const url = page.url();
    await page.keyboard.press("ArrowLeft");
    done("arrows: nothing moves from a field", page.url() === url);
    await page.unrouteAll();
  }

  // --- what is new, then what was seen: the administrator has opened lines above, the
  // reviewer none ---------------------------------------------------------------------------
  {
    const r = await open(browsers, "wide", "clair", "rvw", "?vue=changements");
    await r.page.waitForSelector('[data-part="new"] .rw');
    await r.page.waitForTimeout(600);
    const count = () =>
      r.page.$$eval(".day9 h2", (t) => t.map((x) => x.textContent.replace(/\u00a0/g, " ")));
    const news = async (who) => (await h.api(who, "GET", "/api/review/suivi/summary")).new.changes;
    const hers = await news("rev");
    const before = await count();
    await r.page.click('[data-part="new"] li:nth-child(2) .rw');
    await r.page.waitForTimeout(600);
    const after = await count();
    const n = (l) => Number(/· (\d+)/.exec(l[0])?.[1]);
    done(
      "changements: a line opened is no longer new",
      /^depuis votre passage/.test(before[0]) && n(after) === n(before) - 1,
      `${before[0]} → ${after[0]}`,
    );
    await r.page.click(hook("suivi.all-seen"));
    await until(r.page, () => !document.querySelector('[data-go="suivi.all-seen"]'));
    const all = await count();
    done(
      "changements: « tout est vu », each member's own",
      n(all) === 0 && (await news("rvw")) === 0 && (await news("rev")) === hers,
      `${all.join()} ; the administrator ${hers}`,
    );
    await r.context.close();
  }

  // --- a change undone, then put back; one information among several ---------------------
  {
    const e = await lineOf("ana", CAM.op.id);
    const status = async () => {
      const s = await h.api("rev", "GET", `/api/review/suivi/change?key=${q(e.key)}`);
      return s.infos
        .map((i) => `${i.line} ${i.status}`)
        .sort()
        .join();
    };
    await page.goto(`${h.APP}revue${line(e.key)}`);
    await page.waitForSelector(".cmp .u");
    await page.click(`[data-info="${UUID.shape}"] .u`);
    const asked = await text(page, `${hook("suivi.confirm")} p`);
    done(
      "changements: « annuler » says what it will do, and waits",
      /sera annulée/.test(asked) && /shape published/.test(await status()),
      asked,
    );
    await page.keyboard.press("Escape");
    done(
      "changements: Escape gives it up, the focus back on it",
      (await page.$(hook("suivi.confirm"))) === null &&
        (await focus(page)) === `undo-${UUID.shape}`,
      await focus(page),
    );
    await page.click(`[data-info="${UUID.shape}"] .u`);
    await confirm(page);
    await says(page, /annulé/);
    done(
      "changements: one information undone, the other kept",
      (await status()) === "height published,shape undone",
      await status(),
    );
    done(
      "changements: the strip links to the line, where it is put back",
      /ligne=/.test((await page.getAttribute(hook("suivi.to-undo"), "href")) ?? ""),
    );
    await page.click(arm(`restore-${UUID.shape}`));
    const why = await says(page, /changement rétabli/);
    done(
      "changements: put back from the same line",
      why === "" && (await status()) === "height published,shape published",
      why,
    );
    // What comes while the question is open is left alone.
    await page.click(arm("undo"));
    await send("ana", { kind: "tilt", camera: CAM.op.id, answer: "slight" });
    const asks = await confirm(page);
    await says(page, /annulés/);
    const told = await saidWhat(page);
    done(
      "changements: what came meanwhile is left alone, and said",
      /^2 modifications/.test(asks) &&
        /^2 changements annulés/.test(told) &&
        /tilt published/.test(await status()),
      `${asks} | ${told} | ${await status()}`,
    );
  }

  // --- a removal asked for, granted, and it comes back ------------------------------------
  {
    const it = await itemOf("removal");
    await page.goto(`${h.APP}revue?ligne=${q(it.key)}`);
    await page.waitForSelector(rowOf(it.key));
    await page.waitForSelector(arm("remove"));
    await page.click(arm("remove"));
    const gone = await away(page, rowOf(it.key));
    const f = await focus(page);
    done(
      "suppression: done at once, the camera leaves, the row too, the next one opens",
      gone &&
        !(await onMap(CAM.n1.id)) &&
        f === "suivi.sheet.h2" &&
        (await page.$(hook("suivi.confirm"))) === null,
      `focus ${f}`,
    );
    done(
      "suppression: said, with the way to undo it",
      /caméra supprimée.*pour le défaire/.test(await saidWhat(page)),
      await saidWhat(page),
    );
    await page.waitForTimeout(9500);
    await page.click(hook("suivi.to-undo"));
    await page.waitForSelector(arm("put-back"));
    done(
      "the way back is still there 9 s later: the gesture's own line, opened",
      /ligne=t\d+/.test(page.url()) && (await focus(page)) === "suivi.sheet.h2",
      `${page.url()} ${await focus(page)}`,
    );
    await page.click(arm("put-back"));
    const why = await says(page, /revenue sur la carte/);
    done(
      "suppression: undone from its line, back on the map and to decide",
      why === "" && (await onMap(CAM.n1.id)) && (await itemOf("removal")) !== undefined,
      await saidWhat(page),
    );
  }

  // --- granted, then said someone's request: only the question brings it back ---------------
  {
    const why = () =>
      /asked|wrong/.exec(
        String(h.sql(`SELECT why FROM hidden_cameras WHERE camera_id = '${CAM.n1.id}'`)),
      )?.[0];
    const it = await itemOf("removal");
    await page.goto(`${h.APP}revue?ligne=${q(it.key)}`);
    await page.click(arm("remove"));
    await says(page, /caméra supprimée/);
    await page.waitForTimeout(700);
    await page.click(hook("suivi.other"));
    await says(page, /raison\s?: à la demande de quelqu’un/);
    const listed = why();
    await openGesture(page, "removal");
    await page.click(arm("put-back"));
    await page.waitForSelector(hook("suivi.confirm"));
    const asks = await text(page, hook("suivi.confirm"));
    await page.screenshot({ path: join(OUT, "accordee-question-wide-clair.png") });
    await page.click(hook("suivi.confirm.no"));
    done(
      "a request granted, then « à la demande de quelqu’un »: asked before it comes back",
      listed === "asked" && /Quelqu’un a demandé/.test(asks) && !(await onMap(CAM.n1.id)),
      `${listed} | ${asks}`,
    );
    await page.waitForTimeout(700);
    await page.click(arm("why"));
    await says(page, /raison\s?: fausse ou en double/);
    const turned = why();
    await there(page, arm("put-back"));
    await page.waitForTimeout(700);
    await page.click(arm("put-back"));
    await says(page, /revenue sur la carte/);
    done(
      "the reason changed back from its sheet, put back in one press, to decide again",
      turned === "wrong" && (await onMap(CAM.n1.id)) && (await itemOf("removal")) !== undefined,
      `${turned} ${await saidWhat(page)}`,
    );
  }

  // --- a gesture on its way: slow, lost, never answered, too late --------------------------
  {
    const it = await itemOf("removal");
    const at = `${h.APP}revue?ligne=${q(it.key)}`;
    const REMOVAL = "**/api/review/suivi/removal";
    const back = async () => {
      const p = await h.api("rev", "GET", "/api/review/suivi/changes?what=team&part=all");
      const { seqs } = p.entries.find((e) => e.action === "removal" && !e.reversed);
      await h.api("rev", "POST", "/api/review/suivi/reverse", { seqs });
    };
    const on = async (answer) => {
      await page.unrouteAll();
      await page.route(REMOVAL, answer);
      await page.goto(at);
      await page.waitForSelector(arm("keep"));
    };
    await on(async (r) => {
      await new Promise((ok) => setTimeout(ok, 2500));
      await r.continue();
    });
    await page.click(arm("keep"));
    await until(
      page,
      (s) => /en cours…$/.test(document.querySelector(s).textContent),
      hook("suivi.say"),
      800,
    );
    const going = await saidWhat(page);
    const inert = await page.getAttribute(arm("keep"), "aria-disabled");
    done(
      "a gesture sent shows at once: said, its button inert",
      /garder.*en cours…$/.test(going) && inert === "true",
      `${going} ${inert}`,
    );
    await page.click(arm("remove"));
    const second = await says(page, /un geste à la fois/);
    done(
      "another gesture meanwhile: told why not, nothing asked",
      second === "" && (await page.$(hook("suivi.confirm"))) === null,
      second,
    );
    done("… and the first one's answer comes", (await says(page, /caméra gardée/)) === "");
    await back();

    await on(async (r) => {
      await r.fetch();
      await r.abort();
    });
    await page.click(arm("keep"));
    const lost = await says(page, /mais c’est fait/);
    done(
      "an answer lost, the gesture made: read again before it is told",
      lost === "" && (await away(page, rowOf(it.key))),
      lost,
    );
    const toUndo = await page.getAttribute(hook("suivi.to-undo"), "href").catch(() => null);
    done(
      "… with « pour le défaire » to the gesture's own line, though its answer never came",
      /ligne=t\d+/.test(toUndo ?? ""),
      String(toUndo),
    );
    await back();

    await on(() => {});
    await page.click(arm("keep"));
    const mute = await until(
      page,
      (s) => /rien n’a changé/.test(document.querySelector(s).textContent),
      hook("suivi.say"),
      30000,
    );
    await page.waitForTimeout(500);
    done(
      "no answer in 20 s: said, the line read again, the button given back",
      mute && (await page.getAttribute(arm("keep"), "aria-disabled")) === null,
      await saidWhat(page),
    );
    // The phone's engine names a request given up another way: the same words there.
    const phone = await open(browsers, "phone", "clair", "rev", `?ligne=${q(it.key)}`, arm("keep"));
    await phone.page.route(REMOVAL, () => {});
    await phone.page.tap(arm("keep"));
    done(
      "phone: no answer in 20 s, said and the line read again, no refusal made up",
      await until(
        phone.page,
        (s) => /rien n’a changé/.test(document.querySelector(s).textContent),
        hook("suivi.say"),
        30000,
      ),
      await saidWhat(phone.page),
    );
    await phone.context.close();

    await on(async (r) => {
      await h.api("rvw", "POST", "/api/review/suivi/removal", {
        camera: it.camera,
        decision: "keep",
      });
      await r.continue();
    });
    await page.click(arm("keep"));
    const late = await says(page, /^déjà tranchée$/);
    done(
      "a line two people decide: the second is told, in words, and the list is read again",
      late === "" && (await away(page, rowOf(it.key))),
      late,
    );
    await page.unrouteAll();
    await back();

    // By the keyboard: into the sheet and back; a key held confirms nothing.
    const name = await itemOf("name");
    await page.goto(`${h.APP}revue`);
    await page.waitForSelector(rowOf(name.key));
    await page.focus(rowOf(name.key));
    await page.keyboard.press("Enter");
    await page.waitForSelector(arm("refuse"));
    const into = await focus(page);
    await page.keyboard.press("Escape");
    done(
      "keyboard: Enter goes into the sheet, Escape back to its row",
      into === "suivi.sheet.h2" && (await focus(page)) === name.key,
      `${into} ${await focus(page)}`,
    );
    await page.focus(arm("refuse"));
    for (let i = 0; i < 6; i++) await page.keyboard.down("Enter");
    await page.waitForTimeout(300);
    const waits = (await page.$(hook("suivi.confirm"))) !== null;
    await page.keyboard.up("Enter");
    done(
      "keyboard: Enter held asks, and confirms nothing",
      waits && (await itemOf("name")) !== undefined,
    );
    await page.keyboard.press("Escape");
  }

  // --- a name refused, put back: to decide, never on the map ------------------------------
  {
    const it = await itemOf("name");
    const camera = added(UUID.add);
    const open_ = async () =>
      JSON.stringify([
        await h.api("bob", "GET", `/api/camera?camera=${camera}`),
        await h.api(null, "GET", `/api/camera/history?camera=${camera}`),
      ]);
    await page.goto(`${h.APP}revue?ligne=${q(it.key)}`);
    await page.waitForSelector(rowOf(it.key));
    await page.click(arm("refuse"));
    await confirm(page);
    done("nom: refused, off the list", await away(page, rowOf(it.key)));
    await page.goto(`${h.APP}revue?vue=changements&quoi=team`);
    await page.waitForSelector(".rw");
    // Not the first line: a colleague's gesture, not read yet, comes before one's own.
    const refused = page.locator(".rw", { hasText: "refusé" }).first();
    const words = (await refused.textContent().catch(() => "")) ?? "";
    done("changements: a name refused says so, and which", /refusé.*Jean Essai/.test(words), words);
    await refused.click();
    await page.click(arm("reverse"));
    const asks = await confirm(page);
    await says(page, /à trancher/);
    const told = await open_();
    done(
      "nom: put back, it waits, in no public answer",
      /sans être publié/.test(asks) &&
        told.length > 200 &&
        !told.includes(NAME) &&
        (await itemOf("name")) !== undefined,
      asks,
    );
  }

  // --- a merge says what it takes, and is undone -----------------------------------------
  {
    const it = await itemOf("duplicate");
    await page.goto(`${h.APP}revue?ligne=${q(it.key)}`);
    await page.waitForSelector(rowOf(it.key));
    await page.waitForSelector('[data-arm^="keep-"]');
    const pair = [added(UUID.add), added(UUID.twin)];
    const left = async () => (await Promise.all(pair.map(onMap))).filter(Boolean).length;
    await page.click('[data-arm^="keep-"] >> nth=0');
    const asks = await confirm(page);
    const gone = await away(page, rowOf(it.key));
    done(
      "doublon: merged, one camera left",
      gone && (await left()) === 1 && /quittera la carte/.test(asks),
      asks,
    );
    done(
      "doublon: said, and still said once the next row is open",
      /gardée, l’autre supprimée/.test(await saidWhat(page)),
      await saidWhat(page),
    );
    await openGesture(page, "merge");
    await page.click(arm("reverse"));
    await confirm(page);
    await says(page, /rétabli|défait/);
    done(
      "doublon: undone from « changements », both back",
      (await left()) === 2,
      await saidWhat(page),
    );
  }

  // --- « supprimer la caméra », then « remettre »: from any sheet, both of a duplicate -------
  {
    const it = await lineOf("cara", CAM.m1.id);
    const sheetOf = (camera) => h.api("bob", "GET", `/api/camera?camera=${camera}`);
    const before = JSON.stringify(await sheetOf(CAM.m1.id));
    await page.goto(`${h.APP}revue?vue=changements&ligne=${q(it.key)}`);
    await page.click(arm("delete-camera"));
    await says(page, /caméra supprimée/);
    done(
      "supprimer la caméra: one click, no question, off the map; its line offers to put it back",
      !(await onMap(CAM.m1.id)) &&
        (await page.$(hook("suivi.confirm"))) === null &&
        (await there(page, arm("put-back"))) &&
        (await page.$('[data-arm="undo"], [data-arm="delete-camera"]')) === null,
      await saidWhat(page),
    );
    const other = (await page.$$eval(".rw", (r) => r.map((x) => x.dataset.row))).find(
      (k) => k !== it.key,
    );
    await page.click(rowOf(other));
    await drawn(page, other);
    done(
      "« pour le défaire » leaves with its row",
      (await saidWhat(page)) === "" && (await page.$(hook("suivi.to-undo"))) === null,
      await saidWhat(page),
    );
    await openGesture(page, "hide");
    const sheet = await text(page, hook("suivi.sheet"));
    done(
      "a deleted camera: its name, by whom, what it bore, where it came from",
      /supprimée par vous, aujourd’hui/.test(sheet) &&
        /ce qu’elle portait/.test(sheet) &&
        /OpenStreetMap, où elle reste/.test(sheet),
      sheet.slice(0, 200),
    );
    const v = await axe(page);
    done("a deleted camera: axe", v.length === 0, v.slice(0, 4).join("; "));
    await page.screenshot({ path: join(OUT, "supprimee-wide-clair.png") });
    await page.click(arm("put-back"));
    await says(page, /revenue sur la carte/);
    done(
      "remettre la caméra: as it was, to the letter",
      JSON.stringify(await sheetOf(CAM.m1.id)) === before,
    );
    // Why it went: as wrong at once, someone's request in one more press, on the line that says
    // it is done; both ways; and one someone asked for never comes back in one press.
    const OTHER = hook("suivi.other");
    const kept = () =>
      /asked|wrong/.exec(
        String(h.sql(`SELECT why FROM hidden_cameras WHERE camera_id = '${CAM.m1.id}'`)),
      )?.[0];
    await page.goto(`${h.APP}revue?vue=changements&ligne=${q(it.key)}`);
    await page.click(arm("delete-camera"));
    await says(page, /caméra supprimée/);
    const offered = [await saidWhat(page), kept()];
    await page.waitForTimeout(700);
    await page.click(OTHER);
    await says(page, /raison\s?: à la demande de quelqu’un/);
    done(
      "supprimer la caméra: wrong at once, « à la demande de quelqu’un » in one more press",
      /à la demande de quelqu’un/.test(offered[0]) &&
        offered[1] === "wrong" &&
        kept() === "asked" &&
        /fausse ou en double/.test(await text(page, OTHER)) &&
        /à la demande de quelqu’un/.test(await text(page, hook("suivi.sheet"))),
      `${offered} -> ${kept()} ${await saidWhat(page)}`,
    );
    await page.screenshot({ path: join(OUT, "raison-dite-wide-clair.png") });
    await openGesture(page, "hide");
    const asked = await text(page, hook("suivi.sheet"));
    await page.screenshot({ path: join(OUT, "raison-demande-wide-clair.png") });
    await page.click(arm("put-back"));
    await page.waitForSelector(hook("suivi.confirm"));
    const question = await text(page, hook("suivi.confirm"));
    await page.screenshot({ path: join(OUT, "raison-question-wide-clair.png") });
    done(
      "one someone asked to take off: its sheet says so, and « remettre » asks first",
      /raison/.test(asked) &&
        /à la demande de quelqu’un/.test(asked) &&
        /Quelqu’un a demandé/.test(question) &&
        !(await onMap(CAM.m1.id)),
      `${asked.slice(0, 160)} | ${question}`,
    );
    const w = await axe(page);
    done("one someone asked to take off: axe", w.length === 0, w.slice(0, 4).join("; "));
    await page.click(hook("suivi.confirm.no"));
    await page.waitForTimeout(700);
    await page.click(arm("why"));
    await says(page, /raison\s?: fausse ou en double/);
    const turned = kept();
    await there(page, arm("put-back"));
    await page.waitForTimeout(700);
    await page.click(arm("put-back"));
    await says(page, /revenue sur la carte/);
    done(
      "the reason changed back from the sheet: wrong again, put back in one press",
      turned === "wrong" && (await onMap(CAM.m1.id)),
      turned,
    );
    const pair = await itemOf("duplicate");
    const both = pair.key.replace("duplicate:", "").split("|");
    await page.goto(`${h.APP}revue?ligne=${q(pair.key)}`);
    await page.click(arm("delete-camera"));
    await away(page, rowOf(pair.key));
    done(
      "doublon: « supprimer les deux », both off",
      (await saidWhat(page)).startsWith("2 caméras supprimées") &&
        !(await onMap(both[0])) &&
        !(await onMap(both[1])),
      await saidWhat(page),
    );
    for (let i = 0; i < 2; i++) {
      await openGesture(page, "hide");
      await page.click(arm("put-back"));
      await says(page, /revenue sur la carte/);
    }
    done(
      "doublon: both put back, to decide again",
      (await onMap(both[0])) && (await onMap(both[1])) && !!(await itemOf("duplicate")),
    );
  }

  // --- someone else decided meanwhile; the session ended; the API down -------------------
  {
    const it = await itemOf("disagreement");
    await page.goto(`${h.APP}revue?ligne=${q(it.key)}`);
    await page.waitForSelector(rowOf(it.key));
    await page.waitForSelector(arm("settle-1"));
    await page.click(arm("settle-1"));
    // Another answer kept by the reviewer between the question and « confirmer ».
    const whole = await h.api("rvw", "GET", `/api/review/suivi/item?key=${q(it.key)}`);
    const keeps = [...JSON.stringify(whole).matchAll(/"keep":\s*"([^"]+)"/g)].map((m) => m[1]);
    await page.route("**/api/review/suivi/settle", async (r) => {
      const body = r.request().postDataJSON();
      await h.api("rvw", "POST", "/api/review/suivi/settle", {
        ...body,
        keep: keeps.find((k) => k !== body.keep && k !== "base"),
      });
      await r.continue();
    });
    await page.click(hook("suivi.confirm.yes"));
    await until(
      page,
      (s) => document.querySelector(s)?.textContent.trim() !== "",
      hook("suivi.say"),
    );
    await says(page, /entre-temps|déjà tranchée/);
    await page.waitForTimeout(800);
    const told = await saidWhat(page);
    done(
      "a line decided meanwhile: said, and the list read again",
      /entre-temps|déjà tranchée/.test(told) && (await page.$(rowOf(it.key))) === null,
      told,
    );
    const lost = await h.api("rvw", "GET", "/api/review/suivi/watch");
    done("… and off the list for both", !lost.items.some((i) => i.key === it.key));

    await page.goto(`${h.APP}revue?ligne=${q(it.key)}`);
    // The sheet's, once read: the list says « lecture » in the same words first.
    const at = `${hook("suivi.sheet")} ${hook("suivi.state")}`;
    await until(page, (x) => /entre-temps/.test(document.querySelector(x)?.textContent), at);
    const state = await text(page, at).catch(() => "none");
    done("an address of a line already decided says so", /tranchée entre-temps/.test(state), state);

    await page.route("**/api/review/suivi/watch", (r) => r.fulfill({ status: 500, body: "" }));
    await page.goto(`${h.APP}revue`);
    await page.waitForSelector(hook("suivi.retry"), { timeout: 20000 });
    const rows = (await page.$$(".rw")).length;
    await page.unroute("**/api/review/suivi/watch");
    await page.click(hook("suivi.retry"));
    done(
      "API down: said, nothing invented; « réessayer » reads the list",
      rows === 0 && (await there(page, ".rw")),
    );

    const removal = await itemOf("removal");
    await page.goto(`${h.APP}revue?ligne=${q(removal.key)}`);
    await page.waitForSelector(rowOf(removal.key));
    await page.waitForSelector(arm("keep"));
    await page.route("**/api/review/suivi/removal", (r) =>
      r.fulfill({ status: 401, json: { error: "privileged" } }),
    );
    await page.click(arm("keep"));
    await page.waitForSelector(hook("suivi.signin.form"));
    const why = await text(page, hook("suivi.signin"));
    done(
      "the session ended mid-gesture: said, the way in shown",
      /session a pris fin/.test(why),
      why.slice(0, 80),
    );
    await page.unrouteAll();
    const form = hook("suivi.signin.form");
    const refused = async (name) => {
      await page.fill(`${form} input[autocomplete="username"]`, name);
      await page.fill(`${form} input[autocomplete="current-password"]`, "not the password");
      await Promise.all([
        page.waitForResponse("**/api/review/session"),
        page.keyboard.press("Enter"),
      ]);
      await page.waitForTimeout(300);
      return text(page, `${form} [role="alert"]`);
    };
    const [known, nobody] = [await refused("rev"), await refused("personne-ici")];
    done(
      "sign-in: a refusal in words, the same whichever is wrong",
      known !== "" && known === nobody,
      `${known} | ${nobody}`,
    );
    const v = await axe(page);
    done("sign-in: axe", v.length === 0, v.slice(0, 4).join("; "));
    await page.screenshot({ path: join(OUT, "entree.png") });
    await page.fill(`${form} input[autocomplete="username"]`, "rev");
    await page.fill(`${form} input[autocomplete="current-password"]`, BENCH_PASSWORD);
    await page.keyboard.press("Enter");
    done("sign-in: back where she was", await there(page, arm("keep"), 20000), page.url());
  }

  // --- « comptes »: limited, swept, put back; « réglages »: the password -----------------
  {
    await page.click(hook("suivi.tab.accounts"));
    await page.waitForSelector(".rw");
    await page.fill(hook("suivi.accounts.search"), "ana");
    await until(page, () => document.querySelectorAll(".rw").length === 1);
    done(
      "comptes: the search leaves the focus in its field",
      (await focus(page)) === "suivi.accounts.search",
    );
    await page.click(".rw");
    await page.waitForSelector(arm("access"));
    await page.click(arm("access"));
    done(
      "comptes: the limit's field takes the focus",
      (await focus(page)) === "suivi.limit.value",
      await focus(page),
    );
    await page.fill(hook("suivi.limit.value"), "5");
    await page.click(arm("limit"));
    await confirm(page);
    const why = await says(page, /5 par jour/);
    const ana = async () => {
      const got = await h.api("rev", "GET", "/api/review/suivi/accounts?q=ana");
      return [...got.active.accounts, ...got.others.accounts].find((a) => a.pseudonym === "ana");
    };
    done("comptes: limited to 5 a day", why === "" && (await ana()).daily_limit === 5, why);
    await page.click(arm("sweep_all"));
    await page.waitForSelector(`${hook("suivi.reauth")}[open]`);
    await page.fill("#review-reauth-password", "not the password");
    await page.keyboard.press("Enter");
    await until(
      page,
      () => /faux/.test(document.querySelector("#review-reauth [role=alert]")?.textContent),
      null,
    );
    const kept = await text(page, "#review-reauth-title");
    done(
      "comptes: a wrong password is said in the window, which keeps the gesture",
      /annuler tous ses changements/.test(kept) && (await ana()).published > 0,
      kept,
    );
    const asks = await prove(page);
    const did = await says(page, /annulé/);
    const swept = await ana();
    done(
      "comptes: « annuler tous ses changements » says how many, asks the password, and does",
      /\| Les? \d* ?changements? d’ana/.test(asks) && swept.published === 0,
      `${asks} ; ${swept.published} left ; ${did}`,
    );
    // Another account opened before the answer: nothing of the first is written on it.
    await page.route("**/api/review/suivi/limit", async (r) => {
      await new Promise((ok) => setTimeout(ok, 1500));
      await r.continue();
    });
    await page.fill(hook("suivi.accounts.search"), "");
    await until(page, () => document.querySelectorAll(".rw").length > 2);
    const row = (name) => page.locator(".rw").filter({ hasText: new RegExp(`^${name}`) });
    await row("ana").first().click();
    await page.click(arm("access"));
    await page.fill(hook("suivi.limit.value"), "7");
    await page.click(arm("limit"));
    await page.click(hook("suivi.confirm.yes"));
    await row("cara").first().click();
    await page.click(arm("access"));
    const told = await says(page, /ana.*7 par jour/);
    const hers = await page.inputValue(hook("suivi.limit.value"));
    done(
      "comptes: an answer late says its own account, and leaves the one open alone",
      told === "" && hers === "" && (await ana()).daily_limit === 7,
      `${told} « ${hers} »`,
    );
    await page.unrouteAll();
    await row("ana").first().click();
    // The sheet read again slowly: what the server took already stands in the page.
    const lag = (u) => u.pathname.endsWith("/suivi/account");
    await page.route(lag, async (r) => {
      await new Promise((ok) => setTimeout(ok, 3000));
      await r.continue().catch(() => {});
    });
    await page.click(arm("role"));
    await page.click(arm("role:reviewer"));
    const role = await prove(page);
    done(
      "comptes: a role asks the password, though it was just given: whose, and what it opens",
      /changer le rôle d’ana \| ana aura accès/.test(role),
      role,
    );
    await says(page, /relecteur/);
    await page.click(arm("role"));
    await page.click(arm("role:contributor"));
    const backAsked = await there(page, `${hook("suivi.reauth")}[open]`, 1500);
    if (backAsked) {
      await prove(page);
      await says(page, /contributeur/);
    }
    done(
      "comptes: a role given, then taken back at once on a slow network: no press is lost",
      backAsked && (await ana()).role === "contributor",
      (await ana()).role,
    );
    await page.unroute(lag);
    await openGesture(page, "sweep");
    await page.click(arm("reverse"));
    await confirm(page);
    await prove(page);
    await says(page, /rétabli/);
    const again = (await ana()).published;
    done(
      "comptes: and all of it comes back from « changements »",
      again > 1 && asks.includes(String(again)),
      String(again),
    );

    await page.click(hook("suivi.tab.settings"));
    await page.waitForSelector("[data-setting]");
    let first = true;
    await page.route("**/api/review/suivi/settings", (r) => {
      if (r.request().method() !== "POST" || !first) return r.continue();
      first = false;
      return r.fulfill({ status: 403, json: { error: "reauth" } });
    });
    // The files: a password each time, a French CSV, as many lines as the map has cameras.
    const files = {};
    for (const f of ["cameras:CSV", "cameras:GeoJSON", "contributions:CSV", "statistics:CSV"]) {
      await page.click(arm(`export:${f}`));
      const [got] = await Promise.all([page.waitForEvent("download"), prove(page)]);
      files[f] = { name: got.suggestedFilename(), text: readFileSync(await got.path(), "utf8") };
      await says(page, /téléchargé/);
    }
    const { exports } = await h.api("rev", "GET", "/api/review/suivi/settings");
    const lines = (f) => files[f].text.trim().split("\r\n").length - 1;
    done(
      "réglages: four files, each after the password, their lines the map's",
      lines("cameras:CSV") === exports.cameras &&
        JSON.parse(files["cameras:GeoJSON"].text).features.length === exports.cameras &&
        lines("contributions:CSV") === exports.contributions &&
        lines("statistics:CSV") > 0,
      Object.values(files)
        .map((f) => f.name)
        .join(),
    );
    const sent = [];
    for (const f of ["cameras.csv", "cameras.geojson", "contributions.csv", "statistics.csv"])
      sent.push({ f, ...(await answered(f)) });
    done(
      "réglages: a file is written whole before it leaves, its length announced",
      sent.every((x) => x.lines > 1 && x.said === x.bytes),
      sent.map((x) => `${x.f} ${x.lines} lines, ${x.bytes} of ${x.said}`).join("; "),
    );
    // A slow file: another gesture is made meanwhile, another file waits for it.
    const EXPORT = "**/api/review/suivi/export*";
    let free;
    const slow = new Promise((ok) => {
      free = ok;
    });
    await page.route(EXPORT, async (r) => {
      if (r.request().headers()["x-proof"]) await slow;
      await r.continue().catch(() => {});
    });
    await page.click(arm("export:cameras:CSV"));
    await prove(page);
    await page.click(arm("export:statistics:CSV"));
    const wait = await says(page, /un geste à la fois.*caméras/);
    await page.click(hook("suivi.tab.accounts"));
    await page.waitForSelector(".rw");
    const still = await saidWhat(page);
    await row("ana").first().click();
    await page.click(arm("access"));
    await page.fill(hook("suivi.limit.value"), "9");
    await page.click(arm("limit"));
    await confirm(page);
    const other = await says(page, /ana.*9 par jour/);
    const [late] = await Promise.all([page.waitForEvent("download"), free()]);
    done(
      "an export on its way stops no other gesture, only another file",
      wait === "" &&
        /en cours…$/.test(still) &&
        other === "" &&
        (await ana()).daily_limit === 9 &&
        /cameras/.test(late.suggestedFilename()) &&
        /9 par jour/.test(await saidWhat(page)),
      `${wait} | ${still} | ${other} | ${await saidWhat(page)}`,
    );
    await page.unroute(EXPORT);
    // To 0 and from 0: as blocking and unblocking.
    for (const [cap, title] of [
      ["0", /limiter ana à 0 par jour/],
      ["", /débloquer ana \| ana pourra de nouveau contribuer/],
    ]) {
      await page.click(arm("access"));
      await page.fill(hook("suivi.limit.value"), cap);
      await page.click(arm("limit"));
      const asked = await prove(page);
      await says(page, cap ? /0 par jour/ : /sans limite/);
      done(
        `comptes: a limit ${cap ? "set to" : "lifted from"} 0 asks the password`,
        title.test(asked) && (await ana()).daily_limit === (cap ? 0 : null),
        asked,
      );
    }
    await page.click(hook("suivi.tab.settings"));
    await page.waitForSelector("[data-setting]");
    await page.click(arm("no:signups_open"));
    const closing = await confirm(page);
    const dialog = `${hook("suivi.reauth")}[open]`;
    done(
      "réglages: closing says what it closes, then asks the password",
      /compte/.test(closing) && (await there(page, dialog)),
      closing,
    );
    await page.keyboard.press("Escape");
    await away(page, dialog);
    const open_ = async () =>
      (await h.api("rev", "GET", "/api/review/suivi/settings")).switches.signups_open;
    done("réglages: Escape cancels, nothing changed", await open_());
    await page.click(arm("no:signups_open"));
    await confirm(page);
    await until(
      page,
      (s) => document.querySelector(s)?.getAttribute("aria-pressed") === "true",
      arm("no:signups_open"),
    );
    done("réglages: confirmed, closed", !(await open_()));
    await page.click(arm("yes:signups_open"));
    await until(
      page,
      (s) => document.querySelector(s)?.getAttribute("aria-pressed") === "true",
      arm("yes:signups_open"),
    );
    done("réglages: opened again, without a question", await open_());
    const field = '[data-setting="duplicate_m"] input';
    const was = await page.inputValue(field);
    await page.fill(field, "9999");
    await page.keyboard.press("Tab");
    const bounds = await says(page, /de \d+ à \d+/);
    done(
      "réglages: a number out of bounds is refused, with its bounds",
      bounds === "" &&
        (await h.api("rev", "GET", "/api/review/suivi/settings")).thresholds.duplicate_m ===
          Number(was),
      await saidWhat(page),
    );
  }
  await context.close();

  // --- a phone: the sheet covers the list ------------------------------------------------
  {
    const p = await open(browsers, "phone", "sombre", "rev");
    await p.page.waitForSelector(".rw");
    const keys = await p.page.$$eval(".rw", (r) => r.map((x) => x.dataset.row));
    const seen = (sel) => p.page.$eval(sel, (e) => e.checkVisibility({ visibilityProperty: true }));
    await p.page.tap(rowOf(keys[0]));
    await drawn(p.page, keys[0]);
    done(
      "phone: the sheet replaces the list",
      (await seen(hook("suivi.sheet"))) &&
        !(await seen(hook("suivi.list"))) &&
        (await focus(p.page)) === "suivi.sheet.h2",
      await focus(p.page),
    );
    await p.page.tap(hook("suivi.next"));
    await drawn(p.page, keys[1]);
    await p.page.goBack();
    await until(
      p.page,
      (s) => document.querySelector(s).checkVisibility({ visibilityProperty: true }),
      hook("suivi.list"),
    );
    done(
      "phone: Back returns to the list, on the row left",
      (await focus(p.page)) === keys[1] && !p.page.url().includes("ligne="),
      `${await focus(p.page)} ${p.page.url()}`,
    );
    await p.page.tap(rowOf(keys[0]));
    await p.page.tap(hook("suivi.back"));
    await until(
      p.page,
      (s) => document.querySelector(s).checkVisibility({ visibilityProperty: true }),
      hook("suivi.list"),
    );
    done("phone: « ← à trancher » too", (await focus(p.page)) === keys[0], await focus(p.page));
    const small = await p.page.$$eval(".su button, .su a, .su select", (b) =>
      b
        .filter((e) => e.checkVisibility({ visibilityProperty: true }) && !e.closest("p"))
        .map((e) => [
          e.textContent.trim().slice(0, 20),
          Math.round(e.getBoundingClientRect().height),
        ])
        .filter(([, px]) => px < 44),
    );
    done("phone: every control at least 44 px high", small.length === 0, JSON.stringify(small));
    // Every tab in sight, on two rows at most.
    for (const width of [390, 320]) {
      await p.page.setViewportSize({ width, height: 700 });
      // Counts as wide as they get.
      await p.page.$$eval('[data-go^="suivi.tab."] i', (b) => {
        for (const e of b) e.textContent = "449";
      });
      const bar = await p.page.$$eval('[data-go^="suivi.tab."]', (b) =>
        b
          .map((e) => e.getBoundingClientRect())
          .map((r) => [r.left, r.right, r.top].map(Math.round)),
      );
      done(
        `phone, ${width} px: every tab in sight, on two rows`,
        bar.every(([l, r]) => l >= 0 && r <= width) && new Set(bar.map((x) => x[2])).size === 2,
        JSON.stringify(bar),
      );
    }
    // The password dialog keeps its margins on the narrowest screen.
    await p.page.goto(`${h.APP}revue?vue=reglages`);
    await p.page.setViewportSize({ width: 320, height: 568 });
    await p.page.route("**/api/review/suivi/settings", (r) =>
      r.request().method() === "POST"
        ? r.fulfill({ status: 403, json: { error: "reauth" } })
        : r.continue(),
    );
    await p.page.tap(arm("no:names_hold"));
    await confirm(p.page);
    await there(p.page, `${hook("suivi.reauth")}[open]`);
    const room = await p.page.$eval(hook("suivi.reauth"), (d) => {
      const box = d.getBoundingClientRect();
      return [...d.querySelectorAll("h2, p, input, button")]
        .filter((e) => !e.hidden)
        .map((e) => Math.round(Math.min(box.right, innerWidth) - e.getBoundingClientRect().right))
        .concat(Math.round(box.left), Math.round(innerWidth - box.right));
    });
    done("at 320 px: the password dialog keeps its margins", Math.min(...room) >= 16, room.join());
    const drawnBox = await p.page.$eval(hook("suivi.reauth"), (d) => {
      const yes = getComputedStyle(d.querySelector("[type=submit]"));
      const no = getComputedStyle(d.querySelector(".xx"));
      const last = d.querySelector(".acs").getBoundingClientRect().bottom;
      return {
        under: Math.round(d.getBoundingClientRect().bottom - last),
        filled: yes.backgroundColor === getComputedStyle(d.querySelector("input")).borderColor,
        family: yes.textTransform === "uppercase" && no.width === "44px" && no.height === "44px",
      };
    });
    done(
      "the password dialog is no taller than what it holds, its buttons the page's own",
      drawnBox.under <= 40 && drawnBox.filled && drawnBox.family,
      JSON.stringify(drawnBox),
    );
    await p.context.close();
  }

  // --- a double press: the first one acts, the next row's button under it does not ---------
  h.resetContributions();
  {
    const rows = {
      op: "Un",
      n1: "Deux",
      dir: "Trois",
      rj: "Quatre",
      m1: "Cinq",
      ht: "Six",
      e1: "Sept",
    };
    // (a rename takes the points, and a change of hers on the camera)
    h.givePoints("ana", 400);
    for (const [k, n] of Object.entries(rows)) {
      await send("ana", { kind: "height", camera: CAM[k].id, answer: "first" });
      await send("ana", { kind: "name", camera: CAM[k].id, answer: `Jean ${n}` });
    }
    const off = () =>
      Number(/\n\s*(\d+)\n/.exec(String(h.sql("SELECT count(*) FROM hidden_cameras")))[1]);
    const DELETE = arm("delete-camera");
    for (const [device, gaps] of [
      ["wide", [80, 400]],
      ["phone", [150, 400]],
    ]) {
      const p = await open(browsers, device, "sombre", "rev");
      for (const [i, gap] of gaps.entries()) {
        const before = off();
        await p.page.goto(`${h.APP}revue?ligne=${q((await itemOf("name")).key)}`);
        await p.page.waitForSelector(DELETE);
        await p.page.locator(DELETE).scrollIntoViewIfNeeded();
        const b = await p.page.locator(DELETE).boundingBox();
        const [x, y] = [b.x + b.width / 2, b.y + b.height / 2];
        // The mouse's as two single clicks, then as a double one's second (its count is 2).
        const press = (n) =>
          device === "phone"
            ? p.page.touchscreen.tap(x, y)
            : p.page.mouse.click(x, y, { clickCount: i % 2 ? 1 : n });
        await press(1);
        await p.page.waitForTimeout(gap);
        await press(2);
        await says(p.page, /caméra supprimée/);
        await p.page.waitForTimeout(1500);
        const f = await focus(p.page);
        done(
          `${device}: two presses ${gap} ms apart delete one camera, the focus on the next row`,
          off() === before + 1 && f === "suivi.sheet.h2",
          `${off() - before} deleted, focus ${f}`,
        );
      }
      // Pressed as soon as the next row stands there: nothing; a moment after: it answers.
      if (device === "wide") {
        const before = off();
        const face = () => p.page.$eval(DELETE, (e) => getComputedStyle(e).color + e.outerHTML);
        // In the page itself: the press falls in the very frame the next row stands there.
        const [look, wait] = await p.page.evaluate(
          (del) =>
            new Promise((ok) => {
              const row = () => document.querySelector(".rw.on")?.dataset.row;
              const was = row();
              document.querySelector(del).click();
              const look = () => {
                const b = document.querySelector(del);
                if (!b || row() === was) return requestAnimationFrame(look);
                const face = getComputedStyle(b).color + b.outerHTML;
                const t = performance.now();
                b.click();
                setTimeout(() => ok([face, performance.now() - t]), 500);
              };
              look();
            }),
          DELETE,
        );
        const early = off() - before;
        await p.page.waitForTimeout(Math.max(0, 900 - wait));
        const same = look === (await face());
        await p.page.click(DELETE);
        await says(p.page, /caméra supprimée/);
        await p.page.waitForTimeout(500);
        done(
          "the next row's buttons rest a moment, unseen, then answer",
          early === 1 && same && off() === before + 2,
          `${early} then ${off() - before}, same look ${same}`,
        );
      }
      await p.context.close();
    }
  }

  // --- where the focus ends, wherever a second press falls -----------------------------------
  h.sql(
    "INSERT INTO accounts (pseudonym, password_hash, role, created_month)" +
      " VALUES ('partante', 'none', 'contributor', date_trunc('month', current_date))",
  );
  for (const device of ["wide", "phone"]) {
    h.resetContributions();
    h.givePoints("ana", 400);
    for (const [k, n] of [
      ["op", "Un"],
      ["n1", "Deux"],
      ["dir", "Trois"],
      ["rj", "Quatre"],
      ["m1", "Cinq"],
      ["ht", "Six"],
    ]) {
      await send("ana", { kind: "height", camera: CAM[k].id, answer: "first" });
      await send("ana", { kind: "name", camera: CAM[k].id, answer: `Jean ${n}` });
    }
    const { page, context } = await open(browsers, device, "clair", "rev");
    const press = (x, y) =>
      device === "phone" ? page.touchscreen.tap(x, y) : page.mouse.click(x, y);
    const middle = async (sel) => {
      const b = await page.locator(sel).first().boundingBox();
      return [b.x + b.width / 2, b.y + b.height / 2];
    };
    const named = async () => {
      await page.goto(`${h.APP}revue?ligne=${q((await itemOf("name")).key)}`);
      await page.waitForSelector(arm("delete-camera"));
      await page.locator(arm("delete-camera")).scrollIntoViewIfNeeded();
    };
    // On the page itself, beside every button: the row that opened is shorter than the last.
    const seen = [];
    for (const gap of [40, 250, 450]) {
      await named();
      await press(...(await middle(arm("delete-camera"))));
      await page.waitForTimeout(gap);
      const [x, y] = await page.evaluate(() => {
        for (let y = innerHeight - 8; y > 0; y -= 6)
          for (let x = 6; x < innerWidth; x += 24)
            if (!document.elementFromPoint(x, y)?.closest("a, button, input, select, canvas"))
              return [x, y];
        return [2, 2];
      });
      await press(x, y);
      await says(page, /caméra supprimée/);
      seen.push(await focus(page));
    }
    done(
      `${device}: a second press beside the buttons leaves the focus on the next row's title`,
      seen.every((f) => f === "suivi.sheet.h2"),
      seen.join(", "),
    );
    // On what a question opened: beside « confirmer ».
    await named();
    await press(...(await middle(arm("refuse"))));
    await page.waitForSelector(hook("suivi.confirm.yes"));
    await press(...(await middle(`${hook("suivi.confirm")} p`)));
    await page.waitForTimeout(200);
    const asked = await focus(page);
    done(
      `${device}: a second press beside « confirmer » leaves the focus on it`,
      asked === "suivi.confirm.yes",
      asked,
    );
    // On « pour le défaire », in the very moment it opens: nothing; a moment after, it leads.
    await named();
    await page.click(arm("delete-camera"));
    await page.waitForSelector(hook("suivi.to-undo"));
    await press(...(await middle(hook("suivi.to-undo"))));
    await page.waitForTimeout(1200);
    const [stays, at] = [!/vue=changements/.test(page.url()), await focus(page)];
    if (stays) await press(...(await middle(hook("suivi.to-undo"))));
    const led = await page.waitForURL(/vue=changements/, { timeout: 5000 }).then(
      () => true,
      () => false,
    );
    done(
      `${device}: « pour le défaire » rests a moment as it opens, then leads to the line`,
      stays && at === "suivi.sheet.h2" && led,
      `stays ${stays}, focus ${at}, then led ${led}`,
    );
    if (device === "phone") {
      await page.goto(`${h.APP}revue?vue=comptes`);
      await page.fill(hook("suivi.accounts.search"), "partante");
      await page.waitForFunction(() => document.querySelectorAll(".rw").length === 1);
      await page.tap(".rw");
      await page.tap(arm("delete"));
      await prove(page);
      await says(page, /supprimé/);
      const f = await focus(page);
      done("phone: an account deleted, the focus on what says so", f === "suivi.say", f);
    }
    await context.close();
  }

  // --- a camera the build left out since it was deleted ------------------------------------
  h.resetContributions();
  {
    const cam = CAM.op.id;
    const p = await open(browsers, "phone", "clair", "rev");
    const name = (await h.api("bob", "GET", `/api/camera?camera=${cam}`)).name;
    const { gesture } = await h.api("rev", "POST", "/api/review/suivi/delete", { cameras: [cam] });
    h.sql(
      `CREATE TABLE left_out AS SELECT * FROM cameras WHERE camera_id = '${cam}';` +
        ` DELETE FROM cameras WHERE camera_id = '${cam}';` +
        " UPDATE hidden_cameras SET applied_build = 'next'",
    );
    try {
      await p.page.goto(`${h.APP}revue?vue=changements&ligne=${gesture}`);
      await p.page.waitForSelector(arm("put-back"));
      const sheet = await text(p.page, hook("suivi.sheet"));
      await p.page.screenshot({ path: join(OUT, "supprimee-hors-donnees-phone-clair.png") });
      const v = await axe(p.page);
      await p.page.tap(arm("put-back"));
      const told = await says(p.page, /reviendra avec les prochaines données/);
      done(
        "a deleted camera a build left out: its name still, and it says when it comes back",
        sheet.includes(name) && /prochaines données/.test(sheet) && told === "" && v.length === 0,
        `${told} ${v.join("; ")} ${sheet.slice(0, 160)}`,
      );
    } finally {
      h.sql("INSERT INTO cameras SELECT * FROM left_out; DROP TABLE left_out");
    }
    await p.context.close();
  }
  h.resetContributions();
  for (const device of ["wide", "phone"]) {
    const p = await open(browsers, device, "clair", "rev");
    await p.page.waitForSelector(hook("suivi.state"));
    // « chargement… » is said there first.
    await p.page.waitForFunction(
      (s) => !document.querySelector(s)?.textContent.includes("chargement"),
      `${hook("suivi.list")} ${hook("suivi.state")}`,
    );
    const none = await text(p.page, `${hook("suivi.list")} ${hook("suivi.state")}`);
    const v = await axe(p.page);
    done(
      `nothing to decide, ${device}: said, no sheet left open, axe`,
      none === "Rien à trancher." &&
        v.length === 0 &&
        (await p.page.$(hook("suivi.sheet.h2"))) === null,
      `${none} ${v.join("; ")}`,
    );
    await p.page.screenshot({ path: join(OUT, `rien-${device}.png`) });
    await p.context.close();
  }
  // --- « statistiques »: the screen's numbers are the database's ---------------------------
  for (const device of ["wide", "phone"]) {
    seedCounters();
    const { context, page } = await open(browsers, device, "clair", "rev", "?vue=statistiques");
    const kpi = () => text(page, `${hook("suivi.stats.kpis")} > div:first-child b`);
    const settled = () =>
      until(
        page,
        (s) => document.querySelector(s)?.getAttribute("aria-busy") === "false",
        hook("suivi.stats"),
      );
    for (const period of ["24h", "7d", "13m", "30d"]) {
      await page.click(hook(`suivi.period.${period}`));
      await settled();
      const [shown, counted] = [digits(await kpi()), recount(period)];
      done(
        `${device} statistics ${period}: the openings are the database's`,
        shown === counted,
        `${shown} for ${counted}`,
      );
      const step = digits(await text(page, ".su .sl9 section:first-child li:first-child b"));
      done(
        `${device} statistics ${period}: « carte ouverte » is the database's`,
        step === opened(period),
        `${step} for ${opened(period)}`,
      );
      // Every figure of a split is a ten or « moins de 10 »; « carte ouverte » and « ajouts
      // reçus » are totals.
      const split = await page.$$eval(".su .sl9 section", (all) =>
        all.flatMap((s, k) =>
          [...s.querySelectorAll("li b")]
            .filter((_, i) => k > 0 || i === 1 || i === 2)
            .map((b) => b.textContent),
        ),
      );
      const odd = split.filter((n) => !/moins de/.test(n) && digits(n) % 10 !== 0);
      const told = (await text(page, hook("suivi.stats"))).split("arrondi à la dizaine").length;
      done(
        `${device} statistics ${period}: every split to the ten, said once`,
        split.length > 0 && odd.length === 0 && told === 2,
        `${odd.join()} of ${split.length}, said ${told - 1}`,
      );
      const why = [await overflow(page), ...(await axe(page)).slice(0, 3)].filter(Boolean);
      done(
        `${device} statistics ${period}: no sideways scroll, axe`,
        why.length === 0,
        why.join("; "),
      );
      await page.screenshot({ path: join(OUT, `stats-${period}-${device}.png`) });
    }
    const ofToday = Number(
      String(
        h.sql(`SELECT 'R=' || coalesce(sum(n), 0) FROM site_counters_hour WHERE counter = 'map'
        AND (at AT TIME ZONE 'Europe/Paris')::date = ${PARIS_TODAY}`),
      ).match(/R=(\d+)/)[1],
    );
    const chart = page.locator(hook("suivi.chart.map"));
    const box = await chart.boundingBox();
    const at = { x: box.width - 3, y: box.height / 2 };
    // A finger presses, a pointer goes over.
    if (device === "phone") await chart.tap({ position: at });
    else await chart.hover({ position: at });
    await page.waitForSelector(hook("suivi.tip"));
    const bubble = await text(page, hook("suivi.tip"));
    done(
      `${device} statistics: the last bar's bubble says today's`,
      digits(bubble.split("ouverture")[0]) === ofToday,
      `${bubble} for ${ofToday}`,
    );
    const outside = await page.$eval(hook("suivi.tip"), (e) => {
      const r = e.getBoundingClientRect();
      return r.left < 0 || r.right > innerWidth;
    });
    done(`${device} statistics: the bubble stays on the screen`, !outside, "");
    await page.screenshot({ path: join(OUT, `stats-bulle-${device}.png`) });
    await chart.focus();
    await page.keyboard.press("Home");
    const first = await text(page, hook("suivi.tip"));
    await page.keyboard.press("ArrowRight");
    const second = await text(page, hook("suivi.tip"));
    await page.keyboard.press("Escape");
    const gone = await away(page, hook("suivi.tip"), 2000);
    done(
      `${device} statistics: the arrows go from bar to bar, Escape closes`,
      first !== second && gone,
      `${first} / ${second}`,
    );
    await page.click(hook("suivi.stats.table"));
    const rows = await page.$$eval(`${hook("suivi.stats.rows")} tbody tr`, (all) =>
      all.map((r) => r.querySelector("td").textContent),
    );
    const sum = rows.reduce((n, r) => n + digits(r), 0);
    done(
      `${device} statistics: the table holds the 30 days, their sum the figure`,
      rows.length === 30 && sum === recount("30d") && digits(rows[0]) === ofToday,
      `${rows.length} rows, ${sum}`,
    );
    const v = await axe(page);
    done(
      `${device} statistics: the table, axe, no sideways scroll`,
      v.length === 0 && (await overflow(page)) === "",
      v.slice(0, 3).join("; "),
    );
    await page.screenshot({ path: join(OUT, `stats-tableau-${device}.png`) });
    await page.click(hook("suivi.stats.table"));

    // Another period asked: the figures shown are never read under its button.
    const opacity = () =>
      page.$$eval(".su .kp9, .su .gg9", (all) =>
        all.map((e) => Number(getComputedStyle(e).opacity)),
      );
    const late = "**/api/review/stats?period=7d";
    let release = () => {};
    await page.route(late, async (r) => {
      await new Promise((go) => {
        release = go;
      });
      await r.continue();
    });
    await page.click(hook("suivi.period.7d"));
    await page.waitForTimeout(300);
    const [dim, note] = [await opacity(), await text(page, ".su .sh9 p")];
    done(
      `${device} statistics, a period asked: the figures dimmed, « chargement… »`,
      dim.length === 2 && dim.every((o) => o < 0.6) && note.includes("chargement"),
      `${dim.join()} ${note}`,
    );
    await page.screenshot({ path: join(OUT, `stats-chargement-${device}.png`) });
    release();
    await settled();
    const back = await opacity();
    done(
      `${device} statistics, its figures come`,
      back.every((o) => o === 1),
      back.join(),
    );
    await page.unroute(late);
    const broken = "**/api/review/stats?period=24h";
    await page.route(broken, (r) => r.fulfill({ status: 500, body: "" }));
    await page.click(hook("suivi.period.24h"));
    const failed = await until(
      page,
      (q) => /réessayer/i.test(document.querySelector(q)?.textContent ?? ""),
      hook("suivi.stats"),
    );
    const [kept, pressed] = [
      await page.$$eval(hook("suivi.stats.kpis"), (all) => all.length),
      await page.getAttribute(hook("suivi.period.24h"), "aria-pressed"),
    ];
    done(
      `${device} statistics, a period failed: the error instead of the other's figures`,
      failed && kept === 0 && pressed === "true",
      `${failed} ${kept} ${pressed}`,
    );
    await page.screenshot({ path: join(OUT, `stats-panne-${device}.png`) });
    await page.unroute(broken);
    await page.goto(`${h.APP}revue?vue=statistiques`);
    await page.waitForSelector(hook("suivi.stats.kpis"));

    // The tabs keep two rows and the table stays on the screen, down to 320 px.
    if (device === "phone") {
      const size = page.viewportSize();
      for (const width of [320, 344, 360, 390]) {
        await page.setViewportSize({ width, height: size.height });
        const rows = await page.$$eval(
          ".su .tb9 button",
          (all) => new Set(all.map((b) => b.offsetTop)).size,
        );
        done(`${width} px: the tabs take two rows`, rows === 2, `${rows}`);
        await page.click(hook("suivi.stats.table"));
        const out = await page.$$eval(
          ".su .tb7 th, .su .tb7 td",
          (all) => Math.max(...all.map((c) => c.getBoundingClientRect().right)) - innerWidth,
        );
        done(`${width} px: the table stays on the screen`, out <= 0, `${out} px out`);
        await page.screenshot({ path: join(OUT, `stats-tableau-${width}.png`) });
        await page.click(hook("suivi.stats.table"));
      }
      await page.setViewportSize(size);
    }

    // Five tabs (six with the register's) and the header's figures: none covers another,
    // from the narrowest phone to a wide screen, every tab there to be pressed. With the
    // figures of a busy site, the longest they get.
    if (device === "wide") {
      const size = page.viewportSize();
      const busy = async (route) => {
        const answer = await route.fetch();
        const sum = await answer.json();
        sum.changes = { n: 1250, undone_pct: 12 };
        sum.on_site = { n: 725, pct: 58 };
        sum.accounts = { ...sum.accounts, total: 12840, active: 1204 };
        await route.fulfill({ response: answer, json: sum });
      };
      await page.route("**/api/review/suivi/summary*", busy);
      await page.goto(`${h.APP}revue?vue=statistiques`);
      await page.waitForSelector(hook("suivi.figures"));
      const covered = [];
      for (const width of [320, 390, 899, 900, 1100, 1279, 1280, 1366, 1440, 1600, 1920]) {
        await page.setViewportSize({ width, height: size.height });
        const hit = await page.$$eval(".su .tb9 button", (all) =>
          all
            .filter((b) => {
              const r = b.getBoundingClientRect();
              return [0.1, 0.5, 0.9].some((x) => {
                const on = document.elementFromPoint(r.left + x * r.width, r.top + r.height / 2);
                return !b.contains(on);
              });
            })
            .map((b) => b.textContent),
        );
        if (hit.length) covered.push(`${width}: ${hit.join(", ")}`);
        if (width === 1280)
          await page.screenshot({ path: join(OUT, "entete-1280.png"), animations: "disabled" });
      }
      done(
        "320 to 1920 px: no tab covered by the header's figures",
        !covered.length,
        covered.join(" | "),
      );
      await page.setViewportSize(size);
      await page.unroute("**/api/review/suivi/summary*");
      await page.goto(`${h.APP}revue?vue=statistiques`);
      await page.waitForSelector(hook("suivi.stats.kpis"));
    }

    // Nothing counted yet, then one hour: never 0 for what was not counted.
    for (const [name, insert, figure, said] of [
      ["vide", "", "—", /pas encore compté/],
      [
        "un-jour",
        ` INSERT INTO site_counters_hour VALUES (${NOW_HOUR}, 'map', 7)`,
        "7",
        /compté depuis le/,
      ],
      // One visit: nothing of it is read off the screen.
      [
        "une-visite",
        ` INSERT INTO site_counters_hour VALUES (${NOW_HOUR}, 'map', 1);` +
          ` INSERT INTO site_counters SELECT ${PARIS_TODAY}, c, 1 FROM` +
          ` unnest(ARRAY['phone','sheet','add','from:mastodon.social','dep:48']) c`,
        "1",
        /moins de 10\s+ouvertures(?![\s\S]*(Lozère|mastodon))/,
      ],
      // Lines under ten beside ones that are not.
      [
        "petites-lignes",
        ` INSERT INTO site_counters_hour VALUES (${NOW_HOUR}, 'map', 40);` +
          ` INSERT INTO site_counters SELECT ${PARIS_TODAY}, c, n FROM (VALUES ('phone', 34),` +
          ` ('computer', 6), ('from:direct', 31), ('from:mastodon.social', 4)) v(c, n)`,
        "40",
        /(?=[\s\S]*moins de 10)(?=[\s\S]*arrondi à la dizaine)/,
      ],
    ]) {
      h.sql(`${NO_COUNTS}${insert}`);
      await page.goto(`${h.APP}revue?vue=statistiques`);
      await page.waitForSelector(hook("suivi.stats.kpis"));
      const all = await text(page, hook("suivi.stats"));
      done(
        `${device} statistics, ${name}: ${figure}, said`,
        (await kpi()) === figure && said.test(all),
        `${await kpi()} ${all.slice(0, 120)}`,
      );
      const tall = await page.$$eval(".su .hb b", (all) =>
        all.filter((b) => b.offsetHeight > 30).map((b) => b.textContent),
      );
      done(`${device} statistics, ${name}: each figure on one line`, !tall.length, tall.join());
      const w = await axe(page);
      done(`${device} statistics, ${name}: axe`, w.length === 0, w.slice(0, 3).join("; "));
      await page.screenshot({ path: join(OUT, `stats-${name}-${device}.png`) });
      if (name !== "une-visite") continue;
      // Under ten openings no hour is drawn, nor listed.
      await page.click(hook("suivi.period.24h"));
      await settled();
      const day = await text(page, hook("suivi.stats"));
      const [bars, turn] = [
        await page.$$eval(".su .pl9 rect", (all) => all.length),
        await page.$(hook("suivi.stats.table")),
      ];
      done(
        `${device} statistics, one visit over 24 h: no hour drawn, the day's total`,
        /à partir de 10\s+ouvertures/.test(day) && bars === 0 && !turn && (await kpi()) === "1",
        `${bars} bars, ${await kpi()} ${day.slice(0, 160)}`,
      );
      await page.screenshot({ path: join(OUT, `stats-${name}-24h-${device}.png`) });
      await page.click(hook("suivi.period.30d"));
      await settled();
    }
    await context.close();
  }
  h.sql(NO_COUNTS);
  {
    const r = await open(browsers, "wide", "clair", "rvw", "?vue=statistiques");
    const why = await says(r.page, /réservé/);
    done("reviewer: told « statistiques » is not theirs", why === "", why);
    await r.context.close();
  }
  done("no page error, no missing message", troubles.length === 0, troubles.slice(0, 4).join("; "));
} catch (e) {
  done(
    "run",
    false,
    String(e?.stack ?? e)
      .split("\n")
      .slice(0, 4)
      .join(" | "),
  );
} finally {
  for (const b of Object.values(browsers ?? {})) await b.close().catch(() => {});
  await h.stopServers();
  h.closeProxy();
}
console.log(failed ? `${failed} FAIL` : "all ok");
process.exit(failed ? 1 : 0);

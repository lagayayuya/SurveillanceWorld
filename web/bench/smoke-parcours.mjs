// The journeys (web/bench/parcours/): stories played end to end as a person plays them,
// with a mouse on a wide screen (Chromium, 1440 × 900) and a finger on a phone (WebKit,
// 390 × 844), on the real API publishing on receipt. No fake server but OpenStreetMap's
// sign-in; the API is read only to check what was recorded and what another visitor sees.
//   node bench/smoke-parcours.mjs [--format ordi|tel] [--parcours 5,6] [--parallele N]
//                                 [--captures <folder>] [--casse 5,6|all] [--site <url>]
// All run at once (--parallele: fewer at a time); journey 10 deletes the account journey
// 9 makes, so it follows it. --casse breaks one thing in each named journey and expects it red:
// the proof that it can fail. Without --site: the CI extract on a throwaway database
// (states/harness.mjs, ports 4690, 4691, 8890: STATES_PORTS moves them). With it: a test site of
// the whole of France, on a fresh database each time (the journeys write in it).
import { resolve } from "node:path";
import { stripVTControlCharacters } from "node:util";

const argv = process.argv.slice(2);
const option = (name, fallback = null) =>
  argv.includes(name) ? argv[argv.indexOf(name) + 1] : fallback;
const numbers = (list) => list?.split(",").map(Number) ?? null;

const FILES = {
  1: "p01-arrive",
  2: "p02-search",
  3: "p03-areas",
  4: "p04-filters",
  5: "p05-complete",
  6: "p06-move",
  7: "p07-add",
  8: "p08-still-there",
  9: "p09-sign-up",
  10: "p10-account",
  11: "p11-offline",
  12: "p12-team",
  13: "p13-stroll",
  14: "p14-merge",
  15: "p15-next-door",
  16: "p16-delete",
  17: "p17-keep",
  18: "p18-rename",
  19: "p19-turn",
  20: "p20-add-visitor",
  21: "p21-correct-visitor",
  22: "p22-bar",
  23: "p23-icon",
  24: "p24-address",
};
const AFTER = { 10: 9 };
/** A journey that hangs does not hang the run. */
const LONGEST_MS = 8 * 60_000;

const formats = option("--format") ? [option("--format")] : ["ordi", "tel"];
const breaking = option("--casse");
const broken = breaking === "all" ? Object.keys(FILES).map(Number) : (numbers(breaking) ?? []);
// Its own list: the journey one follows is played with it, unbroken.
let chosen = numbers(option("--parcours")) ?? (broken.length ? [...broken] : null);
chosen ??= Object.keys(FILES).map(Number);
for (const n of chosen) if (AFTER[n] && !chosen.includes(AFTER[n])) chosen.push(AFTER[n]);
chosen.sort((a, b) => a - b);
const parallel = Number(option("--parallele", chosen.length));
const site = option("--site");
const shots = option("--captures") && resolve(option("--captures"));

const places = await import("./parcours/places.mjs");
// The CI extract, or the whole of France on a test site (--lieux ci|france to say otherwise).
const lieux = option("--lieux", site ? "france" : "ci");
const placeOf = (format) => (lieux === "france" ? places.france(format) : places.CI);
if (!site) {
  process.env.STATES_VALIDATION = "live";
  process.env.STATES_PORTS ??= "4690,4691,8890";
  process.env.STATES_API = "web/bench/parcours/apiserver.py";
  const names = formats.flatMap((f) => Object.values(places.CI.accounts(f)));
  process.env.STATES_API_ARGS = `--accounts ${[...new Set(names)].join(",")}`;
}
const { chromium, webkit } = await import("playwright");
const { FORMATS, Journey, Stop } = await import("./parcours/toolbox.mjs");
const { launchOptions } = await import("./ui.mjs");
const h = site ? null : await import("./states/harness.mjs");

const say = (line) => console.log(line);
let APP = site;
if (h) {
  const { requireIndex } = await import("./dist.mjs");
  requireIndex(false);
  // Journey 24 opens a commune as it is served, its text in the page.
  (await import("./written.mjs")).writePages();
  h.setDefaultAccount(null);
  const taken = await h.takenPorts();
  if (taken.length) {
    say(`FAIL ports taken: ${taken.join(", ")}`);
    process.exit(2);
  }
  APP = h.APP;
} else {
  APP = site.endsWith("/") ? site : `${site}/`;
}

/** One journey at one format: green, or why not. */
async function play(n, format, browser, shared) {
  const module = await import(`./parcours/${FILES[n]}.mjs`);
  const fault = broken.includes(n) ? module.fault : null;
  const env = {
    format,
    app: APP,
    browser,
    place: placeOf(format),
    shots,
    failShots: shots ?? resolve(import.meta.dirname, "../../build/shots/parcours"),
    fault,
    shared,
    harness: h,
    say,
  };
  const journey = new Journey(n, env);
  const t0 = Date.now();
  let thrown = null;
  let timer = 0;
  try {
    await Promise.race([
      module.default(journey),
      new Promise((_, fail) => {
        timer = setTimeout(() => fail(new Error("too long")), LONGEST_MS);
      }),
    ]);
  } catch (e) {
    if (!(e instanceof Stop)) {
      // With what Playwright was waiting for, when it says it.
      const [first, ...log] = stripVTControlCharacters(String(e)).split("\n");
      const awaited = log.find((line) => line.includes("waiting for"))?.replace(/^[\s-]+/, "");
      thrown = `at « ${journey.current} »: ${first}${awaited ? ` (${awaited})` : ""}`;
      journey.failures.push(thrown);
      say(`${fault ? "    " : "FAIL"} ${journey.tag} ${thrown}`);
    }
  }
  clearTimeout(timer);
  if (journey.failures.length && !fault) await journey.leaveShots();
  await journey.close();
  const seconds = Math.round((Date.now() - t0) / 1000);
  const { failures, checks, skipped } = journey;
  return { n, format, seconds, failures, checks, skipped, fault };
}

/** The journeys of one format, `parallel` at a time, each after the one it follows. */
async function run(format, browser) {
  const shared = {};
  const results = [];
  const done = new Map();
  const waiting = [...chosen];
  const running = new Set();
  while (waiting.length || running.size) {
    const i = waiting.findIndex((n) => !AFTER[n] || done.has(AFTER[n]));
    if (i >= 0 && running.size < parallel) {
      const [n] = waiting.splice(i, 1);
      const p = play(n, format, browser, shared).then((r) => {
        results.push(r);
        done.set(n, r);
        running.delete(p);
        const word = r.failures.length ? "red" : "green";
        if (r.skipped)
          say(`     [${format} p${String(n).padStart(2, "0")}] NOT PLAYED: ${r.skipped}`);
        else if (!r.fault)
          say(
            `${r.failures.length ? "FAIL" : "ok  "} [${format} p${String(n).padStart(2, "0")}] ` +
              `journey ${word}: ${r.checks} checks, ${r.failures.length} failed, ${r.seconds} s`,
          );
      });
      running.add(p);
      continue;
    }
    await Promise.race(running);
  }
  return results.sort((a, b) => a.n - b.n);
}

const all = [];
const times = {};
try {
  if (h) await h.startServers();
  for (const format of formats) {
    if (h) h.resetContributions();
    const engine = FORMATS[format].engine;
    const browser = await { chromium, webkit }[engine].launch(launchOptions(engine));
    const t0 = Date.now();
    try {
      all.push(...(await run(format, browser)));
    } finally {
      await browser.close().catch(() => {});
    }
    times[format] = Math.round((Date.now() - t0) / 1000);
  }
} catch (e) {
  say(`FAIL run: ${String(e).split("\n")[0]}`);
  all.push({ failures: ["run"] });
} finally {
  if (h) {
    await h.stopServers();
    h.closeProxy();
  }
}

let bad = 0;
say("");
for (const r of all.filter((x) => x.n)) {
  const tag = `[${r.format} p${String(r.n).padStart(2, "0")}]`;
  if (r.fault) {
    const red = r.failures.length > 0;
    if (!red) bad++;
    say(
      `${red ? "ok  " : "FAIL"} ${tag} broken on purpose (${r.fault.what}): ` +
        (red ? `red as expected — ${r.failures[0]}` : "STILL GREEN"),
    );
  } else if (r.skipped) say(`     ${tag} NOT PLAYED: ${r.skipped}`);
  else if (r.failures.length) bad++;
}
if (all.some((x) => !x.n)) bad++;
for (const [format, seconds] of Object.entries(times))
  say(`     ${format}: ${chosen.length} journeys, ${parallel} at a time, ${seconds} s`);
say(bad ? `${bad} journeys FAIL` : "all ok");
process.exit(bad ? 1 : 0);

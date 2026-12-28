// The site without network, on the built site served by a server that is really cut, stays mute 20 s,
// breaks a file, changes build under open pages (offline-kit.mjs), in browser profiles kept on disk
// from one visit to the next, as a phone keeps them.
//   node bench/smoke-horsligne.mjs [--browser webkit|chromium] [--port 4694]
// Exits non-zero if a check failed.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium, devices, webkit } from "playwright";
import { DIST, requireTiles, WEB } from "./dist.mjs";
import { buildCopy, offlineServer } from "./offline-kit.mjs";
import { launchOptions, pageErrors } from "./ui.mjs";

const args = process.argv.slice(2);
const arg = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
requireTiles("ci");
const engine = arg("--browser", "webkit");
const PORT = Number(arg("--port", engine === "webkit" ? "4694" : "4695"));
const PHONE = { ...devices["iPhone 14"], viewport: { width: 390, height: 844 } };
const WIDE = { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 };
const device = engine === "chromium" ? "wide" : "phone";

const checks = [];
function check(name, ok, detail = "") {
  checks.push(ok);
  console.log(
    `${ok ? "ok  " : "FAIL"} [${engine} ${device}] ${name}${detail ? ` — ${detail}` : ""}`,
  );
}
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
/** Waits until `f` answers true (its last answer otherwise). */
async function until(f, ms = 15_000) {
  const end = Date.now() + ms;
  let last;
  do {
    last = await f().catch((e) => String(e).split("\n")[0]);
    if (last === true) return true;
    await sleep(100);
  } while (Date.now() < end);
  return last;
}

// --- the builds, the server, the profiles -----------------------------------------------------

const TMP = mkdtempSync(join(tmpdir(), "horsligne-"));
const build = (n) => buildCopy(DIST, join(TMP, `build-${n}`), n);
const [ONE, TWO] = [build(1), build(2)];
const CSP = execFileSync(
  "python3",
  ["-c", "import runpy; print(runpy.run_path('deploy/site.py')['CSP'])"],
  { cwd: resolve(WEB, ".."), encoding: "utf8" },
).trim();
const site = await offlineServer({ root: ONE, port: PORT, csp: CSP });

const errors = [];
/** A browser as it was left, opened again: a profile on the disk. */
async function browser(profile) {
  const context = await (engine === "webkit" ? webkit : chromium).launchPersistentContext(
    join(TMP, `profile-${profile}`),
    {
      ...launchOptions(engine),
      ...(device === "phone" ? PHONE : WIDE),
      locale: "fr-FR",
      headless: true,
    },
  );
  await context.addInitScript(() => {
    try {
      localStorage.setItem("lacarte.welcome", "1");
    } catch {
      // about:blank has no storage.
    }
  });
  context.on("page", (page) => pageErrors(page, (e) => errors.push(e)));
  return context;
}
async function visit(context, path = "/") {
  const page = await context.newPage();
  const t0 = Date.now();
  await page.goto(site.url + path, { waitUntil: "commit", timeout: 40_000 });
  const ms = Date.now() - t0;
  return { page, ms };
}
const buildOf = (page) =>
  page.evaluate(() => document.querySelector("meta[name=essai-build]")?.content ?? null);
const fromDevice = (page) =>
  page.evaluate(() => document.documentElement.hasAttribute("data-kept"));
/** The map's own code ran: its bar is drawn. */
const drawn = (page) =>
  page
    .waitForSelector("[data-go='shell.bar']", { timeout: 20_000 })
    .then(() => true)
    .catch(() => false);
const shells = (page) =>
  page.evaluate(async () => {
    const out = {};
    for (const name of await caches.keys())
      if (name.startsWith("habillage-")) {
        const keys = (await (await caches.open(name)).keys()).map((r) => new URL(r.url).pathname);
        out[name] = { files: keys.length, whole: keys.includes("/index.html"), keys };
      }
    return out;
  });
const versionOf = (root) =>
  readFileSync(join(root, "sw.js"), "utf8").match(/^const VERSION = "(\w+)";/m)[1];
const has = (root) => async (page) =>
  Boolean((await shells(page))[`habillage-${versionOf(root)}`]?.whole);

/** The program installed, as keeping a commune does. */
const install = (page) =>
  page.evaluate(async () => {
    await navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" });
    await navigator.serviceWorker.ready;
  });

// --- the shell --------------------------------------------------------------------------------

{
  const c = await browser("shell");
  const { page } = await visit(c);
  check(
    "a visit installs nothing by itself",
    (await drawn(page)) &&
      (await page.evaluate(
        async () =>
          !(await navigator.serviceWorker.getRegistrations()).length &&
          !(
            await caches.keys()
          ).length,
      )),
  );
  site.asked.length = 0;
  await install(page);
  check(
    "the shell is kept whole",
    await until(() => has(ONE)(page)),
    JSON.stringify(Object.values(await shells(page)).map((s) => s.files)),
  );
  const kept = Object.values(await shells(page)).flatMap((s) => s.keys);
  const stray = kept.filter(
    (k) => /^\/(api|revue|registre|tiles|data|sw)/.test(k) || /revue|pmtiles/.test(k),
  );
  check(
    "nothing of the API, of /revue, of the tiles nor of the data in it",
    kept.length > 50 && !stray.length,
    stray.join(" "),
  );
  const listed = JSON.parse(
    readFileSync(join(ONE, "sw.js"), "utf8").match(/^const SHELL = (.*);$/m)[1],
  ).length;
  check(
    "every file of the build's shell, once",
    kept.length === listed,
    `${kept.length} / ${listed}`,
  );
  // Nothing past the shell is answered by the program: the server hears it all.
  site.asked.length = 0;
  const statuses = await page.evaluate(async () => {
    const out = {};
    for (const p of [
      "/api/me",
      "/api/camera?camera=n1",
      "/revue",
      "/tiles/meta.json",
      "/nulle-part",
    ])
      out[p] = await fetch(p, { cache: "no-store" }).then((r) => r.status, String);
    return out;
  });
  const heard = site.asked.map((a) => a.path);
  check(
    "the API, /revue and the tiles go to the server, errors as they are",
    statuses["/api/me"] === 503 &&
      statuses["/nulle-part"] === 404 &&
      statuses["/revue"] === 200 &&
      ["/api/me", "/api/camera", "/revue", "/tiles/meta.json"].every((p) => heard.includes(p)),
    JSON.stringify(statuses),
  );
  const after = Object.values(await shells(page)).flatMap((s) => s.keys);
  check("and none of it is kept", after.length === kept.length);

  // Without network: the server is gone, its port shut.
  await site.cut();
  const off = await visit(c, "/?commune=1");
  check(
    "the server cut, the site opens from the device",
    (await fromDevice(off.page)) && (await drawn(off.page)),
    `${off.ms} ms`,
  );
  const api = await off.page.evaluate(() =>
    fetch("/api/me").then(
      (r) => r.status,
      () => "failed",
    ),
  );
  check("the API is not pretended to", api === "failed", String(api));
  const policy = await off.page.evaluate(() => {
    const s = document.createElement("script");
    s.textContent = "window.written = true";
    document.head.append(s);
    return window.written ?? false;
  });
  check("the site's policy holds on the kept page", policy === false);
  await off.page.close();

  // A mute network: connected, nothing answered before 20 s.
  await site.back();
  site.mute = 20_000;
  const mute = await visit(c);
  const shown = await drawn(mute.page);
  const total = mute.ms;
  check(
    "a network mute for 20 s: the kept page after 4 s",
    (await fromDevice(mute.page)) && total > 3500 && total < 9000,
    `${total} ms`,
  );
  check("its code with it, without another wait", shown);
  site.mute = 0;
  await mute.page.close();
  const again = await visit(c);
  check(
    "the network back, the page is the server's",
    !(await fromDevice(again.page)) && (await drawn(again.page)),
  );
  await c.close();
}

// --- a new build ------------------------------------------------------------------------------

{
  // Deployed under an open page: the next visit has it, the open one goes on with its own files.
  const c = await browser("shell");
  const { page: old } = await visit(c);
  await drawn(old);
  site.root = TWO;
  site.broken = { [firstAsset(TWO)]: 500 };
  const { page: now } = await visit(c);
  check(
    "deployed, the next visit is the new build at once",
    (await buildOf(now)) === "2" && (await drawn(now)),
  );
  // A file of the new one missing: the old one stays, whole, and serves without network.
  await sleep(2500);
  const s = await shells(now);
  check(
    "a file of the new shell in error: it is not said whole, the old one stays",
    s[`habillage-${versionOf(ONE)}`]?.whole === true &&
      s[`habillage-${versionOf(TWO)}`]?.whole !== true,
    JSON.stringify(Object.fromEntries(Object.entries(s).map(([k, v]) => [k, [v.files, v.whole]]))),
  );
  await site.cut();
  const half = await visit(c);
  check(
    "without network then, the old build opens",
    (await buildOf(half.page)) === "1" && (await drawn(half.page)),
  );
  await half.page.close();
  await site.back();
  // The open page of the old build asks for a screen it had not opened: its file is not on the
  // server any more.
  const status = await old.evaluate(async (path) => (await fetch(path)).status, lazyAsset(ONE));
  const gone = await fetch(site.url + lazyAsset(ONE)).then((r) => r.status);
  check(
    "a page of the old build finds its own code, gone from the server",
    status === 200 && gone === 404,
    `${status} ${gone}`,
  );
  // Repaired: the next visit completes it.
  site.broken = {};
  const { page: next } = await visit(c);
  check(
    "the file repaired, the next visit completes the new shell",
    await until(() => has(TWO)(next)),
  );
  check(
    "two pages of two builds, both alive",
    (await buildOf(old)) === "1" &&
      (await buildOf(next)) === "2" &&
      (await old.evaluate(() => document.readyState)) === "complete",
  );
  await c.close();
  // Every page closed: the new program takes over, the old shell leaves.
  const d = await browser("shell");
  const { page } = await visit(d);
  await drawn(page);
  check(
    "every page closed since, the old shell is gone",
    await until(async () => {
      const names = Object.keys(await shells(page));
      return names.length === 1 && names[0] === `habillage-${versionOf(TWO)}`;
    }),
    Object.keys(await shells(page)).join(" "),
  );
  await site.cut();
  const cut = await visit(d);
  check(
    "without network, the new build opens",
    (await buildOf(cut.page)) === "2" && (await fromDevice(cut.page)) && (await drawn(cut.page)),
  );
  await d.close();
  await site.back();
}

// --- the emergency stop -----------------------------------------------------------------------

{
  // The very command, its remote part run here by a stand-in for ssh, on a folder the server reads
  // as Caddy does (tests/test_deploy.py: a real Caddy).
  const bin = join(TMP, "bin");
  mkdirSync(bin);
  writeFileSync(join(bin, "ssh"), '#!/usr/bin/env bash\nshift\nexec bash -c "$1"\n', {
    mode: 0o755,
  });
  const offline = (what) =>
    new Promise((done) => {
      import("node:child_process").then(({ execFile }) =>
        execFile(
          resolve(WEB, "../deploy/offline.sh"),
          [what],
          {
            env: {
              PATH: `${bin}:${process.env.PATH}`,
              DEPLOY_TARGET: "deploy@vps.invalid",
              DEPLOY_PATH: TMP,
              PREVIEW_HOST: site.url,
            },
          },
          (e, out, err) => done({ code: e?.code ?? 0, out: `${out}${err}`.trim() }),
        ),
      );
    });
  const before = await browser("shell");
  const { page } = await visit(before);
  await drawn(page);
  const had = await page.evaluate(async () => {
    localStorage.setItem("lacarte.leger", "oui");
    await new Promise((done, no) => {
      const q = indexedDB.open("essai-envoi", 1);
      q.onupgradeneeded = () => q.result.createObjectStore("outbox", { keyPath: "uuid" });
      q.onsuccess = () => {
        const tx = q.result.transaction("outbox", "readwrite");
        tx.objectStore("outbox").put({ uuid: "u1" });
        tx.oncomplete = () => done(q.result.close());
      };
      q.onerror = no;
    });
    await (await caches.open("horsligne-92026-essai")).put("/plan", new Response("{}"));
    return {
      program: (await navigator.serviceWorker.getRegistrations()).length,
      caches: (await caches.keys()).length,
    };
  });
  check(
    "a browser that really has the program, a commune kept in it",
    had.program === 1 && had.caches === 2,
    JSON.stringify(had),
  );
  await before.close();
  site.stop = join(TMP, "offline-stop");
  const stop = await offline("stop");
  const status = await offline("status");
  check(
    "deploy/offline.sh stop: /sw.js is the stopping version",
    stop.code === 0 && status.out === "without network: stopped",
    `${stop.code} ${status.out}`,
  );
  const c = await browser("shell");
  const first = await visit(c);
  await drawn(first.page);
  const left = () =>
    first.page.evaluate(
      async () =>
        (await caches.keys()).length === 0 &&
        (await navigator.serviceWorker.getRegistrations()).length === 0,
    );
  check(
    "at the next visit, nothing kept is left and the program is gone",
    await until(left),
    JSON.stringify(
      await first.page.evaluate(async () => [
        await caches.keys(),
        (await navigator.serviceWorker.getRegistrations()).length,
      ]),
    ),
  );
  const spared = await first.page.evaluate(async () => {
    const n = await new Promise((done, no) => {
      const q = indexedDB.open("essai-envoi", 1);
      q.onsuccess = () => {
        const all = q.result.transaction("outbox").objectStore("outbox").getAll();
        all.onsuccess = () => done(all.result.length);
      };
      q.onerror = no;
    });
    return { waiting: n, setting: localStorage.getItem("lacarte.leger") };
  });
  await sleep(3000);
  check(
    "what waits to be sent and the settings are untouched",
    spared.waiting === 1 && spared.setting === "oui",
    JSON.stringify(spared),
  );
  await c.close();
  const d = await browser("shell");
  const second = await visit(d);
  console.log(
    "     ",
    JSON.stringify(
      await second.page.evaluate(async () => [
        document.documentElement.outerHTML.slice(0, 200),
        navigator.serviceWorker.controller?.state,
        navigator.serviceWorker.controller?.scriptURL,
        (await navigator.serviceWorker.getRegistrations()).map((r) => [
          r.active?.state,
          r.waiting?.state,
          r.installing?.state,
        ]),
        await caches.keys(),
      ]),
    ),
  );
  check(
    "the visit after: the page is the server's, no program",
    (await drawn(second.page)) &&
      !(await fromDevice(second.page)) &&
      (await second.page.evaluate(() => !navigator.serviceWorker.controller)),
  );
  await site.cut();
  const none = await visit(d).then(
    () => "opened",
    () => "nothing",
  );
  check("without network then, nothing opens: it is really gone", none === "nothing");
  await d.close();
  await site.back();
  await offline("start");
  check(
    "deploy/offline.sh start: the release's is served again",
    (await offline("status")).out === "without network: running",
  );
}

/** An asset of a build's list that the first page does not ask for. */
function lazyAsset(root) {
  const page = readFileSync(join(root, "index.html"), "utf8");
  return assetsOf(root).find((p) => /\/projet-/.test(p) && p.endsWith(".js") && !page.includes(p));
}
function firstAsset(root) {
  return assetsOf(root).find((p) => /\/legal-/.test(p));
}
function assetsOf(root) {
  return JSON.parse(readFileSync(join(root, "sw.js"), "utf8").match(/^const SHELL = (.*);$/m)[1])
    .map(([p]) => p)
    .filter((p) => p.startsWith("/assets/"));
}

check("no page error", errors.length === 0, errors.slice(0, 3).join(" | "));
await site.cut();
rmSync(TMP, { recursive: true, force: true });
const failed = checks.filter((ok) => !ok).length;
console.log(`${checks.length - failed} ok, ${failed} FAIL`);
process.exit(failed ? 1 : 0);

// Frozen bench of the page zoom on a phone (DECISIONS 2026-10-23, « The page never zooms »;
// production at 906af45 had « Modifier »'s « Exploitant précis » at 14 px: an iPhone zoomed
// the page on it and left it zoomed). On a phone (390 × 844, touch), every screen walked gets
// zoom-checks.mjs's assertions, which read tags, attributes and computed styles only: text
// fields 16 px or more, touch-action, the viewport meta, nothing sideways, and in Chromium the
// scale after focusing each field. Two walks reach the screens:
//   - the registry's, when the page exposes window.__go.routes(): every route with an
//     example (a relative URL on the CI extract; null: skipped), each in a fresh page,
//     mounted once __go.current() names it, signed in (ana) then signed out; a route that
//     mounts for one of them only (an account's screen, a sign-in) is skipped for the other,
//     and fails `open` when it mounts for neither;
//   - for builds without it, a fixed walk (selectors allowed there: it is a walk, not an
//     assertion): the bare map signed in and out, a camera's sheet, its « Modifier » editor
//     with « Exploitant » unfolded, the account screen with its forms unfolded, the sign-in's
//     password, a legal page.
// Both run on the states' servers (states/harness.mjs: the throwaway API on the CI build with
// its test accounts, vite preview of DIST, the proxy that signs a page in): a route that needs
// a session or the API has them. One line per assertion, `ok <route> <check>: …` or
// `FAIL <route> <check>: …`; exits 1 on any FAIL, 2 when DIST or the ports are not right.
//   node bench/smoke-zoom.mjs [--browser webkit|chromium] [--port 4500] [--api-port 4827]
// The servers listen on --port (the proxy, the page's address), --port + 1 (vite preview) and
// --api-port (STATES_PORTS, when set, wins).
import { chromium, webkit } from "playwright";
import { requireTiles } from "./dist.mjs";
import { benchBrowser, launchOptions } from "./ui.mjs";
import { report, zoomChecks } from "./zoom-checks.mjs";

const args = process.argv.slice(2);
const arg = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
const engine = arg("--browser", "webkit");
if (!["webkit", "chromium"].includes(engine)) {
  console.log(`FAIL --browser ${engine}: webkit or chromium`);
  process.exit(2);
}
const PORT = Number(arg("--port", "4500"));
process.env.STATES_PORTS ??= `${PORT},${PORT + 1},${Number(arg("--api-port", "4827"))}`;
requireTiles("ci");
// After STATES_PORTS: the harness reads it once, as it loads.
const { APP, closeProxy, killServers, login, startServers, stopServers, takenPorts } = await import(
  "./states/harness.mjs"
);
const { COOKIE } = await import("./session.mjs");

const PHONE = {
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 3,
  isMobile: true,
  hasTouch: true,
  locale: "fr-FR",
  timezoneId: "Europe/Paris",
};
// The extract's cluster, and a dome of it (score-kit.mjs DOME: [lat, lon]).
const AT = "#17.6/48.8963/2.2386";
const DOME = { id: "n998633844", at: [48.897281, 2.238582] };

let failed = 0;
let walked = 0;
const fail = (route, check, detail) => {
  failed++;
  console.log(`FAIL ${route} ${check}: ${String(detail).split("\n")[0]}`);
};

let browser = null;
/** A phone page, signed in as `who` (null: signed out and kept out). */
async function phonePage(who) {
  const context = await browser.newContext(PHONE);
  await context.addInitScript(() => {
    try {
      localStorage.setItem("lacarte.mode", "clair");
      localStorage.setItem("lacarte.fonts", "1");
    } catch {
      // about:blank has no storage.
    }
  });
  await context.addCookies(
    who
      ? [{ name: COOKIE, value: await login(who), url: APP, httpOnly: true, sameSite: "Strict" }]
      : [{ name: "nodefault", value: "1", url: APP }],
  );
  return context.newPage();
}

/** The screen as it stands, settled (fonts, a short pause), checked under `route`. */
async function checkHere(page, route) {
  await page.evaluate(() => document.fonts?.ready).catch(() => {});
  await page.waitForTimeout(800);
  failed += report(route, await zoomChecks(page, engine));
  walked++;
}

/** `route` opened by `open(page)` in a fresh page as `who`, then checked; a screen that does
 * not open fails as `<route> open`. */
async function scene(route, who, open) {
  const page = await phonePage(who);
  try {
    await open(page);
    await checkHere(page, route);
  } catch (e) {
    fail(route, "open", e);
  } finally {
    await page.context().close();
  }
}

const mapReady = (page) =>
  page.waitForFunction(() => window.__map?.loaded?.(), null, { timeout: 60_000 });

// --- the registry's walk ----------------------------------------------------------------------
async function registryWalk(routes) {
  console.log(`walk: the registry (${routes.length} routes)`);
  for (const { name, example } of routes) {
    if (example == null) {
      console.log(`skip ${name}: no example`);
      continue;
    }
    const missed = [];
    for (const who of ["ana", null]) {
      const route = `${name}@${who ?? "visitor"}`;
      const page = await phonePage(who);
      try {
        await page.goto(new URL(example, APP).href);
        const mounted = await page
          .waitForFunction((n) => window.__go?.current?.() === n, name, { timeout: 30_000 })
          .then(() => true)
          .catch(() => false);
        if (mounted) await checkHere(page, route);
        else {
          const at = await page.evaluate(() => window.__go?.current?.() ?? null).catch(() => null);
          missed.push(`${route}: current() = ${JSON.stringify(at)}`);
          console.log(`skip ${route}: not mounted (current() = ${JSON.stringify(at)})`);
        }
      } catch (e) {
        fail(route, "open", e);
      } finally {
        await page.context().close();
      }
    }
    if (missed.length === 2) fail(name, "open", `mounted for no account: ${missed.join("; ")}`);
  }
}

// --- the fallback walk (builds without the registry) -------------------------------------------
async function fallbackWalk() {
  console.log("walk: the fallback (no window.__go.routes)");
  for (const who of ["ana", null])
    await scene(`map@${who ?? "visitor"}`, who, async (page) => {
      await page.goto(`${APP}?mode=clair${AT}`);
      await mapReady(page);
    });

  // A camera's sheet, then its « Modifier » with « Exploitant » unfolded (its search field).
  const page = await phonePage("ana");
  try {
    await page.goto(`${APP}?cam=${DOME.id}#18/${DOME.at[0]}/${DOME.at[1]}`);
    await page.waitForSelector("#part-modify", { state: "visible", timeout: 60_000 });
    await checkHere(page, "camera@ana");
    try {
      await page.locator("#part-modify").tap();
      await page.waitForSelector('#modify-panel[data-view="sheet"]', { timeout: 20_000 });
      const line = page.locator('#modify-panel .modify-line[data-field="operator"]');
      if ((await line.count()) && (await line.evaluate((e) => e.tagName === "BUTTON"))) {
        await line.scrollIntoViewIfNeeded();
        await line.tap();
      }
      await page.waitForSelector("#modify-panel input", { state: "attached", timeout: 10_000 });
      await checkHere(page, "modifier@ana");
    } catch (e) {
      fail("modifier@ana", "open", e);
    }
  } catch (e) {
    fail("camera@ana", "open", e);
  } finally {
    await page.context().close();
  }

  await scene("account@ana", "ana", async (p) => {
    await p.goto(`${APP}?mode=clair${AT}`);
    await mapReady(p);
    await p.waitForTimeout(800);
    await p.getByRole("button", { name: "Votre profil" }).first().tap();
    await p.waitForSelector("#sheet .board-paper", { timeout: 15_000 });
    // Its forms unfolded (each a link that shows its fields), those this account has.
    for (const open of ["#sheet .board-password", "#sheet .board-delete"]) {
      const link = p.locator(open);
      if (!(await link.count())) continue;
      await link.first().scrollIntoViewIfNeeded();
      await link.first().tap();
      await p.waitForTimeout(400);
    }
  });
  await scene("account@visitor", null, async (p) => {
    await p.goto(`${APP}?mode=clair&compte=motdepasse${AT}`);
    await p.waitForSelector('#sheet [data-account="form"]', { timeout: 60_000 });
  });
  await scene("legal@visitor", null, async (p) => {
    await p.goto(`${APP}?mode=clair&page=conditions${AT}`);
    await p.waitForSelector("#legal [role=dialog]", { timeout: 30_000 });
  });
}

// --- the run ------------------------------------------------------------------------------------
const taken = await takenPorts();
if (taken.length) {
  console.log(`FAIL ports taken: ${taken.join(", ")}`);
  process.exit(2);
}
const stop = async () => {
  await browser?.close().catch(() => {});
  await stopServers();
  closeProxy();
};
for (const sig of ["SIGINT", "SIGTERM"])
  process.once(sig, () => {
    killServers();
    closeProxy();
    process.exit(130);
  });
try {
  await startServers();
  browser = benchBrowser(await { chromium, webkit }[engine].launch(launchOptions(engine)));
  // Which walk: the registry when the page exposes it once started.
  const probe = await phonePage("ana");
  let routes = null;
  try {
    await probe.goto(`${APP}?mode=clair${AT}`);
    await probe.waitForFunction(() => window.__go?.routes || window.__map?.loaded?.(), null, {
      timeout: 60_000,
    });
    routes = await probe.evaluate(() =>
      typeof window.__go?.routes === "function" ? window.__go.routes() : null,
    );
  } finally {
    await probe.context().close();
  }
  if (routes) await registryWalk(routes);
  else await fallbackWalk();
  if (walked === 0) fail("walk", "screens", "no screen checked");
} catch (e) {
  fail("run", "error", e?.stack ?? e);
} finally {
  await stop();
}
console.log(`[${engine}] ${walked} screens, ${failed} FAIL`);
process.exit(failed ? 1 : 0);

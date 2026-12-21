// Captures of the welcome (V-Accueil) for the author's stop point, at the boards' sizes (scale
// 2, light): a wide screen (the mockup's 1180 × 740, and 960 × 581) and a phone (390 × 845).
// On the states' servers (states/harness.mjs: the throwaway API on the CI build). The points
// scene (Score, the cannon), the old editor's captures and their columns are gone with those
// screens.
//   node bench/shots-fete.mjs [--out DIR] [--only welcome]
//   (default: <repository>/build/shots/fete, never committed)
import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { chromium, webkit } from "playwright";
import { frameContext } from "./score-kit.mjs";
import { COOKIE } from "./session.mjs";
import {
  APP,
  closeProxy,
  login,
  ROOT,
  resetContributions,
  startServers,
  stopServers,
  takenPorts,
} from "./states/harness.mjs";
import { kit } from "./states/kit.mjs";

const args = process.argv.slice(2);
const arg = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
const OUT = resolve(arg("--out", resolve(ROOT, "build/shots/fete")));
const only = arg("--only", null);
const part = (name) => only === null || only === name;
mkdirSync(OUT, { recursive: true });
const PHONE = { width: 390, height: 845 };
const WIDE = { width: 960, height: 581 };
// The welcome mockup draws its wide frame at 1180 × 740, not the map boards' 960 × 581.
const WELCOME_WIDE = { width: 1180, height: 740 };
const taken = await takenPorts();
if (taken.length) {
  console.log(`FAIL ports taken: ${taken.join(", ")}`);
  process.exit(2);
}
const ctx = { login, cookie: COOKIE, app: APP };
let browsers;
let failed = 0;
const done = (name, ok, why = "") => {
  if (!ok) failed++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${why ? ` — ${why}` : ""}`);
};
try {
  await startServers();
  resetContributions();
  browsers = { webkit: await webkit.launch(), chromium: await chromium.launch() };
  // --- the welcome (V-Accueil, since 2026-12-18) -----------------------------------------
  for (const [name, size, engine] of !part("welcome")
    ? []
    : [
        ["welcome-wide", WIDE, "chromium"],
        ["welcome-board", WELCOME_WIDE, "chromium"],
        ["welcome-phone", PHONE, "webkit"],
      ]) {
    const context = await frameContext(browsers[engine], size, { ...ctx, welcome: true });
    const page = await context.newPage();
    const k = kit(page, context, {
      device: size.width < 600 ? "phone" : "desktop",
      mode: "clair",
    });
    try {
      await k.open("#16.5/48.8963/2.2382");
      await page.waitForSelector("[data-go='accueil']");
      await page.waitForTimeout(2300);
      await page.screenshot({ path: join(OUT, `${name}.png`) });
      done(name, true);
    } catch (e) {
      done(name, false, String(e).split("\n")[0]);
    }
    await context.close();
  }
} finally {
  await browsers?.webkit.close();
  await browsers?.chromium.close();
  await stopServers();
  closeProxy();
}
console.log(`${failed ? "FAIL" : "ok"}: captures in ${OUT}`);
process.exit(failed ? 1 : 0);

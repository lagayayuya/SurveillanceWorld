// The CI extract's points and the frame of a capture, shared by shots-fete.mjs and
// smoke-overlay.mjs: a dome and a free facade of the extract, a context as the boards' frames.
import { devices } from "playwright";

/** A camera of the CI extract: a public dome looking south (180°), its height estimated. */
export const DOME = { id: "n998633844", at: [48.897281, 2.238582] };
/** A facade with no camera within 20 m (« ＋ Ajouter »). */
export const FREE = [48.8981364, 2.2403746];

/** A context as the boards' frames: `size` (390 × 845 phone, 960 × 581 wide) at scale 2,
 * light, punk, a returning visit (no welcome) but with `welcome`, signed in as `who`; the
 * phone's position at `geolocation` ({ latitude, longitude, accuracy }) when given. */
export async function frameContext(
  browser,
  size,
  { who = "ana", reduced = false, welcome = false, dark = false, geolocation, login, cookie, app },
) {
  const phone = size.width < 600;
  const context = await browser.newContext({
    ...(phone ? { isMobile: true, hasTouch: true, userAgent: devices["iPhone 14"].userAgent } : {}),
    viewport: size,
    deviceScaleFactor: 2,
    colorScheme: dark ? "dark" : "light",
    reducedMotion: reduced ? "reduce" : "no-preference",
    locale: "fr-FR",
    timezoneId: "Europe/Paris",
    ...(geolocation ? { geolocation, permissions: ["geolocation"] } : {}),
  });
  await context.addInitScript(
    ([mode, first]) => {
      try {
        localStorage.setItem("lacarte.mode", mode);
        localStorage.setItem("lacarte.fonts", "1");
        if (first) localStorage.removeItem("lacarte.welcome");
        else localStorage.setItem("lacarte.welcome", "1");
      } catch {
        // about:blank has no storage.
      }
    },
    [dark ? "sombre" : "clair", welcome],
  );
  if (who)
    await context.addCookies([
      { name: cookie, value: await login(who), url: app, httpOnly: true, sameSite: "Strict" },
    ]);
  return context;
}

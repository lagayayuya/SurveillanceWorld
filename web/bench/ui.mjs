// The browser a smoke test drives: every page it opens is a returning visit (no welcome
// panel), and with `asWritten` (the smoke tests, which read innerText) the punk theme's
// capitals, CSS only (text-transform, checked by smoke-theme.mjs), are switched off;
// captures keep them. One interface since 2026-10-23 (the classique removed): no --ui.

/** A bench's launch options for `engine`: Chromium draws WebGL on the machine's GPU (ANGLE on
 * Metal), as smoke.mjs always did. Playwright's headless Chromium draws it in software
 * (SwiftShader) by default: every map frame several times slower, every wait on the map's
 * « idle » or a slide of a finger with it (participate-chromium 710 s against 214 s in
 * WebKit). CI's Linux runners have no Metal: smoke.mjs runs there with the same flags. */
export const launchOptions = (engine) =>
  engine === "chromium" ? { args: ["--use-angle=metal", "--ignore-gpu-blocklist"] } : {};

/** Every page the browser opens is a returning visit: the welcome panel (welcome.ts, board
 * 28a), shown on a first visit, would cover the map the tests use. */
export function returning(browser) {
  const newContext = browser.newContext.bind(browser);
  browser.newContext = async (options) => {
    const context = await newContext(options);
    await context.addInitScript(() => {
      try {
        localStorage.setItem("lacarte.welcome", "1");
      } catch {
        // about:blank and opaque origins have no storage.
      }
    });
    return context;
  };
  browser.newPage = async (options) => (await browser.newContext(options)).newPage();
  return browser;
}

/** A returning visit (above), its text as written when `asWritten`. */
export function benchBrowser(browser, asWritten = false) {
  returning(browser);
  if (!asWritten) return browser;
  const newContext = browser.newContext.bind(browser);
  browser.newContext = async (options) => {
    const context = await newContext(options);
    await context.addInitScript(() => {
      // A sheet made by a script: the site's policy refuses a style written in the page.
      const style = new CSSStyleSheet();
      style.replaceSync("* { text-transform: none !important; }");
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, style];
    });
    return context;
  };
  browser.newPage = async (options) => (await browser.newContext(options)).newPage();
  return browser;
}

/** The page's errors told to `say`: those nobody caught, and those of a screen whose mounting or
 * leaving threw, which the router keeps for the console (the screen is drawn, and dead). */
export function pageErrors(page, say) {
  page.on("pageerror", (e) => {
    // WebKit's words for a fetch of this site cut by leaving or closing the page: no such check
    // exists from a site to itself (as bench/parcours/toolbox.mjs).
    const line = String(e);
    const cut = line.includes("due to access control checks");
    if (cut && line.includes(new URL(page.url()).host || "\0")) return;
    say(line);
  });
  page.on("console", (m) => {
    if (m.type() === "error" && /^(un)?mount /.test(m.text())) say(m.text());
  });
}

/** The text alone at twice its size, as a browser's text-only zoom does (Firefox), then as it
 * was: what of `foot`'s words and buttons left the window or its own box meanwhile. */
export function outWithTextDoubled(page, foot) {
  return page.evaluate(async (selector) => {
    const all = [...document.querySelectorAll("body *")].filter((e) => e.style);
    const before = all.map((e) => e.style.cssText);
    const sizes = all.map((e) => parseFloat(getComputedStyle(e).fontSize));
    for (const [i, e] of all.entries())
      e.style.setProperty("font-size", `${sizes[i] * 2}px`, "important");
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    const out = [];
    for (const f of document.querySelectorAll(selector)) {
      const box = (f.closest("[data-go='shell.panel']") ?? f).getBoundingClientRect();
      for (const e of f.querySelectorAll("a, button, b")) {
        const r = e.getBoundingClientRect();
        if (!r.width) continue;
        const right = Math.min(window.innerWidth, box.right);
        const left = Math.max(0, box.left);
        if (r.right > right + 0.5 || r.left < left - 0.5 || r.bottom > window.innerHeight + 0.5)
          out.push(
            `${e.textContent.trim().slice(0, 24)} ${Math.round(r.left)}-${Math.round(r.right)}`,
          );
      }
    }
    for (const [i, e] of all.entries()) e.style.cssText = before[i];
    return out;
  }, foot);
}

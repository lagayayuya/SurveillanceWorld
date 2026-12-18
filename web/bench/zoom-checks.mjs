// The page-zoom assertions of smoke-zoom.mjs, apart from the walk that reaches each screen
// (DECISIONS 2026-10-23, « The page never zooms »: an iPhone zooms the page on a field under
// 16 px and leaves it zoomed, WKWebViewIOS.mm _zoomToFocusRect; WebKit resets touch-action at
// each scroll container, so every element says pan-x pan-y; no maximum-scale nor
// user-scalable). Selector-free on purpose, so that a re-skin keeps them meaningful: they read
// tag names, attributes and computed styles only, never a class or an id of a view (an id or a
// class may appear in a FAIL line's detail, to find the element, never in a decision).
//
// On the screen as it is, run on a phone (390 × 844, touch):
//   fields-16px    every text field with a layout box (getClientRects non-empty: shown or
//                  scrolled away or visibility: hidden, but not display: none nor in a closed
//                  <details>) computes a font size of 16 px or more. Text fields: input but for
//                  the types that never start an input session (WebPage.cpp elementDidFocus:
//                  a select or a text control only: checkbox, radio, range, color, file,
//                  button, submit, reset, image, hidden), select, textarea, and any element
//                  with a contenteditable attribute other than "false";
//   touch-action   the decision's words: the root and every element with a layout box compute
//                  a touch-action other than `auto`. The stylesheets (CSSOM, the rules active
//                  under their @media / @supports) are read for the rules that set a value
//                  other than auto: none at all, or none matching the root, fails (a re-skin
//                  that drops the rule must not pass by having nothing to check); an element
//                  at `auto` is said « overridden » when such a rule matches it
//                  (element.matches) and « uncovered » when none does. While the page is
//                  zoomed (visualViewport.scale over 1.01) `auto` is the way back out
//                  (gestures.ts): the check fails on the zoom itself;
//   viewport-meta  a <meta name="viewport"> with neither maximum-scale nor user-scalable;
//   no-sideways    document.documentElement.scrollWidth ≤ innerWidth;
//   focus-scale    Chromium only: each counted field that takes the focus, focused one by one
//                  (ElementHandle.focus), leaves visualViewport.scale at 1; reset to 1 when it
//                  did not. Playwright's WebKit is not iOS and never zooms on a field: there
//                  fields-16px stands for it.

/** The fields' selector: tag names and an attribute only (the type filter is FIELD_INFO's). */
export const FIELD_SELECTOR =
  'input, select, textarea, [contenteditable]:not([contenteditable="false"])';

/** A field's description and computed font size, or null when it is not counted (an input
 * type that never starts an input session, or no layout box). Run on an element. */
const FIELD_INFO = (e) => {
  const NO_SESSION = [
    "checkbox",
    "radio",
    "range",
    "color",
    "file",
    "button",
    "submit",
    "reset",
    "image",
    "hidden",
  ];
  if (e.tagName === "INPUT" && NO_SESSION.includes(e.type)) return null;
  if (e.getClientRects().length === 0) return null;
  const tag = e.tagName.toLowerCase();
  const kind =
    tag === "input"
      ? `[type=${e.type}]`
      : e.hasAttribute("contenteditable")
        ? "[contenteditable]"
        : "";
  const name = (
    e.labels?.[0]?.textContent ||
    e.getAttribute("aria-label") ||
    e.getAttribute("placeholder") ||
    e.getAttribute("name") ||
    ""
  )
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 40);
  const where = e.id ? ` #${e.id}` : "";
  return {
    what: `${tag}${kind}${name ? ` « ${name} »` : ""}${where}`,
    size: Number.parseFloat(getComputedStyle(e).fontSize),
    shown: e.checkVisibility?.({ visibilityProperty: true }) ?? true,
  };
};

/** touch-action, the viewport meta and the width (run in the page). */
const PAGE_STATE = () => {
  const describe = (e) => {
    const cls = typeof e.className === "string" ? e.className.trim().split(/\s+/)[0] : "";
    return `${e.tagName.toLowerCase()}${e.id ? `#${e.id}` : cls ? `.${cls}` : ""}`;
  };
  // The rules that set a touch-action other than auto, under conditions that hold now. A
  // container query cannot be evaluated from here: its rules are left out (never a false FAIL
  // from them; the « uncovered » count still sees an element they would have covered).
  const rules = [];
  const visit = (list, active) => {
    for (const r of list) {
      if (r instanceof CSSStyleRule) {
        const v = r.style.getPropertyValue("touch-action").trim();
        if (active && v && v !== "auto") rules.push({ selector: r.selectorText, value: v });
      } else if (r instanceof CSSMediaRule) {
        const m = r.media.mediaText;
        visit(r.cssRules, active && (!m || matchMedia(m).matches));
      } else if (typeof CSSSupportsRule !== "undefined" && r instanceof CSSSupportsRule) {
        visit(r.cssRules, active && CSS.supports(r.conditionText));
      } else if (typeof CSSContainerRule !== "undefined" && r instanceof CSSContainerRule) {
        // Not evaluable here.
      } else if (r.cssRules) visit(r.cssRules, active);
    }
  };
  let unread = 0;
  for (const sheet of document.styleSheets) {
    try {
      const m = sheet.media?.mediaText;
      visit(sheet.cssRules, !sheet.disabled && (!m || matchMedia(m).matches));
    } catch {
      unread++; // a cross-origin sheet
    }
  }
  const matched = (e) =>
    rules.some(({ selector }) => {
      try {
        return e.matches(selector);
      } catch {
        return false; // a pseudo-element's selector
      }
    });
  const root = document.documentElement;
  const elements = [
    root,
    ...(document.body ? [document.body, ...document.body.querySelectorAll("*")] : []),
  ];
  let counted = 0;
  const overridden = [];
  const uncovered = [];
  for (const e of elements) {
    if (e !== root && e.getClientRects().length === 0) continue;
    counted++;
    if (getComputedStyle(e).touchAction !== "auto") continue;
    (matched(e) ? overridden : uncovered).push(describe(e));
  }
  const meta = document.querySelector('meta[name="viewport"]');
  const width = root.scrollWidth;
  const wide = [];
  if (width > window.innerWidth)
    for (const e of document.body?.querySelectorAll("*") ?? []) {
      const r = e.getBoundingClientRect();
      if (r.width > 0 && r.right > window.innerWidth + 0.5)
        wide.push(`${describe(e)} ${r.right | 0}`);
      if (wide.length >= 4) break;
    }
  return {
    scale: window.visualViewport?.scale ?? 1,
    rules: rules.length,
    unread,
    rootCovered: matched(root),
    counted,
    overridden,
    uncovered,
    meta: meta ? (meta.getAttribute("content") ?? "") : null,
    width,
    innerWidth: window.innerWidth,
    wide,
  };
};

const ZOOMED = 1.01;
const list = (xs, n = 5) =>
  `${xs.slice(0, n).join(", ")}${xs.length > n ? `, … (${xs.length - n} more)` : ""}`;

/** The checks on `page` as it stands, as [{ check, ok, detail }]; `engine` "chromium" adds
 * focus-scale (it focuses each field: run it last on a screen). */
export async function zoomChecks(page, engine) {
  const out = [];
  const add = (check, ok, detail) => out.push({ check, ok, detail });

  const handles = await page.$$(FIELD_SELECTOR);
  const fields = [];
  for (const h of handles) {
    const info = await h.evaluate(FIELD_INFO).catch(() => null);
    if (info) fields.push({ h, ...info });
    else await h.dispose();
  }
  const small = fields.filter((f) => !(f.size >= 16));
  add(
    "fields-16px",
    small.length === 0,
    small.length
      ? list(small.map((f) => `${f.what} ${f.size}px`))
      : `${fields.length} field${fields.length === 1 ? "" : "s"}${
          fields.length
            ? `: ${list(
                fields.map((f) => `${f.what} ${f.size}px`),
                3,
              )}`
            : ""
        }`,
  );

  const s = await page.evaluate(PAGE_STATE);
  const touch = [];
  if (s.scale > ZOOMED) touch.push(`the page is zoomed at rest (scale ${s.scale.toFixed(2)})`);
  if (s.rules === 0)
    touch.push(
      `no stylesheet rule sets a touch-action other than auto (${s.unread} sheets unreadable)`,
    );
  else if (!s.rootCovered)
    touch.push(`no rule of the ${s.rules} setting touch-action matches the root`);
  if (s.overridden.length)
    touch.push(`${s.overridden.length} auto though a rule says otherwise: ${list(s.overridden)}`);
  if (s.uncovered.length)
    touch.push(`${s.uncovered.length} auto with no rule: ${list(s.uncovered)}`);
  add(
    "touch-action",
    touch.length === 0,
    touch.length ? touch.join("; ") : `${s.counted} elements, ${s.rules} rules`,
  );

  const bad =
    s.meta === null
      ? ["none"]
      : (s.meta.match(/(maximum-scale|user-scalable)\s*=\s*[^,\s]*/gi) ?? []);
  add(
    "viewport-meta",
    bad.length === 0,
    s.meta === null ? "no viewport meta" : bad.length ? bad.join(", ") : s.meta,
  );

  add(
    "no-sideways",
    s.width <= s.innerWidth,
    s.width <= s.innerWidth
      ? `${s.width} ≤ ${s.innerWidth}`
      : `scrollWidth ${s.width} > ${s.innerWidth}${s.wide.length ? `: ${s.wide.join(", ")}` : ""}`,
  );

  if (engine === "chromium") {
    const cdp = await page.context().newCDPSession(page);
    const zoomed = [];
    let focused = 0;
    for (const f of fields) {
      if (!f.shown) continue;
      const took = await f.h
        .focus()
        .then(() => f.h.evaluate((e) => document.activeElement === e))
        .catch(() => false);
      if (!took) continue;
      focused++;
      await page.waitForTimeout(250);
      const scale = await page.evaluate(() => window.visualViewport?.scale ?? 1);
      await f.h.evaluate((e) => e.blur()).catch(() => {});
      if (scale > ZOOMED) {
        zoomed.push(`${f.what} ${scale.toFixed(2)}`);
        await cdp.send("Emulation.resetPageScaleFactor").catch(() => {});
        await page.waitForTimeout(150);
      }
    }
    await cdp.detach().catch(() => {});
    add(
      "focus-scale",
      zoomed.length === 0,
      zoomed.length ? list(zoomed) : `${focused} field${focused === 1 ? "" : "s"} focused`,
    );
  }
  for (const f of fields) await f.h.dispose().catch(() => {});
  return out;
}

/** Print `ok <route> <check>: detail` or `FAIL <route> <check>: detail` for each; returns
 * the number of FAIL. */
export function report(route, results) {
  let failed = 0;
  for (const { check, ok, detail } of results) {
    if (!ok) failed++;
    console.log(`${ok ? "ok" : "FAIL"} ${route} ${check}${detail ? `: ${detail}` : ""}`);
  }
  return failed;
}

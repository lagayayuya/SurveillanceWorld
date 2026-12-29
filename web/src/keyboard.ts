// A phone's keyboard over the panels (the author's request of 2026-10-11, point 4): on the
// iPhone the keyboard hid the sign-in form. The keyboard shrinks the visual viewport, not
// the layout one where the panels are fixed: what a panel holds at its bottom (the field,
// its form's key) went under it. Here, on each change of `visualViewport` (resize, scroll)
// and each focus: `data-keyboard="open"` on the root while a field is focused over a
// keyboard; the camera sheet follows (bottomsheet.ts: on a phone, while one of its fields is
// focused and, in punk, until the keyboard has gone, as high as the visible part allows,
// standing on the keyboard); and the focused field, with its form's submit button when both
// fit, is scrolled into the visible part of its panel (under a phone sheet's pinned head),
// again once the panel has its new height. The fields: the password form, the pseudonym's
// choice and the account's passwords (the shell's dialogs and page, which stand above the
// keyboard: --kb-cover), the publication's comment (#sheet), the filters' operator (the
// shell's panel). A browser without `visualViewport` keeps its own behaviour.
//
// The page itself never scrolls (style.css), yet iOS may leave it shifted once a keyboard has
// gone, the ground showing where it was (the author's capture of 2026-12-29): at the end of
// every typing, when a window closes and on coming back to the tab, where its top stands is
// read, and the page put back (`adrift`). Never under someone typing.

import { isPhone } from "./layout";

/** What a keyboard comes up for: text, not a box to tick nor a key. */
const FIELD =
  'input:not([type="checkbox"], [type="radio"], [type="button"], [type="submit"], [type="reset"], [type="range"], [type="color"], [type="file"]), textarea, select, [contenteditable="true"]';

/** The focused field, if any. */
export function focusedField(): HTMLElement | null {
  const a = document.activeElement;
  return a instanceof HTMLElement && a.matches(FIELD) ? a : null;
}

/** The height of the layout viewport the keyboard (or anything below the visual
 * viewport) covers at its bottom, in CSS px; 0 without `visualViewport`. */
export function keyboardCover(): number {
  const vv = window.visualViewport;
  if (!vv) return 0;
  return Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
}

/** The visible band of the layout viewport: [top, bottom] in client coordinates. */
function visibleBand(): [number, number] {
  const vv = window.visualViewport;
  return vv ? [vv.offsetTop, vv.offsetTop + vv.height] : [0, window.innerHeight];
}

/** Where the page stands on the screen, as the browser says it. */
export type PagePlace = {
  /** The document's top (getBoundingClientRect): 0 in its place. */
  top: number;
  /** visualViewport.offsetTop: 0 in its place. */
  offsetTop: number;
  /** visualViewport.scale: over 1, the page has been pinched larger, and is where she put it. */
  scale: number;
  /** A field has the focus. */
  field: boolean;
  /** What a keyboard covers at the bottom of the window, px. */
  cover: number;
};

/** Is the page out of its place, to be put back? Not under a keyboard with a field focused. A
 * field focused and no keyboard measured may still be typed in (a page iOS has scrolled by the
 * keyboard's whole height covers nothing): scrolled up, it is left; pushed *down*, which no typing
 * does, it is not. */
export function adrift(p: PagePlace): boolean {
  if (p.scale > 1.01 || (p.field && p.cover > 0)) return false;
  if (p.top >= 1 || p.offsetTop <= -1) return true;
  return !p.field && (p.top <= -1 || p.offsetTop >= 1);
}

function pagePlace(): PagePlace {
  const vv = window.visualViewport;
  return {
    top: document.documentElement.getBoundingClientRect().top,
    offsetTop: vv?.offsetTop ?? 0,
    scale: vv?.scale ?? 1,
    field: focusedField() !== null,
    cover: keyboardCover(),
  };
}

/** The page back in its place, if it is out of it (said to ?debug=1, debug.ts). */
function settlePage(): void {
  const p = pagePlace();
  if (!adrift(p)) return;
  const from = `top ${Math.round(p.top)}, offsetTop ${Math.round(p.offsetTop)}`;
  window.dispatchEvent(new CustomEvent("lacarte:putback", { detail: from }));
  window.scrollTo(0, 0);
  if (!adrift(pagePlace())) return;
  // Nothing to scroll back over (the page is pinned): a pixel of page, the time of scrolling over
  // it and back, all before the next frame.
  const root = document.documentElement;
  root.style.height = "calc(100% + 1px)";
  window.scrollTo(0, 1);
  window.scrollTo(0, 0);
  root.style.height = "";
}

/** A keyboard's way out, and a late one: the page is read again after each (ms). */
const BACK_AFTER_MS = [350, 1000];

/** Longer than the sheet's change of height (0.22 s). */
const SETTLE_MS = 300;

/** The nearest ancestor of `el` that scrolls vertically. */
function scroller(el: HTMLElement): HTMLElement | null {
  for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
    const y = getComputedStyle(p).overflowY;
    if ((y === "auto" || y === "scroll") && p.scrollHeight > p.clientHeight) return p;
  }
  return null;
}

/** The field's form's submit button (its key), if it has one. */
function submitOf(field: HTMLElement): HTMLElement | null {
  const form = field.closest("form");
  return form?.querySelector<HTMLElement>('button[type="submit"], input[type="submit"]') ?? null;
}

/** Scroll `field` (and, `typing`, its submit button when both fit) into the part of its
 * scroller the visual viewport shows, under a phone sheet's pinned head. */
export function reveal(field: HTMLElement, typing = true): void {
  const box = scroller(field);
  if (!box) return;
  const [vTop, vBottom] = visibleBand();
  const r = box.getBoundingClientRect();
  let top = Math.max(r.top, vTop);
  const bottom = Math.min(r.bottom, vBottom);
  // A phone sheet's head stays over its paper (pinned, absolute).
  const head = box.querySelector<HTMLElement>(".sheet-head");
  if (head && getComputedStyle(head).position === "absolute")
    top = Math.max(top, head.getBoundingClientRect().bottom);
  const margin = 8;
  const f = field.getBoundingClientRect();
  const key = typing ? submitOf(field)?.getBoundingClientRect() : undefined;
  let from = f.top;
  let to = f.bottom;
  if (
    key &&
    Math.max(f.bottom, key.bottom) - Math.min(f.top, key.top) <= bottom - top - 2 * margin
  ) {
    from = Math.min(f.top, key.top);
    to = Math.max(f.bottom, key.bottom);
  }
  let delta = 0;
  if (to > bottom - margin) delta = to - (bottom - margin);
  if (from - delta < top + margin) delta = from - (top + margin);
  if (Math.abs(delta) >= 1) box.scrollTop += delta;
}

/** Listeners on `visualViewport` and the focus; one update a frame. */
export function installKeyboard(): void {
  const vv = window.visualViewport;
  if (!vv) return;
  const root = document.documentElement;
  let frame = 0;
  let said = "";
  let settle = 0;
  // The window's height before a field was focused: shorter since, a keyboard has taken the
  // rest (a browser that resizes its layout viewport covers nothing).
  let tall = window.innerHeight;
  const typing = () => keyboardCover() > 0 || window.innerHeight < tall;
  const update = () => {
    frame = 0;
    const cover = keyboardCover();
    const field = focusedField();
    const up = field !== null && cover > 0;
    if (!field) tall = window.innerHeight;
    if (up) root.dataset.keyboard = "open";
    else delete root.dataset.keyboard;
    // What the keyboard covers, for the shell's page and dialogs to stand above it (go/shell.css).
    const standing = up ? `${cover}px` : "0px";
    if (root.style.getPropertyValue("--kb-cover") !== standing)
      root.style.setProperty("--kb-cover", standing);
    // The bottom sheet follows (bottomsheet.ts listens to this event), when what it reads
    // changes: which field, and how much the keyboard covers.
    const now = `${field ? field.id || field.tagName : "-"}:${cover}`;
    if (now !== said) window.dispatchEvent(new Event("lacarte:keyboard"));
    said = now;
    settlePage();
    // A phone's panels (a wide screen's browser scrolls its own field into view). A field the
    // page focused by itself brings up no keyboard: alone in view, its button waits (the
    // pseudonym's window opened with its title scrolled away on a short screen).
    if (field && (up || isPhone())) {
      reveal(field, typing());
      // Once a panel has reached its new height (the sheet's transition),
      // again.
      clearTimeout(settle);
      settle = window.setTimeout(() => {
        const f = focusedField();
        if (f) reveal(f, typing());
      }, SETTLE_MS);
    }
  };
  const soon = () => {
    if (!frame) frame = requestAnimationFrame(update);
  };
  // What ends a typing or closes a window, or brings the tab back: read now, and again once a
  // keyboard has had the time to go (a window removed with its focused field says no focusout).
  let later: number[] = [];
  const ended = () => {
    soon();
    for (const id of later) clearTimeout(id);
    later = BACK_AFTER_MS.map((ms) => window.setTimeout(settlePage, ms));
  };
  vv.addEventListener("resize", ended);
  vv.addEventListener("scroll", soon);
  window.addEventListener("resize", soon);
  window.addEventListener("pageshow", ended);
  document.addEventListener("visibilitychange", ended);
  document.addEventListener("focusin", soon);
  document.addEventListener("focusout", ended);
  document.addEventListener("click", ended, true);
  update();
}

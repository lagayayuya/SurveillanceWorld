// A press belongs to the control it began on. The sheet completes itself while one reads it (the
// API's answer, the basemap's street, a send leaving): a line inserted above moves every row
// under a pointer already down, and the browser then gives the click to the row that came there,
// or to nothing. The room of what is known to come is kept (fiche.css); this holds the rest.
// And what a press opens under itself is not pressed by the same gesture: a double tap, a double
// click, a key held down would answer a question before it was read.

const CONTROL = "a[href], button, summary";
/** A press longer or wider than this is something else (a scroll, a second thought). */
const PRESS_MS = 1500;
const PRESS_PX = 10;
/** What has just opened does nothing this long, ms, from its opening and from each press since:
 * three or four in a row, slower than a double one, answer nothing either. */
export const REST = 500;

/** Give the clicks in `root` to what was pressed; the returned function stops it. `opened`: when
 * the block pressed took its place (performance.now()), null for one always there: nothing
 * pressed while it rests, nor the rest of a double click, nor a key still down. */
export function keepPresses(
  root: HTMLElement,
  opened: (at: HTMLElement) => number | null = () => null,
): () => void {
  let pressed: { el: HTMLElement; x: number; y: number; at: number; early: boolean } | null = null;
  // The block that rests, by when it opened, and the last press that fell on it meanwhile.
  let rest = { since: -1, from: -1 };
  const early = (e: MouseEvent, clicks = 0): boolean => {
    const since = opened(e.target as HTMLElement);
    if (since == null) return false;
    if (rest.since !== since) rest = { since, from: since };
    if (clicks < 2 && e.timeStamp - rest.from >= REST) return false;
    rest.from = e.timeStamp;
    return true;
  };
  const control = (e: Event) => (e.target as Element | null)?.closest<HTMLElement>(CONTROL) ?? null;
  const down = (e: PointerEvent) => {
    const el = control(e);
    const soon = early(e);
    pressed =
      el && e.isPrimary ? { el, x: e.clientX, y: e.clientY, at: e.timeStamp, early: soon } : null;
  };
  // A key held down repeats its press: once is enough, wherever the focus went meanwhile.
  const held = (e: KeyboardEvent) => {
    if (e.repeat && (e.key === "Enter" || e.key === " ") && control(e)) e.preventDefault();
  };
  const click = (e: MouseEvent) => {
    const was = pressed;
    pressed = null;
    const el = control(e);
    if (early(e, e.detail) || (el && was?.el === el && was.early)) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    // The keyboard's click, or a script's, has no press.
    if (!was || !e.detail || !was.el.isConnected || control(e) === was.el) return;
    if (e.timeStamp - was.at > PRESS_MS) return;
    if (Math.hypot(e.clientX - was.x, e.clientY - was.y) > PRESS_PX) return;
    e.preventDefault();
    e.stopPropagation();
    was.el.click();
  };
  root.addEventListener("pointerdown", down, true);
  root.addEventListener("click", click, true);
  root.addEventListener("keydown", held, true);
  return () => {
    root.removeEventListener("pointerdown", down, true);
    root.removeEventListener("click", click, true);
    root.removeEventListener("keydown", held, true);
  };
}

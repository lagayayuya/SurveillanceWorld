// A press belongs to the control it began on. The sheet completes itself while one reads it (the
// API's answer, the basemap's street, a send leaving): a line inserted above moves every row
// under a pointer already down, and the browser then gives the click to the row that came there,
// or to nothing. The room of what is known to come is kept (fiche.css); this holds the rest.

const CONTROL = "a[href], button, summary";
/** A press longer or wider than this is something else (a scroll, a second thought). */
const PRESS_MS = 1500;
const PRESS_PX = 10;

/** Give the clicks in `root` to what was pressed; the returned function stops it. */
export function keepPresses(root: HTMLElement): () => void {
  let pressed: { el: HTMLElement; x: number; y: number; at: number } | null = null;
  const control = (e: Event) => (e.target as Element | null)?.closest<HTMLElement>(CONTROL) ?? null;
  const down = (e: PointerEvent) => {
    const el = control(e);
    pressed = el && e.isPrimary ? { el, x: e.clientX, y: e.clientY, at: e.timeStamp } : null;
  };
  const click = (e: MouseEvent) => {
    const was = pressed;
    pressed = null;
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
  return () => {
    root.removeEventListener("pointerdown", down, true);
    root.removeEventListener("click", click, true);
  };
}

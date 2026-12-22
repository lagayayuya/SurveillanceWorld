// The area whose panel gave its place to the filters': it stays outlined on the map while they are
// open (the map keeps its framing: without its outline one no longer knew what one was looking at),
// and closing them brings its panel back.
let held: (() => void) | null = null;

/** An area's outline to take off (`off`), its panel closing: at once, or with the filters' panel
 * when it is the one opening (the address says so already). */
export function leaveOutline(off: () => void): void {
  dropOutline();
  if (new URLSearchParams(window.location.search).has("filtres")) held = off;
  else off();
}

export function dropOutline(): void {
  held?.();
  held = null;
}

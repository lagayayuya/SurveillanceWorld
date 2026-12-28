// What a screen (the account, a profile, the leaderboard, a commune's or a département's panel)
// gives back when Back returns to it: where it was scrolled, the link that had opened the next screen, what
// it showed. The router unmounts a screen when another opens (one screen per address), and Back
// mounts a new one: without this it came back at its top, the focus on the bar's first link.
// Kept in the page's memory only, under a mark on the history's step; gone with the session or
// the page. A screen opened anew (its link, the bar) starts anew: its step has no mark.
import { onSession, pseudonym } from "../../account/session";
import { writeState } from "../../url";

type Kept = {
  data: unknown;
  /** Per face of the screen (« » or its dialog's), per scroller, how far. */
  scrolls: Map<string, Map<string, number>>;
  /** Per face, the control last used. */
  used: Map<string, { hook: string; href: string | null; cam: string | null; at: number }>;
};
const memory = new Map<string, Kept>();
const MOST = 12;
let made = 0;

// Another account's screens are nobody else's.
let who = "";
onSession((s) => {
  const now = s.state === "signed" ? pseudonym(s.me) : "";
  if (now !== who) memory.clear();
  who = now;
});

type Step = { kept?: string } | null;

/** Marks the history's current step as this screen's. */
function stamp(id: string): void {
  if ((window.history.state as Step)?.kept === id) return;
  writeState({ ...(window.history.state ?? {}), kept: id });
}

/** What finds a scroller of `host` again: its tag, all its classes, its place among its
 * likes (the account's two columns share their first class); « » for the host itself. */
function scroller(host: HTMLElement, el: Element): string {
  if (el === host) return "";
  const css = [el.localName, ...[...el.classList].map((c) => CSS.escape(c))].join(".");
  return `${[...host.querySelectorAll(css)].indexOf(el)} ${css}`;
}
function scrollerAt(host: HTMLElement, key: string): Element | undefined {
  if (key === "") return host;
  const cut = key.indexOf(" ");
  return host.querySelectorAll(key.slice(cut + 1))[Number(key.slice(0, cut))];
}
const CONTROLS = "a[href], button, summary";

export type Keeper<T> = {
  /** What the screen showed when it was left, null when it opens anew. */
  back: T | null;
  /** Another step shows the same screen (a dialog's address, `face`): marked too, its own
   * scroll put back (its top the first time) once `draw`'s render is done. */
  face(face: string, draw: () => void): void;
  /** The scroll of the screen left, once what it showed is drawn again. */
  scroll(): void;
  /** What it shows goes away for a while: the scroll that follows is not the reader's, none is
   * noted until scroll() puts it back. What has the focus is noted for refocus(), by what it
   * leads to and not by its place; null when the focus is not in the screen. */
  hold(): { hook: string; cam: string | null } | null;
  /** The focus on the control last used on this face (a tap gives none in Safari, so the
   * focused element does not tell); false when there is none. `wait`: it may be drawn later
   * (the plan's pins are): `again()` looks for it, until a key or a finger does something. */
  refocus(wait?: boolean): boolean;
  /** Something more is drawn: the control waited for, if it is there now. */
  again(): void;
  /** The wait ends; whether something was still waited for. */
  giveUp(): boolean;
  /** The screen is left: what it shows, for its return. */
  leave(data: T): void;
};

/** The keeper of the screen `name` drawn in `host` (the shell's), on the current step. */
export function keeper<T>(host: HTMLElement, name: string, face = ""): Keeper<T> {
  const mark = (window.history.state as Step)?.kept ?? "";
  const found = mark.startsWith(`${name}:`) ? memory.get(mark) : undefined;
  const id = found ? mark : `${name}:${Date.now()}-${++made}`;
  const kept: Kept = found ?? { data: null, scrolls: new Map(), used: new Map() };
  let shown = face;
  const own = () => {
    const had = kept.scrolls.get(shown);
    if (had) return had;
    const made = new Map<string, number>();
    kept.scrolls.set(shown, made);
    return made;
  };
  // Come back to, its scroll is noted once it is put back (the next frame): the screen left was
  // emptied, and its host's scroll to 0 is told after this one listens, a wheel's last turns too.
  let settled = !found;
  const scrolled = (e: Event) => {
    if (!settled) return;
    const el = e.target;
    if (el instanceof Element) own().set(scroller(host, el), el.scrollTop);
  };
  const note = (el: HTMLElement | null | undefined) => {
    // A list that opens from a control and is gone at the return: the control (data-from).
    const hook = el?.dataset.from ?? el?.dataset.go;
    if (!el || !hook) return;
    const cam = el.dataset.cam ?? null;
    const same = [...host.querySelectorAll<HTMLElement>(`[data-go='${hook}']`)];
    kept.used.set(shown, {
      hook,
      href: el.dataset.from ? null : el.getAttribute("href"),
      cam,
      at: same.indexOf(same.find((x) => x === el || (cam && x.dataset.cam === cam)) ?? el),
    });
    return kept.used.get(shown);
  };
  const chosen = (e: Event) => {
    note((e.target as Element | null)?.closest?.<HTMLElement>(CONTROLS));
  };
  let waited = false;
  const over = () => {
    waited = false;
    window.removeEventListener("keydown", over, true);
    window.removeEventListener("pointerdown", over, true);
  };
  const find = (): boolean => {
    const f = kept.used.get(shown);
    if (!f) return false;
    const same = [...host.querySelectorAll<HTMLElement>(`[data-go='${f.hook}']`)];
    const to =
      same.find((x) => f.cam !== null && x.dataset.cam === f.cam) ??
      same.find((x) => f.href !== null && x.getAttribute("href") === f.href) ??
      same[f.at];
    to?.focus({ preventScroll: true });
    return to !== undefined;
  };
  const put = () => {
    settled = true;
    for (const [key, top] of [...own()]) {
      const el = scrollerAt(host, key);
      if (el) el.scrollTop = top;
    }
  };
  stamp(id);
  host.addEventListener("scroll", scrolled, { capture: true, passive: true });
  host.addEventListener("click", chosen, true);
  return {
    back: (found?.data as T | undefined) ?? null,
    face(next, draw) {
      stamp(id);
      if (next === shown) return draw();
      const known = kept.scrolls.has(next);
      shown = next;
      draw();
      // dc.ts renders in a microtask, queued by `draw`: this one runs after it.
      queueMicrotask(() => {
        if (!known) host.scrollTop = 0;
        put();
      });
    },
    scroll: put,
    hold() {
      settled = false;
      const on = document.activeElement as HTMLElement | null;
      if (!on || !host.contains(on)) return null;
      const f = note(on.closest<HTMLElement>(CONTROLS) ?? on);
      // Gone when it is looked for, a row or a pin is not its neighbour.
      if (f && (f.href !== null || f.cam !== null)) f.at = -1;
      return f ?? null;
    },
    refocus(wait = false) {
      const done = find();
      if (!done && wait && kept.used.has(shown)) {
        waited = true;
        window.addEventListener("keydown", over, true);
        window.addEventListener("pointerdown", over, true);
      }
      return done;
    },
    again() {
      if (waited && find()) over();
    },
    giveUp() {
      const was = waited;
      over();
      return was;
    },
    leave(data) {
      over();
      host.removeEventListener("scroll", scrolled, true);
      host.removeEventListener("click", chosen, true);
      kept.data = data;
      memory.delete(id);
      memory.set(id, kept);
      for (const old of memory.keys()) {
        if (memory.size <= MOST) break;
        memory.delete(old);
      }
    },
  };
}

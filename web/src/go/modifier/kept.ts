// A draft whose sheet goes before it is sent or dropped (✕, Escape, another camera, Back, a page
// loaded again): kept in the tab's own storage, taken up again when that camera's sheet opens.
// « abandonner » is what drops one. Nothing leaves the device, and the tab's end clears it.
import type { Kept } from "./draft.ts";

const KEY = "go-drafts";
/** The oldest go first. */
const MAX = 12;
type Entry = Kept & { camera: string; who: string };

function read(): Entry[] {
  try {
    const list = JSON.parse(sessionStorage.getItem(KEY) ?? "[]");
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}
function write(list: Entry[]): void {
  try {
    if (list.length) sessionStorage.setItem(KEY, JSON.stringify(list.slice(-MAX)));
    else sessionStorage.removeItem(KEY);
  } catch {
    // No storage (a private window, no room left): the draft lives with its sheet.
  }
}

/** Keep the draft of `camera` made by `who` (her pseudonym); null: nothing to keep of it. */
export function keep(camera: string, who: string, draft: Kept | null): void {
  const others = read().filter((e) => e.camera !== camera);
  write(draft ? [...others, { ...draft, camera, who }] : others);
}

/** The draft kept for `camera`, hers only (a shared device). */
export function kept(camera: string, who: string): Kept | null {
  return read().find((e) => e.camera === camera && e.who === who) ?? null;
}

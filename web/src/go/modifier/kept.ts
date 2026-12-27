// A draft whose sheet goes before it is sent or dropped (✕, Escape, another camera, Back, a page
// loaded again): kept in the tab's own storage, taken up again when that camera's sheet opens.
// « abandonner » is what drops one. Nothing leaves the device, and the tab's end clears it.
import type { Near } from "../ajouter/ajouter.ts";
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

/** A new camera under way (« + ajouter »), once put on its place: the tab keeps one. */
export type KeptAdd = Kept & {
  /** The add's own, never sent yet: its camera's id, so its drawn names, come from it. */
  uuid: string;
  at: [number, number];
  /** The name chosen; none, the one drawn (`draw`: the n-th, of an add sent before 2026-12-27). */
  name?: string;
  draw?: number;
  /** « déjà sur la carte ? » not answered yet: the cameras it asks about, a reload included. */
  near?: Near[];
};
const ADD_KEY = "go-add";

/** Keep the add `who` has under way; null: sent or dropped. */
export function keepAdd(who: string, add: KeptAdd | null): void {
  try {
    if (add) sessionStorage.setItem(ADD_KEY, JSON.stringify({ ...add, who }));
    else sessionStorage.removeItem(ADD_KEY);
  } catch {
    // No storage: it lives with its screen.
  }
}

/** The add kept, hers only. */
export function keptAdd(who: string): KeptAdd | null {
  try {
    const add = JSON.parse(sessionStorage.getItem(ADD_KEY) ?? "null");
    if (!(add?.who === who && add.uuid && Array.isArray(add.at) && add.changes)) return null;
    // The version before kept a yes or no: the question is asked, of the map as it is.
    if (!Array.isArray(add.near)) add.near = add.near ? [] : undefined;
    return add;
  } catch {
    return null;
  }
}

/** The add whose screen this page showed last: its uuid, null when it was not put on its place yet,
 * sent or dropped; undefined: the page has shown none since it was loaded. */
let shown: string | null | undefined;
/** Its screen goes. */
export function leaveAdd(uuid: string | null): void {
  shown = uuid;
}
/** The add ✕ and Back find again under what they close, wherever the map is since. */
export function leftAdd(who: string): KeptAdd | null {
  const add = keptAdd(who);
  return add && (shown === undefined || shown === add.uuid) ? add : null;
}

/** Her account is deleted: no draft of hers stays. */
export function forgetKept(who: string): void {
  write(read().filter((e) => e.who !== who));
  if (keptAdd(who)) keepAdd(who, null);
}

/** The draft kept for `camera`, hers only (a shared device). */
export function kept(camera: string, who: string): Kept | null {
  return read().find((e) => e.camera === camera && e.who === who) ?? null;
}

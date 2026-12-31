// A draft whose sheet goes before it is sent or dropped (✕, Escape, another camera, Back, a tab
// closed): kept on the device, taken up again when that camera's sheet opens. « abandonner » is what
// drops one. Nothing leaves the device, and no date is kept with it.
// In a base of its own beside the send queue's (participate/queue.ts), whose version cannot change:
// a page opened before would no longer open the queue, and lose what it sends. Read once into
// memory (`keptReady`), so that the screens ask it without waiting. Where the browser has no such
// base, and for what a page of the version before left, the tab's own storage.
import type { Near } from "../ajouter/ajouter.ts";
import type { Kept } from "./draft.ts";

/** A new camera under way (« + ajouter »), once put on its place. */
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
/** `who`: her pseudonym; "": a visitor's, whoever signs in on this device next has it. */
type Entry = { who: string } & ((Kept & { camera: string }) | KeptAdd);
type Row = Entry & { key: string; n: number };

const DB = "participation-drafts";
const STORE = "kept";
/** The oldest go first. */
const MAX = 12;
// The tab's own, of the version before.
const TAB_DRAFTS = "go-drafts";
const TAB_ADD = "go-add";
/** The add this tab has under way, among the device's. */
const TAB_UUID = "go-add-uuid";

const keyOf = (e: Entry): string => ("uuid" in e ? `add:${e.uuid}` : `camera:${e.camera}:${e.who}`);
const hers = (e: Entry, who: string): boolean => e.who === who || e.who === "";

// --- the tab's storage ----------------------------------------------------------------------

function tabGet(key: string): unknown {
  try {
    return JSON.parse(sessionStorage.getItem(key) ?? "null");
  } catch {
    return null;
  }
}
function tabSet(key: string, value: unknown): void {
  try {
    if (value === null) sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, JSON.stringify(value));
  } catch {
    // No storage (a private window, no room left): the draft lives with its sheet.
  }
}
const sound = (e: unknown): e is Entry => {
  const x = e as Partial<KeptAdd & { camera: string; who: string }> | null;
  return !!x && typeof x.who === "string" && !!x.changes && (!!x.camera || !!(x.uuid && x.at));
};
/** What the tab holds, its add last. */
function ofTab(): Entry[] {
  const list = tabGet(TAB_DRAFTS);
  return [...(Array.isArray(list) ? list : []), tabGet(TAB_ADD)].filter(sound);
}

// --- the device's ---------------------------------------------------------------------------

/** What is kept, by key; the tab's storage holds it where there is no base (`base` false). */
let rows = new Map<string, Row>();
let base = typeof indexedDB !== "undefined";
/** Written to the memory and not to the base yet: what a read under way must not undo. */
const unwritten = new Map<string, Row | null>();
let turn: Promise<void> = Promise.resolve();

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: "key" });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function inBase<T>(
  mode: IDBTransactionMode,
  run: (s: IDBObjectStore) => IDBRequest<T> | null,
) {
  const db = await open();
  return new Promise<T | undefined>((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const req = run(tx.objectStore(STORE));
    tx.oncomplete = () => {
      db.close();
      resolve(req?.result);
    };
    tx.onerror = tx.onabort = () => {
      db.close();
      reject(tx.error);
    };
  });
}

/** What the device keeps, read (again: another tab may have written). The screens wait for it
 * before they say that nothing is kept. */
export function keptReady(): Promise<void> {
  if (!base) return Promise.resolve();
  turn = turn.then(async () => {
    try {
      const read = (await inBase<Row[]>("readonly", (s) => s.getAll())) ?? [];
      rows = new Map(read.filter(sound).map((r) => [r.key, r]));
      for (const [key, row] of unwritten)
        if (row) rows.set(key, row);
        else rows.delete(key);
    } catch {
      base = false;
      return;
    }
    // Left by the version before, in this tab.
    const old = ofTab();
    if (!old.length) return;
    for (const e of old) {
      if (!rows.has(keyOf(e))) put(e);
      if ("uuid" in e) tabSet(TAB_UUID, e.uuid);
    }
    tabSet(TAB_DRAFTS, null);
    tabSet(TAB_ADD, null);
  });
  return turn;
}

function write(key: string, row: Row | null): void {
  if (row) rows.set(key, row);
  else if (!rows.delete(key)) return;
  unwritten.set(key, row);
  turn = turn.then(async () => {
    try {
      await inBase<unknown>(
        "readwrite",
        (s) => (row ? s.put(row) : s.delete(key)) as IDBRequest<unknown>,
      );
    } catch {
      // No room left: the memory has it, for as long as the page.
    }
    if (unwritten.get(key) === row) unwritten.delete(key);
  });
}

function put(e: Entry): void {
  const all = [...rows.values()].sort((a, b) => a.n - b.n);
  const key = keyOf(e);
  const n = rows.get(key)?.n ?? (all.at(-1)?.n ?? 0) + 1;
  write(key, { ...e, key, n });
  for (const r of all.filter((r) => r.key !== key).slice(0, Math.max(0, rows.size - MAX)))
    write(r.key, null);
}

/** Everything kept, the oldest first. */
const list = (): Entry[] => (base ? [...rows.values()].sort((a, b) => a.n - b.n) : ofTab());

// --- a camera's draft -----------------------------------------------------------------------

/** Keep the draft of `camera` made by `who` (her pseudonym); null: nothing to keep of it. */
export function keep(camera: string, who: string, draft: Kept | null): void {
  if (!base) {
    const others = list().filter((e) => "camera" in e && e.camera !== camera);
    const all = draft ? [...others, { ...draft, camera, who }] : others;
    tabSet(TAB_DRAFTS, all.length ? all.slice(-MAX) : null);
    return;
  }
  // A visitor's, taken up by who signed in since: one draft, hers.
  if (who || !draft) write(`camera:${camera}:`, null);
  if (draft) put({ ...draft, camera, who });
  else write(`camera:${camera}:${who}`, null);
}

/** The draft kept for `camera`, hers only (a shared device), or a visitor's. */
export function kept(camera: string, who: string): Kept | null {
  const all = list().filter((e) => "camera" in e && e.camera === camera && hers(e, who));
  return all.find((e) => e.who === who) ?? all[0] ?? null;
}

// --- « + ajouter » --------------------------------------------------------------------------

/** Keep the add `who` has under way in this tab; null: sent or dropped. */
export function keepAdd(who: string, add: KeptAdd | null): void {
  if (!base) {
    tabSet(TAB_ADD, add && { ...add, who });
    return;
  }
  const was = keptAdd(who)?.uuid;
  if (was && was !== add?.uuid) write(`add:${was}`, null);
  if (add) put({ ...add, who });
  tabSet(TAB_UUID, add?.uuid ?? null);
}

/** The add kept, hers only, or a visitor's: this tab's, else the last one of the device (a tab
 * closed). */
export function keptAdd(who: string): KeptAdd | null {
  const all = list().filter((e): e is Entry & KeptAdd => "uuid" in e && hers(e, who));
  const uuid = tabGet(TAB_UUID);
  const add = all.find((e) => e.uuid === uuid) ?? all.at(-1);
  if (!add || !Array.isArray(add.at)) return null;
  // The version before kept a yes or no: the question is asked, of the map as it is.
  return { ...add, near: Array.isArray(add.near) ? add.near : add.near ? [] : undefined };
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
  if (!base) {
    const others = list().filter((e) => "camera" in e && e.who !== who);
    tabSet(TAB_DRAFTS, others.length ? others : null);
    if (keptAdd(who)) keepAdd(who, null);
    return;
  }
  // The base's own, not only what this page has read of it.
  void keptReady().then(() => {
    for (const r of [...rows.values()]) if (r.who === who) write(r.key, null);
  });
}

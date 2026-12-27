// What the API refused, by camera, until its author takes it up again or erases it: kept on the
// device as what waits to leave is (queue.ts), so that the app closed and opened again still says
// it. Nothing leaves the device from here, and nothing here is sent again by itself.
import type { Item } from "./queue.ts";

/** Sends about one camera that the API refused for good: nothing of them is kept on the server.
 * `seen`: she has opened what says it. */
export type Refusal = { code: string; items: Item[]; seen?: boolean };

/** Where the list is kept, for the tabs to hear it change. */
export const KEY = "go-refusals";
/** The oldest go first; an add's refusal never: it is the only place its camera is left. */
const MAX = 12;
const isAdd = (r: Refusal): boolean => r.items.some((i) => i.body.kind === "add");
const hers = (r: Refusal, owner: string | null): boolean =>
  r.items.every((i) => !i.owner || i.owner === owner);

/** Each tab of the browser has its own: none writes the copy it loaded. The kept list is read
 * again before every use, and a write adds or takes out the one camera concerned. */
export class Refusals {
  private list = new Map<string, Refusal>();
  private storage: () => Storage;
  /** The storage did not take the last write: the list lives with the page. */
  private unsaved = false;

  constructor(storage: () => Storage = () => localStorage) {
    this.storage = storage;
    this.read();
  }

  private read(): void {
    if (this.unsaved) return;
    try {
      const kept: unknown = JSON.parse(this.storage().getItem(KEY) ?? "null");
      this.list = new Map(Array.isArray(kept) ? (kept as [string, Refusal][]) : []);
    } catch {
      // No storage, or not ours: what the page holds.
    }
  }

  /** The one about `camera`, hers only (a shared device): `owner` is who is signed in. */
  get(camera: string, owner: string | null): Refusal | null {
    this.read();
    const r = this.list.get(camera);
    return r && hers(r, owner) ? r : null;
  }

  /** The latest of hers not opened yet: its camera. */
  unseen(owner: string | null): string | null {
    this.read();
    const list = [...this.list].reverse();
    return list.find(([, r]) => !r.seen && hers(r, owner))?.[0] ?? null;
  }

  /** Her refused adds, the latest first. */
  adds(owner: string | null): [string, Refusal][] {
    this.read();
    return [...this.list].reverse().filter(([, r]) => isAdd(r) && hers(r, owner));
  }

  /** She has opened what says it; false when nothing changed. */
  see(camera: string): boolean {
    this.read();
    const r = this.list.get(camera);
    if (!r || r.seen) return false;
    r.seen = true;
    this.write();
    return true;
  }

  set(camera: string, refusal: Refusal): void {
    this.read();
    this.list.delete(camera);
    this.list.set(camera, refusal);
    this.write();
  }

  delete(camera: string): boolean {
    this.read();
    const had = this.list.delete(camera);
    if (had) this.write();
    return had;
  }

  /** All that was sent under `owner`. */
  forget(owner: string): void {
    this.read();
    for (const [camera, r] of this.list)
      if (r.items.some((i) => i.owner === owner)) this.list.delete(camera);
    this.write();
  }

  private write(): void {
    try {
      const others = [...this.list].filter(([, r]) => !isAdd(r));
      const gone = new Set(others.slice(0, -MAX).map(([camera]) => camera));
      const list = [...this.list].filter(([camera]) => !gone.has(camera));
      if (list.length) this.storage().setItem(KEY, JSON.stringify(list));
      else this.storage().removeItem(KEY);
      this.unsaved = false;
    } catch {
      this.unsaved = true;
    }
  }
}

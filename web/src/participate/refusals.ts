// What the API refused, by camera, until its author takes it up again or erases it: kept on the
// device as what waits to leave is (queue.ts), so that the app closed and opened again still says
// it. Nothing leaves the device from here, and nothing here is sent again by itself.
import type { Item } from "./queue.ts";

/** Sends about one camera that the API refused for good: nothing of them is kept on the server.
 * `seen`: she has opened what says it. */
export type Refusal = { code: string; items: Item[]; seen?: boolean };

const KEY = "go-refusals";
/** The oldest go first; an add's refusal never: it is the only place its camera is left. */
const MAX = 12;
const isAdd = (r: Refusal): boolean => r.items.some((i) => i.body.kind === "add");
const hers = (r: Refusal, owner: string | null): boolean =>
  r.items.every((i) => !i.owner || i.owner === owner);

export class Refusals {
  private list: Map<string, Refusal>;
  private storage: () => Storage;

  constructor(storage: () => Storage = () => localStorage) {
    this.storage = storage;
    let kept: unknown = null;
    try {
      kept = JSON.parse(storage().getItem(KEY) ?? "null");
    } catch {
      // No storage, or not ours: none kept.
    }
    this.list = new Map(Array.isArray(kept) ? (kept as [string, Refusal][]) : []);
  }

  /** The one about `camera`, hers only (a shared device): `owner` is who is signed in. */
  get(camera: string, owner: string | null): Refusal | null {
    const r = this.list.get(camera);
    return r && hers(r, owner) ? r : null;
  }

  /** The latest of hers not opened yet: its camera. */
  unseen(owner: string | null): string | null {
    const list = [...this.list].reverse();
    return list.find(([, r]) => !r.seen && hers(r, owner))?.[0] ?? null;
  }

  /** Her refused adds, the latest first. */
  adds(owner: string | null): [string, Refusal][] {
    return [...this.list].reverse().filter(([, r]) => isAdd(r) && hers(r, owner));
  }

  /** She has opened what says it; false when nothing changed. */
  see(camera: string): boolean {
    const r = this.list.get(camera);
    if (!r || r.seen) return false;
    r.seen = true;
    this.write();
    return true;
  }

  set(camera: string, refusal: Refusal): void {
    this.list.delete(camera);
    this.list.set(camera, refusal);
    this.write();
  }

  delete(camera: string): boolean {
    const had = this.list.delete(camera);
    if (had) this.write();
    return had;
  }

  private write(): void {
    try {
      const others = [...this.list].filter(([, r]) => !isAdd(r));
      const gone = new Set(others.slice(0, -MAX).map(([camera]) => camera));
      const list = [...this.list].filter(([camera]) => !gone.has(camera));
      if (list.length) this.storage().setItem(KEY, JSON.stringify(list));
      else this.storage().removeItem(KEY);
    } catch {
      // No storage: it lives with the page.
    }
  }
}

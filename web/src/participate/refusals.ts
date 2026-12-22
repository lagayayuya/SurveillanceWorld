// What the API refused, by camera, until its author reads it or takes it up again: kept in the
// tab's own storage as a draft is (go/modifier/kept.ts), so that a page loaded again still says it.
// Nothing leaves the device, and the tab's end clears it.
import type { Item } from "./queue.ts";

/** Sends about one camera that the API refused for good: nothing of them is kept on the server. */
export type Refusal = { code: string; items: Item[] };

const KEY = "go-refusals";
/** The oldest go first. */
const MAX = 12;

export class Refusals {
  private list: Map<string, Refusal>;
  private storage: () => Storage;

  constructor(storage: () => Storage = () => sessionStorage) {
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
    return r?.items.every((i) => !i.owner || i.owner === owner) ? r : null;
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
      const list = [...this.list].slice(-MAX);
      if (list.length) this.storage().setItem(KEY, JSON.stringify(list));
      else this.storage().removeItem(KEY);
    } catch {
      // No storage: it lives with the page.
    }
  }
}

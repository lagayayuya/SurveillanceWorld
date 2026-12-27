// The fingers on the map (main.ts): where each came down, until it lifts. A lift can be lost (a
// system alert, a finger that leaves the screen, a call): no `pointerup`, no `pointercancel`. Kept,
// that finger would hold the map for ever: a camera touched next would wait for it to lift. So it is
// forgotten as soon as something says that it is no longer there. Pure: tests/touches.test.ts.

export type Down = { x: number; y: number; t: number };

export class Touches {
  private downs = new Map<number, Down>();
  /** Two fingers together since the last time none was down: no tap. */
  pinch = false;

  get size(): number {
    return this.downs.size;
  }

  /** A finger down. The first of a gesture (`isPrimary`) is alone: any other is a lost one. */
  down(id: number, at: Down, isPrimary: boolean): void {
    if (isPrimary) this.clear();
    this.downs.set(id, at);
    if (this.downs.size > 1) this.pinch = true;
  }

  /** It lifts, or is cancelled: where it came down, and whether it was one of several. */
  up(id: number): (Down & { pinch: boolean }) | null {
    const at = this.downs.get(id);
    if (!at) return null;
    this.downs.delete(id);
    const { pinch } = this;
    if (!this.downs.size) this.pinch = false;
    return { ...at, pinch };
  }

  /** No finger is on the screen any more. True when one was still held for down. */
  clear(): boolean {
    const had = this.downs.size > 0;
    this.downs.clear();
    this.pinch = false;
    return had;
  }
}

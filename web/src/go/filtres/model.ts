// The filters' panel (C-Filtres) read from the filters' state (filters.ts FilterView): pure, no
// DOM (tests/go-filtres.test.ts). The board's chips restrict when pressed (none pressed in a
// group: every camera), where the state keeps the classes shown (every one: no restriction):
// the translation is here, both ways.
import type { FilterView } from "../../filters.ts";
import { KIND_ORDER } from "../commune/model.ts";

/** « Qui filme ? »: the board's three chips over the four operators' classes (« privées »:
 * the professional and the private ones). */
export const WHO = [
  { id: "pub", ops: ["pub"] },
  { id: "priv", ops: ["pro", "pri"] },
  { id: "unk", ops: ["unk"] },
] as const;
export type WhoId = (typeof WHO)[number]["id"];

/** « Que reste-t-il à relever ? »: the advanced rows (advanced.ts) the board draws. */
export const REMAIN = ["fresh_never", "maybe_gone", "direction_unknown", "height_unknown"] as const;

const allOn = (list: readonly { on: boolean }[]) => list.every((x) => x.on);

export type Chip = { id: string; n: number | null; on: boolean };

export function whoChips(v: FilterView): Chip[] {
  const every = allOn(v.ops);
  const on = new Set(v.ops.filter((o) => o.on).map((o) => o.op));
  const n = new Map(v.ops.map((o) => [o.op, o.n]));
  return WHO.map((w) => ({
    id: w.id,
    n: w.ops.reduce((a, op) => a + (n.get(op) ?? 0), 0),
    on: !every && w.ops.every((op) => on.has(op)),
  }));
}

/** The operators' classes kept once chip `id` is pressed or released (empty: every one). */
export function toggledOps(v: FilterView, id: WhoId): string[] {
  const pressed = new Set(
    whoChips(v)
      .filter((c) => c.on)
      .map((c) => c.id),
  );
  if (pressed.has(id)) pressed.delete(id);
  else pressed.add(id);
  return WHO.filter((w) => pressed.has(w.id)).flatMap((w) => [...w.ops]);
}

export type Tile = { kind: string; n: number | null; on: boolean; zero: boolean };

/** « Quelle forme ? »: the boards' seven shapes in their order (the doorbell, which no board
 * draws, is never a tile); counted from the street level only. */
export function kindTiles(v: FilterView): Tile[] {
  const every = allOn(v.kinds);
  const by = new Map(v.kinds.map((k) => [k.kind as string, k]));
  return KIND_ORDER.map((kind) => {
    const n = v.street ? (by.get(kind)?.n ?? 0) : null;
    return { kind, n, on: !every && (by.get(kind)?.on ?? false), zero: n === 0 };
  });
}

/** The shapes kept once `kind` is pressed or released (empty: every one). */
export function toggledKinds(v: FilterView, kind: string): string[] {
  const pressed = new Set(
    kindTiles(v)
      .filter((k) => k.on)
      .map((k) => k.kind),
  );
  if (pressed.has(kind)) pressed.delete(kind);
  else pressed.add(kind);
  return [...pressed];
}

export function remainChips(v: FilterView): Chip[] {
  const by = new Map(v.adv.map((r) => [r.id, r]));
  return REMAIN.map((id) => ({ id, n: by.get(id)?.n ?? null, on: by.get(id)?.on ?? false }));
}

/** The bar's « filtres · n »: every choice pressed, an old link's undrawn rows included. */
export function pressedCount(v: FilterView): number {
  return (
    whoChips(v).filter((c) => c.on).length +
    kindTiles(v).filter((k) => k.on).length +
    v.adv.filter((r) => r.on).length +
    (v.operatorQuery.trim() ? 1 : 0) +
    (v.mine ? 1 : 0)
  );
}

/** The cameras in view the filters hide. */
export const hiddenCount = (v: FilterView): number => Math.max(0, v.total - v.shown);

/** The operator field's examples: the build's first two names (named ones first, then by
 * frequency: pipeline camerafilters.py). */
export const operatorExamples = (v: FilterView): string => v.operators.slice(0, 2).join(", ");

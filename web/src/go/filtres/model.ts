// The filters' panel (C-Filtres) read from the filters' state (filters.ts FilterView): pure, no
// DOM (tests/go-filtres.test.ts). The board's chips restrict when pressed (none pressed in a
// group: every camera), where the state keeps the classes shown (every one: no restriction):
// the translation is here, both ways. A number the state does not give (null) is not drawn; a
// choice counted at 0 is out of reach, whatever its group: pressed, it would empty the map.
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

/** `off`: none in view, and not pressed: out of reach until the map moves. */
export type Chip = { id: string; n: number | null; on: boolean; off: boolean };
const chip = (id: string, n: number | null, on: boolean): Chip => ({
  id,
  n,
  on,
  off: n === 0 && !on,
});

export function whoChips(v: FilterView): Chip[] {
  const every = allOn(v.ops);
  const on = new Set(v.ops.filter((o) => o.on).map((o) => o.op));
  const n = new Map(v.ops.map((o) => [o.op, o.n]));
  const sum = (ops: readonly string[]) =>
    ops.reduce<number | null>((a, op) => {
      const c = n.get(op) ?? null;
      return a === null || c === null ? null : a + c;
    }, 0);
  return WHO.map((w) => chip(w.id, sum(w.ops), !every && w.ops.every((op) => on.has(op))));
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

/** « Quelle forme ? »: the boards' seven shapes in their order (the doorbell, which no board
 * draws, is never a tile). */
export function kindTiles(v: FilterView): Chip[] {
  const every = allOn(v.kinds);
  const by = new Map(v.kinds.map((k) => [k.kind as string, k]));
  return KIND_ORDER.map((kind) =>
    chip(kind, by.get(kind)?.n ?? null, !every && (by.get(kind)?.on ?? false)),
  );
}

/** The shapes kept once `kind` is pressed or released (empty: every one). */
export function toggledKinds(v: FilterView, kind: string): string[] {
  const pressed = new Set(
    kindTiles(v)
      .filter((k) => k.on)
      .map((k) => k.id),
  );
  if (pressed.has(kind)) pressed.delete(kind);
  else pressed.add(kind);
  return [...pressed];
}

export function remainChips(v: FilterView): Chip[] {
  const by = new Map(v.adv.map((r) => [r.id, r]));
  return REMAIN.map((id) => chip(id, by.get(id)?.n ?? null, by.get(id)?.on ?? false));
}

/** The bar's « filtres · n »: the choices in force, read from what the filters keep and not from the
 * chips pressed (a link may keep what no chip draws: ?qui=pri, ?forme=doorbell, ?f=gone). Never 0
 * while a filter acts. */
export function pressedCount(v: FilterView): number {
  const who = WHO.filter((w) => v.ops.some((o) => o.on && w.ops.some((op) => op === o.op)));
  const choices =
    (allOn(v.ops) ? 0 : who.length) +
    (allOn(v.kinds) ? 0 : v.kinds.filter((k) => k.on).length) +
    v.adv.filter((r) => r.on).length +
    (v.operatorQuery.trim() ? 1 : 0) +
    (v.mine ? 1 : 0);
  return Math.max(choices, v.active);
}

/** The cameras in view the filters hide; null: not counted. */
export const hiddenCount = (v: FilterView): number | null =>
  v.total === null || v.shown === null ? null : v.total - v.shown;

/** What the map does with the choices, in a word (`go.filtres.note.…`); null at the street level,
 * where it needs none. Below it there is always one, so that a first choice moves nothing under the
 * finger:
 * - `ahead`: no choice yet, or none in view: what one will show;
 * - `areas`: the areas' colours are the public cameras' alone;
 * - `dots`, `dots_streets`: a dot per camera kept; the streets they film further in;
 * - `closer`: further in only (« mes caméras » with another choice, or the tables did not come). */
export const NOTES = ["ahead", "areas", "dots", "dots_streets", "closer"] as const;
export function mapNote(v: FilterView, areasDrawn: boolean): (typeof NOTES)[number] | null {
  if (v.street) return null;
  if (!v.active || v.shown === 0) return "ahead";
  if (v.areas && areasDrawn) return "areas";
  if (v.counted === "failed" || (v.mine && v.active > 1)) return "closer";
  return v.streets === "kept" && !areasDrawn ? "dots" : "dots_streets";
}

/** The operator field's examples: the build's first two names (named ones first, then by
 * frequency: pipeline camerafilters.py). */
export const operatorExamples = (v: FilterView): string => v.operators.slice(0, 2).join(", ");

type DotRadius = ["interpolate", ["linear"], ["zoom"], ...number[]];
/** So few that each is looked for: drawn larger, above the places' names. */
export const HANDFUL = 1000;

/** Small enough, from the streets' zoom, to leave the streets each one films in sight; above it a
 * handful (an operator's, the LAPI) is drawn larger, not to be looked for over a whole city. */
export function dotRadius(count: number): DotRadius {
  const k = count <= HANDFUL ? 1.8 : count <= 5000 ? 1.4 : 1;
  return ["interpolate", ["linear"], ["zoom"], 4, 1.4 * k, 8, 2.2 * k, 11, 2.8 * k, 13, 3, 15, 5];
}

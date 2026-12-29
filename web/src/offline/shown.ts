// The cameras a kept copy may still show. A copy outlives what it copies: a camera taken off the map
// went at the next visit with network, and came back without it, sheet and all, for up to thirty
// days. The site is asked at each visit which cameras it shows (GET /api/area/shown, a few KB at
// most: keep.ts agree); a camera of the copy that is not among them is read here no longer, its
// point and its field masked as the living layer masks them. Why it left is not said.

/** The ids shown, in parts by the last sign of each, and the mark of each part. */
export type Shown = { marks: Record<string, string>; cameras: Record<string, string[]> };

/** What the server is told of the last answer: it says again only the parts that changed. */
export const known = (s: Shown | null): string =>
  Object.entries(s?.marks ?? {})
    .map((part) => part.join(":"))
    .join(",");

/** The answer `now`, completed with the parts of `was` that it says unchanged; null when it is no
 * such answer. */
export function completed(now: unknown, was: Shown | null): Shown | null {
  const { marks, cameras } = (now ?? {}) as Partial<Shown>;
  if (!marks || typeof marks !== "object" || !cameras || typeof cameras !== "object") return null;
  const out: Shown = { marks, cameras: {} };
  for (const part of Object.keys(marks)) {
    const ids = cameras[part] ?? (was?.marks[part] === marks[part] ? was.cameras[part] : null);
    if (!Array.isArray(ids)) return null;
    out.cameras[part] = ids;
  }
  return out;
}

/** The cameras of a copy that are no longer shown: those `first` shown when it was made (its tiles
 * draw them) and those it has a `sheet` of. */
export function gone(
  first: Shown | null,
  now: Shown | null,
  sheets: Iterable<string>,
): Set<string> {
  if (!now) return new Set();
  const there = new Set(Object.values(now.cameras).flat());
  const all = [...Object.values(first?.cameras ?? {}).flat(), ...sheets];
  return new Set(all.filter((id) => !there.has(id)));
}

export type Row = {
  camera: string;
  name: string;
  kind: string;
  surveyed: { n: number };
  rarity: { step: string } | null;
};
type Counts = Record<string, number>;
type Sheet = {
  kind: string;
  commune?: { code: string } | null;
  surveyed: { n: number; of: number };
  lines: Record<string, { status: string; value: unknown; name?: string | null }>;
};
/** GET /api/area/kept: the panel's list, whole, and every camera's sheet. */
export type Sheets = {
  list: {
    rows: Row[];
    total?: number;
    counts?: Counts;
    units?: Counts;
    owners?: Counts;
    surveyed?: { n: number; of: number; lines: Counts };
    operators?: [name: string, n: number][];
    todo?: { total: number; rows: { camera: string }[] };
    [key: string]: unknown;
  };
  cameras: Record<string, unknown>;
};
/** The lines a sheet counts as surveyed (lacarte.api.state COUNTED). */
const COUNTED = new Set(["surveyed", "offered"]);

/** What the copy says without the cameras of `off`: neither their rows, nor a part in a count. */
export function without({ list, cameras }: Sheets, off: ReadonlySet<string>): Sheets {
  const left = Object.keys(cameras).filter((id) => off.has(id));
  if (!left.length) return { list, cameras };
  const out = structuredClone({ ...list, rows: list.rows.filter((r) => !off.has(r.camera)) });
  const less = (of: Counts | undefined, key: string | undefined) => {
    if (of && key !== undefined && of[key]) of[key]--;
  };
  if (out.total !== undefined) out.total -= left.length;
  const rest = { ...cameras };
  for (const id of left) {
    const s = cameras[id] as Partial<Sheet>;
    delete rest[id];
    less(out.counts, s.kind);
    if (s.kind && out.counts?.[s.kind] === 0) delete out.counts[s.kind];
    less(out.units, s.commune?.code);
    const owner = s.lines?.owner;
    less(out.owners, String(owner?.value ?? "unknown"));
    if (out.surveyed && s.surveyed) {
      out.surveyed.n -= s.surveyed.n;
      out.surveyed.of -= s.surveyed.of;
    }
    for (const [key, line] of Object.entries(s.lines ?? {}))
      if (COUNTED.has(line.status)) less(out.surveyed?.lines, key);
    for (const operator of out.operators ?? []) if (operator[0] === owner?.name) operator[1]--;
  }
  out.operators = out.operators?.filter(([, n]) => n > 0);
  if (out.todo) {
    const rows = out.todo.rows.filter((r) => !off.has(r.camera));
    out.todo = { total: out.todo.total - (out.todo.rows.length - rows.length), rows };
  }
  return { list: out, cameras: rest };
}

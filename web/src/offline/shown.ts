// The cameras a kept copy may still show. A copy outlives what it copies: a camera taken off the map
// went at the next visit with network, and came back without it, sheet and all, for up to thirty
// days. The site is asked at each visit which cameras it shows (GET /api/area/shown, a few KB at
// most: keep.ts agree); a camera of the copy that is not among them is read here no longer, its
// point and its field masked as the living layer masks them. Why it left is not said. With them, the
// names people wrote that are in force: one that the copy has and the site no longer is not read
// either, the camera has its drawn name again.

/** The ids shown, in parts by the last sign of each, and the mark of each part; the names written on
 * them, each beside the camera's drawn one, and their mark. */
export type Shown = {
  marks: Record<string, string>;
  cameras: Record<string, string[]>;
  named: string;
  names: Record<string, [written: string, drawn: string]>;
};

/** What the server is told of the last answer: it says again only the parts that changed. */
export const known = (s: Shown | null): string =>
  Object.entries(s ? { ...s.marks, n: s.named } : {})
    .map((part) => part.join(":"))
    .join(",");

/** The answer `now`, completed with the parts of `was` that it says unchanged; null when it is no
 * such answer. */
export function completed(now: unknown, was: Shown | null): Shown | null {
  const { marks, cameras, named, names: said } = (now ?? {}) as Partial<Shown>;
  if (!marks || typeof marks !== "object" || !cameras || typeof cameras !== "object") return null;
  const names = said ?? (was?.named === named ? was?.names : null);
  if (typeof named !== "string" || !names || typeof names !== "object") return null;
  const out: Shown = { marks, cameras: {}, named, names };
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

/** The names that are no longer those of a copy: the cameras that had a written one when it was made
 * (`first`), and those that have one `now`. */
export function renamed(first: Shown | null, now: Shown | null): Map<string, string> {
  const out = new Map<string, string>();
  if (!now) return out;
  for (const [id, [, drawn]] of Object.entries(first?.names ?? {})) out.set(id, drawn);
  for (const [id, [written]] of Object.entries(now.names)) out.set(id, written);
  return out;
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
    todo?: { total: number; rows: { camera: string; name?: string }[] };
    [key: string]: unknown;
  };
  cameras: Record<string, unknown>;
};
/** The lines a sheet counts as surveyed (lacarte.api.state COUNTED). */
const COUNTED = new Set(["surveyed", "offered"]);

/** What the copy says with the names of `names`: in its sheets, its list and « à faire ici ». */
export function named(said: Sheets, names: ReadonlyMap<string, string>): Sheets {
  const cameras = { ...said.cameras };
  for (const [id, name] of names)
    if (cameras[id]) cameras[id] = { ...(cameras[id] as object), name };
  const call = <T extends { camera: string }>(rows: T[]): T[] =>
    rows.map((r) => (names.has(r.camera) ? { ...r, name: names.get(r.camera) } : r));
  const { rows, todo } = said.list;
  const list = { ...said.list, rows: call(rows) };
  if (todo) list.todo = { ...todo, rows: call(todo.rows) };
  return { list, cameras };
}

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

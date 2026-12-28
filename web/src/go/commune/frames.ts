// Where the map frames an area, and which areas of the map a code is: its own, or its
// arrondissements'. From its département's places file (jeu/places/<dép>.json, a few KB, read for its
// panel anyway); from the whole country's index (tiles/areas.json, 0.86 MB: a quarter of a commune
// opened on a phone) only where that file does not say it (made before 2026-12-28, or no such file).
import { type PlacesFile, place } from "../data.ts";
import { type AreaIndex, boundsOf } from "./model.ts";

/** The frames a places file says; null when it says none. */
export function framesOf(file: PlacesFile | null): AreaIndex | null {
  const dep = file?.departement;
  if (!file || !dep?.frame) return null;
  const out: AreaIndex = { [dep.code]: [dep.name ?? "", dep.code, dep.frame] };
  for (const [code, c] of Object.entries(file.communes))
    if (c.frame) out[code] = [c.name ?? "", dep.code, c.frame];
  return out;
}

export type Frames = {
  /** The areas of a département; null: not read, the next one asks again. */
  of(dep: string): Promise<AreaIndex | null>;
  /** An area's bounds, once those of its département are read. */
  known(code: string): ReturnType<typeof boundsOf>;
};

export function frames(
  read: (dep: string) => Promise<PlacesFile | null>,
  whole: () => Promise<AreaIndex | null>,
): Frames {
  const known: AreaIndex = {};
  const done = new Set<string>();
  return {
    of: async (dep) => {
      if (done.has(dep)) return known;
      const file = await read(dep);
      // Overseas is not in the build, which has no file of it: nothing more to ask.
      const areas = framesOf(file) ?? (!file && /^9[78]/.test(dep) ? {} : await whole());
      if (!areas) return null;
      Object.assign(known, areas);
      done.add(dep);
      return known;
    },
    known: (code) => boundsOf(known, code),
  };
}

let index: Promise<AreaIndex | null> | null = null;
/** The whole country's index, kept once read. */
const whole = (): Promise<AreaIndex | null> => {
  index ??= fetch(`${window.location.origin}/tiles/areas.json`)
    .then((r) => {
      if (!r.ok) throw new Error(`${r.status}`);
      return r.json() as Promise<AreaIndex>;
    })
    .catch(() => {
      index = null;
      return null;
    });
  return index;
};

const shared = frames((dep) => place(dep), whole);
export const areasOf = shared.of;
export const areaFrame = shared.known;

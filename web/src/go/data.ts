// Surveillance Go's static files, served beside the map: the game tables
// (/data/jeu/tables.json), a département's panels (/data/jeu/places/<dép>.json) and its communes'
// outlines (/data/jeu/places/<dép>-outlines.json), where each camera stands
// (/data/jeu/places/positions.json), what those that colour no street film (streetless.json) and of the ways it does not
// measure (<dép>-lanes.json,
// by estimate), made by
// `lacarte-jeu tables` with the build; the coats of arms (/data/blasons/: index.json, c/<insee>.png,
// d/<code>.png), made offline by `lacarte-blasons build` and possibly absent. Each file is asked
// once per page, with the served build's id (?v=), and kept. One that does not come (no network, a
// server's error, no such file, cut, or without the fields its readers count on) is null (« non lu »
// for the views), never an error, and is never kept: whoever needs it next asks again, past the copy
// the browser may have of it. Kept, one lost request emptied every coat of arms (2026-12-22), and
// the country seen from afar (2026-12-28), until the page was loaded again. No side effect on
// import: the build id is asked on the first read (tiles/meta.json, or the getter given to goData).
import { parentCommune } from "../arrondissements.ts";
import type { PositionsFile } from "../cameratable.ts";
import type { Outlines } from "./compte/outlines.ts";
import type { Tables } from "./game/rarity.ts";
import type { LanesFile } from "./lanes.ts";
import type { StreetlessFile } from "./streetless.ts";
import type { Topology } from "./topology.ts";

/** <build>/jeu/tables.json (lacarte_jeu.tables), whole. */
export type GoTables = Tables & {
  version: number;
  region: string;
  owner_classes: string[];
  cameras: number;
  pair_counts: Record<string, Record<string, number>>;
  /** The names of a `communes` row's columns. */
  commune_fields: string[];
  summary: Record<string, unknown>;
};

/** A place's figures in a panels' file: any of them may be null (not known for that build). */
type Figures = {
  name: string | null;
  cameras: number | null;
  surveyed: number | null;
  lines: number | null;
  population: number | null;
  per_1000: number | null;
  /** Where the map frames it: west, south, east, north; none for a place it does not draw, nor in
   * a file made before 2026-12-28. */
  frame?: [number, number, number, number];
};
export type PlaceDepartement = Figures & {
  code: string;
  rank: number | null;
  of: number | null;
};
export type PlaceEpci = {
  code: string | null;
  name: string | null;
  kind: string | null;
  rank: number | null;
  of: number | null;
};
export type PlaceCommune = Figures & {
  epci: PlaceEpci | null;
  /** A municipal arrondissement's commune (Paris, Lyon, Marseille). */
  parent?: string | null;
  /** An arrondissement's rank among its city's, by cameras per inhabitant. */
  city?: { rank: number | null; of: number | null };
  /** What it weighs kept on a device, in kB (lacarte_jeu.kept; absent: it cannot be). */
  kept_kb?: number;
};
export type PlaceSource = {
  data: string;
  name: string;
  licence: string;
  read?: string | null;
};
/** <build>/jeu/places/<dép>.json (lacarte_jeu.tables.write_places). */
export type PlacesFile = {
  version: number | null;
  build_id: string | null;
  departement: PlaceDepartement | null;
  communes: Record<string, PlaceCommune>;
  sources: PlaceSource[] | null;
};
/** The country from afar and its land border (lacarte_jeu.france; go/france.ts). */
export type FranceFile = Topology & {
  breaks: number[];
  departements: Record<string, Record<string, string | number>>;
  towns: [name: string, x: number, y: number][];
};
/** data/blasons/site/index.json (lacarte_blasons.site): the places that have a coat of arms. */
export type BlasonIndex = { v: number; c: string[]; d: string[] };
/** data/blasons/site/attributions.json: per place, its Commons file, page and licence. */
export type BlasonCredit = {
  /** Where the drawing comes from when it is not Wikimedia Commons: no licence of ours. */
  source?: "armorial";
  /** The Commons file's title, or the name the source's page writes. */
  file: string;
  /** The commune's or the département's name. */
  place?: string;
  page: string;
  /** Commons files only. */
  licence?: string;
  licence_url?: string;
  render?: string;
  modification?: string;
  /** Only where the licence asks for the name (CC BY and BY-SA 2.0 to 3.0): a pseudonym. */
  author?: string;
};
export type BlasonCredits = {
  v: number;
  c: Record<string, BlasonCredit>;
  d: Record<string, BlasonCredit>;
};

export type GoDataOptions = {
  /** The served build's id, asked once on the first read; by default tiles/meta.json's. */
  buildId?: () => string | null | Promise<string | null>;
  /** Tests give their own. */
  fetch?: typeof fetch;
  /** Before every path (default "": the page's own origin). */
  base?: string;
  /** Whether the image at an address loads (by default, asked of the browser). */
  loads?: (url: string) => Promise<boolean>;
  /** Told of each panels' file read: the places' names (main.ts: the address writes them). */
  named?: (file: PlacesFile) => void;
  /** Whether there is no network (offline/): what the device lent for want of one, its answer marked
   * LENT, is asked for again once there is. */
  offline?: () => boolean;
  /** Where to take the picture at an address from: there when it `comes`, or the device. */
  picture?: (url: string, comes: () => Promise<boolean>) => Promise<string | null>;
};

/** The header of an answer the device gave in the server's place. */
export const LENT = "X-Lent";

export type GoData = {
  tables(): Promise<GoTables | null>;
  place(dep: string): Promise<PlacesFile | null>;
  /** The communes' outlines of a département and those that touch it (the account's plan). */
  outlines(dep: string): Promise<Outlines | null>;
  /** Where each camera stands, for the filters (cameratable.ts). */
  positions(): Promise<PositionsFile | null>;
  /** The country from afar, its public cameras' classes, its border (go/france.ts). */
  france(): Promise<FranceFile | null>;
  francePublic(): Promise<Topology | null>;
  border(): Promise<Topology | null>;
  /** What the cameras that colour no street film (go/streetless.ts). */
  streetless(): Promise<StreetlessFile | null>;
  /** What is filmed of a département's ways the map does not measure (go/lanes.ts). */
  lanes(dep: string, est: number): Promise<LanesFile | null>;
  /** The coat of arms' image address for a commune (5 characters; an arrondissement is its
   * city's) or a département, or null when it has none (or the index cannot be read). */
  blason(code: string): Promise<string | null>;
  /** The coats of arms' credits (« Sources et licences »), or null. */
  credits(): Promise<BlasonCredits | null>;
  /** `file`, as read above, could not be drawn from: no answer either, to be asked again. */
  forget(file: object): Promise<void>;
};

/** Whether an image loads; true where there is no `Image` (node's tests). */
const imageLoads = (url: string): Promise<boolean> =>
  typeof Image === "undefined"
    ? Promise.resolve(true)
    : new Promise((done) => {
        const image = new Image();
        image.onload = () => done(true);
        image.onerror = () => done(false);
        image.src = url;
      });

const isObject = (x: unknown): x is Record<string, unknown> =>
  typeof x === "object" && x !== null && !Array.isArray(x);

/** What a file's readers count on: without it, it is no answer. */
type Shape = Record<string, "list" | "object" | "number" | "text">;
const TOPOLOGY: Shape = { bits: "number", arcs: "text", lengths: "text", shapes: "object" };
const SHAPES = {
  tables: { kinds: "list", pairs: "object", communes: "object" },
  place: { communes: "object" },
  outlines: { scale: "number", arcs: "list", communes: "object" },
  positions: { scale: "number", x: "list", y: "list", skip: "list", gone: "list" },
  france: { ...TOPOLOGY, breaks: "list", departements: "object", towns: "list" },
  topology: TOPOLOGY,
  streetless: {
    scale: "number",
    n: "list",
    id: "list",
    x: "list",
    y: "list",
    areas: "list",
    a: "list",
  },
  lanes: { scale: "number", n: "list", id: "list", areas: "list", a: "list", l: "list" },
  blasons: { c: "list", d: "list" },
  credits: { c: "object", d: "object" },
} satisfies Record<string, Shape>;
const IS = {
  list: Array.isArray,
  object: isObject,
  number: (x: unknown) => typeof x === "number",
  text: (x: unknown) => typeof x === "string",
};
const has = (x: unknown, shape: Shape): boolean =>
  isObject(x) && Object.entries(shape).every(([key, kind]) => IS[kind](x[key]));

/** The form of positions.json, in its address: the build's id says nothing of it, and the server
 * gives these files no time to live, so that a browser may take its copy for good a while (a tenth
 * of the file's age, as most count it). 2: with the ids of the cameras that share a place. */
const POSITIONS_FORM = 2;
/** A département's own, likewise. 2: with the frames (2026-12-28), without which a copy kept from
 * before has the whole country's list read. 3: with the weights (`kept_kb`). */
const PLACE_FORM = 3;
/** What the cameras that colour no street film, likewise. 2: with what they film (2026-12-29); a
 * copy from before has their places alone, and would draw nothing. */
const STREETLESS_FORM = 2;

export function goData(opts: GoDataOptions = {}): GoData {
  const base = opts.base ?? "";
  const get: typeof fetch = opts.fetch ?? ((...a) => fetch(...a));
  const files = new Map<string, Promise<unknown>>();
  let build: Promise<string | null> | null = null;

  /** The JSON of `url`; throws when it does not come whole. `again`: not the browser's copy. */
  const json = async (url: string, again = false, from?: (r: Response) => void) => {
    const r = await (again ? get(url, { cache: "reload" }) : get(url));
    if (!r.ok) throw new Error(`${r.status}`);
    from?.(r);
    return r.json() as Promise<unknown>;
  };

  const buildId = (): Promise<string | null> => {
    build ??= Promise.resolve()
      .then(() =>
        opts.buildId
          ? opts.buildId()
          : json(`${base}/tiles/meta.json`).then((m) =>
              isObject(m) && typeof m.build_id === "string" ? m.build_id : null,
            ),
      )
      .catch(() => {
        build = null;
        return null;
      });
    return build;
  };

  /** The address of `path` under /data/, with the build's id when known, and its `form`. */
  const address = async (path: string, form?: number): Promise<string> => {
    const id = await buildId();
    const q = [...(id ? [`v=${encodeURIComponent(id)}`] : []), ...(form ? [`f=${form}`] : [])];
    return `${base}/data/${path}${q.length ? `?${q.join("&")}` : ""}`;
  };

  /** Those whose last read failed. */
  const lost = new Set<string>();
  /** Those the device lent. */
  const lent = new Set<string>();
  /** `path`'s JSON, asked once and kept when it has its fields; else null, and asked again. */
  const read = <T>(path: string, shape: Shape, form?: number): Promise<T | null> => {
    let p = lent.has(path) && !opts.offline?.() ? undefined : files.get(path);
    if (!p) {
      lent.delete(path);
      p = address(path, form)
        .then((url) => json(url, lost.has(path), (r) => r.headers.has(LENT) && lent.add(path)))
        .then((x) => {
          if (!has(x, shape)) throw new Error(`${path}: not the file expected`);
          lost.delete(path);
          return x;
        })
        .catch(() => {
          files.delete(path);
          lost.add(path);
          return null;
        });
      files.set(path, p);
    }
    return p as Promise<T | null>;
  };

  const named = new WeakSet<PlacesFile>();
  let sets: { of: BlasonIndex; c: Set<string>; d: Set<string> } | null = null;
  const blasons = async () => {
    const i = await read<BlasonIndex>("blasons/index.json", SHAPES.blasons);
    if (!i) return null;
    if (sets?.of !== i) sets = { of: i, c: new Set(i.c), d: new Set(i.d) };
    return sets;
  };

  /** `url` when its image loads, else null: no broken picture stands in a shield. Kept once it
   * loaded; asked again after a failure. */
  const loads = opts.loads ?? imageLoads;
  const images = new Map<string, Promise<boolean>>();
  const comes = async (url: string): Promise<boolean> => {
    let p = images.get(url);
    if (!p) {
      p = loads(url);
      images.set(url, p);
    }
    if (await p) return true;
    images.delete(url);
    return false;
  };
  const image = async (url: string): Promise<string | null> =>
    opts.picture ? opts.picture(url, () => comes(url)) : (await comes(url)) ? url : null;

  return {
    tables: () => read<GoTables>("jeu/tables.json", SHAPES.tables),
    place: async (dep) => {
      const path = `jeu/places/${encodeURIComponent(dep)}.json`;
      const file = await read<PlacesFile>(path, SHAPES.place, PLACE_FORM);
      if (file && !named.has(file)) {
        named.add(file);
        opts.named?.(file);
      }
      return file;
    },
    outlines: (dep) =>
      read<Outlines>(`jeu/places/${encodeURIComponent(dep)}-outlines.json`, SHAPES.outlines),
    positions: () =>
      read<PositionsFile>("jeu/places/positions.json", SHAPES.positions, POSITIONS_FORM),
    france: () => read<FranceFile>("jeu/places/france.json", SHAPES.france),
    francePublic: () => read<Topology>("jeu/places/france-public.json", SHAPES.topology),
    border: () => read<Topology>("jeu/places/border.json", SHAPES.topology),
    streetless: () =>
      read<StreetlessFile>("jeu/places/streetless.json", SHAPES.streetless, STREETLESS_FORM),
    lanes: (dep, est) =>
      read<LanesFile>(
        `jeu/places/${encodeURIComponent(dep)}-lanes${est > 1 ? "-prudent" : ""}.json`,
        SHAPES.lanes,
      ),
    blason: async (code) => {
      const i = await blasons();
      if (!i) return null;
      const place = parentCommune(code);
      const [set, dir] = place.length === 5 ? [i.c, "c"] : [i.d, "d"];
      if (!set.has(place)) return null;
      return image(await address(`blasons/${dir}/${encodeURIComponent(place)}.png`));
    },
    credits: () => read<BlasonCredits>("blasons/attributions.json", SHAPES.credits),
    forget: async (file) => {
      for (const [path, p] of [...files])
        if ((await p) === file) {
          files.delete(path);
          lost.add(path);
        }
    },
  };
}

// The page's own reader, made on the first read (configureGoData first to give it a build id).
let shared: GoData | null = null;
/** Set the page's reader (the build id once the map has read tiles/meta.json). */
export function configureGoData(opts: GoDataOptions): void {
  shared = goData(opts);
}
const reader = (): GoData => {
  shared ??= goData();
  return shared;
};
export const tables = (): Promise<GoTables | null> => reader().tables();
export const place = (dep: string): Promise<PlacesFile | null> => reader().place(dep);
export const outlines = (dep: string): Promise<Outlines | null> => reader().outlines(dep);
export const positions = (): Promise<PositionsFile | null> => reader().positions();
export const france = (): Promise<FranceFile | null> => reader().france();
export const francePublic = (): Promise<Topology | null> => reader().francePublic();
export const border = (): Promise<Topology | null> => reader().border();
export const streetless = (): Promise<StreetlessFile | null> => reader().streetless();
export const lanes = (dep: string, est: number): Promise<LanesFile | null> =>
  reader().lanes(dep, est);
export const blason = (code: string): Promise<string | null> => reader().blason(code);
/** What `use` makes of the file `read` gives: false when it did not come. One that `use` throws on is
 * no answer either: read again the next time. */
export async function drawnFrom<T extends object>(
  read: () => Promise<T | null>,
  use: (file: T) => void,
): Promise<boolean> {
  const file = await read();
  if (!file) return false;
  try {
    use(file);
    return true;
  } catch {
    await reader().forget(file);
    return false;
  }
}
export const credits = (): Promise<BlasonCredits | null> => reader().credits();
